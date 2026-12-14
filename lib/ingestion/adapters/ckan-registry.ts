import type { SourceAdapter, RegistryRecord, AdapterContext } from "../types";
import { politeFetch } from "../http";

/**
 * Scheme registry adapter for CKAN data portals (DataVic runs CKAN at
 * discover.data.vic.gov.au). It reads a CSV resource that an administrator
 * has identified as an authoritative list of planning schemes and maps its
 * columns to registry fields. No dataset is assumed: the resource URL and
 * column mapping must be configured, and the dataset licence must be
 * checked by the administrator (a dataset licence does not automatically
 * cover linked documents).
 *
 * config: {
 *   resourceUrl: string,                  // https CSV resource
 *   columns: { name: string, code?: string, authority?: string, sourceUrl?: string, amendment?: string },
 *   nameSuffixToStrip?: string            // e.g. " Planning Scheme" when deriving council names
 *   councilNameTemplate?: string          // e.g. "{name} Council" (optional; omit to leave councils unlinked)
 * }
 */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { row.push(field); field = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.some((c) => c.trim() !== "")) rows.push(row);
      row = [];
    } else field += ch;
  }
  row.push(field);
  if (row.some((c) => c.trim() !== "")) rows.push(row);
  return rows;
}

export function slugify(s: string) {
  return s.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

export function mapRegistryCsv(text: string, cfg: { columns: { name: string; code?: string; authority?: string; sourceUrl?: string; amendment?: string }; nameSuffixToStrip?: string }): RegistryRecord[] {
  const [header, ...rows] = parseCsv(text);
  if (!header) return [];
  const idx = (col?: string) => (col ? header.findIndex((h) => h.trim().toLowerCase() === col.toLowerCase()) : -1);
  const iName = idx(cfg.columns.name);
  if (iName < 0) throw new Error(`column "${cfg.columns.name}" not found in CSV header`);
  const iCode = idx(cfg.columns.code), iAuth = idx(cfg.columns.authority), iUrl = idx(cfg.columns.sourceUrl), iAmd = idx(cfg.columns.amendment);
  const out: RegistryRecord[] = [];
  for (const r of rows) {
    const name = r[iName]?.trim();
    if (!name) continue;
    const base = cfg.nameSuffixToStrip ? name.replace(new RegExp(`${cfg.nameSuffixToStrip.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i"), "") : name;
    const url = iUrl >= 0 ? r[iUrl]?.trim() : undefined;
    out.push({
      slug: slugify(base),
      name,
      schemeCode: iCode >= 0 ? r[iCode]?.trim() || null : null,
      authorityName: iAuth >= 0 ? r[iAuth]?.trim() || null : null,
      officialSourceUrl: url && /^https:\/\//.test(url) ? url : null,
      currentAmendmentCode: iAmd >= 0 ? r[iAmd]?.trim() || null : null,
    });
  }
  return out;
}

export const ckanRegistryAdapter: SourceAdapter = {
  id: "ckan-registry",
  description: "Planning scheme registry from a configured CKAN (DataVic) CSV resource.",
  async discoverSchemes(ctx: AdapterContext) {
    const cfg = ctx.config as { resourceUrl?: string; columns?: { name: string }; nameSuffixToStrip?: string };
    if (!cfg.resourceUrl || !cfg.columns?.name) throw new Error("ckan-registry adapter requires resourceUrl and columns.name");
    const res = await politeFetch(cfg.resourceUrl, { userAgent: ctx.userAgent, minIntervalMs: ctx.minIntervalMs, accept: "text/csv,*/*;q=0.5" });
    const records = mapRegistryCsv(await res.text(), cfg as never);
    ctx.log("info", "registry_records", `${records.length} registry records parsed`);
    return records;
  },
};
