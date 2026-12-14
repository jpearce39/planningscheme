import "server-only";
import type { Queryable, Tx } from "@/lib/db";

export interface QuestionListItem {
  id: string;
  title: string;
  excerpt: string;
  status: string;
  authorUsername: string;
  createdAt: Date;
  voteScore: number;
  childCount: number;
  acceptedAnswerId: string | null;
  councilName: string | null;
  councilSlug: string | null;
  provisionClause: string | null;
  provisionTitle: string | null;
  provisionId: string;
  myVote: number | null;
  totalCount: number;
}

export async function listQuestions(
  db: Queryable,
  opts: { provisionId?: string; councilId?: string | null; councilMode?: "current" | "all"; userId: string | null; page?: number; limit?: number },
) {
  const limit = opts.limit ?? 20;
  const page = opts.page ?? 1;
  return db<QuestionListItem[]>`
    select c.id, c.title, left(c.body, 240) as excerpt, c.status::text as status, au.username::text as author_username,
           c.created_at, c.vote_score, c.child_count, q.accepted_answer_id, co.name as council_name, co.slug as council_slug,
           p.clause_number as provision_clause, p.title as provision_title, q.provision_id,
           ${opts.userId ? db`(select v.value from public.votes v where v.contribution_id = c.id and v.voter_id = ${opts.userId})` : db`null::smallint`} as my_vote,
           count(*) over ()::int as total_count
    from public.questions q
    join public.contributions c on c.id = q.id
    join public.profiles au on au.id = c.author_id
    join public.provisions p on p.id = q.provision_id
    left join public.councils co on co.id = q.council_id
    where c.deleted_at is null
      and ${opts.userId ? db`(c.status = 'published' or c.author_id = ${opts.userId})` : db`c.status = 'published'`}
      ${opts.provisionId ? db`and q.provision_id = ${opts.provisionId}` : db``}
      ${opts.councilMode === "current" && opts.councilId ? db`and (q.council_id is null or q.council_id = ${opts.councilId})` : db``}
    order by q.last_activity_at desc
    limit ${limit} offset ${(page - 1) * limit}`;
}

export interface QuestionDetail extends Omit<QuestionListItem, "excerpt" | "totalCount"> {
  body: string;
  authorId: string;
  authorDisplayName: string;
  editedAt: Date | null;
  deletedAt: Date | null;
  upvotes: number;
  downvotes: number;
  provisionSlug: string;
  provisionOwnerScheme: string | null;
  schemeSlug: string | null;
  provisionVersionId: string | null;
  onCurrentVersion: boolean;
  statusReason: string | null;
}

export async function getQuestion(db: Queryable, id: string, userId: string | null): Promise<QuestionDetail | null> {
  const rows = await db<QuestionDetail[]>`
    select c.id, c.title, c.body, c.status::text as status, c.status_reason, au.username::text as author_username,
           au.display_name as author_display_name, c.author_id, c.created_at, c.edited_at, c.deleted_at,
           c.vote_score, c.upvotes, c.downvotes, c.child_count, q.accepted_answer_id, co.name as council_name,
           co.slug as council_slug, p.clause_number as provision_clause, p.title as provision_title, q.provision_id,
           p.slug as provision_slug, os.slug as provision_owner_scheme, sc.slug as scheme_slug, q.provision_version_id,
           coalesce((select v.is_current from public.provision_versions v where v.id = q.provision_version_id), true) as on_current_version,
           ${userId ? db`(select v.value from public.votes v where v.contribution_id = c.id and v.voter_id = ${userId})` : db`null::smallint`} as my_vote
    from public.questions q
    join public.contributions c on c.id = q.id
    join public.profiles au on au.id = c.author_id
    join public.provisions p on p.id = q.provision_id
    left join public.planning_schemes os on os.id = p.owner_scheme_id
    left join public.planning_schemes sc on sc.id = q.scheme_id
    left join public.councils co on co.id = q.council_id
    where q.id = ${id}`;
  return rows[0] ?? null;
}

export interface AnswerItem {
  id: string;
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

export async function listAnswers(db: Queryable, questionId: string, userId: string | null) {
  return db<AnswerItem[]>`
    select a.id, c.body, c.status::text as status, c.author_id, au.username::text as author_username,
           au.display_name as author_display_name, c.created_at, c.edited_at, c.deleted_at, c.upvotes, c.downvotes, c.vote_score,
           ${userId ? db`(select v.value from public.votes v where v.contribution_id = c.id and v.voter_id = ${userId})` : db`null::smallint`} as my_vote
    from public.answers a join public.contributions c on c.id = a.id join public.profiles au on au.id = c.author_id
    where a.question_id = ${questionId} and ${userId ? db`(c.status = 'published' or c.author_id = ${userId})` : db`c.status = 'published'`}
    order by c.vote_score desc, c.created_at asc limit 200`;
}

export async function createQuestion(
  tx: Tx,
  input: { title: string; body: string; provisionId: string; provisionVersionId?: string; councilId?: string; schemeId?: string },
) {
  let versionId = input.provisionVersionId ?? null;
  if (!versionId) {
    const [cur] = await tx<{ id: string }[]>`select id from public.provision_versions where provision_id = ${input.provisionId} and is_current`;
    versionId = cur?.id ?? null;
  }
  const [c] = await tx<{ id: string; status: string }[]>`
    insert into public.contributions (kind, title, body) values ('question', ${input.title}, ${input.body})
    returning id, status::text as status`;
  await tx`insert into public.questions (id, provision_id, provision_version_id, council_id, scheme_id)
           values (${c!.id}, ${input.provisionId}, ${versionId}, ${input.councilId ?? null}, ${input.schemeId ?? null})`;
  return c!;
}

export async function createAnswer(tx: Tx, input: { questionId: string; body: string }) {
  const [c] = await tx<{ id: string; status: string }[]>`
    insert into public.contributions (kind, body) values ('answer', ${input.body}) returning id, status::text as status`;
  await tx`insert into public.answers (id, question_id) values (${c!.id}, ${input.questionId})`;
  return c!;
}

/** Only the asker can accept (enforced by RLS column grant + policy + trigger). */
export async function acceptAnswer(tx: Tx, questionId: string, answerId: string | null) {
  const rows = await tx`update public.questions set accepted_answer_id = ${answerId} where id = ${questionId} returning id`;
  return rows.length > 0;
}
