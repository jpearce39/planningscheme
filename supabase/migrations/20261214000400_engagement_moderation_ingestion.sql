-- =====================================================================
-- PlanThread 0400: bookmarks, follows, notifications, moderation,
-- audit logging, rate limiting and the ingestion bookkeeping tables.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Bookmarks / follows
-- ---------------------------------------------------------------------
create type public.bookmark_target as enum ('provision', 'contribution', 'decision');
create table public.bookmarks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  target_type public.bookmark_target not null,
  provision_id uuid references public.provisions(id) on delete cascade,
  scheme_id uuid references public.planning_schemes(id) on delete set null, -- viewing context
  contribution_id uuid references public.contributions(id) on delete cascade,
  decision_id uuid references public.decisions(id) on delete cascade,
  created_at timestamptz not null default now(),
  check (
    (target_type = 'provision' and provision_id is not null and contribution_id is null and decision_id is null) or
    (target_type = 'contribution' and contribution_id is not null and provision_id is null and decision_id is null) or
    (target_type = 'decision' and decision_id is not null and provision_id is null and contribution_id is null)
  ),
  unique nulls not distinct (user_id, target_type, provision_id, scheme_id, contribution_id, decision_id)
);
create index bookmarks_user on public.bookmarks (user_id, created_at desc);

create type public.follow_target as enum ('council', 'provision', 'contribution');
create table public.follows (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  target_type public.follow_target not null,
  council_id uuid references public.councils(id) on delete cascade,
  provision_id uuid references public.provisions(id) on delete cascade,
  contribution_id uuid references public.contributions(id) on delete cascade,
  created_at timestamptz not null default now(),
  check (
    (target_type = 'council' and council_id is not null and provision_id is null and contribution_id is null) or
    (target_type = 'provision' and provision_id is not null and council_id is null and contribution_id is null) or
    (target_type = 'contribution' and contribution_id is not null and council_id is null and provision_id is null)
  ),
  unique nulls not distinct (user_id, target_type, council_id, provision_id, contribution_id)
);
create index follows_council on public.follows (council_id) where council_id is not null;
create index follows_provision on public.follows (provision_id) where provision_id is not null;
create index follows_contribution on public.follows (contribution_id) where contribution_id is not null;

-- ---------------------------------------------------------------------
-- Notifications
-- ---------------------------------------------------------------------
create type public.notification_kind as enum (
  'reply', 'mention', 'accepted_answer', 'followed_provision', 'followed_council',
  'provision_changed', 'moderation', 'system'
);
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  kind public.notification_kind not null,
  title text not null,
  body text,
  link text,
  actor_id uuid references public.profiles(id) on delete set null,
  contribution_id uuid references public.contributions(id) on delete cascade,
  provision_id uuid references public.provisions(id) on delete cascade,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user on public.notifications (user_id, created_at desc);
create index notifications_unread on public.notifications (user_id) where read_at is null;

-- Outbound email queue (sent by the configurable email provider; viewable
-- in the development mailbox when no provider is configured).
create table public.email_outbox (
  id uuid primary key default gen_random_uuid(),
  to_email text not null,
  user_id uuid references public.profiles(id) on delete cascade,
  subject text not null,
  body_text text not null,
  category text not null default 'notification',
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  attempts integer not null default 0,
  last_error text
);
create index email_outbox_unsent on public.email_outbox (created_at) where sent_at is null;

-- ---------------------------------------------------------------------
-- Reports and moderation
-- ---------------------------------------------------------------------
create type public.report_target as enum ('contribution', 'decision', 'attachment', 'profile');
create type public.report_reason as enum (
  'incorrect_information', 'misleading_interpretation', 'harassment', 'personal_information',
  'defamatory_allegation', 'spam', 'copyright_concern', 'correction_or_right_of_reply', 'other'
);
create type public.report_status as enum ('open', 'actioned', 'dismissed');
create table public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  target_type public.report_target not null,
  contribution_id uuid references public.contributions(id) on delete cascade,
  decision_id uuid references public.decisions(id) on delete cascade,
  attachment_id uuid references public.attachments(id) on delete cascade,
  profile_id uuid references public.profiles(id) on delete cascade,
  reason public.report_reason not null,
  details text check (char_length(details) <= 4000),
  status public.report_status not null default 'open',
  resolved_by uuid references public.profiles(id) on delete set null,
  resolved_at timestamptz,
  resolution_note text,
  created_at timestamptz not null default now(),
  check (
    (target_type = 'contribution' and contribution_id is not null) or
    (target_type = 'decision' and decision_id is not null) or
    (target_type = 'attachment' and attachment_id is not null) or
    (target_type = 'profile' and profile_id is not null)
  )
);
create unique index reports_one_open_per_reporter
  on public.reports (reporter_id, target_type, coalesce(contribution_id, decision_id, attachment_id, profile_id))
  where status = 'open';
create index reports_status on public.reports (status, created_at desc);

