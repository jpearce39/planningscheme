-- =====================================================================
-- PlanThread 0500: database-enforced business rules
--   * contribution moderation state is decided by the database, never by
--     the client
--   * edit history, soft deletion with retention
--   * vote integrity (no self votes, one vote per user, published only)
--   * reputation with anti-manipulation safeguards
--   * trust promotion
--   * notifications on publication
-- =====================================================================

-- ---------------------------------------------------------------------
-- Notifications helper
-- ---------------------------------------------------------------------
create or replace function public.notify_user(
  p_user uuid, p_kind public.notification_kind, p_title text, p_body text, p_link text,
  p_actor uuid, p_contribution uuid, p_provision uuid
) returns void
language plpgsql security definer set search_path = public, auth as $$
declare
  prefs public.notification_preferences;
  allowed boolean;
  email text;
begin
  if p_user is null or p_user = p_actor then
    return;
  end if;
  -- one notification per user per contribution event
  if p_contribution is not null and exists (
    select 1 from public.notifications n
    where n.user_id = p_user and n.contribution_id = p_contribution and n.kind <> 'moderation'
  ) and p_kind <> 'moderation' then
    return;
  end if;
  select * into prefs from public.notification_preferences where user_id = p_user;
  allowed := case p_kind
    when 'reply' then coalesce(prefs.replies, true)
    when 'mention' then coalesce(prefs.mentions, true)
    when 'accepted_answer' then coalesce(prefs.accepted_answers, true)
    when 'followed_provision' then coalesce(prefs.followed_provisions, true)
    when 'followed_council' then coalesce(prefs.followed_councils, true)
    when 'provision_changed' then coalesce(prefs.provision_changes, true)
    when 'moderation' then coalesce(prefs.moderation, true)
    else true end;
  if not allowed then
    return;
  end if;
  insert into public.notifications (user_id, kind, title, body, link, actor_id, contribution_id, provision_id)
  values (p_user, p_kind, left(p_title, 300), left(p_body, 500), p_link, p_actor, p_contribution, p_provision);
  if coalesce(prefs.email_enabled, false) then
    select u.email into email from auth.users u where u.id = p_user;
    if email is not null then
      insert into public.email_outbox (to_email, user_id, subject, body_text)
      values (email, p_user, 'PlanThread: ' || left(p_title, 200),
              coalesce(p_body, '') || E'\n\n' || coalesce(p_link, ''));
    end if;
  end if;
end $$;

-- Public URL for any contribution.
create or replace function public.contribution_link(cid uuid) returns text
language plpgsql stable security definer set search_path = public as $$
declare
  k public.contribution_kind;
  parent uuid;
begin
  select kind into k from public.contributions where id = cid;
  if k = 'discussion' then return '/discussions/' || cid; end if;
  if k = 'question' then return '/questions/' || cid; end if;
  if k = 'reply' then
    select discussion_id into parent from public.replies where id = cid;
    return '/discussions/' || parent || '#reply-' || cid;
  end if;
  if k = 'answer' then
    select question_id into parent from public.answers where id = cid;
    return '/questions/' || parent || '#answer-' || cid;
  end if;
  return null;
end $$;

-- ---------------------------------------------------------------------
-- Trust promotion
-- ---------------------------------------------------------------------
create or replace function public.evaluate_trust(uid uuid) returns public.trust_level
language plpgsql security definer set search_path = public as $$
declare
  s public.trust_settings;
  p public.profiles;
  approved integer;
  violations integer;
begin
  select * into s from public.trust_settings where id;
  select * into p from public.profiles where id = uid for update;
  if not found then return null; end if;
  if p.trust_locked or p.trust_level = 'trusted' or p.account_status <> 'active' then
    return p.trust_level;
  end if;
  if s.require_verified_email and not public.email_confirmed(uid) then return p.trust_level; end if;
  if p.created_at > now() - make_interval(days => s.min_account_age_days) then return p.trust_level; end if;
  select count(*) into approved from public.contributions c
    where c.author_id = uid and c.status = 'published' and c.deleted_at is null;
  if approved < s.min_approved_contributions then return p.trust_level; end if;
  select count(*) into violations from public.moderation_actions m
    where m.target_user_id = uid
      and m.action in ('reject', 'remove', 'suspend_user', 'ban_user')
      and m.created_at > now() - make_interval(days => s.violation_lookback_days);
  if violations > 0 then return p.trust_level; end if;
  update public.profiles set trust_level = 'trusted' where id = uid;
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
  values (null, 'trust.auto_promoted', 'profile', uid::text,
          jsonb_build_object('approved_contributions', approved));
  return 'trusted';
