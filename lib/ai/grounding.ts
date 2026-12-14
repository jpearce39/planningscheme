import { z } from "zod";

/**
 * Pure grounding checks for AI-drafted decision summaries. Kept free of
 * server-only imports so it can be unit tested.
 *
 * Rules enforced:
 *  - every quoted passage must occur verbatim in the source text (whitespace
 *    and typographic quote differences are normalised, nothing else);
 *  - every cited paragraph number must exist in the source as "[n]";
 *  - the summary sections must not contain quotation marks around text that is
 *    absent from the source (an invented quote hidden in prose).
 */

export const SUMMARY_SECTION_KEYS = ["background", "issues", "findings", "provisions", "principles", "implications"] as const;
export type SummarySectionKey = (typeof SUMMARY_SECTION_KEYS)[number];

export const SUMMARY_SECTION_LABELS: Record<SummarySectionKey, string> = {
  background: "Background",
  issues: "Issues considered",
  findings: "Findings and outcome",
  provisions: "Planning provisions discussed",
  principles: "Principles applied",
  implications: "Practical implications (not legal advice)",
};

export const aiSummarySchema = z.object({
  sections: z.object({
    background: z.string(),
    issues: z.string(),
    findings: z.string(),
    provisions: z.string(),
    principles: z.string(),
    implications: z.string(),
  }),
  quotes: z.array(
    z.object({
      quote: z.string(),
      paragraph: z.string().nullable(),
    }),
  ),
  insufficientSource: z.boolean(),
});
export type AiSummary = z.infer<typeof aiSummarySchema>;

export interface GroundingIssue {
  kind: "quote_not_found" | "paragraph_not_found" | "inline_quote_not_found" | "empty_section" | "source_too_short";
  detail: string;
}

export interface GroundingResult {
  ok: boolean;
  issues: GroundingIssue[];
  checkedQuotes: number;
  checkedParagraphs: number;
}

export const MIN_SOURCE_CHARS = 1500;

export function normaliseForMatch(s: string): string {
  return s
    .replace(/[‘’‚‛]/g, "'")
    .replace(/[“”„‟]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/ /g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/** Paragraph numbers present in the source, written as "[12]" at any position. */
export function sourceParagraphs(source: string): Set<string> {
  const out = new Set<string>();
  for (const m of source.matchAll(/\[(\d{1,4})\]/g)) out.add(m[1]!);
  return out;
}

function paragraphRefs(text: string): string[] {
  const refs: string[] = [];
  for (const m of text.matchAll(/\b(?:para(?:graph)?s?\.?|at)\s*\[?(\d{1,4})\]?/gi)) refs.push(m[1]!);
  for (const m of text.matchAll(/\[(\d{1,4})\]/g)) refs.push(m[1]!);
  return refs;
}

function inlineQuotes(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/["“]([^"”]{12,})["”]/g)) out.push(m[1]!);
  return out;
}

export function checkGrounding(summary: AiSummary, source: string): GroundingResult {
  const issues: GroundingIssue[] = [];
  const src = normaliseForMatch(source);
  const paras = sourceParagraphs(source);
  let checkedQuotes = 0;
  let checkedParagraphs = 0;

  if (source.trim().length < MIN_SOURCE_CHARS) {
    issues.push({ kind: "source_too_short", detail: `Source text has fewer than ${MIN_SOURCE_CHARS} characters.` });
  }

  for (const q of summary.quotes) {
    checkedQuotes++;
    if (!q.quote.trim() || !src.includes(normaliseForMatch(q.quote))) {
      issues.push({ kind: "quote_not_found", detail: q.quote.slice(0, 200) });
    }
    if (q.paragraph) {
      checkedParagraphs++;
      const n = q.paragraph.replace(/[^\d]/g, "");
      if (!n || !paras.has(n)) issues.push({ kind: "paragraph_not_found", detail: q.paragraph });
    }
  }

  for (const key of SUMMARY_SECTION_KEYS) {
    const text = summary.sections[key];
    if (!text.trim()) issues.push({ kind: "empty_section", detail: key });
    for (const ref of paragraphRefs(text)) {
      checkedParagraphs++;
      if (!paras.has(ref)) issues.push({ kind: "paragraph_not_found", detail: `${key}: [${ref}]` });
    }
    for (const iq of inlineQuotes(text)) {
      checkedQuotes++;
      if (!src.includes(normaliseForMatch(iq))) issues.push({ kind: "inline_quote_not_found", detail: `${key}: ${iq.slice(0, 200)}` });
    }
  }

  return { ok: issues.length === 0, issues, checkedQuotes, checkedParagraphs };
}
