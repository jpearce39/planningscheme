import { mkdtemp, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { parseHeading, parseBareClauseNumber, displayTitle } from "@/lib/ingestion/word/headings";
import { fingerprint, isStampOnly, normalizeForFingerprint, readStamps } from "@/lib/ingestion/word/normalize";
import { convertDocx } from "@/lib/ingestion/word/convert";
import { inlineTextBoxes } from "@/lib/ingestion/word/textboxes";
import { parseCsv } from "@/lib/ingestion/word/csv";
import { parseCouncilsCsv } from "@/lib/ingestion/councils-csv";
import { clauseKey, splitSchemeHtml, type ExtractedScheme } from "@/lib/ingestion/word/split";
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

describe("text boxes", () => {
  // Structure taken from the scheme exports: the clause number and stamp sit in
  // a floating text box anchored inside the heading paragraph.
  const box = (lines: string[]) =>
    `<w:r><w:drawing><wp:anchor><mc:AlternateContent><mc:Choice Requires="wp14"><wp:positionH/></mc:Choice></mc:AlternateContent>` +
    `<a:graphic><a:graphicData><wps:wsp><wps:txbx><w:txbxContent>` +
    lines.map((l) => `<w:p><w:pPr><w:pStyle w:val="sectionheading1"/></w:pPr><w:r><w:t>${l}</w:t></w:r></w:p>`).join("") +
    `</w:txbxContent></wps:txbx></wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r>`;

  it("moves the text box text into the heading paragraph", () => {
    const xml = `<w:body><w:p><w:pPr><w:pStyle w:val="sectionheading1"/></w:pPr>${box(["15.01-1S", "02/09/2025", "VC283"])}<w:r><w:t xml:space="preserve">Urban design</w:t></w:r></w:p><w:p><w:r><w:t>Body &amp; text</w:t></w:r></w:p></w:body>`;
    const { xml: out, count } = inlineTextBoxes(xml);
    expect(count).toBe(1);
    expect(out).not.toContain("txbxContent");
    expect(out).toContain(`<w:r><w:t xml:space="preserve">15.01-1S 02/09/2025 VC283 </w:t></w:r><w:r><w:t xml:space="preserve">Urban design</w:t></w:r>`);
    expect(out).toContain("Body &amp; text");
  });

  it("leaves pictures without text boxes alone and handles nesting", () => {
    const picture = `<w:r><w:drawing><wp:inline><a:blip r:embed="rId5"/></wp:inline></w:drawing></w:r>`;
    const nested = `<w:r><w:drawing><w:txbxContent><w:p><w:r><w:t>A</w:t></w:r></w:p><w:p><w:r><w:drawing><a:blip/></w:drawing><w:t>B</w:t></w:r></w:p></w:txbxContent></w:drawing></w:r>`;
    const vml = `<w:r><w:pict><v:shape><v:textbox><w:txbxContent><w:p><w:r><w:t>43.01</w:t></w:r></w:p></w:txbxContent></v:textbox></v:shape></w:pict></w:r>`;
    const { xml: out, count } = inlineTextBoxes(`<w:p>${picture}${nested}${vml}<w:r><w:t>After</w:t></w:r></w:p>`);
    expect(count).toBe(2);
    expect(out).toContain(picture);
    expect(out).toContain(`<w:t xml:space="preserve">A B </w:t>`);
    expect(out).toContain(`<w:t xml:space="preserve">43.01 </w:t>`);
    expect(out).toContain("<w:t>After</w:t>");
  });

  it("then reads as a numbered, stamped clause heading", () => {
    expect(parseHeading("15.01-1S Urban design")).toMatchObject({ kind: "clause", clauseNumber: "15.01-1S", title: "Urban design" });
    expect(parseHeading("Clause 56 requirement")).toBeNull();
    expect(parseHeading("15.01-1l-02 Sunlight to public spaces")).toMatchObject({ clauseNumber: "15.01-1L-02" });
    expect(defaultScope("c:15.01-1L-02")).toBe("local");
    expect(parseHeading("13.07-1L.01 Amenity impacts from industrial uses")).toMatchObject({ clauseNumber: "13.07-1L.01" });
    expect(parseHeading("15.01-5-01L Landscaping - Manningham")).toMatchObject({ clauseNumber: "15.01-5-01L" });
    expect(defaultScope("c:13.07-1L.01")).toBe("local");
    expect(defaultScope("c:15.01-5-01L")).toBe("local");
    expect(parseHeading("15.02 [NO CONTENT]")).toMatchObject({ clauseNumber: "15.02" });
  });
});

describe("stamped headings", () => {
  it("treats an unstamped clause-like line as text when the document's headings are stamped", () => {
    const real = Array.from({ length: 24 }, (_, i) => `<h4>36.${String(i + 10).padStart(2, "0")} 02/09/2025 VC283 Zone number ${i}</h4><p>Body ${i}.</p>`).join("");
    const html = `<h4>32.08 02/09/2025 VC283 GENERAL RESIDENTIAL ZONE</h4><p>Shown on the planning scheme map as GRZ.</p>${real}` +
      `<h4>37.07 02/09/2025 VC283 URBAN GROWTH ZONE</h4><p>Applied zones:</p><h4>32.08 General Residential Zone</h4><p>A long table of applied zone provisions that is longer than the real clause text.</p>`;
    const s = splitSchemeHtml(html, "x.docx", "X");
    const grz = s.clauses.find((c) => c.key === "c:32.08")!;
    expect(grz.text).toContain("Shown on the planning scheme map");
    expect(grz.text).not.toContain("applied zone provisions");
    expect(s.clauses.find((c) => c.key === "c:37.07")!.text).toContain("applied zone provisions");
    expect(s.warnings.join(" ")).toMatch(/1 unstamped line/);
  });
});

describe("csv", () => {
  it("reads quoted fields with commas, quotes and line breaks", () => {
    const csv = '"Scheme","URL"\r\n"Alpine","https://x/1.docx"\n"Victoria Planning \nProvisions","https://x/2.docx"\n"A ""b"", c",d\n';
    expect(parseCsv(csv)).toEqual([["Scheme", "URL"], ["Alpine", "https://x/1.docx"], ["Victoria Planning \nProvisions", "https://x/2.docx"], ['A "b", c', "d"]]);
  });
});

describe("councils csv", () => {
  it("reads rows, skips the header and comments, and defaults the council slug", () => {
    const { rows, errors } = parseCouncilsCsv("# note\nscheme_slug,council_name\ndarebin,Darebin\nmerri-bek,Merri-bek,merri-bek-council,https://example.org\n");
    expect(errors).toEqual([]);
    expect(rows).toEqual([
      { schemeSlug: "darebin", name: "Darebin", councilSlug: "darebin", websiteUrl: null },
      { schemeSlug: "merri-bek", name: "Merri-bek", councilSlug: "merri-bek-council", websiteUrl: "https://example.org" },
    ]);
  });

  it("reports bad slugs, missing names, http links and duplicates", () => {
    const { rows, errors } = parseCouncilsCsv("Bad Name,X\nalpha,\nbravo,Bravo,,http://example.org\ncharlie,Charlie\ncharlie,Charlie again\n");
    expect(rows.map((r) => r.schemeSlug)).toEqual(["charlie"]);
    expect(errors).toHaveLength(4);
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
    for (const code of ["C188Pt1", "C376pt1ggee", "C339ggeePt2ggee", "C57mansPt1", "C123 (Part 2)"]) expect(isStampOnly(`15/07/2013 ${code}`)).toBe(true);
    expect(normalizeForFingerprint("C188Pt1 SCHEDULE 1 TO CLAUSE 37.08")).toBe("SCHEDULE 1 TO CLAUSE 37.08");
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

  it("keeps each region's version of a regional clause separate", () => {
    const h = (title: string) => ({ kind: "clause" as const, clauseNumber: "17.01-1R", title });
    expect(clauseKey(h("Diversified economy - Gippsland"))).toBe("c:17.01-1R|gippsland");
    expect(clauseKey(h("Diversified economy – Metropolitan Melbourne"))).toBe("c:17.01-1R|metropolitan-melbourne");
    expect(clauseKey(h("Melbourne Airport"))).toBe("c:17.01-1R|melbourne-airport");
    expect(clauseKey({ kind: "clause", clauseNumber: "15.01-1S", title: "Urban design - x" })).toBe("c:15.01-1S");

    const base = extracted[0]!.clauses.find((c) => c.key === "c:55")!;
    const regional = (title: string, hash: string) => ({ ...base, key: clauseKey(h(title)), hash, heading: h(title) });
    const mk = (file: string, title: string, hash: string): ExtractedScheme => ({ file, schemeName: file, warnings: [], styles: {}, clauses: [regional(title, hash)] });
    const r = convertSchemes(
      [mk("East", "Diversified economy - Gippsland", "g1"), mk("West", "Diversified economy - Gippsland", "g1"), mk("Metro", "Diversified economy - Metropolitan Melbourne", "m1")],
      { sourceName: "Synthetic test documents", rightsStatus: "full_text_permitted", rightsNote: "Synthetic test data", variations: "include" },
    );
    expect(r.statewide.provisions.map((p) => [p.clauseNumber, p.slug])).toEqual([["17.01-1R", "17.01-1r-gippsland"], ["17.01-1R", "17.01-1r-metropolitan-melbourne"]]);
    expect(r.report.variations).toEqual([]);
    expect(r.schemes.find((s) => s.slug === "metro")!.bundle.provisions.map((p) => p.ref)).toEqual(["state:17.01-1r-metropolitan-melbourne"]);
  });

  it("uses a Victoria Planning Provisions document as the shared text, not as a scheme", () => {
    const charlie = extracted[2]!;
    const vpp: ExtractedScheme = {
      file: "Victoria Planning Provisions.docx", schemeName: "Victoria Planning Provisions", warnings: [], styles: {}, reference: true,
      // The reference copy of 55.04-6 is Charlie's wording; it also has a clause no scheme uses.
      clauses: [
        ...charlie.clauses.filter((c) => defaultScope(c.key) === "statewide"),
        { ...charlie.clauses.find((c) => c.key === "c:55")!, key: "c:57", heading: { kind: "clause", clauseNumber: "57", title: "METROPOLITAN GREEN WEDGE LAND" } },
      ],
    };
    const r = convertSchemes([...extracted, vpp], { sourceName: "Synthetic test documents", rightsStatus: "full_text_permitted", rightsNote: "Synthetic test data", variations: "include" });
    expect(r.schemes.map((s) => s.slug)).toEqual(["alpha", "bravo", "charlie"]);
    expect(r.report.reference).toBe("Victoria Planning Provisions.docx");
    const shared = r.statewide.provisions.find((p) => p.clauseNumber === "55.04-6")!;
    expect(shared.html).toContain("direct views");
    const v = r.report.variations.filter((x) => x.clauseNumber === "55.04-6");
    expect(v.flatMap((x) => x.schemes).sort()).toEqual(["alpha", "bravo"]);
    expect(r.statewide.provisions.some((p) => p.clauseNumber === "57")).toBe(true);
    expect(r.report.totals.statewideOnlyInReference).toBe(1);
    expect(r.report.statewide.find((x) => x.clauseNumber === "55.04-6")).toMatchObject({ fromReference: true, presentIn: 3 });
  });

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
