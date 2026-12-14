import "server-only";
import type { Queryable, Tx } from "@/lib/db";

export type BookmarkTarget =
  | { type: "provision"; provisionId: string; schemeId?: string | null }
  | { type: "contribution"; contributionId: string }
  | { type: "decision"; decisionId: string };

export async function isBookmarked(db: Queryable, userId: string, t: BookmarkTarget): Promise<boolean> {
  const rows =
    t.type === "provision"
      ? await db`select 1 from public.bookmarks where user_id = ${userId} and target_type = 'provision' and provision_id = ${t.provisionId}
                 and scheme_id is not distinct from ${t.schemeId ?? null}`
      : t.type === "contribution"
        ? await db`select 1 from public.bookmarks where user_id = ${userId} and contribution_id = ${t.contributionId}`
        : await db`select 1 from public.bookmarks where user_id = ${userId} and decision_id = ${t.decisionId}`;
  return rows.length > 0;
}

/** Toggles a bookmark; returns the new state. */
export async function toggleBookmark(tx: Tx, t: BookmarkTarget): Promise<boolean> {
  const del =
    t.type === "provision"
      ? await tx`delete from public.bookmarks where target_type = 'provision' and provision_id = ${t.provisionId} and scheme_id is not distinct from ${t.schemeId ?? null} returning id`
      : t.type === "contribution"
        ? await tx`delete from public.bookmarks where contribution_id = ${t.contributionId} returning id`
        : await tx`delete from public.bookmarks where decision_id = ${t.decisionId} returning id`;
  if (del.length) return false;
  if (t.type === "provision") {
    await tx`insert into public.bookmarks (target_type, provision_id, scheme_id) values ('provision', ${t.provisionId}, ${t.schemeId ?? null})`;
  } else if (t.type === "contribution") {
    await tx`insert into public.bookmarks (target_type, contribution_id) values ('contribution', ${t.contributionId})`;
  } else {
    await tx`insert into public.bookmarks (target_type, decision_id) values ('decision', ${t.decisionId})`;
  }
  return true;
}

export interface BookmarkItem {
  id: string;
  targetType: "provision" | "contribution" | "decision";
  createdAt: Date;
  title: string | null;
  subtitle: string | null;
  href: string | null;
}

export async function listBookmarks(db: Queryable, userId: string): Promise<BookmarkItem[]> {
  return db<BookmarkItem[]>`
    select b.id, b.target_type::text as target_type, b.created_at,
      case b.target_type
        when 'provision' then coalesce(p.clause_number || ' ', '') || p.title
        when 'contribution' then c.title
        when 'decision' then d.case_name end as title,
      case b.target_type
        when 'provision' then coalesce(s.name, 'Statewide provision')
        when 'contribution' then initcap(c.kind::text)
        when 'decision' then d.neutral_citation end as subtitle,
      case b.target_type
        when 'provision' then case when s.slug is not null and sp.slug is not null then '/schemes/' || s.slug || '/clause/' || sp.slug
                                   when p.owner_scheme_id is null then '/clauses/' || p.slug end
        when 'contribution' then case when c.kind = 'question' then '/questions/' || c.id else '/discussions/' || c.id end
        when 'decision' then '/decisions/' || d.id end as href
    from public.bookmarks b
    left join public.provisions p on p.id = b.provision_id
    left join public.planning_schemes s on s.id = b.scheme_id
    left join public.scheme_provisions sp on sp.provision_id = b.provision_id and sp.scheme_id = b.scheme_id
    left join public.contributions c on c.id = b.contribution_id
    left join public.decisions d on d.id = b.decision_id
    where b.user_id = ${userId}
    order by b.created_at desc limit 200`;
}

export type FollowTarget =
  | { type: "council"; councilId: string }
  | { type: "provision"; provisionId: string }
  | { type: "contribution"; contributionId: string };

export async function isFollowing(db: Queryable, userId: string, t: FollowTarget): Promise<boolean> {
  const rows =
    t.type === "council"
      ? await db`select 1 from public.follows where user_id = ${userId} and council_id = ${t.councilId}`
      : t.type === "provision"
        ? await db`select 1 from public.follows where user_id = ${userId} and provision_id = ${t.provisionId}`
        : await db`select 1 from public.follows where user_id = ${userId} and contribution_id = ${t.contributionId}`;
  return rows.length > 0;
}

export async function toggleFollow(tx: Tx, t: FollowTarget): Promise<boolean> {
  const del =
    t.type === "council"
      ? await tx`delete from public.follows where council_id = ${t.councilId} returning id`
      : t.type === "provision"
        ? await tx`delete from public.follows where provision_id = ${t.provisionId} returning id`
        : await tx`delete from public.follows where contribution_id = ${t.contributionId} returning id`;
  if (del.length) return false;
  if (t.type === "council") await tx`insert into public.follows (target_type, council_id) values ('council', ${t.councilId})`;
  else if (t.type === "provision") await tx`insert into public.follows (target_type, provision_id) values ('provision', ${t.provisionId})`;
  else await tx`insert into public.follows (target_type, contribution_id) values ('contribution', ${t.contributionId})`;
  return true;
}

