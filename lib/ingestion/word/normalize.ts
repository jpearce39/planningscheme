import { createHash } from "node:crypto";

/**
 * Text normalisation for clause fingerprints.
 *
 * Two copies of the same clause exported from different schemes differ in
 * ways that do not matter: curly vs straight quotes, dash characters,
 * non-breaking spaces, paragraph breaks, and the amendment/date stamps
 * printed next to clause headings. These are removed before hashing so that
 * only wording differences change the fingerprint. The stored HTML is not
 * altered by this; it is only the comparison key.
 */

// dd/mm/yyyy (also d/m/yy) as printed in clause stamps
export const STAMP_DATE_RE = /\b(\d{1,2})\/(\d{1,2})\/(\d{2,4})\b/g;
// VC250, GC199, C123, C123nill, C45(Part 2), PC1 (scheme suffixes are lower-case letters)
// "VC250", "C29yari", "C188Pt1", "C376pt1ggee", "C339ggeePt2ggee", "C123 (Part 2)"
export const AMENDMENT_CODE_RE = /\b(?:VC|GC|PC|C)\d{1,4}[a-z]{0,16}(?:[Pp]t\.?\d{1,3}[a-z]{0,16})?(?:\s*\((?:Part|Pt)\.?\s*\d+\))?(?![\w-])/g;

export interface Stamp {
  date: string | null; // ISO yyyy-mm-dd
  amendment: string | null;
}

export function isoFromStampDate(d: string, m: string, y: string): string | null {
  const year = y.length === 2 ? 2000 + Number(y) : Number(y);
  const month = Number(m);
  const day = Number(d);
  if (year < 1990 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** Text that is nothing but stamps, e.g. "21/11/2025 VC250" or "C123nill". */
export function isStampOnly(text: string): boolean {
  const rest = text.replace(STAMP_DATE_RE, " ").replace(AMENDMENT_CODE_RE, " ").replace(/proposed/gi, " ").replace(/[\s,;|–—-]+/g, "");
  return rest.length === 0 && /\d/.test(text);
}

/** Reads the stamps in a piece of text, in order. */
export function readStamps(text: string): Stamp[] {
  const dates = [...text.matchAll(STAMP_DATE_RE)].map((m) => isoFromStampDate(m[1]!, m[2]!, m[3]!));
  const codes = [...text.matchAll(AMENDMENT_CODE_RE)].map((m) => m[0].replace(/\s+/g, ""));
  const n = Math.max(dates.length, codes.length);
  const out: Stamp[] = [];
  for (let i = 0; i < n; i++) out.push({ date: dates[i] ?? null, amendment: codes[i] ?? null });
  return out;
}

/** Appends stamps, joining a date and an amendment code that were written on separate lines. */
export function mergeStamps(into: Stamp[], add: Stamp[]): Stamp[] {
  for (const s of add) {
    const last = into[into.length - 1];
    if (last && last.date && !last.amendment && !s.date && s.amendment) last.amendment = s.amendment;
    else if (last && !last.date && last.amendment && s.date && !s.amendment) last.date = s.date;
    else into.push({ ...s });
  }
  return into;
}

export function normalizeForFingerprint(text: string): string {
  return text
    .normalize("NFKC")
    .replace(/[\u00ad\u200b-\u200d\u2060\ufeff]/g, "")
    .replace(/[\u00a0\u2000-\u200a\u202f\u205f\u3000\t]/g, " ")
    .replace(/[‘’‚‛′`]/g, "'")
    .replace(/[“”„‟″]/g, '"')
    .replace(/[‐‑‒–—―−]/g, "-")
    .replace(/…/g, "...")
    .replace(/[•▪◦●■□➢✓]/g, " ")
    .replace(STAMP_DATE_RE, " ")
    .replace(AMENDMENT_CODE_RE, " ")
    .replace(/\bpage \d+ of \d+\b/gi, " ")
    .replace(/\s*\|\s*/g, " | ")
    .replace(/\s+([.,;:)])/g, "$1")
    .replace(/([(])\s+/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

export function fingerprint(normalized: string): string {
  return createHash("sha256").update(normalized).digest("hex").slice(0, 20);
}