end $$;

-- ---------------------------------------------------------------------
-- Contributions: moderation state, edits, soft deletion
-- ---------------------------------------------------------------------
create or replace function public.contributions_before_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- Requests made on behalf of a user always use the authenticated identity.
  if auth.uid() is not null then
    new.author_id := auth.uid();
    if public.publishes_immediately(new.author_id) then
      new.status := 'published';
    else
      new.status := 'pending';
    end if;
  end if;
  new.upvotes := 0;
  new.downvotes := 0;
  new.vote_score := 0;
  new.child_count := 0;
  new.edited_at := null;
  new.deleted_at := null;
  new.published_at := case when new.status = 'published' then now() else null end;
  new.created_at := now();
  new.updated_at := now();
  return new;
end $$;
create trigger contributions_before_insert before insert on public.contributions
  for each row execute function public.contributions_before_insert();

create or replace function public.contributions_before_update() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.author_id <> old.author_id or new.kind <> old.kind then
    raise exception 'author and kind of a contribution cannot change';
  end if;
  if (new.title is distinct from old.title or new.body is distinct from old.body)
     and old.deleted_at is null and new.deleted_at is null then
    insert into public.contribution_revisions (contribution_id, editor_id, title, body)
    values (old.id, coalesce(auth.uid(), old.author_id), old.title, old.body);
    new.edited_at := now();
    -- Edits by authors who are not yet trusted go back through moderation;
    -- resubmissions after "changes requested" do too.
    if auth.uid() = old.author_id then
      if old.status = 'changes_requested'
         or (old.status = 'published' and not public.publishes_immediately(old.author_id)) then
        new.status := 'pending';
      end if;
    end if;
  end if;
  if new.status = 'published' and old.status <> 'published' then
    new.published_at := coalesce(old.published_at, now());
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger contributions_before_update before update on public.contributions
  for each row execute function public.contributions_before_update();