create type public.moderation_action_type as enum (
  'approve', 'reject', 'request_changes', 'remove', 'restore',
  'suspend_user', 'unsuspend_user', 'ban_user', 'set_trust', 'grant_role', 'revoke_role',
  'resolve_report', 'dismiss_report', 'verify_decision', 'confirm_evidence',
  'approve_summary', 'reject_summary', 'approve_attachment', 'reject_attachment',
  'resolve_correction', 'review_professional', 'merge_duplicate'
);
create table public.moderation_actions (
  id uuid primary key default gen_random_uuid(),
  moderator_id uuid references public.profiles(id) on delete set null,
  action public.moderation_action_type not null,
  target_type text not null,
  target_id uuid not null,
  target_user_id uuid references public.profiles(id) on delete set null,
  reason text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index moderation_actions_target on public.moderation_actions (target_type, target_id, created_at desc);
create index moderation_actions_user on public.moderation_actions (target_user_id, created_at desc);

create table public.audit_logs (
  id bigint generated always as identity primary key,
  actor_id uuid references public.profiles(id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index audit_logs_created on public.audit_logs (created_at desc);
create index audit_logs_entity on public.audit_logs (entity_type, entity_id);

-- Audit rows are append-only.
create or replace function public.audit_logs_append_only() returns trigger
language plpgsql as $$
begin
  raise exception 'audit_logs is append-only';
end $$;
create trigger audit_logs_no_update before update or delete on public.audit_logs
  for each row execute function public.audit_logs_append_only();

-- Fixed-window rate limiting.
create table public.rate_limits (
  key text not null,
  window_start timestamptz not null,
  count integer not null default 0,
  primary key (key, window_start)
);

create or replace function public.consume_rate_limit(p_key text, p_limit integer, p_window_seconds integer)
returns boolean
language plpgsql security definer set search_path = public as $$
declare
  w timestamptz := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  c integer;
begin
  insert into public.rate_limits (key, window_start, count) values (p_key, w, 1)
  on conflict (key, window_start) do update set count = public.rate_limits.count + 1
  returning count into c;
  if random() < 0.01 then
    delete from public.rate_limits where window_start < now() - interval '2 days';
  end if;
  return c <= p_limit;
end $$;
revoke all on function public.consume_rate_limit(text, integer, integer) from public;

-- ---------------------------------------------------------------------
-- Ingestion bookkeeping
-- ---------------------------------------------------------------------
create type public.rights_status as enum ('unknown', 'metadata_only', 'excerpts_only', 'full_text_permitted');
create type public.import_kind as enum ('registry', 'scheme_content', 'manual');
create type public.import_status as enum (
  'queued', 'running', 'staged', 'published', 'validation_failed', 'failed', 'dry_run', 'cancelled'
);
create type public.import_trigger as enum ('manual', 'scheduled', 'cli');

create table public.import_sources (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  adapter text not null,
  base_url text,
  enabled boolean not null default false,
  config jsonb not null default '{}'::jsonb,
  rights_status public.rights_status not null default 'unknown',
  rights_note text,
  min_request_interval_ms integer not null default 2000 check (min_request_interval_ms >= 250),
  last_checked_at timestamptz,
  last_available boolean,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger import_sources_updated before update on public.import_sources
  for each row execute function public.set_updated_at();

create table public.import_jobs (
  id uuid primary key default gen_random_uuid(),
  source_id uuid references public.import_sources(id) on delete set null,
  scheme_id uuid references public.planning_schemes(id) on delete set null,
  kind public.import_kind not null,
  status public.import_status not null default 'queued',
  trigger public.import_trigger not null,
  idempotency_key text unique,
  attempts integer not null default 0,
  stats jsonb not null default '{}'::jsonb,
  validation_report jsonb not null default '{}'::jsonb,
  error_message text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz,
  published_at timestamptz
);
create index import_jobs_created on public.import_jobs (created_at desc);
create index import_jobs_scheme on public.import_jobs (scheme_id, created_at desc);
-- at most one running job per scheme
create unique index import_jobs_one_running on public.import_jobs (coalesce(scheme_id, '00000000-0000-0000-0000-000000000000'::uuid))
  where status = 'running';

alter table public.provision_versions
  add constraint provision_versions_import_job_fk foreign key (import_job_id) references public.import_jobs(id) on delete set null;
alter table public.scheme_provisions
  add constraint scheme_provisions_import_job_fk foreign key (last_import_job_id) references public.import_jobs(id) on delete set null;

create type public.import_severity as enum ('info', 'warning', 'error');
create table public.import_errors (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.import_jobs(id) on delete cascade,
  severity public.import_severity not null,
  code text not null,
  message text not null,
  provision_ref text,
  context jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index import_errors_job on public.import_errors (job_id, severity);

create type public.import_change_type as enum ('added', 'changed', 'unchanged', 'missing', 'metadata_changed');
create table public.import_changes (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.import_jobs(id) on delete cascade,
  provision_id uuid references public.provisions(id) on delete cascade,
  provision_ref text not null,
  change_type public.import_change_type not null,
  previous_version_id uuid references public.provision_versions(id) on delete set null,
  new_version_id uuid references public.provision_versions(id) on delete set null,
  created_at timestamptz not null default now()
);
create index import_changes_job on public.import_changes (job_id, change_type);
