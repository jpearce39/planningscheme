/**
 * Converts planning scheme Word documents into PlanThread import bundles,
 * removing duplicated clauses.
 *
 *   npm run convert-schemes -- --input <folder of .docx> [--out converted] [options]
 *   npm run convert-schemes -- --inspect <file.docx>        show what the splitter sees
 *
 * Options
 *   --out <dir>              output folder (default: ./converted)
 *   --concurrency <n>        documents converted in parallel (default: 4)
 *   --rights <status>        unknown | metadata_only | excerpts_only | full_text_permitted (default: unknown)
 *   --rights-note <text>     licence or permission relied on (required unless rights is unknown)
 *   --source-name <text>     default: "Victorian planning schemes (Word documents)"
 *   --source-url <url>       where the documents were downloaded from
 *   --retrieved <date>       download date, YYYY-MM-DD
 *   --variations <mode>      include (default): differing copies of statewide clauses become that
 *                            council's local variation; review: report them only
 *   --councils <file.csv>    scheme_slug,council_name[,council_slug][,website_url]
 *   --overrides <file.json>  {"c:37.04": "statewide", "s:52.03:": "local"} force a clause's scope
 *   --refresh                re-convert documents even if a cached extraction exists
 *   --names-from-content     read scheme names from the document text instead of the file names
 *   --vpp <file.docx>        the Victoria Planning Provisions document among the inputs (default: a
 *                            file named "Victoria Planning Provisions…"); its copy of each statewide
 *                            clause is the shared text, and it is not treated as a scheme
 *   --source-list <file.csv> document name and download URL per row (e.g. the download log); each
 *                            clause then records the URL of the document its text came from
 *   --no-vpp                 do not use a Victoria Planning Provisions document as the reference
 *
 * Each worker may use up to CONVERT_WORKER_MEMORY_MB (default 4096) of memory. Large schemes
 * can need 1–3 GB each; lower --concurrency if the machine runs short of memory.
 *
 * Outputs (in --out)
 *   statewide.bundle.json           one shared copy of every statewide clause
 *   schemes/<slug>.bundle.json      each scheme: its council clauses + references to statewide clauses
 *   report.md, report.json          summary, variations with diffs, warnings
 *   variations.csv                  one row per scheme × differing statewide clause, for review
 *   extracted/                      cache of per-document extraction (safe to delete)
 *
 * The documents are read as data only: nothing in them is executed, external
 * links are not followed, and the HTML is sanitised again when imported.
 */
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { convertDocx } from "@/lib/ingestion/word/convert";
import { parseCsv } from "@/lib/ingestion/word/csv";
import { splitSchemeHtml, type ExtractedScheme } from "@/lib/ingestion/word/split";
import { convertSchemes, reportMarkdown, variationsCsv, type CouncilInfo, type Scope } from "@/lib/ingestion/word/classify";
import { bundleSchema } from "@/lib/ingestion/types";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const flag = (name: string) => process.argv.includes(`--${name}`);

const RIGHTS = ["unknown", "metadata_only", "excerpts_only", "full_text_permitted"] as const;

/** "Greater Geelong.docx" -> "Greater Geelong Planning Scheme" */
function fileSchemeName(file: string): string {
  const stem = path.basename(file).replace(/\.docx$/i, "").replace(/[_]+/g, " ").replace(/\s+/g, " ").trim();
  const name = /planning scheme$/i.test(stem) ? stem.replace(/planning scheme$/i, "").trim() : stem;
  // Capitalise each word ("Alpine resorts" -> "Alpine Resorts") but keep "and".
  const titled = name.split(" ").map((w) => (w === "and" ? w : w.charAt(0).toUpperCase() + w.slice(1))).join(" ");
  return `${titled} Planning Scheme`;
}

export async function extractOne(file: string): Promise<ExtractedScheme> {
  const converted = await convertDocx(file);
  const split = splitSchemeHtml(converted.html, file, fileSchemeName(file));
  return { ...split, styles: converted.styles, warnings: [...split.warnings, ...converted.messages.filter((m) => !/Unrecognised paragraph style/.test(m)).slice(0, 10)] };
}

