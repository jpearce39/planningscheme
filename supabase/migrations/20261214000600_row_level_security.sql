-- =====================================================================
-- PlanThread 0600: privileges and Row Level Security
-- Every table has RLS enabled. The anon and authenticated roles receive
-- only the table/column privileges they need; RLS policies restrict rows.
-- Administrative and ingestion writes run server-side as the table owner
-- after explicit authorisation checks in application code.
-- =====================================================================

-- Start from nothing.
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke execute on all functions in schema public from public, anon, authenticated;
grant usage on schema public to anon, authenticated;

-- The revoke above also hits extension functions installed in public
-- (pg_trgm similarity, citext comparison operators). Restore those.
do $$
declare r record;
begin
  for r in
    select p.oid::regprocedure as fn
    from pg_proc p
    join pg_depend d on d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e'
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
  loop
    execute format('grant execute on function %s to public', r.fn);
  end loop;
end $$;

-- Functions used inside policies or called by signed-in users.
-- contribution_link only maps an id the caller already holds to a URL path.
grant execute on function public.contribution_link(uuid) to authenticated;
grant execute on function public.has_role(public.app_role) to anon, authenticated;
grant execute on function public.is_moderator() to anon, authenticated;
grant execute on function public.is_admin() to anon, authenticated;
grant execute on function public.email_confirmed(uuid) to anon, authenticated;
grant execute on function public.can_contribute() to anon, authenticated;
grant execute on function public.publishes_immediately(uuid) to authenticated;
grant execute on function public.soft_delete_contribution(uuid) to authenticated;
grant execute on function public.set_updated_at() to anon, authenticated;

-- Enable RLS everywhere.
do $$
declare t record;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t.tablename);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Public reference data (registry and official provisions)
-- ---------------------------------------------------------------------
grant select on public.planning_authorities, public.councils, public.planning_schemes,
  public.amendments, public.provisions, public.scheme_provisions,
  public.provision_relationships to anon, authenticated;
grant select on public.local_schedules to anon, authenticated;

create policy "registry is public" on public.planning_authorities for select using (true);
create policy "councils are public" on public.councils for select using (true);
create policy "schemes are public" on public.planning_schemes for select using (true);
create policy "amendments are public" on public.amendments for select using (true);
create policy "provisions are public" on public.provisions for select using (true);
create policy "scheme provisions are public" on public.scheme_provisions for select using (true);
create policy "relationships are public" on public.provision_relationships for select using (true);

-- Versions staged by an import job are invisible until published.
grant select on public.provision_versions to anon, authenticated;
create policy "published versions are public" on public.provision_versions
  for select using (published_at is not null);

-- ---------------------------------------------------------------------
-- Profiles: public columns only. Email lives in auth.users and is never
-- exposed. Users may edit their own descriptive fields only.
-- ---------------------------------------------------------------------
grant select (id, username, display_name, bio, profession, profession_detail, organisation,
              profession_verified, trust_level, account_status, reputation, created_at)
  on public.profiles to anon, authenticated;
grant update (display_name, bio, profession, profession_detail, organisation)
  on public.profiles to authenticated;
create policy "profiles are public" on public.profiles for select using (true);
create policy "users update own profile" on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

grant select, update (replies, mentions, accepted_answers, followed_provisions, followed_councils,
                      provision_changes, moderation, email_enabled, updated_at)
  on public.notification_preferences to authenticated;
create policy "own notification preferences" on public.notification_preferences
  for select to authenticated using (user_id = auth.uid());
create policy "update own notification preferences" on public.notification_preferences
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

grant select on public.user_roles to authenticated;
create policy "see own roles" on public.user_roles for select to authenticated
  using (user_id = auth.uid() or public.is_moderator());

grant select, insert (profession, evidence_note) on public.professional_verifications to authenticated;
create policy "own verification requests" on public.professional_verifications
  for select to authenticated using (user_id = auth.uid() or public.is_moderator());
