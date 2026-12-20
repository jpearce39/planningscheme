/**
 * Recognises clause and schedule headings in planning scheme ordinance text.
 *
 * Only the text of a block is examined. The caller decides whether the block
 * is heading-like (a Word heading style, or a short paragraph), because body
 * text can also start with a clause number.
 */

export interface ClauseHeading {
  kind: "clause";
  clauseNumber: string; // canonical, e.g. "15.01-1S"
  title: string;
}

export interface ScheduleHeading {
  kind: "schedule";
  /** "1", "2" … or null for an unnumbered "SCHEDULE TO CLAUSE 52.03". */
  scheduleNumber: string | null;
  /** Clause the schedule belongs to, when the heading names it. */
  targetClause: string | null;
  /** Name of the zone/overlay/clause as written, e.g. "General Residential Zone". */
  targetName: string | null;
  title: string;
}

export type Heading = ClauseHeading | ScheduleHeading;

// "15", "15.01", "15.01-1S", "15.01-1L", and "15.01-1L-02" where a scheme has
// several local policies under one clause. A dash part always follows a dotted
// number, so "10-12 Golf Road" (a street address) is not a clause.
// Some schemes write local policies as "13.07-1L.01" or "15.01-5-01L".
const CLAUSE = String.raw`\d{2}(?:\.\d{2}(?:-\d{1,3}(?:[SRLsrl](?:[-.]\d{1,3})?|-\d{1,3}[Ll])?)?)?`;
export const NO_CONTENT_RE = /^\[\s*no content\s*\]$/i;
const CLAUSE_HEADING_RE = new RegExp(String.raw`^(?:clause\s+)?(${CLAUSE})\s*[-–—:]?\s+(\S.{1,239})$`, "i");
const BARE_CLAUSE_RE = new RegExp(String.raw`^(?:clause\s+)?(${CLAUSE})$`, "i");
// SCHEDULE 1 TO CLAUSE 32.08 GENERAL RESIDENTIAL ZONE
// SCHEDULE 1 TO THE GENERAL RESIDENTIAL ZONE
// SCHEDULE TO CLAUSE 52.03 SPECIFIC SITES AND EXCLUSIONS
const SCHEDULE_RE = new RegExp(
  String.raw`^schedule\s+(\d{1,3}[a-z]?\s+)?to\s+(?:(?:clause\s+)?(${CLAUSE})\s*[-–—:]?\s*(.*)|(?:the\s+)?(.+))$`,
  "i",
);

/** Collapses whitespace and invisible characters in heading text. */
export function cleanHeadingText(text: string): string {
  return text
    .normalize("NFKC")
    .replace(/[\u00ad\u200b-\u200d\ufeff]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function canonicalClause(n: string): string {
  return n.replace(/[srl](?=[-.]\d+$|$)/, (m) => m.toUpperCase());
}

/** Table-of-contents lines end with a page number or dot leaders. */
function looksLikeTocLine(title: string): boolean {
  return /(\.{3,}|…)\s*\d*$/.test(title) || /\t\d+$/.test(title);
}

export function parseHeading(raw: string): Heading | null {
  const text = cleanHeadingText(raw);
  if (!text || text.length > 260) return null;

  const s = SCHEDULE_RE.exec(text);
  if (s) {
    const scheduleNumber = s[1] ? s[1].trim().toUpperCase() : null;
    const targetClause = s[2] ? canonicalClause(s[2]) : null;
    const targetName = cleanHeadingText((s[3] ?? s[4] ?? "").replace(/\s*\(.*\)\s*$/, "")) || null;
    return { kind: "schedule", scheduleNumber, targetClause, targetName, title: text };
  }

  const c = CLAUSE_HEADING_RE.exec(text);
  if (c) {
    const title = c[2]!.trim();
    // Body sentences end with a full stop; headings do not. Headings start with a letter.
    if (/[.;,]$/.test(title) && !/\.{3,}$/.test(title)) return null;
    // Real clause titles start with a capital ("Urban design"); table cells such as
    // "Clause 56 requirement" do not.
    // "[NO CONTENT]" marks a clause that is empty in this scheme; it still ends the clause before it.
    if (!/^[A-Z(‘'"“]/.test(title) && !NO_CONTENT_RE.test(title)) return null;
    if (looksLikeTocLine(title)) return null;
    return { kind: "clause", clauseNumber: canonicalClause(c[1]!), title };
  }
  return null;
}

/** A block that holds only a clause number (its title is in the next block). */
export function parseBareClauseNumber(raw: string): string | null {
  const m = BARE_CLAUSE_RE.exec(cleanHeadingText(raw));
  return m ? canonicalClause(m[1]!) : null;
}

/** Turns an all-caps heading into readable title case, leaving mixed case alone. */
export function displayTitle(title: string): string {
  if (title !== title.toUpperCase() || !/[A-Z]/.test(title)) return title;
  const small = new Set(["a", "an", "and", "as", "at", "by", "for", "in", "of", "on", "or", "the", "to", "with"]);
  return title
    .toLowerCase()
    .split(" ")
    .map((w, i) => (i > 0 && small.has(w) ? w : w.replace(/^[a-z]/, (ch) => ch.toUpperCase())))
    .join(" ");
}