export async function listFollows(db: Queryable, userId: string) {
  return db<{ id: string; targetType: string; title: string | null; href: string | null; createdAt: Date }[]>`
    select f.id, f.target_type::text as target_type, f.created_at,
      case f.target_type when 'council' then co.name
        when 'provision' then coalesce(p.clause_number || ' ', '') || p.title
        when 'contribution' then c.title end as title,
      case f.target_type when 'council' then '/councils/' || co.slug
        when 'provision' then case when p.owner_scheme_id is null then '/clauses/' || p.slug
                                   else '/schemes/' || os.slug || '/clause/' || p.slug end
        when 'contribution' then case when c.kind = 'question' then '/questions/' || c.id else '/discussions/' || c.id end end as href
    from public.follows f
    left join public.councils co on co.id = f.council_id
    left join public.provisions p on p.id = f.provision_id
    left join public.planning_schemes os on os.id = p.owner_scheme_id
    left join public.contributions c on c.id = f.contribution_id
    where f.user_id = ${userId} order by f.created_at desc`;
}

export interface NotificationItem {
  id: string;
  kind: string;
  title: string;
  body: string | null;
  link: string | null;
  readAt: Date | null;
  createdAt: Date;
  actorUsername: string | null;
}

export async function listNotifications(db: Queryable, userId: string, opts: { unreadOnly?: boolean; limit?: number } = {}) {
  return db<NotificationItem[]>`
    select n.id, n.kind::text as kind, n.title, n.body, n.link, n.read_at, n.created_at, a.username::text as actor_username
    from public.notifications n left join public.profiles a on a.id = n.actor_id
    where n.user_id = ${userId} ${opts.unreadOnly ? db`and n.read_at is null` : db``}
    order by n.created_at desc limit ${opts.limit ?? 50}`;
}

export async function unreadNotificationCount(db: Queryable, userId: string): Promise<number> {
  const [r] = await db<{ n: number }[]>`select count(*)::int as n from public.notifications where user_id = ${userId} and read_at is null`;
  return r?.n ?? 0;
}

export async function markNotificationsRead(tx: Tx, ids: string[] | "all") {
  if (ids === "all") await tx`update public.notifications set read_at = now() where read_at is null`;
  else if (ids.length) await tx`update public.notifications set read_at = now() where id = any(${ids}::uuid[]) and read_at is null`;
}

export interface NotificationPrefs {
  replies: boolean;
  mentions: boolean;
  acceptedAnswers: boolean;
  followedProvisions: boolean;
  followedCouncils: boolean;
  provisionChanges: boolean;
  moderation: boolean;
  emailEnabled: boolean;
}

export async function getNotificationPrefs(db: Queryable): Promise<NotificationPrefs | null> {
  const rows = await db<NotificationPrefs[]>`
    select replies, mentions, accepted_answers, followed_provisions, followed_councils, provision_changes, moderation, email_enabled
    from public.notification_preferences`;
  return rows[0] ?? null;
}

export async function updateNotificationPrefs(tx: Tx, p: NotificationPrefs) {
  await tx`update public.notification_preferences set replies = ${p.replies}, mentions = ${p.mentions},
             accepted_answers = ${p.acceptedAnswers}, followed_provisions = ${p.followedProvisions},
             followed_councils = ${p.followedCouncils}, provision_changes = ${p.provisionChanges},
             moderation = ${p.moderation}, email_enabled = ${p.emailEnabled}, updated_at = now()`;
}

/** Recent clause changes affecting provisions the user follows or bookmarked. */
export async function relevantProvisionChanges(db: Queryable, userId: string) {
  return db<{ provisionId: string; clauseNumber: string | null; title: string; versionLabel: string; publishedAt: Date; amendmentCode: string | null; href: string | null }[]>`
    select p.id as provision_id, p.clause_number, p.title, v.version_label, v.published_at, v.amendment_code,
           case when p.owner_scheme_id is null then '/clauses/' || p.slug else '/schemes/' || os.slug || '/clause/' || p.slug end as href
    from public.provision_versions v
    join public.provisions p on p.id = v.provision_id
    left join public.planning_schemes os on os.id = p.owner_scheme_id
    where v.published_at > now() - interval '90 days'
      and exists (select 1 from public.provision_versions older where older.provision_id = v.provision_id and older.published_at < v.published_at)
      and (p.id in (select provision_id from public.follows where user_id = ${userId} and provision_id is not null)
           or p.id in (select provision_id from public.bookmarks where user_id = ${userId} and provision_id is not null))
    order by v.published_at desc limit 20`;
}