-- Soft deletion with retention: the original text is kept in the revision
-- history (visible to the author and moderators only); public readers see a
-- placeholder so thread structure is preserved.
create or replace function public.soft_delete_contribution(cid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  c public.contributions;
begin
  select * into c from public.contributions where id = cid for update;
  if not found then raise exception 'contribution not found'; end if;
  if c.deleted_at is not null then return; end if;
  if auth.uid() is null or (auth.uid() <> c.author_id and not public.is_moderator()) then
    raise exception 'not permitted';
  end if;
  insert into public.contribution_revisions (contribution_id, editor_id, title, body)
  values (c.id, auth.uid(), c.title, c.body);
  update public.contributions
     set body = '[deleted]',
         title = case when c.title is null then null else '[deleted]' end,
         deleted_at = now()
   where id = cid;
  insert into public.audit_logs (actor_id, action, entity_type, entity_id)
  values (auth.uid(), 'contribution.soft_deleted', 'contribution', cid::text);
end $$;

-- Recompute derived counters for a parent thread.
create or replace function public.refresh_thread_counts(cid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  k public.contribution_kind;
  parent uuid;
begin
  select kind into k from public.contributions where id = cid;
  if k = 'reply' then
    select discussion_id into parent from public.replies where id = cid;
    update public.contributions set child_count = (
      select count(*) from public.replies r join public.contributions c on c.id = r.id
      where r.discussion_id = parent and c.status = 'published' and c.deleted_at is null
    ) where id = parent;
    update public.discussions set last_activity_at = now() where id = parent;
  elsif k = 'answer' then
    select question_id into parent from public.answers where id = cid;
    update public.contributions set child_count = (
      select count(*) from public.answers a join public.contributions c on c.id = a.id
      where a.question_id = parent and c.status = 'published' and c.deleted_at is null
    ) where id = parent;
    update public.questions set last_activity_at = now() where id = parent;
  end if;
end $$;

-- Fires at commit (deferred) so subtype rows, council links and so on exist.
create or replace function public.contributions_on_publish() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  c public.contributions;
  was_published boolean := tg_op = 'UPDATE' and old.status = 'published' and old.deleted_at is null;
  is_published boolean;
  d public.discussions;
  parent_author uuid;
  parent_id uuid;
  link text;
  author_name text;
  m text;
  rec record;
begin
  select * into c from public.contributions where id = new.id;
  if not found then return null; end if;
  is_published := c.status = 'published' and c.deleted_at is null;

  if is_published is distinct from was_published then
    perform public.refresh_thread_counts(c.id);
  end if;
  if not is_published or was_published then
    return null;
  end if;
  -- Guard against duplicate processing within the same transaction.
  if tg_op = 'UPDATE' and exists (
    select 1 from public.notifications where contribution_id = c.id and kind <> 'moderation'
  ) then
    perform public.evaluate_trust(c.author_id);
    return null;
  end if;

  link := public.contribution_link(c.id);
  select username into author_name from public.profiles where id = c.author_id;

  if c.kind = 'reply' then
    select r.discussion_id into parent_id from public.replies r where r.id = c.id;
    select author_id into parent_author from public.contributions where id = parent_id;
    perform public.notify_user(parent_author, 'reply', '@' || author_name || ' replied to your discussion', left(c.body, 200), link, c.author_id, c.id, null);
    select pc.author_id into parent_author from public.replies r
      join public.contributions pc on pc.id = r.parent_reply_id where r.id = c.id;
    perform public.notify_user(parent_author, 'reply', '@' || author_name || ' replied to your comment', left(c.body, 200), link, c.author_id, c.id, null);
    for rec in select f.user_id from public.follows f where f.contribution_id = parent_id loop
      perform public.notify_user(rec.user_id, 'reply', 'New reply in a thread you follow', left(c.body, 200), link, c.author_id, c.id, null);
    end loop;
  elsif c.kind = 'answer' then
    select a.question_id into parent_id from public.answers a where a.id = c.id;
    select author_id into parent_author from public.contributions where id = parent_id;
    perform public.notify_user(parent_author, 'reply', '@' || author_name || ' answered your question', left(c.body, 200), link, c.author_id, c.id, null);
    for rec in select f.user_id from public.follows f where f.contribution_id = parent_id loop
      perform public.notify_user(rec.user_id, 'reply', 'New answer to a question you follow', left(c.body, 200), link, c.author_id, c.id, null);
    end loop;
  end if;

  -- @mentions
  for m in select distinct lower((regexp_matches(c.body, '(?:^|[^a-zA-Z0-9_])@([a-zA-Z0-9_]{3,30})', 'g'))[1]) loop
    perform public.notify_user((select id from public.profiles where username = m), 'mention',
      '@' || author_name || ' mentioned you', left(c.body, 200), link, c.author_id, c.id, null);
  end loop;

  if c.kind = 'discussion' then
    select * into d from public.discussions where id = c.id;
    if d.provision_id is not null then
      for rec in select f.user_id from public.follows f where f.provision_id = d.provision_id loop
        perform public.notify_user(rec.user_id, 'followed_provision', 'New discussion: ' || c.title, left(c.body, 200), link, c.author_id, c.id, d.provision_id);
      end loop;
    end if;
    for rec in select f.user_id from public.follows f
               join public.discussion_councils dc on dc.council_id = f.council_id
               where dc.discussion_id = c.id loop
      perform public.notify_user(rec.user_id, 'followed_council', 'New council discussion: ' || c.title, left(c.body, 200), link, c.author_id, c.id, d.provision_id);
    end loop;
  elsif c.kind = 'question' then
    for rec in select f.user_id from public.follows f
               join public.questions q on q.provision_id = f.provision_id where q.id = c.id loop
      perform public.notify_user(rec.user_id, 'followed_provision', 'New question: ' || c.title, left(c.body, 200), link, c.author_id, c.id, null);
    end loop;
    for rec in select f.user_id from public.follows f
               join public.questions q on q.council_id = f.council_id where q.id = c.id loop
      perform public.notify_user(rec.user_id, 'followed_council', 'New question: ' || c.title, left(c.body, 200), link, c.author_id, c.id, null);
    end loop;
  end if;

  perform public.evaluate_trust(c.author_id);
  return null;
end $$;
create constraint trigger contributions_on_publish
  after insert or update of status, deleted_at on public.contributions
  deferrable initially deferred
  for each row execute function public.contributions_on_publish();

-- Replies inherit structural checks.
create or replace function public.replies_before_insert() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  parent_depth smallint;
  parent_discussion uuid;
begin
  if (select kind from public.contributions where id = new.id) <> 'reply' then
    raise exception 'reply row must reference a reply contribution';
  end if;
  if new.parent_reply_id is not null then
    select depth, discussion_id into parent_depth, parent_discussion from public.replies where id = new.parent_reply_id;
    if parent_discussion is distinct from new.discussion_id then
      raise exception 'parent reply belongs to a different discussion';
    end if;
    new.depth := least(parent_depth + 1, 8);
  else
    new.depth := 0;
  end if;
  return new;
end $$;
create trigger replies_before_insert before insert on public.replies
  for each row execute function public.replies_before_insert();

create or replace function public.subtype_kind_check() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  expected public.contribution_kind := tg_argv[0]::public.contribution_kind;
begin
  if (select kind from public.contributions where id = new.id) is distinct from expected then
    raise exception '% row must reference a % contribution', tg_table_name, expected;
  end if;
  return new;
end $$;
create trigger discussions_kind before insert on public.discussions
  for each row execute function public.subtype_kind_check('discussion');
create trigger questions_kind before insert on public.questions
  for each row execute function public.subtype_kind_check('question');
create trigger answers_kind before insert on public.answers
  for each row execute function public.subtype_kind_check('answer');

-- Discussions: evidence verification is a moderator decision.
create or replace function public.discussions_before_write() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_moderator() then
    if tg_op = 'INSERT' then
      new.evidence_verification := 'not_reviewed';
    elsif new.evidence_verification is distinct from old.evidence_verification then
      raise exception 'only moderators can change evidence verification';
    end if;
  end if;
  if new.scope = 'schedule' and not exists (
    select 1 from public.provisions p where p.id = new.provision_id
      and p.provision_type in ('zone_schedule', 'overlay_schedule')
  ) then
    raise exception 'schedule discussions must be attached to a schedule provision';
  end if;
  if new.scope = 'statewide' and exists (
    select 1 from public.provisions p where p.id = new.provision_id and p.owner_scheme_id is not null
  ) then
    raise exception 'statewide discussions must be attached to a statewide provision';
  end if;
  if new.provision_version_id is not null and not exists (
    select 1 from public.provision_versions v where v.id = new.provision_version_id and v.provision_id = new.provision_id
  ) then
    raise exception 'provision version does not belong to the provision';
  end if;
  return new;
end $$;
create trigger discussions_before_write before insert or update on public.discussions
  for each row execute function public.discussions_before_write();

create or replace function public.discussions_evidence_reputation() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.evidence_verification = 'source_confirmed' and old.evidence_verification <> 'source_confirmed'
     and new.evidence_class in ('official_source', 'documented_experience') then
    insert into public.reputation_events (user_id, amount, reason, contribution_id, actor_id)
    select c.author_id, 5, 'evidence_confirmed', c.id, null from public.contributions c where c.id = new.id
    on conflict do nothing;
  end if;
  return new;
end $$;
create trigger discussions_evidence_reputation after update of evidence_verification on public.discussions
  for each row execute function public.discussions_evidence_reputation();

-- Council associations only make sense for council / schedule scope.
create or replace function public.discussion_councils_check() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select scope from public.discussions where id = new.discussion_id) not in ('council', 'schedule') then
    raise exception 'only council or schedule discussions can be associated with councils';
  end if;
  return new;
end $$;
create trigger discussion_councils_check before insert on public.discussion_councils
  for each row execute function public.discussion_councils_check();

-- Annotations belong to the version they were made against.
create or replace function public.annotations_check() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.provision_versions v
                 where v.id = new.provision_version_id and v.provision_id = new.provision_id
                   and v.published_at is not null) then
    raise exception 'annotation version does not belong to the provision';
  end if;
  if auth.uid() is not null then
    new.created_by := auth.uid();
    if tg_op = 'INSERT' then
      new.status := 'anchored';
      new.migrated_from_id := null;
      new.migration_confidence := null;
    end if;
  end if;
  return new;
