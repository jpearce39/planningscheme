/**
 * Command-line ingestion.
 *
 *   npm run ingest -- --file bundle.json [--dry-run]     import a prepared bundle
 *   npm run ingest -- --source <slug> [--dry-run]        run a configured import source
 *   npm run ingest -- --list                             list import sources
 *   npm run ingest -- --dir converted [--max-minutes 8]  import a convert-schemes output folder:
 *        statewide.bundle.json first, then schemes/*.bundle.json. Bundles already published are
 *        skipped, so an interrupted run can simply be started again. --max-minutes stops before
 *        starting another bundle once that much time has passed.
 *   npm run ingest -- --councils councils.csv [--dry-run]
 *        link existing schemes to councils (scheme_slug,council_name[,council_slug][,website_url]).
 *        One transaction: an unknown scheme slug changes nothing. Clause text is not touched.
 *
 * Bundles are parsed as data only. HTML is sanitised and scripts are never executed.
 * Sources run only if enabled, with recorded rights, respecting robots.txt and rate limits.
 */
import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { scriptSql, arg, flag } from "./db";
import { runBundleImport } from "@/lib/ingestion/pipeline";
import { runImportSource } from "@/lib/ingestion/run-source";
import { parseCouncilsCsv } from "@/lib/ingestion/councils-csv";
import { linkCouncils } from "@/lib/ingestion/councils";

async function main() {
  const sql = scriptSql();
  try {
    if (flag("list")) {
      const rows = await sql`select slug, name, adapter, enabled, rights_status::text as rights, last_checked_at from public.import_sources order by slug`;
      console.table(rows);
      return;
    }
    const councilsFile = arg("councils");
    if (councilsFile) {
      const { rows, errors } = parseCouncilsCsv(await readFile(councilsFile, "utf8"));
      if (errors.length) {
        for (const e of errors) console.error(e);
        throw new Error(`${errors.length} problem(s) in ${councilsFile}; nothing was changed.`);
      }
      const dryRun = flag("dry-run");
      const r = await linkCouncils(sql, rows, { dryRun });
      const count = (c: string) => r.linked.filter((l) => l.change === c).length;
      if (r.unknownSchemes.length) {
        console.error(`Unknown scheme slug(s): ${r.unknownSchemes.join(", ")}. Nothing was changed.`);
        process.exitCode = 1;
        return;
      }
      for (const l of r.linked.filter((x) => x.change !== "unchanged")) console.log(`${l.scheme} -> ${l.council} (${l.change})`);
      console.log(`${dryRun ? "Dry run, nothing changed: would link" : "Linked"} ${r.linked.length} scheme(s): ${count("new")} new, ${count("changed")} changed, ${count("unchanged")} unchanged.`);
      if (r.schemesWithoutCouncil.length) console.log(`Schemes without a council: ${r.schemesWithoutCouncil.join(", ")}`);
      return;
    }
    const file = arg("file");
    if (file) {
      const s = await stat(file);
      if (s.size > 200 * 1024 * 1024) throw new Error("Bundle larger than 200 MB; split it by scheme.");
      const text = await readFile(file, "utf8");
      const raw = JSON.parse(text) as unknown;
      const dryRun = flag("dry-run");
      const key = dryRun ? null : `file:${createHash("sha256").update(text).digest("hex")}`;
      const r = await runBundleImport(sql, raw, { trigger: "cli", dryRun, idempotencyKey: key });
      console.log(JSON.stringify({ jobId: r.jobId, status: r.status, totals: r.report?.totals, error: r.error }, null, 2));
      for (const i of r.report?.issues ?? []) console.log(`[${i.severity}] ${i.code}${i.ref ? ` (${i.ref})` : ""}: ${i.message}`);
      if (r.status !== "published" && r.status !== "dry_run") process.exitCode = 2;
      return;
    }
    const dir = arg("dir");
    if (dir) {
      const files = [path.join(dir, "statewide.bundle.json")];
      const schemeDir = path.join(dir, "schemes");
      files.push(...(await readdir(schemeDir)).filter((f) => f.endsWith(".bundle.json")).sort().map((f) => path.join(schemeDir, f)));
      const maxMs = Number(arg("max-minutes") ?? 0) * 60_000;
      const started = Date.now();
      let published = 0, skipped = 0, failed = 0;
      for (const [i, file] of files.entries()) {
        if (maxMs && Date.now() - started > maxMs) {
          console.log(`Stopped after ${arg("max-minutes")} minutes. Run the same command again to continue.`);
          break;
        }
        const text = await readFile(file, "utf8");
        const key = `file:${createHash("sha256").update(text).digest("hex")}`;
        const t0 = Date.now();
        const r = await runBundleImport(sql, JSON.parse(text) as unknown, { trigger: "cli", idempotencyKey: key });
        const label = `[${i + 1}/${files.length}] ${path.basename(file)}`;
        if (r.status === "published" && !r.report) { skipped++; console.log(`${label}: already published`); continue; }
        if (r.status === "published") {
          published++;
          console.log(`${label}: published in ${Math.round((Date.now() - t0) / 1000)}s ${JSON.stringify(r.report?.totals ?? {})}`);
        } else {
          failed++;
          console.log(`${label}: ${r.status}${r.error ? ` (${r.error})` : ""}`);
          for (const issue of (r.report?.issues ?? []).filter((x) => x.severity === "error").slice(0, 10)) console.log(`   [error] ${issue.code}${issue.ref ? ` (${issue.ref})` : ""}: ${issue.message}`);
          // Schemes refer to the statewide clauses, so stop if the statewide bundle did not publish.
          if (i === 0) break;
        }
      }
      console.log(`Published ${published}, already published ${skipped}, failed ${failed}.`);
      if (failed) process.exitCode = 2;
      return;
    }
    const source = arg("source");
    if (source) {
      const [src] = await sql<{ enabled: boolean; rightsStatus: string }[]>`select enabled, rights_status::text as rights_status from public.import_sources where slug = ${source}`;
      if (!src) throw new Error(`Unknown source ${source}. Use --list.`);
      if (!src.enabled || src.rightsStatus === "unknown") throw new Error("Source is disabled or its usage rights are not recorded. Enable it in /admin/imports first.");
      const r = await runImportSource(sql, source, {
        trigger: "cli", userAgent: process.env.INGEST_USER_AGENT || "PlanThread-ingest/0.1", dryRun: flag("dry-run"),
      });
      console.log(JSON.stringify(r, null, 2));
      return;
    }
    console.log("Usage: npm run ingest -- --file bundle.json [--dry-run] | --dir <converted folder> [--max-minutes n] | --source <slug> [--dry-run] | --list");
  } finally {
    await sql.end();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
