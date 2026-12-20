import { diffWordsWithSpace } from "diff";
import type { BundleProvision, ImportBundle } from "../types";
import { clauseAncestors, provisionSlug } from "@/lib/provisions/clause";
import { displayTitle } from "./headings";
import type { ExtractedClause, ExtractedScheme } from "./split";

/**
 * Decides which clauses are statewide and which belong to a council, picks
 * the shared text for each statewide clause, and builds import bundles.
 *
 * Scope comes from the planning scheme structure:
 *   - schedules, "L" (local) policy clauses and the municipal strategy
 *     (02.xx, and 21.xx/22.xx in older schemes) are council content;
 *   - every other numbered clause is Victoria Planning Provisions content and
 *     is statewide, even if only some schemes include it.
 * Text comes from fingerprints: for each statewide clause the version used
 * by the most schemes becomes the shared text, and schemes whose copy
 * differs are reported (and, with variations "include", imported as that
 * council's local variation).
 */

export type Scope = "statewide" | "local";

export interface CouncilInfo {
  name: string;
  slug?: string;
  websiteUrl?: string | null;
}

export interface ClassifyOptions {
  sourceName: string;
  sourceUrl?: string | null;
  retrievedAt?: string | null;
  rightsStatus: ImportBundle["source"]["rightsStatus"];
  rightsNote?: string | null;
  /** include: differing copies become local variations; review: they are only reported. */
  variations: "include" | "review";
  councils?: Map<string, CouncilInfo>;
  /** Force a scope for a clause key ("c:37.04", "s:32.08:1"). */
  overrides?: Map<string, Scope>;
}

export interface Variation {
  key: string;
  clauseNumber: string;
  title: string;
  schemes: string[];
  canonicalSchemes: number;
  presentIn: number;
  schemeStampDate: string | null;
  canonicalStampDate: string | null;
  hint: "older" | "newer" | "same-or-unknown";
  diff: string;
}

export interface StatewideSummary {
  key: string;
  clauseNumber: string;
  title: string;
  presentIn: number;
  variants: number;
  canonicalShare: number;
  inAllSchemes: boolean;
  /** The shared text is the Victoria Planning Provisions copy, not the most common copy. */
  fromReference: boolean;
}

export interface ConversionReport {
  generatedAt: string;
  schemes: { slug: string; name: string; file: string; clauses: number; local: number; variations: number; council: string | null; imagesOmitted: number; warnings: string[] }[];
  totals: {
    schemes: number;
    clausesExtracted: number;
    statewideClauses: number;
    statewideIdenticalEverywhere: number;
    statewideWithVariations: number;
    variations: number;
    localClauses: number;
    duplicateClausesRemoved: number;
    localTextsSharedByCouncils: number;
    statewideFromReference: number;
    statewideOnlyInReference: number;
  };
  /** The Victoria Planning Provisions document used as the statewide reference, if any. */
  reference: string | null;
  statewide: StatewideSummary[];
  variations: Variation[];
  unresolvedSchedules: { scheme: string; title: string }[];
  schemesWithoutCouncil: string[];
  rights: { status: string; note: string | null };
  variationMode: "include" | "review";
}

export interface ConversionResult {
  statewide: ImportBundle;
  schemes: { slug: string; bundle: ImportBundle }[];
  report: ConversionReport;
}