end $$;
create trigger annotations_check before insert on public.annotations
  for each row execute function public.annotations_check();

-- Questions: accepted answer must belong to the question and be published.
create or replace function public.questions_accept_check() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  q_author uuid;
  a_author uuid;
begin
  if new.accepted_answer_id is not distinct from old.accepted_answer_id then
    return new;
  end if;
  if new.accepted_answer_id is not null and not exists (
    select 1 from public.answers a join public.contributions c on c.id = a.id
    where a.id = new.accepted_answer_id and a.question_id = new.id and c.status = 'published' and c.deleted_at is null
  ) then
    raise exception 'accepted answer must be a published answer to this question';
  end if;
  select author_id into q_author from public.contributions where id = new.id;
  if old.accepted_answer_id is not null then
    delete from public.reputation_events where reason = 'accepted_answer' and contribution_id = old.accepted_answer_id;
  end if;
  if new.accepted_answer_id is not null then
    select author_id into a_author from public.contributions where id = new.accepted_answer_id;
    if a_author <> q_author then
      insert into public.reputation_events (user_id, amount, reason, contribution_id, actor_id)
      values (a_author, 15, 'accepted_answer', new.accepted_answer_id, q_author)
      on conflict do nothing;
      perform public.notify_user(a_author, 'accepted_answer', 'Your answer was accepted',
        'The person who asked the question marked your answer as accepted.',
        public.contribution_link(new.accepted_answer_id), q_author, new.accepted_answer_id, null);
    end if;
  end if;
  return new;
