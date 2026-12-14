/**
 * Command-line ingestion.
 *
 *   npm run ingest -- --file bundle.json [--dry-run]     import a prepared bundle
 *   npm run ingest -- --source <slug> [--dry-run]        run a configured import source
 *   npm run ingest -- --list                             list import sources
 *
 * Bundles are parsed as data only. HTML is sanitised and scripts are never executed.
 * Sources run only if enabled, with recorded rights, respecting robots.txt and rate limits.
 */
import { readFile, stat } from "node:fs/promises";
import { createHash } from "node:crypto";
import { scriptSql, arg, flag } from "./db";
import { runBundleImport } from "@/lib/ingestion/pipeline";
import { runImportSource } from "@/lib/ingestion/run-source";

async function main() {
  const sql = scriptSql();
  try {
    if (flag("list")) {
      const rows = await sql`select slug, name, adapter, enabled, rights_status::text as rights, last_checked_at from public.import_sources order by slug`;
      console.table(rows);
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
    console.log("Usage: npm run ingest -- --file bundle.json [--dry-run] | --source <slug> [--dry-run] | --list");
  } finally {
    await sql.end();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
