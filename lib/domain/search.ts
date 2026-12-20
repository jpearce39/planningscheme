import "server-only";
import type { Queryable } from "@/lib/db";
import { isClauseNumber, normalizeClauseNumber } from "@/lib/provisions/clause";
import { normalizeCitation } from "@/lib/citations";

export const SEARCH_TYPES = ["provisions", "schemes", "discussions", "questions", "decisions"] as const;
export type SearchType = (typeof SEARCH_TYPES)[number];

export interface SearchOptions {
  q: string;
  type?: SearchType | "all";
  council?: string;     // council slug
  clause?: string;      // clause number prefix
  date?: "30d" | "12m" | "all";
  sort?: "relevance" | "newest";
  page?: number;
  userId: string | null;
}

export interface SearchHit {
  type: SearchType;
  id: string;
  title: string;
  subtitle: string | null;
  href: string;
  excerpt: string | null; // contains ⟦ ⟧ highlight markers; render escaped
  date: Date | null;
  rank: number;
  badges: string[];
}

export const HL_START = "⟦";
export const HL_STOP = "⟧";
const HEADLINE_OPTS = `StartSel=${HL_START}, StopSel=${HL_STOP}, MaxWords=30, MinWords=12, MaxFragments=2, FragmentDelimiter=" … "`;

function dateFilter(db: Queryable, col: string, date: SearchOptions["date"]) {
  if (date === "30d") return db`and ${db(col)} > now() - interval '30 days'`;
  if (date === "12m") return db`and ${db(col)} > now() - interval '12 months'`;
  return db``;
}

export async function exactClauseMatches(db: Queryable, clause: string) {
  return db<{ id: string; clauseNumber: string; title: string; slug: string; ownerSchemeSlug: string | null; ownerSchemeName: string | null; provisionType: string }[]>`
    select p.id, p.clause_number, p.title, p.slug, os.slug as owner_scheme_slug, os.name as owner_scheme_name, p.provision_type::text as provision_type
    from public.provisions p left join public.planning_schemes os on os.id = p.owner_scheme_id
    where p.clause_number = ${clause} and p.status = 'active'
    order by p.owner_scheme_id nulls first, os.name limit 50`;
}

