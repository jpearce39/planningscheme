import "server-only";
import type { Queryable, Tx } from "@/lib/db";

export interface PublicProfile {
  id: string;
  username: string;
  displayName: string;
  bio: string | null;
  profession: string | null;
  professionDetail: string | null;
  organisation: string | null;
  professionVerified: boolean;
  trustLevel: string;
  accountStatus: string;
  reputation: number;
  createdAt: Date;
  contributionCount: number;
  helpfulVotes: number;
  acceptedAnswers: number;
}

export async function getPublicProfile(db: Queryable, username: string): Promise<PublicProfile | null> {
  const rows = await db<PublicProfile[]>`
    select p.id, p.username::text as username, p.display_name, p.bio, p.profession::text as profession, p.profession_detail,
           p.organisation, p.profession_verified, p.trust_level::text as trust_level, p.account_status::text as account_status,
           p.reputation, p.created_at,
           (select count(*)::int from public.contributions c where c.author_id = p.id and c.status = 'published' and c.deleted_at is null) as contribution_count,
           (select coalesce(sum(c.upvotes), 0)::int from public.contributions c where c.author_id = p.id and c.status = 'published') as helpful_votes,
           (select count(*)::int from public.questions q join public.contributions a on a.id = q.accepted_answer_id where a.author_id = p.id) as accepted_answers
    from public.profiles p where p.username = ${username.toLowerCase()}`;
  return rows[0] ?? null;
}

export async function profileContributions(db: Queryable, authorId: string, limit = 30) {
  return db<{ id: string; kind: string; title: string | null; excerpt: string; createdAt: Date; voteScore: number; href: string | null }[]>`
    select c.id, c.kind::text as kind, coalesce(c.title, (select pc.title from public.replies r join public.contributions pc on pc.id = r.discussion_id where r.id = c.id),
             (select pc.title from public.answers a join public.contributions pc on pc.id = a.question_id where a.id = c.id)) as title,
           left(c.body, 200) as excerpt, c.created_at, c.vote_score,
           case c.kind when 'discussion' then '/discussions/' || c.id when 'question' then '/questions/' || c.id
             when 'reply' then (select '/discussions/' || r.discussion_id || '#reply-' || c.id from public.replies r where r.id = c.id)
             when 'answer' then (select '/questions/' || a.question_id || '#answer-' || c.id from public.answers a where a.id = c.id) end as href
    from public.contributions c
    where c.author_id = ${authorId} and c.status = 'published' and c.deleted_at is null
    order by c.created_at desc limit ${limit}`;
}

export async function getOwnProfile(db: Queryable, userId: string) {
  const rows = await db<{ displayName: string; bio: string | null; profession: string | null; professionDetail: string | null; organisation: string | null; professionVerified: boolean }[]>`
    select display_name, bio, profession::text as profession, profession_detail, organisation, profession_verified
    from public.profiles where id = ${userId}`;
  return rows[0] ?? null;
}

export async function updateOwnProfile(tx: Tx, userId: string, p: { displayName: string; bio: string | null; profession: string | null; professionDetail: string | null; organisation: string | null }) {
  // A self-declared profession change clears any previous verification.
  const [current] = await tx<{ profession: string | null }[]>`select profession::text as profession from public.profiles where id = ${userId}`;
  await tx`update public.profiles set display_name = ${p.displayName}, bio = ${p.bio}, profession = ${p.profession},
           profession_detail = ${p.professionDetail}, organisation = ${p.organisation} where id = ${userId}`;
  return current?.profession !== p.profession;
}

export async function myContributionsWithStatus(db: Queryable, userId: string) {
  return db<{ id: string; kind: string; title: string | null; status: string; statusReason: string | null; createdAt: Date; href: string | null }[]>`
    select c.id, c.kind::text as kind, c.title, c.status::text as status, c.status_reason, c.created_at, public.contribution_link(c.id) as href
    from public.contributions c where c.author_id = ${userId} and c.deleted_at is null and c.status <> 'published'
    order by c.created_at desc limit 50`;
}
