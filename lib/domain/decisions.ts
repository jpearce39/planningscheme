import "server-only";
import type { Queryable, Tx } from "@/lib/db";
import { z } from "zod";
import { NEUTRAL_CITATION_RE, formatNeutralCitation, normalizeCitation, normalizeSourceUrl } from "@/lib/citations";

export const decisionInputSchema = z.object({
  caseName: z.string().trim().min(3, "Enter the case name").max(300),
  neutralCitation: z
    .string()
    .trim()
    .transform((v) => formatNeutralCitation(v))
    .refine((v) => NEUTRAL_CITATION_RE.test(v), "Use the neutral citation format, e.g. [YYYY] VCAT N"),
  decisionDate: z.preprocess((v) => (v === "" ? undefined : v), z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional()),
  tribunal: z.enum(["vcat", "supreme_court_vic", "court_of_appeal_vic", "high_court", "other"]),
  tribunalOther: z.string().trim().max(120).optional(),
  officialSourceUrl: z.preprocess((v) => (v === "" ? undefined : v), z.string().trim().url().refine((u) => /^https:\/\//i.test(u), "Use an https link").optional()),
  alternativeSourceUrl: z.preprocess((v) => (v === "" ? undefined : v), z.string().trim().url().refine((u) => /^https:\/\//i.test(u), "Use an https link").optional()),
  isRedDot: z.coerce.boolean().default(false),
  summary: z.string().trim().max(10000).optional(),
  keyPrinciples: z.array(z.string().trim().min(3).max(500)).max(12).default([]),
  provisionIds: z.array(z.string().uuid()).max(30).default([]),
  councilIds: z.array(z.string().uuid()).max(20).default([]),
}).refine((v) => !!v.officialSourceUrl || !!v.alternativeSourceUrl, {
  message: "Provide at least one source link so the decision can be verified",
  path: ["officialSourceUrl"],
});
export type DecisionInput = z.infer<typeof decisionInputSchema>;

export interface DecisionListItem {
  id: string;
  caseName: string;
  neutralCitation: string;
  decisionDate: Date | null;
  tribunal: string;
  isRedDot: boolean;
  status: string;
  verificationStatus: string;
  summaryExcerpt: string | null;
  isSynthetic: boolean;
  councils: { slug: string; name: string }[];
  provisions: { id: string; clauseNumber: string | null; title: string }[];
  totalCount: number;
}

export interface DecisionFilters {
  q?: string;
  tribunal?: string;
  redDot?: boolean;
  council?: string;
  clause?: string;
  verified?: boolean;
  page?: number;
}

const decisionListColumns = (db: Queryable) => db`
  d.id, d.case_name, d.neutral_citation, d.decision_date, d.tribunal::text as tribunal, d.is_red_dot, d.status::text as status,
  d.verification_status::text as verification_status, left(d.summary, 260) as summary_excerpt, d.is_synthetic,
  coalesce((select json_agg(json_build_object('slug', c.slug, 'name', c.name) order by c.name)
            from public.decision_councils dc join public.councils c on c.id = dc.council_id where dc.decision_id = d.id), '[]'::json) as councils,
  coalesce((select json_agg(json_build_object('id', p.id, 'clauseNumber', p.clause_number, 'title', p.title) order by p.sort_key)
            from public.decision_provisions dp join public.provisions p on p.id = dp.provision_id where dp.decision_id = d.id), '[]'::json) as provisions,
  count(*) over ()::int as total_count`;

export async function listDecisions(db: Queryable, f: DecisionFilters & { userId?: string | null }, pageSize = 20) {
  const page = f.page ?? 1;
  const q = f.q?.trim();
  return db<DecisionListItem[]>`
    select ${decisionListColumns(db)}
    from public.decisions d
    where ${f.userId ? db`(d.status = 'published' or d.submitted_by = ${f.userId})` : db`d.status = 'published'`}
      ${q ? db`and (d.search_tsv @@ websearch_to_tsquery('english', ${q}) or d.case_name ilike ${"%" + q + "%"} or d.normalized_citation like ${"%" + normalizeCitation(q) + "%"})` : db``}
      ${f.tribunal ? db`and d.tribunal = ${f.tribunal}` : db``}
      ${f.redDot ? db`and d.is_red_dot` : db``}
      ${f.verified ? db`and d.verification_status = 'source_checked'` : db``}
      ${f.council ? db`and exists (select 1 from public.decision_councils dc join public.councils c on c.id = dc.council_id where dc.decision_id = d.id and c.slug = ${f.council})` : db``}
      ${f.clause ? db`and exists (select 1 from public.decision_provisions dp join public.provisions p on p.id = dp.provision_id where dp.decision_id = d.id and (p.clause_number = ${f.clause} or p.clause_number like ${f.clause + ".%"} or p.clause_number like ${f.clause + "-%"}))` : db``}
    order by d.decision_date desc nulls last, d.created_at desc
    limit ${pageSize} offset ${(page - 1) * pageSize}`;
}

export async function decisionsForProvision(db: Queryable, provisionId: string, councilId: string | null, councilMode: "current" | "all" = "all") {
  return db<(DecisionListItem & { linkNote: string | null })[]>`
    select ${decisionListColumns(db)}, dp.note as link_note
    from public.decision_provisions dp join public.decisions d on d.id = dp.decision_id
    where dp.provision_id = ${provisionId} and d.status = 'published'
      ${councilMode === "current" && councilId ? db`and (not exists (select 1 from public.decision_councils dc where dc.decision_id = d.id)
          or exists (select 1 from public.decision_councils dc where dc.decision_id = d.id and dc.council_id = ${councilId}))` : db``}
    order by d.decision_date desc nulls last limit 50`;
}

export interface DecisionDetail extends Omit<DecisionListItem, "summaryExcerpt" | "totalCount"> {
  tribunalOther: string | null;
  officialSourceUrl: string | null;
  alternativeSourceUrl: string | null;
  summary: string | null;
  keyPrinciples: string[];
  statusReason: string | null;
  verifiedAt: Date | null;
  verificationNote: string | null;
  verifiedByUsername: string | null;
  submittedBy: string | null;
  submittedByUsername: string | null;
  createdAt: Date;
  provisionLinks: { id: string; clauseNumber: string | null; title: string; slug: string; ownerSchemeSlug: string | null; note: string | null }[];
}

export async function getDecision(db: Queryable, id: string): Promise<DecisionDetail | null> {
  const rows = await db<DecisionDetail[]>`
    select ${decisionListColumns(db)}, d.tribunal_other, d.official_source_url, d.alternative_source_url, d.summary,
           d.key_principles, d.status_reason, d.verified_at, d.verification_note, vb.username::text as verified_by_username,
           d.submitted_by, sb.username::text as submitted_by_username, d.created_at,
           coalesce((select json_agg(json_build_object('id', p.id, 'clauseNumber', p.clause_number, 'title', p.title, 'slug', p.slug,
                                                       'ownerSchemeSlug', os.slug, 'note', dp.note) order by p.sort_key)
                     from public.decision_provisions dp join public.provisions p on p.id = dp.provision_id
                     left join public.planning_schemes os on os.id = p.owner_scheme_id
                     where dp.decision_id = d.id), '[]'::json) as provision_links
    from public.decisions d
    left join public.profiles vb on vb.id = d.verified_by
    left join public.profiles sb on sb.id = d.submitted_by
    where d.id = ${id}`;
  return rows[0] ?? null;
}

export async function approvedSummary(db: Queryable, decisionId: string) {
  const rows = await db<{ id: string; kind: string; sections: Record<string, string>; sourceReferences: { quote: string; paragraph?: string }[]; reviewedAt: Date | null; model: string | null }[]>`
    select id, kind::text as kind, sections, source_references, reviewed_at, model
    from public.decision_summaries where decision_id = ${decisionId} and status = 'approved'`;
  return rows[0] ?? null;
}

/** Finds existing decisions that would collide with a submission. */
export async function findDuplicateDecisions(db: Queryable, citation: string, sourceUrl?: string | null) {
  const nc = normalizeCitation(formatNeutralCitation(citation));
  const nu = normalizeSourceUrl(sourceUrl);
  return db<{ id: string; caseName: string; neutralCitation: string; status: string }[]>`
    select id, case_name, neutral_citation, status::text as status from public.decisions
    where normalized_citation = ${nc} ${nu ? db`or normalized_source_url = ${nu}` : db``}`;
}

export async function createDecision(tx: Tx, input: DecisionInput) {
  const [d] = await tx<{ id: string; status: string }[]>`
    insert into public.decisions (case_name, neutral_citation, decision_date, tribunal, tribunal_other,
                                  official_source_url, alternative_source_url, is_red_dot, summary, key_principles)
    values (${input.caseName}, ${input.neutralCitation}, ${input.decisionDate ?? null}, ${input.tribunal},
            ${input.tribunalOther || null}, ${input.officialSourceUrl ?? null}, ${input.alternativeSourceUrl ?? null},
            ${input.isRedDot}, ${input.summary || null}, ${tx.json(input.keyPrinciples)})
    returning id, status::text as status`;
  for (const pid of new Set(input.provisionIds)) {
    await tx`insert into public.decision_provisions (decision_id, provision_id) values (${d!.id}, ${pid}) on conflict do nothing`;
  }
  for (const cid of new Set(input.councilIds)) {
    await tx`insert into public.decision_councils (decision_id, council_id) values (${d!.id}, ${cid}) on conflict do nothing`;
  }
  return d!;
}

export async function linkDecisionToProvision(tx: Tx, decisionId: string, provisionId: string, note?: string) {
  await tx`insert into public.decision_provisions (decision_id, provision_id, note) values (${decisionId}, ${provisionId}, ${note ?? null})
           on conflict (decision_id, provision_id) do nothing`;
}

export async function linkDecisionToCouncil(tx: Tx, decisionId: string, councilId: string) {
  await tx`insert into public.decision_councils (decision_id, council_id) values (${decisionId}, ${councilId}) on conflict do nothing`;
}

export async function suggestCorrection(tx: Tx, decisionId: string, field: string, suggestion: string) {
  await tx`insert into public.decision_corrections (decision_id, field, suggestion) values (${decisionId}, ${field}, ${suggestion})`;
}