export async function search(db: Queryable, o: SearchOptions) {
  const q = o.q.trim().slice(0, 200);
  const type = o.type ?? "all";
  const perType = type === "all" ? 6 : 20;
  const offset = type === "all" ? 0 : ((o.page ?? 1) - 1) * perType;
  const want = (t: SearchType) => type === "all" || type === t;
  const tsq = db`websearch_to_tsquery('english', ${q})`;
  const like = `%${q.replace(/[%_\\]/g, (m) => `\\${m}`)}%`;
  const order = (dateCol: string) => (o.sort === "newest" ? db`order by ${db(dateCol)} desc nulls last` : db`order by rank desc`);
  const results: Record<SearchType, SearchHit[]> = { provisions: [], schemes: [], discussions: [], questions: [], decisions: [] };
  const exact = isClauseNumber(q) ? await exactClauseMatches(db, normalizeClauseNumber(q)) : [];

  if (q.length >= 2 && want("provisions")) {
    const rows = await db<(Omit<SearchHit, "type" | "href" | "badges"> & { slug: string; ownerSchemeSlug: string | null; ownerSchemeName: string | null; provisionType: string; availability: string | null })[]>`
      select p.id, coalesce(p.clause_number || ' ', '') || p.title as title, os.name as subtitle, p.slug, os.slug as owner_scheme_slug,
             os.name as owner_scheme_name, p.provision_type::text as provision_type, v.availability::text as availability,
             case when v.search_tsv @@ ${tsq} then ts_headline('english', v.content_text, ${tsq}, ${HEADLINE_OPTS}) end as excerpt,
             v.published_at as date,
             (ts_rank(p.search_tsv, ${tsq}) * 2 + coalesce(ts_rank(v.search_tsv, ${tsq}), 0) + similarity(p.title, ${q})) as rank
      from public.provisions p
      left join public.planning_schemes os on os.id = p.owner_scheme_id
      left join public.provision_versions v on v.provision_id = p.id and v.is_current
      where p.status = 'active'
        and (p.search_tsv @@ ${tsq} or p.title ilike ${like} or p.clause_number like ${q + "%"} or v.search_tsv @@ ${tsq})
        ${o.clause ? db`and (p.clause_number = ${o.clause} or p.clause_number like ${o.clause + ".%"} or p.clause_number like ${o.clause + "-%"})` : db``}
        ${o.council ? db`and (p.owner_scheme_id is null or os.council_id = (select id from public.councils where slug = ${o.council}))` : db``}
      ${order("date")} limit ${perType} offset ${offset}`;
    results.provisions = rows.map((r) => ({
      type: "provisions",
      id: r.id,
      title: r.title,
      subtitle: r.ownerSchemeName ?? "Statewide provision",
      href: r.ownerSchemeSlug ? `/schemes/${r.ownerSchemeSlug}/clause/${r.slug}` : `/clauses/${r.slug}`,
      excerpt: r.excerpt,
      date: r.date,
      rank: r.rank,
      badges: r.availability === "metadata_only" ? ["Text not imported"] : [],
    }));
  }

  if (q.length >= 2 && want("schemes") && !o.clause) {
    const rows = await db<{ id: string; title: string; slug: string; councilName: string | null; rank: number; contentStatus: string }[]>`
      select s.id, s.name as title, s.slug, c.name as council_name, s.content_status::text as content_status,
             greatest(similarity(s.name, ${q}), similarity(coalesce(c.name, ''), ${q})) as rank
      from public.planning_schemes s left join public.councils c on c.id = s.council_id
      where s.name ilike ${like} or c.name ilike ${like} or s.scheme_code ilike ${q} or similarity(s.name, ${q}) > 0.3
        ${o.council ? db`and c.slug = ${o.council}` : db``}
      order by rank desc limit ${perType} offset ${offset}`;
    results.schemes = rows.map((r) => ({
      type: "schemes", id: r.id, title: r.title, subtitle: r.councilName, href: `/schemes/${r.slug}`,
      excerpt: null, date: null, rank: r.rank, badges: r.contentStatus === "synthetic_fixture" ? ["Synthetic fixture"] : [],
    }));
  }

  const contributionSearch = async (kind: "discussion" | "question") => {
    const rows = await db<{ id: string; title: string; excerpt: string | null; date: Date; rank: number; clauseNumber: string | null; councils: string | null }[]>`
      select c.id, c.title, ts_headline('english', c.body, ${tsq}, ${HEADLINE_OPTS}) as excerpt, c.created_at as date,
             ts_rank(c.search_tsv, ${tsq}) + similarity(coalesce(c.title, ''), ${q}) as rank,
             p.clause_number,
             ${kind === "discussion"
               ? db`(select string_agg(co.name, ', ') from public.discussion_councils dc join public.councils co on co.id = dc.council_id where dc.discussion_id = c.id)`
               : db`(select co.name from public.councils co where co.id = q.council_id)`} as councils
      from public.contributions c
      ${kind === "discussion"
        ? db`join public.discussions d on d.id = c.id left join public.provisions p on p.id = d.provision_id`
        : db`join public.questions q on q.id = c.id left join public.provisions p on p.id = q.provision_id`}
      where c.kind = ${kind} and c.status = 'published' and c.deleted_at is null
        and (c.search_tsv @@ ${tsq} or c.title ilike ${like})
        ${dateFilter(db, "c.created_at", o.date)}
        ${o.clause ? db`and (p.clause_number = ${o.clause} or p.clause_number like ${o.clause + ".%"} or p.clause_number like ${o.clause + "-%"})` : db``}
        ${o.council
          ? kind === "discussion"
            ? db`and exists (select 1 from public.discussion_councils dc join public.councils co on co.id = dc.council_id where dc.discussion_id = c.id and co.slug = ${o.council})`
            : db`and q.council_id = (select id from public.councils where slug = ${o.council})`
          : db``}
      ${order("date")} limit ${perType} offset ${offset}`;
    return rows.map((r) => ({
      type: (kind === "discussion" ? "discussions" : "questions") as SearchType,
      id: r.id,
      title: r.title,
      subtitle: [r.clauseNumber ? `Clause ${r.clauseNumber}` : null, r.councils].filter(Boolean).join(" · ") || null,
      href: kind === "discussion" ? `/discussions/${r.id}` : `/questions/${r.id}`,
      excerpt: r.excerpt,
      date: r.date,
      rank: r.rank,
      badges: [],
    }));
  };
  if (q.length >= 2 && want("discussions")) results.discussions = await contributionSearch("discussion");
  if (q.length >= 2 && want("questions")) results.questions = await contributionSearch("question");

  if (q.length >= 2 && want("decisions")) {
    const nc = normalizeCitation(q);
    const rows = await db<{ id: string; caseName: string; neutralCitation: string; excerpt: string | null; date: Date | null; rank: number; isRedDot: boolean; verificationStatus: string }[]>`
      select d.id, d.case_name, d.neutral_citation, d.decision_date as date, d.is_red_dot, d.verification_status::text as verification_status,
             case when d.summary is not null then ts_headline('english', d.summary, ${tsq}, ${HEADLINE_OPTS}) end as excerpt,
             ts_rank(d.search_tsv, ${tsq}) + similarity(d.case_name, ${q}) + case when d.normalized_citation = ${nc} then 5 else 0 end as rank
      from public.decisions d
      where d.status = 'published'
        and (d.search_tsv @@ ${tsq} or d.case_name ilike ${like} or (length(${nc}) >= 4 and d.normalized_citation like ${"%" + nc + "%"}))
        ${dateFilter(db, "d.decision_date", o.date)}
        ${o.council ? db`and exists (select 1 from public.decision_councils dc join public.councils co on co.id = dc.council_id where dc.decision_id = d.id and co.slug = ${o.council})` : db``}
        ${o.clause ? db`and exists (select 1 from public.decision_provisions dp join public.provisions p on p.id = dp.provision_id where dp.decision_id = d.id and (p.clause_number = ${o.clause} or p.clause_number like ${o.clause + ".%"} or p.clause_number like ${o.clause + "-%"}))` : db``}
      ${order("date")} limit ${perType} offset ${offset}`;
    results.decisions = rows.map((r) => ({
      type: "decisions", id: r.id, title: r.caseName, subtitle: r.neutralCitation, href: `/decisions/${r.id}`,
      excerpt: r.excerpt, date: r.date, rank: r.rank,
      badges: [...(r.isRedDot ? ["Red Dot"] : []), ...(r.verificationStatus === "source_checked" ? ["Source checked"] : [])],
    }));
  }

  return { q, exact, results };
}
