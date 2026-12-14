/**
 * Neutral citation handling for the case law library. PlanThread never
 * generates citations; it only validates and normalises what contributors
 * submit, so duplicates can be detected.
 */

// e.g. "[2023] VCAT 1234", "[2019] VSC 12", "[2020] VSCA 45"
export const NEUTRAL_CITATION_RE = /^\[(\d{4})\]\s+([A-Z][A-Za-z]{1,9})\s+(\d{1,5})$/;

export function parseNeutralCitation(input: string): { year: number; court: string; number: number } | null {
  const m = NEUTRAL_CITATION_RE.exec(input.trim().replace(/\s+/g, " "));
  if (!m) return null;
  const year = Number(m[1]);
  if (year < 1900 || year > new Date().getFullYear() + 1) return null;
  return { year, court: m[2]!.toUpperCase(), number: Number(m[3]) };
}

export function formatNeutralCitation(input: string): string {
  const p = parseNeutralCitation(input);
  return p ? `[${p.year}] ${p.court} ${p.number}` : input.trim();
}

/** Must match the generated column decisions.normalized_citation. */
export function normalizeCitation(input: string): string {
  return input.replace(/[^A-Za-z0-9]/g, "").toLowerCase();
}

/** Must match the generated column decisions.normalized_source_url. */
export function normalizeSourceUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const v = url.replace(/^https?:\/\/(www\.)?/i, "").replace(/[/#?]+$/, "").toLowerCase();
  return v || null;
}

export function courtToTribunal(court: string): "vcat" | "supreme_court_vic" | "court_of_appeal_vic" | "high_court" | "other" {
  switch (court.toUpperCase()) {
    case "VCAT": return "vcat";
    case "VSC": return "supreme_court_vic";
    case "VSCA": return "court_of_appeal_vic";
    case "HCA": return "high_court";
    default: return "other";
  }
}

export const TRIBUNAL_LABELS = {
  vcat: "VCAT",
  supreme_court_vic: "Supreme Court of Victoria",
  court_of_appeal_vic: "Court of Appeal (Vic)",
  high_court: "High Court of Australia",
  other: "Other court or tribunal",
} as const;