create policy "request verification" on public.professional_verifications
  for insert to authenticated with check (user_id = auth.uid() and status = 'pending');
alter table public.professional_verifications alter column user_id set default auth.uid();

-- ---------------------------------------------------------------------
-- Contributions and subtypes
-- ---------------------------------------------------------------------
grant select (id, kind, author_id, title, body, status, status_reason, upvotes, downvotes, vote_score,
              child_count, created_at, updated_at, edited_at, published_at, deleted_at, search_tsv)
  on public.contributions to anon, authenticated;
grant insert (id, kind, title, body) on public.contributions to authenticated;
grant update (title, body) on public.contributions to authenticated;
alter table public.contributions alter column author_id set default auth.uid();

create policy "published contributions are public" on public.contributions for select
  using (status = 'published' or author_id = auth.uid() or public.is_moderator());
create policy "verified active users contribute" on public.contributions for insert to authenticated
  with check (author_id = auth.uid() and public.can_contribute());
create policy "authors edit own live contributions" on public.contributions for update to authenticated
  using (author_id = auth.uid() and deleted_at is null and status <> 'removed' and status <> 'rejected')
  with check (author_id = auth.uid());

grant select on public.contribution_revisions to authenticated;
create policy "revisions visible to author and moderators" on public.contribution_revisions for select to authenticated
  using (public.is_moderator() or exists (
    select 1 from public.contributions c where c.id = contribution_id and c.author_id = auth.uid()));

-- helper predicate: caller owns a contribution row (used in subtype inserts)
create or replace function public.owns_contribution(cid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.contributions c where c.id = cid and c.author_id = auth.uid())
$$;
revoke execute on function public.owns_contribution(uuid) from public;
grant execute on function public.owns_contribution(uuid) to authenticated;

grant select on public.discussions to anon, authenticated;
grant insert (id, category, scope, evidence_class, evidence_note, experience_date, provision_id,
              provision_version_id, scheme_id, annotation_id, decision_id) on public.discussions to authenticated;
grant update (category, evidence_class, evidence_note, experience_date) on public.discussions to authenticated;
create policy "discussions follow contribution visibility" on public.discussions for select
  using (exists (select 1 from public.contributions c where c.id = discussions.id));
create policy "authors create discussions" on public.discussions for insert to authenticated
  with check (public.owns_contribution(id));
create policy "authors update discussions" on public.discussions for update to authenticated
  using (public.owns_contribution(id)) with check (public.owns_contribution(id));

grant select on public.discussion_councils, public.discussion_provisions to anon, authenticated;
grant insert on public.discussion_councils, public.discussion_provisions to authenticated;
create policy "discussion councils visible" on public.discussion_councils for select
  using (exists (select 1 from public.discussions d where d.id = discussion_id));
create policy "authors link councils" on public.discussion_councils for insert to authenticated
  with check (public.owns_contribution(discussion_id));
create policy "discussion provisions visible" on public.discussion_provisions for select
  using (exists (select 1 from public.discussions d where d.id = discussion_id));
create policy "authors link provisions" on public.discussion_provisions for insert to authenticated
  with check (public.owns_contribution(discussion_id));

grant select on public.contribution_links to anon, authenticated;
grant insert (contribution_id, url, label) on public.contribution_links to authenticated;
grant delete on public.contribution_links to authenticated;
create policy "links visible" on public.contribution_links for select
  using (exists (select 1 from public.contributions c where c.id = contribution_id));
create policy "authors add links" on public.contribution_links for insert to authenticated
  with check (public.owns_contribution(contribution_id));
create policy "authors remove links" on public.contribution_links for delete to authenticated
  using (public.owns_contribution(contribution_id));

grant select on public.replies to anon, authenticated;
grant insert (id, discussion_id, parent_reply_id) on public.replies to authenticated;
create policy "replies visible" on public.replies for select
  using (exists (select 1 from public.contributions c where c.id = replies.id));