async function listDocx(input: string): Promise<string[]> {
  const s = await stat(input);
  if (s.isFile()) return [path.resolve(input)];
  const out: string[] = [];
  const walk = async (dir: string) => {
    for (const ent of await readdir(dir, { withFileTypes: true })) {
      const p = path.join(dir, ent.name);
      if (ent.isDirectory()) await walk(p);
      else if (/\.docx$/i.test(ent.name) && !ent.name.startsWith("~$")) out.push(path.resolve(p));
    }
  };
  await walk(input);
  return out.sort();
}

async function cacheKey(file: string) {
  const s = await stat(file);
  return createHash("sha1").update(`${file}|${s.size}|${s.mtimeMs}|v5`).digest("hex").slice(0, 16);
}

/** Runs one extraction in a child process so documents convert in parallel and memory is released. */
function extractInChild(file: string, cacheFile: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const memory = Number(process.env.CONVERT_WORKER_MEMORY_MB ?? 4096);
    const script = process.argv[1]!;
    // Under tsx (the .ts source) workers need the tsx loader; a bundled .cjs runs directly.
    const loader = /\.tsx?$/.test(script) ? ["--import", "tsx"] : [];
    const child = spawn(process.execPath, [`--max-old-space-size=${memory}`, ...loader, script, "--extract-one", file, "--cache-file", cacheFile], {
      stdio: ["ignore", "inherit", "inherit"],
      env: process.env,
    });
    child.on("error", reject);
    child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`conversion of ${path.basename(file)} failed (exit ${code})`))));
  });
}

async function extractAll(files: string[], outDir: string, concurrency: number, refresh: boolean): Promise<ExtractedScheme[]> {
  const cacheDir = path.join(outDir, "extracted");
  await mkdir(cacheDir, { recursive: true });
  const results: (ExtractedScheme | null)[] = new Array(files.length).fill(null);
  const failures: string[] = [];
  let next = 0;
  let done = 0;
  const started = Date.now();
  const worker = async () => {
    while (next < files.length) {
      const i = next++;
      const file = files[i]!;
      const cacheFile = path.join(cacheDir, `${await cacheKey(file)}.json`);
      try {
        if (refresh || !existsSync(cacheFile)) await extractInChild(file, cacheFile);
        results[i] = JSON.parse(await readFile(cacheFile, "utf8")) as ExtractedScheme;
      } catch (err) {
        failures.push(`${path.basename(file)}: ${err instanceof Error ? err.message : String(err)}`);
      }
      done++;
      const secs = Math.round((Date.now() - started) / 1000);
      console.log(`[${done}/${files.length}] ${path.basename(file)} (${secs}s)`);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, files.length) }, worker));
  if (failures.length) {
    console.error(`\n${failures.length} document(s) could not be converted:\n  ${failures.join("\n  ")}`);
  }
  return results.filter((r): r is ExtractedScheme => r !== null);
}

const nameKey = (s: string) => s.replace(/\.docx$/i, "").replace(/\s+/g, " ").trim().toLowerCase();

/** --source-list: a CSV of document name and download URL (the download log), e.g. "Alpine","https://…/2579136.docx". */
async function readSourceList(file?: string): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  if (!file) return map;
  for (const [name, url] of parseCsv(await readFile(file, "utf8"))) {
    if (!name || !url || !/^https:\/\/\S+$/.test(url.trim())) continue; // header row and anything that is not an https link
    map.set(nameKey(name), url.trim());
  }
  return map;
}

async function readCouncils(file?: string): Promise<Map<string, CouncilInfo>> {
  const map = new Map<string, CouncilInfo>();
  if (!file) return map;
  const lines = (await readFile(file, "utf8")).split(/\r?\n/).filter((l) => l.trim() && !l.startsWith("#"));
  for (const [i, line] of lines.entries()) {
    const cols = line.split(",").map((c) => c.trim().replace(/^"|"$/g, ""));
    if (i === 0 && /slug/i.test(cols[0] ?? "")) continue; // header
    const [schemeSlug, name, councilSlug, websiteUrl] = cols;
    if (!schemeSlug || !name) continue;
    map.set(schemeSlug, { name, slug: councilSlug || undefined, websiteUrl: websiteUrl || null });
  }
  return map;
}

