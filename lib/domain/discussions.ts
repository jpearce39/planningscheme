import "server-only";
import type { Queryable, Tx } from "@/lib/db";
import type { DiscussionFilters, CreateDiscussionInput } from "@/lib/validation/community";
import { buildAnchor, validateAnchor } from "@/lib/annotations/anchor";
import { blockAt, extractText } from "@/lib/content/html";

export const PAGE_SIZE = 20;

export interface DiscussionListItem {
  id: string;
  title: string;
  excerpt: string;
  category: string;
  scope: "statewide" | "council" | "schedule" | "decision";
  evidenceClass: string;
  evidenceVerification: string;
  experienceDate: Date | null;
  status: string;
  authorUsername: string;
  authorDisplayName: string;
  authorTrust: string;
  createdAt: Date;
  editedAt: Date | null;
  lastActivityAt: Date;
  upvotes: number;
  downvotes: number;
  voteScore: number;
  childCount: number;
  provisionId: string | null;
  provisionClause: string | null;
  provisionTitle: string | null;
  provisionSlug: string | null;
  provisionOwnerScheme: string | null;
  provisionVersionId: string | null;
  onCurrentVersion: boolean;
  annotationExact: string | null;
  councils: { slug: string; name: string }[];
  myVote: number | null;
  totalCount: number;
}

const usefulness = (db: Queryable) => db`
  case when (c.upvotes + c.downvotes) = 0 then 0
  else ((c.upvotes + 1.9208) / (c.upvotes + c.downvotes)
        - 1.96 * sqrt((c.upvotes::numeric * c.downvotes) / (c.upvotes + c.downvotes) + 0.9604) / (c.upvotes + c.downvotes))
       / (1 + 3.8416 / (c.upvotes + c.downvotes)) end`;

function orderBy(db: Queryable, sort: DiscussionFilters["sort"]) {
  switch (sort) {
    case "upvoted": return db`order by c.vote_score desc, c.created_at desc`;
    case "newest": return db`order by c.created_at desc`;
    case "oldest": return db`order by c.created_at asc`;
    case "discussed": return db`order by c.child_count desc, d.last_activity_at desc`;
    default: return db`order by ${usefulness(db)} desc, c.child_count desc, c.created_at desc`;
  }
}

const listColumns = (db: Queryable, userId: string | null) => db`
  c.id, c.title, left(c.body, 280) as excerpt, d.category::text as category, d.scope::text as scope,
  d.evidence_class::text as evidence_class, d.evidence_verification::text as evidence_verification, d.experience_date,
  c.status::text as status, au.username::text as author_username, au.display_name as author_display_name,
  au.trust_level::text as author_trust, c.created_at, c.edited_at, d.last_activity_at, c.upvotes, c.downvotes,
  c.vote_score, c.child_count, d.provision_id, pr.clause_number as provision_clause, pr.title as provision_title,
  pr.slug as provision_slug, os.slug as provision_owner_scheme, d.provision_version_id,
  coalesce((select v.is_current from public.provision_versions v where v.id = d.provision_version_id), true) as on_current_version,
  an.exact as annotation_exact,
  coalesce((select json_agg(json_build_object('slug', co.slug, 'name', co.name) order by co.name)
            from public.discussion_councils dc join public.councils co on co.id = dc.council_id
            where dc.discussion_id = d.id), '[]'::json) as councils,
  ${userId ? db`(select v.value from public.votes v where v.contribution_id = c.id and v.voter_id = ${userId})` : db`null::smallint`} as my_vote,
  count(*) over ()::int as total_count`;

const listFrom = (db: Queryable) => db`
  from public.discussions d
  join public.contributions c on c.id = d.id
  join public.profiles au on au.id = c.author_id
  left join public.provisions pr on pr.id = d.provision_id
  left join public.planning_schemes os on os.id = pr.owner_scheme_id
  left join public.annotations an on an.id = d.annotation_id`;

/** Visible = published, or the viewer's own (shown with its moderation state). */
const visible = (db: Queryable, userId: string | null) =>
  userId ? db`(c.status = 'published' or c.author_id = ${userId}) and c.deleted_at is null`
         : db`c.status = 'published' and c.deleted_at is null`;

function commonFilters(db: Queryable, f: DiscussionFilters) {
  return db`
    ${f.category !== "all" ? db`and d.category = ${f.category}` : db``}
    ${f.evidence !== "all" ? db`and d.evidence_class = ${f.evidence}` : db``}
    ${f.date === "30d" ? db`and c.created_at > now() - interval '30 days'` : f.date === "12m" ? db`and c.created_at > now() - interval '12 months'` : db``}
    ${f.version === "current"
      ? db`and (d.provision_version_id is null or exists (select 1 from public.provision_versions v where v.id = d.provision_version_id and v.is_current))`
      : f.version === "historical"
        ? db`and exists (select 1 from public.provision_versions v where v.id = d.provision_version_id and not v.is_current)`
        : db``}`;
}

