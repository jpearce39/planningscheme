/**
 * Robust text anchoring for sentence-level annotations.
 *
 * Follows the W3C Web Annotation model: every annotation stores a
 * TextQuoteSelector (exact + prefix + suffix) AND a TextPositionSelector
 * (start/end offsets in the version's plain text), plus the structural
 * block id. Offsets alone are never trusted: the quote is always checked.
 */

export const CONTEXT_CHARS = 32;

export interface TextAnchor {
  exact: string;
  prefix: string;
  suffix: string;
  start: number;
  end: number;
  blockId: string;
}

export interface LocatedAnchor {
  start: number;
  end: number;
  confidence: number; // 0..1
}

export function buildAnchor(text: string, start: number, end: number, blockId: string): TextAnchor {
  if (start < 0 || end > text.length || end <= start) throw new Error("invalid selection range");
  return {
    exact: text.slice(start, end),
    prefix: text.slice(Math.max(0, start - CONTEXT_CHARS), start),
    suffix: text.slice(end, end + CONTEXT_CHARS),
    start,
    end,
    blockId,
  };
}

/** Validates a client-submitted anchor against the authoritative version text. */
export function validateAnchor(text: string, a: Pick<TextAnchor, "exact" | "start" | "end">): boolean {
  return a.start >= 0 && a.end <= text.length && a.end > a.start && text.slice(a.start, a.end) === a.exact && a.exact.trim().length > 0;
}

function commonSuffixLength(a: string, b: string) {
  let i = 0;
  while (i < a.length && i < b.length && a[a.length - 1 - i] === b[b.length - 1 - i]) i++;
  return i;
}
function commonPrefixLength(a: string, b: string) {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return i;
}

function allOccurrences(text: string, needle: string): number[] {
  const out: number[] = [];
  if (!needle) return out;
  let i = text.indexOf(needle);
  while (i !== -1) {
    out.push(i);
    i = text.indexOf(needle, i + 1);
  }
  return out;
}

/**
 * Locates an anchor in (possibly different) text.
 * Returns null when the exact quote is absent or the match is ambiguous.
 */
export function locateAnchor(text: string, anchor: TextAnchor): LocatedAnchor | null {
  // Fast path: same position, same quote, same context.
  if (text.slice(anchor.start, anchor.end) === anchor.exact) {
    const pre = text.slice(Math.max(0, anchor.start - anchor.prefix.length), anchor.start);
    const suf = text.slice(anchor.end, anchor.end + anchor.suffix.length);
    if (pre === anchor.prefix && suf === anchor.suffix) return { start: anchor.start, end: anchor.end, confidence: 1 };
  }
  const candidates = allOccurrences(text, anchor.exact);
  if (candidates.length === 0) return null;

  const scored = candidates.map((start) => {
    const end = start + anchor.exact.length;
    const pre = text.slice(Math.max(0, start - CONTEXT_CHARS), start);
    const suf = text.slice(end, end + CONTEXT_CHARS);
    const preScore = anchor.prefix.length ? commonSuffixLength(pre, anchor.prefix) / anchor.prefix.length : 1;
    const sufScore = anchor.suffix.length ? commonPrefixLength(suf, anchor.suffix) / anchor.suffix.length : 1;
    const context = (preScore + sufScore) / 2;
    const distance = Math.abs(start - anchor.start) / Math.max(text.length, 1);
    return { start, end, context, score: context * 0.9 + (1 - distance) * 0.1 };
  });
  scored.sort((a, b) => b.score - a.score);
  const best = scored[0]!;
  const runnerUp = scored[1];

  // Unique quote: confidence driven by context, with a floor for long quotes.
  if (!runnerUp) {
    const lengthBonus = Math.min(anchor.exact.length / 80, 1) * 0.3;
    return { start: best.start, end: best.end, confidence: Math.min(1, 0.6 + best.context * 0.4 + lengthBonus * (1 - best.context)) };
  }
  // Ambiguous: only accept a clearly better context match.
  if (best.context - runnerUp.context < 0.25) return null;
  return { start: best.start, end: best.end, confidence: Math.max(0, Math.min(1, best.context * 0.9)) };
}

export const RELIABLE_MIGRATION_THRESHOLD = 0.8;

export type MigrationResult =
  | { status: "migrated"; start: number; end: number; confidence: number }
  | { status: "historical"; reason: "quote_not_found" | "ambiguous" | "low_confidence" };

/**
 * Decides whether an annotation can follow a provision into a new version.
 * Only reliable matches migrate; everything else stays historical against
 * the original version.
 */
export function migrateAnchor(anchor: TextAnchor, newText: string): MigrationResult {
  const occurrences = allOccurrences(newText, anchor.exact).length;
  if (occurrences === 0) return { status: "historical", reason: "quote_not_found" };
  const located = locateAnchor(newText, anchor);
  if (!located) return { status: "historical", reason: "ambiguous" };
  if (located.confidence < RELIABLE_MIGRATION_THRESHOLD) return { status: "historical", reason: "low_confidence" };
  return { status: "migrated", ...located };
}
