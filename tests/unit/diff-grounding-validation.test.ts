import { describe, expect, it } from "vitest";
import { diffStats, diffText } from "@/lib/diff";
import { checkGrounding, type AiSummary } from "@/lib/ai/grounding";
import { createDiscussionSchema, linkSchema, parseDiscussionFilters, parseLinkLines } from "@/lib/validation/community";

describe("version diff", () => {
  it("reports word additions and removals", () => {
    const segs = diffText("at least 9 units", "at least 12 units, unless screened");
    const s = diffStats(segs);
    expect(s.identical).toBe(false);
    expect(segs.some((x) => x.type === "removed" && x.text.includes("9"))).toBe(true);
    expect(diffStats(diffText("same", "same")).identical).toBe(true);
  });
});

describe("AI summary grounding checks", () => {
  const source = "[1] The applicant sought a permit. ".repeat(10) + "[2] The Tribunal found the overlooking was reasonable because of the screening proposed. " + "Filler text. ".repeat(120);
  const base: AiSummary = {
    sections: { background: "A permit was sought [1].", issues: "Overlooking.", findings: "Allowed.", provisions: "Standard on overlooking.", principles: "Screening matters.", implications: "Check screening." },
    quotes: [{ quote: "the overlooking was reasonable because of the screening proposed", paragraph: "2" }],
    insufficientSource: false,
  };
  it("passes when quotes and paragraph references exist in the source", () => {
    expect(checkGrounding(base, source)).toMatchObject({ ok: true });
  });
  it("fails on invented quotes, paragraphs and inline quotations", () => {
    const bad = { ...base, quotes: [{ quote: "the Tribunal refused the permit outright", paragraph: "99" }],
      sections: { ...base.sections, findings: 'The member said "this is a landmark ruling for all councils".' } };
    const r = checkGrounding(bad, source);
    expect(r.ok).toBe(false);
    expect(r.issues.map((i) => i.kind).sort()).toEqual(["inline_quote_not_found", "paragraph_not_found", "quote_not_found"]);
  });
  it("fails when the source is too short to summarise", () => {
    expect(checkGrounding(base, "[2] short").issues.some((i) => i.kind === "source_too_short")).toBe(true);
  });
});

describe("community validation", () => {
  const uuid = "6f1c1f9e-8d3b-4a3a-9a35-0d6f6f0e7a11";
  it("requires councils for council scope and forbids them for statewide", () => {
    const base = { title: "A valid title", body: "A sufficiently long body.", category: "general", provisionId: uuid };
    expect(createDiscussionSchema.safeParse({ ...base, scope: "council", councilIds: [] }).success).toBe(false);
    expect(createDiscussionSchema.safeParse({ ...base, scope: "statewide", councilIds: [uuid] }).success).toBe(false);
    expect(createDiscussionSchema.safeParse({ ...base, scope: "statewide" }).success).toBe(true);
  });
  it("accepts only https links", () => {
    const links = parseLinkLines("Source | https://example.org\njavascript:alert(1)");
    expect(links[0]).toEqual({ label: "Source", url: "https://example.org" });
    expect(links.map((l) => linkSchema.safeParse(l).success)).toEqual([true, false]);
  });
  it("falls back to safe defaults for unknown filters", () => {
    expect(parseDiscussionFilters({ sort: "drop table", council: "'; --" })).toMatchObject({ sort: "useful", council: "current" });
    expect(parseDiscussionFilters({}).scope).toBe("all");
  });
});