export interface ProvisionDiscussionContext {
  provisionId: string;
  /** The scheme being viewed (null on the scheme-independent clause page). */
  scheme: { id: string; councilId: string | null } | null;
  userId: string | null;
}

/**
 * Discussions for a provision as seen from a scheme.
 *
 *  statewide: discussions on the shared statewide provision. Identical in
 *             every scheme that applies the provision.
 *  council:   discussions associated (via discussion_councils) with the
 *             selected council(s). Never shown as another council's.
 *  schedule:  discussions attached to a schedule provision owned by the
 *             selected scheme(s) that applies to this provision (or to the
 *             schedule itself when viewing it).
 */
export async function listProvisionDiscussions(db: Queryable, ctx: ProvisionDiscussionContext, f: DiscussionFilters) {
  const { provisionId, scheme, userId } = ctx;
  const councilSel =
    f.council === "all"
      ? db`true`
      : f.council === "current"
        ? scheme?.councilId
          ? db`exists (select 1 from public.discussion_councils dc where dc.discussion_id = d.id and dc.council_id = ${scheme.councilId})`
          : scheme ? db`false` : db`true`
        : db`exists (select 1 from public.discussion_councils dc join public.councils co on co.id = dc.council_id
                     where dc.discussion_id = d.id and co.slug = ${f.council})`;

  const scheduleOwnerSel =
    f.council === "all" || (!scheme && f.council === "current")
      ? db`true`
      : f.council === "current"
        ? db`sch.owner_scheme_id = ${scheme!.id}`
        : db`sch.owner_scheme_id in (select s.id from public.planning_schemes s join public.councils co on co.id = s.council_id where co.slug = ${f.council})`;

  const aboutProvision = db`(d.provision_id = ${provisionId} or exists (
      select 1 from public.discussion_provisions dp where dp.discussion_id = d.id and dp.provision_id = ${provisionId}))`;

  const parts = [];
  if (f.scope === "all" || f.scope === "statewide") parts.push(db`(d.scope = 'statewide' and ${aboutProvision})`);
  if (f.scope === "all" || f.scope === "council") parts.push(db`(d.scope = 'council' and ${aboutProvision} and ${councilSel})`);
  if (f.scope === "all" || f.scope === "schedule") {
    parts.push(db`(d.scope = 'schedule' and exists (
      select 1 from public.provisions sch where sch.id = d.provision_id
        and (sch.id = ${provisionId} or sch.applies_to_id = ${provisionId} or exists (
          select 1 from public.provision_relationships r where r.from_provision_id = sch.id and r.to_provision_id = ${provisionId} and r.relationship = 'schedule_to'))
        and (sch.id = ${provisionId} or ${scheduleOwnerSel})))`);
  }
  const scopeSql = parts.reduce((acc, p, i) => (i === 0 ? db`${p}` : db`${acc} or ${p}`), db`false`);

  const rows = await db<DiscussionListItem[]>`
    select ${listColumns(db, userId)}
    ${listFrom(db)}
    where ${visible(db, userId)} and d.scope <> 'decision' and (${scopeSql})
    ${commonFilters(db, f)}
    ${orderBy(db, f.sort)}
    limit ${PAGE_SIZE} offset ${(f.page - 1) * PAGE_SIZE}`;
  return { items: rows, total: rows[0]?.totalCount ?? 0, page: f.page, pageSize: PAGE_SIZE };
}

export async function listRecentDiscussions(db: Queryable, opts: { limit?: number; councilId?: string; authorId?: string; userId?: string | null } = {}) {
  return db<DiscussionListItem[]>`
    select ${listColumns(db, opts.userId ?? null)}
    ${listFrom(db)}
    where c.status = 'published' and c.deleted_at is null
    ${opts.councilId ? db`and exists (select 1 from public.discussion_councils dc where dc.discussion_id = d.id and dc.council_id = ${opts.councilId})` : db``}
    ${opts.authorId ? db`and c.author_id = ${opts.authorId}` : db``}
    order by c.created_at desc limit ${opts.limit ?? 10}`;
}

export async function listDecisionDiscussions(db: Queryable, decisionId: string, userId: string | null) {
  return db<DiscussionListItem[]>`
    select ${listColumns(db, userId)} ${listFrom(db)}
    where ${visible(db, userId)} and d.decision_id = ${decisionId}
    order by c.created_at desc limit 50`;
}