export function slugifySchemeName(name: string): string {
  return name
    .replace(/\s+Planning Scheme$/i, "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "scheme";
}

const normName = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

function clauseNumberOf(key: string): string | null {
  if (key.startsWith("c:")) return key.slice(2).split("|")[0]!;
  if (key.startsWith("s:")) return key.split(":")[1] ?? null;
  return null;
}

export function defaultScope(key: string): Scope {
  if (!key.startsWith("c:")) return "local"; // schedules
  const n = clauseNumberOf(key)!;
  if (/L([-.]\d+)?$|-\d+L$/.test(n)) return "local";
  if (/^(02|21|22)(\.|$)/.test(n)) return "local";
  return "statewide";
}

function localType(key: string, clause: ExtractedClause): BundleProvision["type"] {
  if (clause.heading.kind === "schedule") {
    const target = clauseNumberOf(key);
    if (target && /^3\d/.test(target)) return "zone_schedule";
    if (target && /^4\d/.test(target)) return "overlay_schedule";
    return "municipal_specific";
  }
  const n = clauseNumberOf(key) ?? "";
  if (/^(02|21)(\.|$)/.test(n)) return "municipal_specific";
  return "local_policy";
}

function firstStampDate(c: ExtractedClause): string | null {
  return c.stamps.find((s) => s.date)?.date ?? null;
}
function firstStamp(c: ExtractedClause) {
  return c.stamps.find((s) => s.date || s.amendment) ?? null;
}

function compactDiff(a: string, b: string, max = 700): string {
  const parts = diffWordsWithSpace(a, b);
  let out = "";
  for (const p of parts) {
    if (p.added) out += `{+${p.value}+}`;
    else if (p.removed) out += `[-${p.value}-]`;
    else {
      const words = p.value.split(/(\s+)/);
      out += words.length > 24 ? `${words.slice(0, 11).join("")} … ${words.slice(-11).join("")}` : p.value;
    }
    if (out.length > max) return `${out.slice(0, max)} …`;
  }
  return out;
}

export function convertSchemes(extracted: ExtractedScheme[], o: ClassifyOptions): ConversionResult {
  const overrides = o.overrides ?? new Map<string, Scope>();
  const councils = o.councils ?? new Map<string, CouncilInfo>();

  // 1. Scheme slugs (unique)
  // The Victoria Planning Provisions document, when supplied, is the statewide
  // text itself: it is not a scheme, and its copy of each clause is the shared
  // text whenever it has one (the most common copy is used otherwise).
  const referenceDoc = extracted.find((e) => e.reference) ?? null;
  const used = new Set<string>();
  const schemes = extracted.filter((e) => !e.reference).map((e) => {
    let slug = slugifySchemeName(e.schemeName);
    for (let i = 2; used.has(slug); i++) slug = `${slugifySchemeName(e.schemeName)}-${i}`;
    used.add(slug);
    return { slug, e, clauses: new Map(e.clauses.map((c) => [c.key, c])) };
  });

  const scopeOf = (key: string): Scope => overrides.get(key) ?? defaultScope(key);

  // 2. Resolve schedules that name their zone/overlay instead of its clause number.
  const titleToClause = new Map<string, string>();
  const referenceClauses = new Map((referenceDoc?.clauses ?? []).map((c) => [c.key, c]));
  for (const c of referenceClauses.values()) {
    if (c.heading.kind === "clause" && scopeOf(c.key) === "statewide") titleToClause.set(normName(c.heading.title), c.heading.clauseNumber);
  }
  for (const s of schemes) for (const c of s.clauses.values()) {
    if (c.heading.kind === "clause" && scopeOf(c.key) === "statewide") titleToClause.set(normName(c.heading.title), c.heading.clauseNumber);
  }
  const unresolvedSchedules: ConversionReport["unresolvedSchedules"] = [];
  for (const s of schemes) {
    for (const [key, c] of [...s.clauses]) {
      if (!key.startsWith("sn:") || c.heading.kind !== "schedule") continue;
      const target = c.heading.targetName ? titleToClause.get(normName(c.heading.targetName)) : undefined;
      if (target) {
        const newKey = `s:${target}:${c.heading.scheduleNumber ?? ""}`;
        s.clauses.delete(key);
        if (!s.clauses.has(newKey)) s.clauses.set(newKey, { ...c, key: newKey, heading: { ...c.heading, targetClause: target } });
      } else {
        unresolvedSchedules.push({ scheme: s.slug, title: c.heading.title });
      }
    }
  }

  // 3. Statewide clauses: group copies by fingerprint.
  interface Group { key: string; variants: Map<string, { schemes: string[]; clause: ExtractedClause }>; present: number }
  const groups = new Map<string, Group>();
  for (const s of schemes) for (const [key, c] of s.clauses) {
    if (scopeOf(key) !== "statewide" || c.heading.kind !== "clause") continue;
    const g = groups.get(key) ?? { key, variants: new Map(), present: 0 };
    g.present++;
    const v = g.variants.get(c.hash) ?? { schemes: [], clause: c };
    v.schemes.push(s.slug);
    g.variants.set(c.hash, v);
    groups.set(key, g);
  }
  for (const [key, c] of referenceClauses) {
    if (scopeOf(key) !== "statewide" || c.heading.kind !== "clause" || groups.has(key)) continue;
    groups.set(key, { key, variants: new Map(), present: 0 });
  }
  const sourceOfSlug = new Map(schemes.map((s) => [s.slug, s.e.sourceUrl ?? null]));
  const canonical = new Map<string, { hash: string; clause: ExtractedClause; count: number; fromReference: boolean; sourceUrl: string | null }>();
  for (const g of groups.values()) {
    const ref = referenceClauses.get(g.key);
    if (ref && ref.heading.kind === "clause") {
      canonical.set(g.key, { hash: ref.hash, clause: ref, count: g.variants.get(ref.hash)?.schemes.length ?? 0, fromReference: true, sourceUrl: referenceDoc?.sourceUrl ?? null });
      continue;
    }
    const best = [...g.variants.entries()].sort(([ha, a], [hb, b]) =>
      b.schemes.length - a.schemes.length
      || (firstStampDate(b.clause) ?? "").localeCompare(firstStampDate(a.clause) ?? "")
      || ha.localeCompare(hb))[0]!;
    canonical.set(g.key, { hash: best[0], clause: best[1].clause, count: best[1].schemes.length, fromReference: false, sourceUrl: sourceOfSlug.get(best[1].schemes[0]!) ?? null });
  }

  const statewideSlug = (clauseNumber: string) => provisionSlug(clauseNumber, "");
  /** "c:55.04-6" -> "55.04-6"; a regional clause "c:17.01-1R|gippsland" -> "17.01-1r-gippsland". */
  const keySlug = (key: string) => {
    const region = key.split("|")[1];
    return region ? `${statewideSlug(clauseNumberOf(key)!)}-${region}` : statewideSlug(clauseNumberOf(key)!);
  };
  const statewideClauseNumbers = new Set([...groups.keys()].map((k) => clauseNumberOf(k)!));
  const nearestStatewideParent = (clauseNumber: string): string | null => {
    const anc = clauseAncestors(clauseNumber).filter((a) => a !== clauseNumber).reverse();
    const hit = anc.find((a) => statewideClauseNumbers.has(a));
    return hit ? `state:${statewideSlug(hit)}` : null;
  };
  const titleOf = (c: ExtractedClause) => displayTitle(c.heading.title);

  const source = {
    name: o.sourceName,
    url: o.sourceUrl ?? null,
    retrievedAt: o.retrievedAt ?? null,
    rightsStatus: o.rightsStatus,
    rightsNote: o.rightsNote ?? null,
  };

  // 4. Statewide bundle
  const sortedKeys = [...groups.keys()].sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
  const statewideProvisions: BundleProvision[] = sortedKeys.map((key) => {
    const { clause } = canonical.get(key)!;
    const clauseNumber = clauseNumberOf(key)!;
    const stamp = firstStamp(clause);
    const hasText = clause.text.length > 0;
    return {
      ref: `state:${keySlug(key)}`,
      scope: "statewide",
      clauseNumber,
      slug: keySlug(key),
      title: titleOf(clause),
      type: "statewide",
      parentRef: nearestStatewideParent(clauseNumber),
      appliesToRef: null,
      scheduleNumber: null,
      sourceUrl: canonical.get(key)!.sourceUrl,
      availability: hasText ? "full_text" : "metadata_only",
      html: hasText ? clause.html : null,
      amendmentCode: stamp?.amendment ?? null,
      effectiveFrom: stamp?.date ?? null,
      effectiveCertainty: stamp?.date ? "known" : "unknown",
      relationships: [],
    };
  });
  const statewide: ImportBundle = {
    format: "planthread-bundle/1",
    synthetic: false,
    completeness: "partial",
    source,
    scheme: null,
    amendments: [],
    provisions: statewideProvisions,
  };

  // 5. Variations
  const variations: Variation[] = [];
  const statewideSummary: StatewideSummary[] = [];
  for (const key of sortedKeys) {
    const g = groups.get(key)!;
    const canon = canonical.get(key)!;
    const canonDate = firstStampDate(canon.clause);
    statewideSummary.push({
      key, clauseNumber: clauseNumberOf(key)!, title: titleOf(canon.clause), presentIn: g.present, variants: g.variants.size,
      canonicalShare: g.present ? Math.round((canon.count / g.present) * 1000) / 1000 : 1, inAllSchemes: g.present === schemes.length,
      fromReference: canon.fromReference,
    });
    for (const [hash, v] of g.variants) {
      if (hash === canon.hash) continue;
      const d = firstStampDate(v.clause);
      variations.push({
        key, clauseNumber: clauseNumberOf(key)!, title: titleOf(canon.clause), schemes: v.schemes.sort(),
        canonicalSchemes: canon.count, presentIn: g.present, schemeStampDate: d, canonicalStampDate: canonDate,
        hint: d && canonDate ? (d < canonDate ? "older" : d > canonDate ? "newer" : "same-or-unknown") : "same-or-unknown",
        diff: compactDiff(canon.clause.text, v.clause.text),
      });
    }
  }

  // 6. Scheme bundles
  const localHashes = new Map<string, Set<string>>();
  const schemeReports: ConversionReport["schemes"] = [];
  const schemeBundles = schemes.map(({ slug, e, clauses }) => {
    const council = councils.get(slug) ?? null;
    const provisions: BundleProvision[] = [];
    let localCount = 0;
    let variationCount = 0;
    let images = 0;
    const keys = [...clauses.keys()].sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
    for (const key of keys) {
      const c = clauses.get(key)!;
      images += c.imagesOmitted;
      if (scopeOf(key) === "statewide" && c.heading.kind === "clause") {
        const canon = canonical.get(key)!;
        const clauseNumber = clauseNumberOf(key)!;
        const differs = c.hash !== canon.hash;
        if (differs) variationCount++;
        const carryText = differs && o.variations === "include" && c.text.length > 0;
        const stamp = firstStamp(c);
        provisions.push({
          ref: `state:${keySlug(key)}`,
          scope: "statewide",
          clauseNumber,
          slug: keySlug(key),
          title: titleOf(canon.clause),
          type: "statewide",
          parentRef: null,
          appliesToRef: null,
          scheduleNumber: null,
          sourceUrl: carryText ? e.sourceUrl ?? null : null,
          availability: carryText ? "full_text" : "metadata_only",
          html: carryText ? c.html : null,
          amendmentCode: carryText ? stamp?.amendment ?? null : null,
          effectiveFrom: carryText ? stamp?.date ?? null : null,
          effectiveCertainty: carryText && stamp?.date ? "known" : "unknown",
          relationships: [],
        });
        continue;
      }

      // Local content
      localCount++;
      const set = localHashes.get(c.hash) ?? new Set<string>();
      set.add(slug);
      localHashes.set(c.hash, set);
      const stamp = firstStamp(c);
      const hasText = c.text.length > 0;
      let clauseNumber: string | null = clauseNumberOf(key);
      let scheduleNumber: string | null = null;
      let localSlug: string;
      let appliesToRef: string | null = null;
      let parentRef: string | null = null;
      if (c.heading.kind === "schedule") {
        scheduleNumber = c.heading.scheduleNumber;
        if (clauseNumber) {
          localSlug = scheduleNumber ? provisionSlug(clauseNumber, "", scheduleNumber) : `${statewideSlug(clauseNumber)}-schedule`;
          if (statewideClauseNumbers.has(clauseNumber)) appliesToRef = `state:${statewideSlug(clauseNumber)}`;
        } else {
          clauseNumber = null;
          localSlug = provisionSlug(null, c.heading.title);
        }
      } else {
        localSlug = statewideSlug(clauseNumber!);
        parentRef = nearestStatewideParent(clauseNumber!);
      }
      provisions.push({
        ref: `local:${localSlug}`,
        scope: "local",
        clauseNumber,
        slug: localSlug,
        title: displayTitle(c.heading.title),
        type: localType(key, c),
        parentRef,
        appliesToRef,
        scheduleNumber,
        sourceUrl: e.sourceUrl ?? null,
        availability: hasText ? "full_text" : "metadata_only",
        html: hasText ? c.html : null,
        amendmentCode: stamp?.amendment ?? null,
        effectiveFrom: stamp?.date ?? null,
        effectiveCertainty: stamp?.date ? "known" : "unknown",
        relationships: [],
      });
    }

    // A parent that is local to this scheme (e.g. 02.03 under 02) is preferred to a statewide one.
    const localRefs = new Set(provisions.filter((p) => p.scope === "local").map((p) => p.ref));
    for (const p of provisions) {
      if (p.scope !== "local" || !p.clauseNumber || p.scheduleNumber || p.appliesToRef) continue;
      const anc = clauseAncestors(p.clauseNumber).filter((a) => a !== p.clauseNumber).reverse();
      const localParent = anc.map((a) => `local:${statewideSlug(a)}`).find((r) => localRefs.has(r));
      if (localParent) p.parentRef = localParent;
    }
    // Drop duplicate refs (two schedules resolving to the same key are already merged; this is a guard).
    const seen = new Set<string>();
    const unique = provisions.filter((p) => (seen.has(p.ref) ? false : (seen.add(p.ref), true)));

    schemeReports.push({
      slug, name: e.schemeName, file: e.file, clauses: clauses.size, local: localCount, variations: variationCount,
      council: council?.name ?? null, imagesOmitted: images, warnings: e.warnings,
    });

    const bundle: ImportBundle = {
      format: "planthread-bundle/1",
      synthetic: false,
      completeness: "partial",
      source,
      scheme: {
        slug,
        name: e.schemeName,
        schemeCode: null,
        authority: council ? { name: council.name, type: "municipal_council" } : null,
        council: council ? { slug: council.slug ?? slug, name: council.name, websiteUrl: council.websiteUrl ?? null } : null,
        officialSourceUrl: o.sourceUrl ?? null,
        currentAmendmentCode: null,
        metadataVerified: false,
      },
      amendments: [],
      provisions: unique,
    };
    return { slug, bundle };
  });

  const duplicateClausesRemoved = extracted.filter((e) => !e.reference).reduce((n, e) => {
    const m = e.warnings.map((w) => /^(\d+) repeated clause heading/.exec(w)).find(Boolean);
    return n + (m ? Number(m[1]) : 0);
  }, 0);

  const report: ConversionReport = {
    generatedAt: new Date().toISOString(),
    schemes: schemeReports,
    totals: {
      schemes: schemes.length,
      clausesExtracted: schemes.reduce((n, s) => n + s.clauses.size, 0),
      statewideClauses: groups.size,
      // Every scheme has the clause and every copy matches the shared text.
      statewideIdenticalEverywhere: statewideSummary.filter((s) => s.inAllSchemes && s.canonicalShare === 1).length,
      statewideWithVariations: statewideSummary.filter((s) => s.canonicalShare < 1).length,
      variations: variations.reduce((n, v) => n + v.schemes.length, 0),
      localClauses: schemeReports.reduce((n, s) => n + s.local, 0),
      duplicateClausesRemoved,
      localTextsSharedByCouncils: [...localHashes.values()].filter((s) => s.size > 1).length,
      statewideFromReference: statewideSummary.filter((s) => s.fromReference).length,
      statewideOnlyInReference: statewideSummary.filter((s) => s.presentIn === 0).length,
    },
    reference: referenceDoc?.file ?? null,
    statewide: statewideSummary,
    variations: variations.sort((a, b) => a.key.localeCompare(b.key, "en", { numeric: true })),
    unresolvedSchedules,
    schemesWithoutCouncil: schemeReports.filter((s) => !s.council).map((s) => s.slug),
    rights: { status: o.rightsStatus, note: o.rightsNote ?? null },
    variationMode: o.variations,
  };

  return { statewide, schemes: schemeBundles, report };
}

function csvCell(v: unknown): string {
  const s = v === null || v === undefined ? "" : String(v);
  // Neutralise spreadsheet formulas and quote.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function variationsCsv(r: ConversionReport): string {
  const head = ["clause", "title", "scheme", "hint", "scheme_stamp_date", "common_stamp_date", "schemes_with_common_text", "schemes_with_clause", "diff"];
  const rows = r.variations.flatMap((v) => v.schemes.map((s) => [v.clauseNumber, v.title, s, v.hint, v.schemeStampDate, v.canonicalStampDate, v.canonicalSchemes, v.presentIn, v.diff]));
  return [head, ...rows].map((row) => row.map(csvCell).join(",")).join("\n") + "\n";
}

export function reportMarkdown(r: ConversionReport, outDir = "converted"): string {
  const t = r.totals;
  const lines: string[] = [];
  lines.push("# Planning scheme conversion report", "", `Generated ${r.generatedAt}.`, "");
  if (r.rights.status === "unknown") {
    lines.push("> **Rights status is `unknown`.** The importer will store titles and structure only, not text. Re-run with `--rights` once you have confirmed the basis for republishing the text.", "");
  }
  lines.push("## Summary", "",
    `| | |`, `|---|---|`,
    `| Schemes | ${t.schemes} |`,
    `| Clauses extracted | ${t.clausesExtracted} |`,
    `| Repeated headings removed (contents pages) | ${t.duplicateClausesRemoved} |`,
    `| Statewide clauses (one shared copy each) | ${t.statewideClauses} |`,
    `| …identical in every scheme | ${t.statewideIdenticalEverywhere} |`,
    `| …with at least one differing copy | ${t.statewideWithVariations} |`,
    `| …shared text taken from the Victoria Planning Provisions | ${t.statewideFromReference} |`,
    `| …found only in the Victoria Planning Provisions | ${t.statewideOnlyInReference} |`,
    `| Differing copies (scheme × clause) | ${t.variations} |`,
    `| Council clauses (schedules, local policy, municipal strategy) | ${t.localClauses} |`,
    `| Council clause texts shared by more than one council | ${t.localTextsSharedByCouncils} |`,
    "");
  lines.push(r.reference
    ? `Shared statewide text comes from the Victoria Planning Provisions document (${r.reference.split(/[\\/]/).pop()}) where it has the clause, otherwise from the copy most schemes share. "Differing" means different from that text.`
    : "No Victoria Planning Provisions document was supplied, so the shared statewide text is the copy most schemes share.", "");
  lines.push(`Differing copies are ${r.variationMode === "include" ? "**imported as that council's local variation**" : "**only reported** (the scheme shows the shared statewide text)"}.`, "");
  lines.push("Hints: `older` — the scheme's stamp date is earlier than the common copy's, so it is probably an out-of-date copy, not a local rule. `newer` — the common copy may itself be out of date. `same-or-unknown` — check the diff.", "");

  const byHint = (h: Variation["hint"]) => r.variations.filter((v) => v.hint === h).reduce((n, v) => n + v.schemes.length, 0);
  lines.push(`Differing copies by hint: older ${byHint("older")}, newer ${byHint("newer")}, same-or-unknown ${byHint("same-or-unknown")}. The full list is in variations.csv.`, "");

  lines.push("## Statewide clauses with differing copies", "", "| Clause | Title | Schemes with clause | Share using common text | Versions |", "|---|---|---|---|---|");
  for (const s of r.statewide.filter((x) => x.canonicalShare < 1)) {
    lines.push(`| ${s.clauseNumber} | ${s.title.replace(/\|/g, "/")} | ${s.presentIn} | ${Math.round(s.canonicalShare * 100)}% | ${s.variants} |`);
  }
  lines.push("", "## Variations (first 200)", "");
  for (const v of r.variations.slice(0, 200)) {
    lines.push(`### ${v.clauseNumber} ${v.title}`, "", `Schemes: ${v.schemes.join(", ")} · hint: ${v.hint} · stamp ${v.schemeStampDate ?? "?"} vs common ${v.canonicalStampDate ?? "?"}`, "", "```", v.diff, "```", "");
  }
  if (r.unresolvedSchedules.length) {
    lines.push("## Schedules whose zone or overlay could not be matched", "");
    for (const u of r.unresolvedSchedules) lines.push(`- ${u.scheme}: ${u.title}`);
    lines.push("");
  }
  if (r.schemesWithoutCouncil.length) {
    lines.push("## Schemes without a council", "", "Add them to the councils CSV (`--councils`) so council-specific discussion works:", "", r.schemesWithoutCouncil.map((s) => `- ${s}`).join("\n"), "");
  }
  lines.push("## Schemes", "", "| Scheme | File | Clauses | Council clauses | Differing statewide copies | Images omitted | Warnings |", "|---|---|---|---|---|---|---|");
  for (const s of r.schemes) {
    lines.push(`| ${s.slug} | ${s.file.split(/[\\/]/).pop()} | ${s.clauses} | ${s.local} | ${s.variations} | ${s.imagesOmitted} | ${s.warnings.join(" ").replace(/\|/g, "/")} |`);
  }
  lines.push("", "## Importing", "", "Import the statewide file first, then each scheme. Try a dry run first:", "", "```bash",
    `npm run ingest -- --file "${outDir}/statewide.bundle.json" --dry-run`,
    `npm run ingest -- --file "${outDir}/statewide.bundle.json"`,
    `for f in "${outDir}"/schemes/*.bundle.json; do npm run ingest -- --file "$f"; done`,
    "```", "");
  return lines.join("\n");
}