end $$;
create trigger questions_accept_check before update of accepted_answer_id on public.questions
  for each row execute function public.questions_accept_check();

-- ---------------------------------------------------------------------
-- Votes and reputation
-- ---------------------------------------------------------------------
create or replace function public.votes_before_write() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  c public.contributions;
begin
  if auth.uid() is not null then
    new.voter_id := auth.uid();
  end if;
  if tg_op = 'UPDATE' and (new.voter_id <> old.voter_id or new.contribution_id <> old.contribution_id) then
    raise exception 'vote owner and target cannot change';
  end if;
  select * into c from public.contributions where id = new.contribution_id;
  if not found or c.status <> 'published' or c.deleted_at is not null then
    raise exception 'votes can only be cast on published contributions';
  end if;
  if c.author_id = new.voter_id then
    raise exception 'you cannot vote on your own contribution';
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger votes_before_write before insert or update on public.votes
  for each row execute function public.votes_before_write();

create or replace function public.recompute_reputation(uid uuid) returns void
language sql security definer set search_path = public as $$
  update public.profiles
     set reputation = greatest(0, coalesce((select sum(amount) from public.reputation_events where user_id = uid), 0))
   where id = uid;
$$;

create or replace function public.reputation_events_after() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.recompute_reputation(coalesce(new.user_id, old.user_id));
  return null;
end $$;
create trigger reputation_events_after after insert or update or delete on public.reputation_events
  for each row execute function public.reputation_events_after();

create or replace function public.votes_after_write() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  cid uuid := coalesce(new.contribution_id, old.contribution_id);
  c public.contributions;
  s public.trust_settings;
  voter_created timestamptz;
  today_total integer;
  grant_amount integer;