export interface DiscussionDetail extends Omit<DiscussionListItem, "excerpt" | "totalCount"> {
  body: string;
  evidenceNote: string | null;
  authorId: string;
  authorProfession: string | null;
  authorProfessionVerified: boolean;
  authorReputation: number;
  statusReason: string | null;
  deletedAt: Date | null;
  schemeSlug: string | null;
  decisionId: string | null;
  decisionCitation: string | null;
  decisionCaseName: string | null;
  annotationBlockId: string | null;
  annotationStatus: string | null;
  versionLabel: string | null;
  versionAmendment: string | null;
  links: { id: string; url: string; label: string | null }[];
}

export async function getDiscussion(db: Queryable, id: string, userId: string | null): Promise<DiscussionDetail | null> {
  const rows = await db<(DiscussionDetail & { totalCount: number; excerpt: string })[]>`
    select ${listColumns(db, userId)}, c.body, d.evidence_note, c.author_id, au.profession::text as author_profession,
           au.profession_verified as author_profession_verified, au.reputation as author_reputation,
           c.status_reason, c.deleted_at, sc.slug as scheme_slug, d.decision_id,
           dec.neutral_citation as decision_citation, dec.case_name as decision_case_name,
           an.block_id as annotation_block_id, an.status::text as annotation_status,
           pv.version_label, coalesce(am.code, pv.amendment_code) as version_amendment,
           coalesce((select json_agg(json_build_object('id', l.id, 'url', l.url, 'label', l.label) order by l.created_at)
                     from public.contribution_links l where l.contribution_id = c.id), '[]'::json) as links
    ${listFrom(db)}
    left join public.planning_schemes sc on sc.id = d.scheme_id
    left join public.decisions dec on dec.id = d.decision_id
    left join public.provision_versions pv on pv.id = d.provision_version_id
    left join public.amendments am on am.id = pv.amendment_id
    where d.id = ${id}`;
  return rows[0] ?? null;
}

export interface ReplyItem {
  id: string;
  parentReplyId: string | null;
  depth: number;
  body: string;
  status: string;
  authorId: string;
  authorUsername: string;
  authorDisplayName: string;
  createdAt: Date;
  editedAt: Date | null;
  deletedAt: Date | null;
  upvotes: number;
  downvotes: number;
  voteScore: number;
  myVote: number | null;
}

export async function listReplies(db: Queryable, discussionId: string, userId: string | null) {
  return db<ReplyItem[]>`
    select r.id, r.parent_reply_id, r.depth, c.body, c.status::text as status, c.author_id,
           au.username::text as author_username, au.display_name as author_display_name,
           c.created_at, c.edited_at, c.deleted_at, c.upvotes, c.downvotes, c.vote_score,
           ${userId ? db`(select v.value from public.votes v where v.contribution_id = c.id and v.voter_id = ${userId})` : db`null::smallint`} as my_vote
    from public.replies r join public.contributions c on c.id = r.id join public.profiles au on au.id = c.author_id
    where r.discussion_id = ${discussionId} ${userId ? db`and (c.status = 'published' or c.author_id = ${userId})` : db`and c.status = 'published'`}
    order by c.created_at asc
    limit 500`;
}

// ---------------------------------------------------------------------
// Writes (run inside withUserDb so RLS and triggers see the real user)
// ---------------------------------------------------------------------

export class DomainError extends Error {}

async function insertLinks(tx: Tx, contributionId: string, links: { url: string; label?: string }[]) {
  for (const l of links) {
    await tx`insert into public.contribution_links (contribution_id, url, label) values (${contributionId}, ${l.url}, ${l.label ?? null})`;
  }
}

/**
 * Creates a discussion. The anchor (if any) is validated against the
 * authoritative text of the provision version and stored with both quote
 * and position selectors.
 */
