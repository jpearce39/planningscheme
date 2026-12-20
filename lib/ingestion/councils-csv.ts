import { parseCsv } from "./word/csv";

/**
 * Councils CSV, shared by `convert-schemes --councils` and `ingest --councils`:
 *
 *   scheme_slug,council_name[,council_slug][,website_url]
 *
 * A first row whose first column mentions "slug" is a header. Lines starting with # are comments.
 * The council slug defaults to the scheme slug. Website URLs must be https.
 */
export interface CouncilRow {
  schemeSlug: string;
  name: string;
  councilSlug: string;
  websiteUrl: string | null;
}

const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export function parseCouncilsCsv(text: string): { rows: CouncilRow[]; errors: string[] } {
  const rows: CouncilRow[] = [];
  const errors: string[] = [];
  const seen = new Set<string>();
  const records = parseCsv(text).filter((r) => !(r[0] ?? "").trim().startsWith("#"));
  for (const [i, record] of records.entries()) {
    const [schemeSlug = "", name = "", councilSlug = "", websiteUrl = ""] = record.map((c) => c.trim());
    if (i === 0 && /slug/i.test(schemeSlug)) continue;
    const line = `row ${i + 1}`;
    if (!SLUG_RE.test(schemeSlug)) { errors.push(`${line}: "${schemeSlug}" is not a scheme slug`); continue; }
    if (!name || name.length > 120) { errors.push(`${line}: council name missing or longer than 120 characters`); continue; }
    if (councilSlug && !SLUG_RE.test(councilSlug)) { errors.push(`${line}: "${councilSlug}" is not a council slug`); continue; }
    if (websiteUrl && !/^https:\/\/\S+$/.test(websiteUrl)) { errors.push(`${line}: website must be an https URL`); continue; }
    if (seen.has(schemeSlug)) { errors.push(`${line}: scheme ${schemeSlug} is listed twice`); continue; }
    seen.add(schemeSlug);
    rows.push({ schemeSlug, name, councilSlug: councilSlug || schemeSlug, websiteUrl: websiteUrl || null });
  }
  return { rows, errors };
}