create policy "authors create replies" on public.replies for insert to authenticated
  with check (public.owns_contribution(id) and exists (
    select 1 from public.contributions p where p.id = discussion_id and p.status = 'published' and p.deleted_at is null));

grant select on public.questions to anon, authenticated;
grant insert (id, provision_id, provision_version_id, council_id, scheme_id) on public.questions to authenticated;
grant update (accepted_answer_id) on public.questions to authenticated;
create policy "questions visible" on public.questions for select
  using (exists (select 1 from public.contributions c where c.id = questions.id));
create policy "authors create questions" on public.questions for insert to authenticated
  with check (public.owns_contribution(id));
create policy "askers accept answers" on public.questions for update to authenticated
  using (public.owns_contribution(id)) with check (public.owns_contribution(id));

grant select on public.answers to anon, authenticated;
grant insert (id, question_id) on public.answers to authenticated;
create policy "answers visible" on public.answers for select
  using (exists (select 1 from public.contributions c where c.id = answers.id));
create policy "authors create answers" on public.answers for insert to authenticated
  with check (public.owns_contribution(id) and exists (
    select 1 from public.contributions q where q.id = question_id and q.status = 'published' and q.deleted_at is null));

grant select on public.annotations to anon, authenticated;
grant insert (id, provision_id, provision_version_id, block_id, exact, prefix, suffix, start_offset, end_offset)
  on public.annotations to authenticated;
create policy "annotations of visible discussions" on public.annotations for select
  using (created_by = auth.uid() or public.is_moderator()
         or exists (select 1 from public.discussions d
                    where d.annotation_id = annotations.id
                       or d.annotation_id = annotations.migrated_from_id));
create policy "verified users annotate" on public.annotations for insert to authenticated
  with check (public.can_contribute());

-- Votes: users see and manage only their own; counts live on contributions.
grant select, delete on public.votes to authenticated;
grant insert (contribution_id, value) on public.votes to authenticated;
grant update (value) on public.votes to authenticated;
alter table public.votes alter column voter_id set default auth.uid();
create policy "own votes" on public.votes for select to authenticated using (voter_id = auth.uid());
create policy "cast vote" on public.votes for insert to authenticated
  with check (voter_id = auth.uid() and public.can_contribute());
create policy "change own vote" on public.votes for update to authenticated
  using (voter_id = auth.uid()) with check (voter_id = auth.uid());
create policy "remove own vote" on public.votes for delete to authenticated using (voter_id = auth.uid());

grant select on public.reputation_events to authenticated;
create policy "own reputation history" on public.reputation_events for select to authenticated
  using (user_id = auth.uid() or public.is_moderator());

-- Attachments: published + clean evidence on a visible parent is readable;
-- uploaders see their own; files themselves are only served via signed URLs.
grant select (id, uploader_id, contribution_id, decision_id, original_filename, detected_mime_type,
              declared_mime_type, size_bytes, scan_status, status, created_at, uploaded_at, removed_at, replaced_by_id)
  on public.attachments to anon, authenticated;
create policy "visible attachments" on public.attachments for select using (
  uploader_id = auth.uid() or public.is_moderator() or (
    status = 'published' and removed_at is null and scan_status in ('clean', 'not_configured')
    and (
      (contribution_id is not null and exists (select 1 from public.contributions c where c.id = contribution_id and c.status = 'published'))
      or (decision_id is not null and exists (select 1 from public.decisions d where d.id = decision_id and d.status = 'published'))
    )
  )
);

-- ---------------------------------------------------------------------
-- Case law
-- ---------------------------------------------------------------------
grant select on public.decisions to anon, authenticated;
grant insert (case_name, neutral_citation, decision_date, tribunal, tribunal_other,
              official_source_url, alternative_source_url, is_red_dot, summary, key_principles)
  on public.decisions to authenticated;
