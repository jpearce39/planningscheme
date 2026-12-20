import { describe, expect, it } from "vitest";
import { clauseAncestors, clauseSortKey, isClauseNumber, provisionSlug } from "@/lib/provisions/clause";
import { formatNeutralCitation, normalizeCitation, normalizeSourceUrl, parseNeutralCitation } from "@/lib/citations";

describe("clause numbers", () => {
  it("recognises exact clause numbers", () => {
    for (const c of ["55", "55.04", "55.04-6", "32.08", "15.01-1S", "15.01-1L", "11.01-1R", "15.01-1L-02"]) expect(isClauseNumber(c)).toBe(true);
    for (const c of ["overlooking", "55.04.6", "abc", ""]) expect(isClauseNumber(c)).toBe(false);
  });
  it("sorts numerically, not lexically", () => {
    const sorted = ["55.04-10", "55.04-6", "55.01", "55", "9"].sort((a, b) => clauseSortKey(a).localeCompare(clauseSortKey(b)));
    expect(sorted).toEqual(["9", "55", "55.01", "55.04-6", "55.04-10"]);
    const local = ["15.01-10S", "15.01-1L-10", "15.01-1L-02", "15.01-1S", "15.01-1L"].sort((a, b) => clauseSortKey(a).localeCompare(clauseSortKey(b)));
    expect(local).toEqual(["15.01-1L", "15.01-1L-02", "15.01-1L-10", "15.01-1S", "15.01-10S"]);
  });
  it("derives ancestors and slugs", () => {
    expect(clauseAncestors("55.04-6")).toEqual(["55", "55.04", "55.04-6"]);
    expect(clauseAncestors("15.01-1s")).toEqual(["15", "15.01", "15.01-1S"]);
    expect(clauseAncestors("15.01-1l-02")).toEqual(["15", "15.01", "15.01-1L", "15.01-1L-02"]);
    expect(clauseAncestors("13.07-1L.01")).toEqual(["13", "13.07", "13.07-1L", "13.07-1L.01"]);
    expect(clauseAncestors("15.01-5-01L")).toEqual(["15", "15.01", "15.01-5", "15.01-5-01L"]);
    expect(provisionSlug("55.04-6", "x")).toBe("55.04-6");
  });
});

describe("neutral citations", () => {
  it("parses and formats", () => {
    expect(parseNeutralCitation("[2024] VCAT 123")).toEqual({ year: 2024, court: "VCAT", number: 123 });
    expect(formatNeutralCitation(" [2024]   vcat 123 ")).toBe("[2024] VCAT 123");
  });
  it("normalises for duplicate detection", () => {
    expect(normalizeCitation("[2024] VCAT 123")).toBe(normalizeCitation("[2024]  vcat 123"));
    expect(normalizeSourceUrl("https://www.Example.org/a/")).toBe(normalizeSourceUrl("http://example.org/a"));
  });
});