export async function createDiscussion(tx: Tx, input: CreateDiscussionInput): Promise<{ id: string; status: string }> {
  const [prov] = await tx<{ id: string; ownerSchemeId: string | null; provisionType: string }[]>`
    select id, owner_scheme_id, provision_type::text as provision_type from public.provisions where id = ${input.provisionId}`;
  if (!prov) throw new DomainError("That provision does not exist.");
  const isSchedule = prov.provisionType === "zone_schedule" || prov.provisionType === "overlay_schedule";
  if (input.scope === "schedule" && !isSchedule) throw new DomainError("Schedule discussions must be attached to a schedule.");
  if (input.scope === "statewide" && prov.ownerSchemeId) {
    throw new DomainError("This provision is scheme-specific; choose a council or schedule scope.");
  }

  let versionId = input.provisionVersionId ?? null;
  if (!versionId) {
    const [cur] = await tx<{ id: string }[]>`select id from public.provision_versions where provision_id = ${prov.id} and is_current`;
    versionId = cur?.id ?? null;
  }

  let annotationId: string | null = null;
  if (input.anchor) {
    if (!versionId) throw new DomainError("This provision has no text to annotate.");
    const [v] = await tx<{ contentHtml: string | null }[]>`select content_html from public.provision_versions where id = ${versionId} and provision_id = ${prov.id}`;
    if (!v?.contentHtml) throw new DomainError("This provision version has no text to annotate.");
    const { text, blocks } = extractText(v.contentHtml);
    if (!validateAnchor(text, input.anchor)) throw new DomainError("The selected passage does not match the provision text. Reload and try again.");
    const block = blockAt(blocks, input.anchor.start);
    const a = buildAnchor(text, input.anchor.start, input.anchor.end, block?.id ?? input.anchor.blockId);
    const [row] = await tx<{ id: string }[]>`
      insert into public.annotations (provision_id, provision_version_id, block_id, exact, prefix, suffix, start_offset, end_offset)
      values (${prov.id}, ${versionId}, ${a.blockId}, ${a.exact}, ${a.prefix}, ${a.suffix}, ${a.start}, ${a.end})
      returning id`;
    annotationId = row!.id;
  }

  const [c] = await tx<{ id: string; status: string }[]>`
    insert into public.contributions (kind, title, body) values ('discussion', ${input.title}, ${input.body})
    returning id, status::text as status`;
  await tx`
    insert into public.discussions (id, category, scope, evidence_class, evidence_note, experience_date, provision_id,
                                    provision_version_id, scheme_id, annotation_id)
    values (${c!.id}, ${input.category}, ${input.scope}, ${input.evidenceClass}, ${input.evidenceNote || null},
            ${input.experienceDate ?? null}, ${prov.id}, ${versionId}, ${input.schemeId ?? null}, ${annotationId})`;
  for (const councilId of new Set(input.councilIds)) {
    await tx`insert into public.discussion_councils (discussion_id, council_id) values (${c!.id}, ${councilId})`;
  }
  await insertLinks(tx, c!.id, input.links);
  return c!;
}

export async function createDecisionDiscussion(tx: Tx, input: { title: string; body: string; decisionId: string }) {
  const [c] = await tx<{ id: string; status: string }[]>`
    insert into public.contributions (kind, title, body) values ('discussion', ${input.title}, ${input.body})
    returning id, status::text as status`;
  await tx`insert into public.discussions (id, category, scope, decision_id) values (${c!.id}, 'vcat_case_law', 'decision', ${input.decisionId})`;
  return c!;
}

export async function createReply(tx: Tx, input: { discussionId: string; parentReplyId?: string; body: string }) {
  const [c] = await tx<{ id: string; status: string }[]>`
    insert into public.contributions (kind, body) values ('reply', ${input.body}) returning id, status::text as status`;
  await tx`insert into public.replies (id, discussion_id, parent_reply_id) values (${c!.id}, ${input.discussionId}, ${input.parentReplyId ?? null})`;
  return c!;
}

export async function editContribution(tx: Tx, input: { id: string; title?: string; body: string }) {
  const rows = await tx<{ id: string; status: string }[]>`
    update public.contributions set body = ${input.body}
      ${input.title !== undefined ? tx`, title = ${input.title}` : tx``}
    where id = ${input.id} returning id, status::text as status`;
  if (!rows[0]) throw new DomainError("You can only edit your own live contributions.");
  return rows[0];
}

export async function softDeleteContribution(tx: Tx, id: string) {
  await tx`select public.soft_delete_contribution(${id})`;
}

/** value 1 / -1 casts or changes a vote; 0 removes it. */
export async function castVote(tx: Tx, contributionId: string, value: 1 | -1 | 0) {
  if (value === 0) {
    await tx`delete from public.votes where contribution_id = ${contributionId}`;
  } else {
    await tx`
      insert into public.votes (contribution_id, value) values (${contributionId}, ${value})
      on conflict (contribution_id, voter_id) do update set value = excluded.value`;
  }
  const [c] = await tx<{ upvotes: number; downvotes: number; voteScore: number }[]>`
    select upvotes, downvotes, vote_score from public.contributions where id = ${contributionId}`;
  return c ?? { upvotes: 0, downvotes: 0, voteScore: 0 };
}

export async function getRevisions(db: Queryable, contributionId: string) {
  return db<{ id: string; title: string | null; body: string; createdAt: Date; editorUsername: string | null }[]>`
    select r.id, r.title, r.body, r.created_at, p.username::text as editor_username
    from public.contribution_revisions r left join public.profiles p on p.id = r.editor_id
    where r.contribution_id = ${contributionId} order by r.created_at desc`;
}