async function readOverrides(file?: string): Promise<Map<string, Scope>> {
  if (!file) return new Map();
  const raw = JSON.parse(await readFile(file, "utf8")) as Record<string, string>;
  const map = new Map<string, Scope>();
  for (const [k, v] of Object.entries(raw)) {
    if (v !== "statewide" && v !== "local") throw new Error(`override for ${k} must be "statewide" or "local"`);
    map.set(k, v);
  }
  return map;
}

async function inspect(file: string) {
  const converted = await convertDocx(file);
  const fallback = path.basename(file).replace(/\.docx$/i, "");
  const split = splitSchemeHtml(converted.html, file, fallback);
  const dump = arg("dump-html");
  if (dump) {
    await writeFile(dump, converted.html);
    console.log(`Converted HTML written to ${dump}`);
  }
  console.log(`Scheme name from file name: ${fileSchemeName(file)}`);
  console.log(`Scheme name found in text:  ${split.schemeName}`);
  console.log(`Clauses recognised: ${split.clauses.length}`);
  console.log(`Text boxes inlined: ${converted.textBoxes}`);
  console.log("\nParagraph styles (most used first):");
  for (const [name, n] of Object.entries(converted.styles).sort((a, b) => b[1] - a[1]).slice(0, 40)) console.log(`  ${String(n).padStart(7)}  ${name}`);
  console.log("\nFirst 60 clauses:");
  for (const c of split.clauses.slice(0, 60)) {
    const h = c.heading;
    const label = h.kind === "clause" ? `${h.clauseNumber} ${h.title}` : h.title;
    const stamp = c.stamps[0] ? ` [${c.stamps[0].date ?? ""} ${c.stamps[0].amendment ?? ""}]` : "";
    console.log(`  ${c.key.padEnd(28)} ${label.slice(0, 70)}${stamp}  (${c.text.length} chars)`);
  }
  if (split.warnings.length) console.log(`\nWarnings:\n  ${split.warnings.join("\n  ")}`);
  if (converted.messages.length) console.log(`\nConverter messages:\n  ${converted.messages.slice(0, 15).join("\n  ")}`);
}