create policy "published decisions are public" on public.decisions for select
  using (status = 'published' or submitted_by = auth.uid() or public.is_moderator());
create policy "verified users submit decisions" on public.decisions for insert to authenticated
  with check (public.can_contribute());

grant select on public.decision_provisions, public.decision_councils to anon, authenticated;
grant insert (decision_id, provision_id, note) on public.decision_provisions to authenticated;
grant insert (decision_id, council_id) on public.decision_councils to authenticated;
create policy "decision provisions visible" on public.decision_provisions for select
  using (exists (select 1 from public.decisions d where d.id = decision_id));
create policy "link decision to provision" on public.decision_provisions for insert to authenticated
  with check (public.can_contribute() and exists (select 1 from public.decisions d where d.id = decision_id));
create policy "decision councils visible" on public.decision_councils for select
  using (exists (select 1 from public.decisions d where d.id = decision_id));
create policy "link decision to council" on public.decision_councils for insert to authenticated
  with check (public.can_contribute() and exists (select 1 from public.decisions d where d.id = decision_id));

grant select on public.decision_summaries to anon, authenticated;
create policy "approved summaries are public" on public.decision_summaries for select
  using (status = 'approved' or public.is_moderator());

grant select, insert (decision_id, field, suggestion) on public.decision_corrections to authenticated;
create policy "own corrections" on public.decision_corrections for select to authenticated
  using (suggested_by = auth.uid() or public.is_moderator());
create policy "suggest corrections" on public.decision_corrections for insert to authenticated
  with check (suggested_by = auth.uid() and public.can_contribute());
alter table public.decision_corrections alter column suggested_by set default auth.uid();

-- decision_sources: moderators only (via server); no grants to API roles.

-- ---------------------------------------------------------------------
-- Bookmarks, follows, notifications
-- ---------------------------------------------------------------------
grant select, delete on public.bookmarks, public.follows to authenticated;
grant insert (target_type, provision_id, scheme_id, contribution_id, decision_id) on public.bookmarks to authenticated;
grant insert (target_type, council_id, provision_id, contribution_id) on public.follows to authenticated;
alter table public.bookmarks alter column user_id set default auth.uid();
alter table public.follows alter column user_id set default auth.uid();
create policy "own bookmarks" on public.bookmarks for select to authenticated using (user_id = auth.uid());
create policy "add bookmark" on public.bookmarks for insert to authenticated with check (user_id = auth.uid());
create policy "remove bookmark" on public.bookmarks for delete to authenticated using (user_id = auth.uid());
create policy "own follows" on public.follows for select to authenticated using (user_id = auth.uid());
create policy "add follow" on public.follows for insert to authenticated with check (user_id = auth.uid());
create policy "remove follow" on public.follows for delete to authenticated using (user_id = auth.uid());

grant select, delete on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;
create policy "own notifications" on public.notifications for select to authenticated using (user_id = auth.uid());
create policy "mark own notifications" on public.notifications for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "delete own notifications" on public.notifications for delete to authenticated using (user_id = auth.uid());

-- ---------------------------------------------------------------------
-- Reports (insert own; read own). Moderation tables are server-only.
-- ---------------------------------------------------------------------
grant select, insert (target_type, contribution_id, decision_id, attachment_id, profile_id, reason, details)
  on public.reports to authenticated;
alter table public.reports alter column reporter_id set default auth.uid();
create policy "own reports" on public.reports for select to authenticated
  using (reporter_id = auth.uid() or public.is_moderator());
create policy "file report" on public.reports for insert to authenticated
  with check (reporter_id = auth.uid());

-- No grants (server-only): moderation_actions, audit_logs, rate_limits,
-- email_outbox, trust_settings, import_sources, import_jobs, import_errors,
-- import_changes, decision_sources. RLS is enabled with no policies, so even
-- an accidental grant exposes nothing.