begin
  update public.contributions set
    upvotes = (select count(*) from public.votes where contribution_id = cid and value = 1),
    downvotes = (select count(*) from public.votes where contribution_id = cid and value = -1),
    vote_score = coalesce((select sum(value) from public.votes where contribution_id = cid), 0)
  where id = cid;

  -- Remove any reputation previously granted for this vote.
  if tg_op in ('UPDATE', 'DELETE') then
    delete from public.reputation_events
     where contribution_id = old.contribution_id and actor_id = old.voter_id
       and reason in ('upvote_received', 'downvote_received');
  end if;
  if tg_op = 'DELETE' then
    return null;
  end if;

  select * into c from public.contributions where id = new.contribution_id;
  select * into s from public.trust_settings where id;
  select created_at into voter_created from public.profiles where id = new.voter_id;
  -- Safeguard: votes from very new accounts change scores but grant no reputation.
  if voter_created > now() - make_interval(days => s.reputation_min_voter_age_days) then
    return null;
  end if;
  if new.value = 1 then
    grant_amount := case when c.kind in ('discussion', 'answer') then 5 else 2 end;
    -- Safeguard: daily cap on reputation earned from votes.
    select coalesce(sum(re.amount), 0) into today_total from public.reputation_events re
     where re.user_id = c.author_id and re.reason = 'upvote_received' and re.created_at > now() - interval '1 day';
    if today_total >= s.reputation_daily_cap then
      return null;
    end if;
    insert into public.reputation_events (user_id, amount, reason, contribution_id, actor_id)
    values (c.author_id, least(grant_amount, s.reputation_daily_cap - today_total), 'upvote_received', c.id, new.voter_id)
    on conflict do nothing;
  else
    insert into public.reputation_events (user_id, amount, reason, contribution_id, actor_id)
    values (c.author_id, -1, 'downvote_received', c.id, new.voter_id)
    on conflict do nothing;
  end if;
  return null;
end $$;
create trigger votes_after_write after insert or update or delete on public.votes
  for each row execute function public.votes_after_write();

-- ---------------------------------------------------------------------
-- Case law submissions: moderation state decided by the database
-- ---------------------------------------------------------------------
create or replace function public.decisions_before_write() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_moderator() then
    if tg_op = 'INSERT' then
      new.submitted_by := auth.uid();
      new.status := case when public.publishes_immediately(auth.uid()) then 'published'::public.moderation_status else 'pending' end;
      new.verification_status := 'unverified';
      new.verified_by := null;
      new.verified_at := null;
      new.is_synthetic := false;
    else
      raise exception 'only moderators can edit decisions directly; submit a correction instead';
    end if;
  end if;
  if new.status = 'published' and (tg_op = 'INSERT' or old.status <> 'published') then
    new.published_at := coalesce(new.published_at, now());
  end if;
  return new;
end $$;
create trigger decisions_before_write before insert or update on public.decisions
  for each row execute function public.decisions_before_write();

create or replace function public.set_added_by() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null then
    new.added_by := auth.uid();
  end if;
  return new;
end $$;
create trigger decision_provisions_added_by before insert on public.decision_provisions
  for each row execute function public.set_added_by();
create trigger decision_councils_added_by before insert on public.decision_councils
  for each row execute function public.set_added_by();

-- Owner columns forced from the session for user-owned rows.
create or replace function public.force_user_id() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null then
    new.user_id := auth.uid();
  end if;
  return new;
end $$;
create trigger bookmarks_owner before insert on public.bookmarks for each row execute function public.force_user_id();
create trigger follows_owner before insert on public.follows for each row execute function public.force_user_id();

create or replace function public.reports_before_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null then
    new.reporter_id := auth.uid();
    new.status := 'open';
    new.resolved_by := null;
    new.resolved_at := null;
  end if;
  return new;
end $$;
create trigger reports_before_insert before insert on public.reports for each row execute function public.reports_before_insert();

create or replace function public.attachments_before_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null then
    new.uploader_id := auth.uid();
    new.status := 'pending';
    new.scan_status := 'pending';
    new.uploaded_at := null;
  end if;
  return new;
end $$;
create trigger attachments_before_insert before insert on public.attachments for each row execute function public.attachments_before_insert();

create or replace function public.corrections_before_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null then
    new.suggested_by := auth.uid();
    new.status := 'pending';
  end if;
  return new;
end $$;
create trigger corrections_before_insert before insert on public.decision_corrections for each row execute function public.corrections_before_insert();

-- ---------------------------------------------------------------------
-- Internal functions are not callable through the Data API.
-- ---------------------------------------------------------------------
revoke execute on function public.notify_user(uuid, public.notification_kind, text, text, text, uuid, uuid, uuid) from public;
revoke execute on function public.evaluate_trust(uuid) from public;
revoke execute on function public.refresh_thread_counts(uuid) from public;
revoke execute on function public.recompute_reputation(uuid) from public;
revoke execute on function public.contribution_link(uuid) from public;
