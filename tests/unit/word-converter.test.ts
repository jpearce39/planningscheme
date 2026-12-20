import { mkdtemp, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { parseHeading, parseBareClauseNumber, displayTitle } from "@/lib/ingestion/word/headings";
import { fingerprint, isStampOnly, normalizeForFingerprint, readStamps } from "@/lib/ingestion/word/normalize";
import { convertDocx } from "@/lib/ingestion/word/convert";
import { splitSchemeHtml, type ExtractedScheme } from "@/lib/ingestion/word/split";
import { convertSchemes, defaultScope, variationsCsv, type ConversionResult } from "@/lib/ingestion/word/classify";
import { bundleSchema } from "@/lib/ingestion/types";
import { extraCapitalCity, syntheticSchemeDocx } from "../support/scheme-docx";

describe("heading recognition", () => {
  it("parses clause headings including S/R/L suffixes", () => {
    expect(parseHeading("55.04-6 Overlooking objective")).toEqual({ kind: "clause", clauseNumber: "55.04-6", title: "Overlooking objective" });
    expect(parseHeading("15.01-1s Urban design")).toMatchObject({ clauseNumber: "15.01-1S" });
    expect(parseHeading("Clause 32.08 GENERAL RESIDENTIAL ZONE")).toMatchObject({ clauseNumber: "32.08" });
  });

  it("rejects body sentences and contents lines", () => {
    expect(parseHeading("55.04 applies to all applications.")).toBeNull();
    expect(parseHeading("55 TWO OR MORE DWELLINGS ........ 12")).toBeNull();
    expect(parseHeading("2025 was a year")).toBeNull();
  });

  it("parses both schedule heading forms", () => {
    expect(parseHeading("SCHEDULE 1 TO CLAUSE 32.08 GENERAL RESIDENTIAL ZONE")).toMatchObject({ kind: "schedule", scheduleNumber: "1", targetClause: "32.08", targetName: "GENERAL RESIDENTIAL ZONE" });
    expect(parseHeading("SCHEDULE 3 TO THE DESIGN AND DEVELOPMENT OVERLAY")).toMatchObject({ kind: "schedule", scheduleNumber: "3", targetClause: null, targetName: "DESIGN AND DEVELOPMENT OVERLAY" });
    expect(parseHeading("SCHEDULE TO CLAUSE 52.03 SPECIFIC SITES")).toMatchObject({ kind: "schedule", scheduleNumber: null, targetClause: "52.03" });
  });

  it("handles bare numbers and title case", () => {
    expect(parseBareClauseNumber("55.04")).toBe("55.04");
    expect(displayTitle("TWO OR MORE DWELLINGS ON A LOT")).toBe("Two or More Dwellings on a Lot");
    expect(displayTitle("Overlooking objective")).toBe("Overlooking objective");
  });
});

describe("normalisation", () => {
  it("ignores typography, spacing and stamps but not wording", () => {
    const a = normalizeForFingerprint("To create “places” that are safe,\u00a0functional – 21/11/2025 VC250");
    const b = normalizeForFingerprint('To create "places"   that are safe, functional -');
    expect(a).toBe(b);
    expect(fingerprint(a)).not.toBe(fingerprint(normalizeForFingerprint('To create "spaces" that are safe, functional -')));
  });

  it("reads stamps", () => {
    expect(isStampOnly("21/11/2025 VC250")).toBe(true);
    expect(isStampOnly("C123nill")).toBe(true);
    expect(isStampOnly("Purpose")).toBe(false);
    expect(readStamps("21/11/2025 VC250")).toEqual([{ date: "2025-11-21", amendment: "VC250" }]);
  });

  it("knows which clauses are council content by structure", () => {
    expect(defaultScope("c:55.04-6")).toBe("statewide");
    expect(defaultScope("c:15.01-1S")).toBe("statewide");
    expect(defaultScope("c:15.01-1L")).toBe("local");
    expect(defaultScope("c:02.03")).toBe("local");
    expect(defaultScope("c:21.05")).toBe("local");
    expect(defaultScope("s:32.08:1")).toBe("local");
  });
});

describe("Word documents end to end", () => {
  let extracted: ExtractedScheme[];
  let result: ConversionResult;

  beforeAll(async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "planthread-docx-"));
    const docs = [
      { file: "alpha.docx", o: { name: "Alpha", gardenArea: "35", extra: extraCapitalCity() } },
      { file: "bravo.docx", o: { name: "Bravo", gardenArea: "30", typographic: true, scheduleByName: true } },
      // Charlie's copy of 55.04-6 is older and worded differently.
      { file: "charlie.docx", o: { name: "Charlie", gardenArea: "30", splitNumber: true, overlookingWord: "direct views", overlookingStamp: "01/02/2020\nVC800" } },
    ];
    extracted = [];
    for (const d of docs) {
      const p = path.join(dir, d.file);
      await writeFile(p, await syntheticSchemeDocx(d.o));
      const c = await convertDocx(p);
      extracted.push({ ...splitSchemeHtml(c.html, p, d.file), styles: c.styles });
    }
    result = convertSchemes(extracted, { sourceName: "Synthetic test documents", rightsStatus: "full_text_permitted", rightsNote: "Synthetic test data", variations: "include" });
  }, 30_000);

  it("finds the scheme names and clauses, ignoring the contents page and running header", () => {
    expect(extracted.map((e) => e.schemeName)).toEqual(["Alpha Planning Scheme", "Bravo Planning Scheme", "Charlie Planning Scheme"]);
    const alpha = extracted[0]!;
    expect(alpha.clauses.map((c) => c.key).sort()).toEqual(
      ["c:02.03", "c:15.01-1L", "c:15.01-1S", "c:32.08", "c:37.04", "c:55", "c:55.04", "c:55.04-6", "s:32.08:1", "s:52.03:"].sort(),
    );
    expect(alpha.clauses.every((c) => !c.html.includes("running header"))).toBe(true);
    expect(alpha.warnings.join(" ")).not.toMatch(/No clause headings/);
  });

  it("reads stamps beside headings and drops images", () => {
    const c55 = extracted[0]!.clauses.find((c) => c.key === "c:55")!;
    expect(c55.stamps[0]).toEqual({ date: "2024-01-01", amendment: "VC901" });
    expect(c55.imagesOmitted).toBe(1);
    expect(c55.html).not.toMatch(/<img/);
    expect(c55.html).not.toMatch(/VC901/);
  });

  it("joins a clause number and title written in separate paragraphs", () => {
    expect(extracted[2]!.clauses.map((c) => c.key)).toContain("c:55.04");
  });

  it("keeps one shared copy of each statewide clause", () => {
    const refs = result.statewide.provisions.map((p) => p.ref);
    expect(refs).toEqual(expect.arrayContaining(["state:15.01-1s", "state:32.08", "state:55", "state:55.04", "state:55.04-6", "state:37.04"]));
    expect(new Set(refs).size).toBe(refs.length);
    expect(refs.some((r) => r.includes("15.01-1l") || r.includes("02.03") || r.includes("schedule"))).toBe(false);
    const sw = Object.fromEntries(result.report.statewide.map((s) => [s.clauseNumber, s]));
    // Typographic differences in Bravo do not count as a different version.
    expect(sw["15.01-1S"]).toMatchObject({ variants: 1, inAllSchemes: true });
    expect(sw["37.04"]).toMatchObject({ presentIn: 1, inAllSchemes: false });
    expect(result.statewide.provisions.find((p) => p.ref === "state:55.04-6")!.parentRef).toBe("state:55.04");
  });

  it("uses the most common version and reports the differing copy as likely out of date", () => {
    const v = result.report.variations.filter((x) => x.clauseNumber === "55.04-6");
    expect(v).toHaveLength(1);
    expect(v[0]).toMatchObject({ schemes: ["charlie"], canonicalSchemes: 2, hint: "older" });
    expect(v[0]!.diff).toContain("{+direct");
    expect(result.statewide.provisions.find((p) => p.ref === "state:55.04-6")!.html).toContain("To limit views");
    // In include mode Charlie's copy is carried as a local variation.
    const charlie = result.schemes.find((s) => s.slug === "charlie")!.bundle;
    const ref = charlie.provisions.find((p) => p.ref === "state:55.04-6")!;
    expect(ref).toMatchObject({ availability: "full_text" });
    expect(ref.html).toContain("direct views");
    // Bravo just references the shared text.
    const bravoRef = result.schemes.find((s) => s.slug === "bravo")!.bundle.provisions.find((p) => p.ref === "state:55.04-6")!;
    expect(bravoRef).toMatchObject({ availability: "metadata_only", html: null });
  });

  it("tags council clauses to their scheme, resolving schedules named by zone", () => {
    const bravo = result.schemes.find((s) => s.slug === "bravo")!.bundle;
    const sched = bravo.provisions.find((p) => p.ref === "local:32.08-schedule-1")!;
    expect(sched).toMatchObject({ scope: "local", type: "zone_schedule", appliesToRef: "state:32.08", scheduleNumber: "1" });
    const alpha = result.schemes.find((s) => s.slug === "alpha")!.bundle;
    expect(alpha.provisions.find((p) => p.ref === "local:15.01-1l")).toMatchObject({ type: "local_policy", parentRef: null });
    expect(alpha.provisions.find((p) => p.ref === "local:52.03-schedule")).toMatchObject({ type: "municipal_specific", appliesToRef: null });
    expect(alpha.provisions.find((p) => p.ref === "local:02.03")).toMatchObject({ type: "municipal_specific" });
    expect(result.report.unresolvedSchedules).toEqual([]);
    // Bravo and Charlie happen to have identical schedule text; they stay separate council records.
    expect(result.report.totals.localTextsSharedByCouncils).toBeGreaterThanOrEqual(1);
  });

  it("produces bundles that pass the import schema and a safe CSV", () => {
    for (const b of [result.statewide, ...result.schemes.map((s) => s.bundle)]) expect(bundleSchema.safeParse(b).success).toBe(true);
    const csv = variationsCsv(result.report);
    expect(csv.split("\n")[1]).toContain('"charlie"');
  });

  it("review mode reports differences without importing them", () => {
    const r = convertSchemes(extracted, { sourceName: "x", rightsStatus: "unknown", variations: "review" });
    const ref = r.schemes.find((s) => s.slug === "charlie")!.bundle.provisions.find((p) => p.ref === "state:55.04-6")!;
    expect(ref.availability).toBe("metadata_only");
    expect(r.report.variations).toHaveLength(1);
  });
});
