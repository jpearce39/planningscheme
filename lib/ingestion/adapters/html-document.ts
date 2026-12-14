import type { SourceAdapter, ImportBundle, AdapterContext } from "../types";
import { politeFetch } from "../http";
import { parseClauseDocument } from "../parse-document";
import { provisionSlug } from "@/lib/provisions/clause";

/**
 * Official HTML document adapter.
 *
 * Fetches one or more configured official HTML pages (for example a
 * downloadable ordinance document) and splits them into clauses by
 * numbered headings. It is DISABLED by default: an administrator must
 * configure the document URLs and record the rights basis for storing
 * text. The structure of official pages has not been verified from this
 * codebase, so every run produces a validation report that an
 * administrator reviews; imports are always flagged "partial".
 *
 * config: {
 *   schemeSlug: string | null,          // null for statewide (VPP) content
 *   schemeName?: string,
 *   documents: string[],                // https URLs on an official host
 *   allowedHosts: string[],             // e.g. ["planning-schemes.app.planning.vic.gov.au"]
 *   rightsStatus: "full_text_permitted" | "excerpts_only" | "metadata_only" | "unknown",
 *   rightsNote?: string,
 *   localClausePattern?: string         // regex for clause numbers that are local to the scheme
 * }
 */
export const htmlDocumentAdapter: SourceAdapter = {
  id: "html-document",
  description: "Official HTML documents split by numbered clause headings (configured URLs only).",
  async fetchBundle(ctx: AdapterContext): Promise<ImportBundle> {
    const cfg = ctx.config as {
      schemeSlug?: string | null; schemeName?: string; documents?: string[]; allowedHosts?: string[];
      rightsStatus?: ImportBundle["source"]["rightsStatus"]; rightsNote?: string; localClausePattern?: string;
    };
    const docs = cfg.documents ?? [];
    if (!docs.length) throw new Error("html-document adapter: no documents configured");
    const allowed = new Set(cfg.allowedHosts ?? []);
    const localRe = cfg.localClausePattern ? new RegExp(cfg.localClausePattern) : null;
    const provisions: ImportBundle["provisions"] = [];
    for (const url of docs) {
      const host = new URL(url).host;
      if (!allowed.has(host)) throw new Error(`host ${host} is not in allowedHosts`);
      const res = await politeFetch(url, { userAgent: ctx.userAgent, minIntervalMs: ctx.minIntervalMs });
      const html = await res.text();
      const { sections, warnings } = parseClauseDocument(html);
      warnings.forEach((w) => ctx.log("warning", "parse_warning", w, { url }));
      for (const s of sections) {
        const local = !!cfg.schemeSlug && !!localRe && localRe.test(s.clauseNumber);
        const scope = local ? "local" : "statewide";
        provisions.push({
          ref: `${scope === "local" ? "local" : "state"}:${provisionSlug(s.clauseNumber, s.title, s.scheduleNumber)}`,
          scope,
          clauseNumber: s.clauseNumber,
          title: s.title,
          type: local ? (s.scheduleNumber ? "zone_schedule" : "local_policy") : "statewide",
          parentRef: s.parentClause ? `${scope === "local" ? "local" : "state"}:${s.parentClause}` : null,
          scheduleNumber: s.scheduleNumber,
          sourceUrl: url,
          availability: "full_text",
          html: s.html,
          effectiveCertainty: "unknown",
          relationships: [],
        });
      }
    }
    // Parents that are not in the document cannot be linked; drop dangling refs.
    const refs = new Set(provisions.map((p) => p.ref));
    for (const p of provisions) if (p.parentRef && !refs.has(p.parentRef)) p.parentRef = null;
    return {
      format: "planthread-bundle/1",
      synthetic: false,
      completeness: "partial",
      source: { name: "Official HTML document", url: docs[0] ?? null, retrievedAt: new Date().toISOString(), rightsStatus: cfg.rightsStatus ?? "unknown", rightsNote: cfg.rightsNote ?? null },
      scheme: cfg.schemeSlug ? { slug: cfg.schemeSlug, name: cfg.schemeName ?? cfg.schemeSlug, metadataVerified: false } : null,
      amendments: [],
      provisions,
    };
  },
};