async function main() {
  // Internal: child process mode
  const one = arg("extract-one");
  if (one) {
    const cacheFile = arg("cache-file");
    if (!cacheFile) throw new Error("--cache-file is required");
    const result = await extractOne(one);
    await writeFile(cacheFile, JSON.stringify(result));
    return;
  }

  const inspectFile = arg("inspect");
  if (inspectFile) return inspect(inspectFile);

  const input = arg("input");
  if (!input) {
    console.error("Usage: npm run convert-schemes -- --input <folder of .docx> [--out converted]\n       npm run convert-schemes -- --inspect <file.docx>");
    process.exit(2);
  }
  const outDir = path.resolve(arg("out") ?? "converted");
  const rights = (arg("rights") ?? "unknown") as (typeof RIGHTS)[number];
  if (!RIGHTS.includes(rights)) throw new Error(`--rights must be one of ${RIGHTS.join(", ")}`);
  const rightsNote = arg("rights-note") ?? null;
  if (rights !== "unknown" && !rightsNote) throw new Error("--rights-note is required: record the licence or permission you rely on.");
  const variations = (arg("variations") ?? "include") as "include" | "review";
  if (!["include", "review"].includes(variations)) throw new Error("--variations must be include or review");
  const retrieved = arg("retrieved");
  if (retrieved && !/^\d{4}-\d{2}-\d{2}$/.test(retrieved)) throw new Error("--retrieved must be YYYY-MM-DD");
  const concurrency = Math.max(1, Math.min(Number(arg("concurrency") ?? Math.min(4, os.cpus().length)), 16));

  const files = await listDocx(input);
  if (!files.length) throw new Error(`No .docx files found in ${input}`);
  console.log(`Converting ${files.length} document(s) with ${concurrency} worker(s) → ${outDir}`);
  const extracted = await extractAll(files, outDir, concurrency, flag("refresh"));
  // Scheme names come from the file names ("Greater Geelong.docx") unless asked to read them from the text.
  if (!flag("names-from-content")) for (const e of extracted) e.schemeName = fileSchemeName(e.file);
  const sources = await readSourceList(arg("source-list"));
  if (sources.size) {
    const missing: string[] = [];
    for (const e of extracted) {
      e.sourceUrl = sources.get(nameKey(path.basename(e.file))) ?? null;
      if (!e.sourceUrl) missing.push(path.basename(e.file));
    }
    console.log(`Download links found for ${extracted.length - missing.length} of ${extracted.length} documents.${missing.length ? ` Missing: ${missing.join(", ")}` : ""}`);
  }
  // The Victoria Planning Provisions document is the reference for statewide text, not a scheme.
  // --vpp names it; otherwise a file called "Victoria Planning Provisions…" is used; --no-vpp turns this off.
  const vppArg = arg("vpp");
  const isVpp = (file: string) => (vppArg ? path.resolve(file) === path.resolve(vppArg) : /^victoria planning provisions/i.test(path.basename(file)));
  if (!flag("no-vpp")) {
    const refs = extracted.filter((e) => isVpp(e.file));
    if (vppArg && !refs.length) throw new Error(`--vpp ${vppArg} is not one of the input documents`);
    if (refs.length > 1) throw new Error(`More than one Victoria Planning Provisions document found: ${refs.map((e) => path.basename(e.file)).join(", ")}. Name one with --vpp.`);
    if (refs[0]) {
      refs[0].reference = true;
      console.log(`Using ${path.basename(refs[0].file)} as the reference for statewide text.`);
    }
  }

  const result = convertSchemes(extracted, {
    sourceName: arg("source-name") ?? "Victorian planning schemes (Word documents)",
    sourceUrl: arg("source-url") ?? null,
    retrievedAt: retrieved ? `${retrieved}T00:00:00Z` : null,
    rightsStatus: rights,
    rightsNote,
    variations,
    councils: await readCouncils(arg("councils")),
    overrides: await readOverrides(arg("overrides")),
  });

  // Validate every bundle against the import schema before writing.
  for (const b of [result.statewide, ...result.schemes.map((s) => s.bundle)]) {
    const v = bundleSchema.safeParse(b);
    if (!v.success) throw new Error(`Generated bundle failed validation: ${v.error.issues.slice(0, 3).map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
  }

  await mkdir(path.join(outDir, "schemes"), { recursive: true });
  await writeFile(path.join(outDir, "statewide.bundle.json"), JSON.stringify(result.statewide));
  for (const s of result.schemes) await writeFile(path.join(outDir, "schemes", `${s.slug}.bundle.json`), JSON.stringify(s.bundle));
  await writeFile(path.join(outDir, "report.json"), JSON.stringify(result.report, null, 2));
  await writeFile(path.join(outDir, "report.md"), reportMarkdown(result.report, path.relative(process.cwd(), outDir).startsWith("..") ? outDir : path.relative(process.cwd(), outDir) || "."));
  await writeFile(path.join(outDir, "variations.csv"), variationsCsv(result.report));

  const t = result.report.totals;
  console.log(`\nDone. ${t.schemes} schemes, ${t.clausesExtracted} clauses extracted.`);
  console.log(`  Statewide clauses: ${t.statewideClauses} (identical everywhere: ${t.statewideIdenticalEverywhere}, with differing copies: ${t.statewideWithVariations})`);
  console.log(`  Differing copies: ${t.variations} (${variations === "include" ? "imported as local variations" : "reported only"})`);
  console.log(`  Council clauses: ${t.localClauses}`);
  console.log(`\nReview ${path.join(outDir, "report.md")} and variations.csv before importing.`);
  if (rights === "unknown") console.log("Note: --rights is unknown, so the importer will store structure and titles only, not text.");
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
