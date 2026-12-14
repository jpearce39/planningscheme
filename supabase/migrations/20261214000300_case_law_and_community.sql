-- =====================================================================
-- PlanThread 0300: case law library and community contributions
-- =====================================================================

create type public.moderation_status as enum ('pending', 'published', 'changes_requested', 'rejected', 'removed');

-- ---------------------------------------------------------------------
-- Case law
-- ---------------------------------------------------------------------
create type public.tribunal as enum ('vcat', 'supreme_court_vic', 'court_of_appeal_vic', 'high_court', 'other');
create type public.decision_verification as enum ('unverified', 'source_checked', 'disputed');
create type public.summary_kind as enum ('ai_draft', 'human');
create type public.summary_status as enum ('draft', 'approved', 'rejected');

create table public.decisions (
  id uuid primary key default gen_random_uuid(),
  case_name text not null check (char_length(case_name) between 3 and 300),
  neutral_citation text not null check (char_length(neutral_citation) <= 80),
  -- duplicate detection: '[2024] VCAT 123' and '[2024]  vcat 123' collide
  normalized_citation text generated always as (lower(regexp_replace(neutral_citation, '[^A-Za-z0-9]', '', 'g'))) stored unique,
  decision_date date,
  tribunal public.tribunal not null,
  tribunal_other text,
  official_source_url text,
  alternative_source_url text,
  normalized_source_url text generated always as (
    nullif(lower(regexp_replace(regexp_replace(coalesce(official_source_url, ''), '^https?://(www\.)?', ''), '[/#?]+$', '')), '')
  ) stored unique,
  is_red_dot boolean not null default false,
  summary text check (char_length(summary) <= 10000),
  key_principles jsonb not null default '[]'::jsonb check (jsonb_typeof(key_principles) = 'array'),
  status public.moderation_status not null default 'pending',
  status_reason text,
  verification_status public.decision_verification not null default 'unverified',
  verified_by uuid references public.profiles(id) on delete set null,
  verified_at timestamptz,
  verification_note text,
  submitted_by uuid references public.profiles(id) on delete set null,
  is_synthetic boolean not null default false,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  search_tsv tsvector generated always as (
    setweight(to_tsvector('english', coalesce(case_name, '')), 'A') ||
    setweight(to_tsvector('simple', coalesce(neutral_citation, '')), 'A') ||
    setweight(to_tsvector('english', coalesce(summary, '')), 'B')
  ) stored
);
create index decisions_tsv on public.decisions using gin (search_tsv);
create index decisions_case_trgm on public.decisions using gin (case_name gin_trgm_ops);
create index decisions_date on public.decisions (decision_date desc nulls last);
create index decisions_status on public.decisions (status, created_at desc);
create trigger decisions_updated before update on public.decisions
  for each row execute function public.set_updated_at();

create table public.decision_provisions (
  id uuid primary key default gen_random_uuid(),
  decision_id uuid not null references public.decisions(id) on delete cascade,
  provision_id uuid not null references public.provisions(id) on delete cascade,
  note text check (char_length(note) <= 1000),
  added_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (decision_id, provision_id)
);
create index decision_provisions_provision on public.decision_provisions (provision_id);

create table public.decision_councils (
  decision_id uuid not null references public.decisions(id) on delete cascade,
  council_id uuid not null references public.councils(id) on delete cascade,
  added_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (decision_id, council_id)
);
create index decision_councils_council on public.decision_councils (council_id);

-- Source text that an administrator has lawfully obtained for grounding.
create table public.decision_sources (
  id uuid primary key default gen_random_uuid(),
  decision_id uuid not null references public.decisions(id) on delete cascade,
  source_url text not null,
  retrieved_at timestamptz not null default now(),
  text_content text not null,
  content_hash text not null,
  rights_note text,
  added_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (decision_id, content_hash)
);

create table public.decision_summaries (
  id uuid primary key default gen_random_uuid(),
  decision_id uuid not null references public.decisions(id) on delete cascade,
  kind public.summary_kind not null,
  status public.summary_status not null default 'draft',
  source_id uuid references public.decision_sources(id) on delete set null,
  sections jsonb not null,             -- {background, issues, findings, provisions, principles, implications}
  source_references jsonb not null default '[]'::jsonb,  -- verified passages [{quote, paragraph?}]
  validation jsonb not null default '{}'::jsonb,         -- server-side grounding checks
  model text,
  generated_at timestamptz not null default now(),
  created_by uuid references public.profiles(id) on delete set null,
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  review_note text
);
create unique index decision_summaries_one_approved on public.decision_summaries (decision_id) where status = 'approved';

create table public.decision_corrections (
  id uuid primary key default gen_random_uuid(),
  decision_id uuid not null references public.decisions(id) on delete cascade,
  suggested_by uuid not null references public.profiles(id) on delete cascade,
  field text not null check (field in ('case_name','neutral_citation','decision_date','tribunal','official_source_url','alternative_source_url','is_red_dot','summary','key_principles','related_provisions','councils','other')),
  suggestion text not null check (char_length(suggestion) between 5 and 4000),
  status public.review_status not null default 'pending',
  resolved_by uuid references public.profiles(id) on delete set null,
  resolved_at timestamptz,
  resolution_note text,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Community contributions (class-table inheritance)
-- contributions holds what every contribution shares: author, body,
-- moderation state, vote counts and the search vector. Subtype tables
-- (discussions, replies, questions, answers) hold the rest.
-- ---------------------------------------------------------------------
create type public.contribution_kind as enum ('discussion', 'reply', 'question', 'answer');
create type public.discussion_category as enum (
  'council_interpretation', 'practical_experience', 'technical_interpretation',
  'vcat_case_law', 'council_rfi', 'permit_conditions', 'general'
);
create type public.discussion_scope as enum ('statewide', 'council', 'schedule', 'decision');
create type public.evidence_class as enum (
  'official_source', 'documented_experience', 'professional_interpretation', 'unverified_report'
);
create type public.evidence_verification as enum ('not_reviewed', 'source_confirmed', 'unable_to_confirm');

create table public.contributions (
  id uuid primary key default gen_random_uuid(),
  kind public.contribution_kind not null,
  author_id uuid not null references public.profiles(id) on delete cascade,
  title text check (title is null or char_length(title) between 5 and 200),
  body text not null check (char_length(body) between 1 and 20000),
  status public.moderation_status not null default 'pending',
  status_reason text,
  upvotes integer not null default 0,
  downvotes integer not null default 0,
  vote_score integer not null default 0,
  child_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  edited_at timestamptz,
  published_at timestamptz,
  deleted_at timestamptz,
  search_tsv tsvector generated always as (
    setweight(to_tsvector('english', coalesce(title, '')), 'A') ||
    setweight(to_tsvector('english', coalesce(body, '')), 'B')
  ) stored,
  constraint titled_kinds check (
    (kind in ('discussion', 'question') and title is not null)
    or (kind in ('reply', 'answer') and title is null)
  )
);
create index contributions_tsv on public.contributions using gin (search_tsv);
create index contributions_status on public.contributions (status, kind, created_at desc);
create index contributions_author on public.contributions (author_id, created_at desc);
create index contributions_title_trgm on public.contributions using gin (title gin_trgm_ops);

create table public.contribution_revisions (
  id uuid primary key default gen_random_uuid(),
  contribution_id uuid not null references public.contributions(id) on delete cascade,
  editor_id uuid references public.profiles(id) on delete set null,
  title text,
  body text not null,
  created_at timestamptz not null default now()
);
create index contribution_revisions_contribution on public.contribution_revisions (contribution_id, created_at desc);

-- Sentence-level anchors (Web Annotation style selectors).
create type public.annotation_status as enum ('anchored', 'migrated', 'historical');
create table public.annotations (
  id uuid primary key default gen_random_uuid(),
  provision_id uuid not null references public.provisions(id) on delete cascade,
  provision_version_id uuid not null references public.provision_versions(id) on delete restrict,
  block_id text not null,                                  -- structural element identifier
  exact text not null check (char_length(exact) between 1 and 2000),   -- TextQuoteSelector.exact
  prefix text not null default '' check (char_length(prefix) <= 64),
  suffix text not null default '' check (char_length(suffix) <= 64),
  start_offset integer not null check (start_offset >= 0),   -- TextPositionSelector
  end_offset integer not null,
  status public.annotation_status not null default 'anchored',
  migrated_from_id uuid references public.annotations(id) on delete set null,
  migration_confidence numeric(4,3),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  check (end_offset > start_offset)
);
create index annotations_version on public.annotations (provision_version_id);
create index annotations_migrated_from on public.annotations (migrated_from_id);

create table public.discussions (
  id uuid primary key references public.contributions(id) on delete cascade,
  category public.discussion_category not null,
  scope public.discussion_scope not null,
  evidence_class public.evidence_class not null default 'unverified_report',
  evidence_verification public.evidence_verification not null default 'not_reviewed',
  evidence_note text check (char_length(evidence_note) <= 2000),
  experience_date date,
  provision_id uuid references public.provisions(id) on delete restrict,
  provision_version_id uuid references public.provision_versions(id) on delete restrict,
  scheme_id uuid references public.planning_schemes(id) on delete set null,  -- context it was created in
  annotation_id uuid references public.annotations(id) on delete set null,
  decision_id uuid references public.decisions(id) on delete cascade,
  last_activity_at timestamptz not null default now(),
  constraint discussion_target check (
    (scope = 'decision' and decision_id is not null)
    or (scope <> 'decision' and provision_id is not null)
  )
);
create index discussions_provision on public.discussions (provision_id, scope, last_activity_at desc);
create index discussions_version on public.discussions (provision_version_id);
create index discussions_decision on public.discussions (decision_id);
create index discussions_annotation on public.discussions (annotation_id);

create table public.discussion_councils (
  discussion_id uuid not null references public.discussions(id) on delete cascade,
  council_id uuid not null references public.councils(id) on delete cascade,
  primary key (discussion_id, council_id)
);
create index discussion_councils_council on public.discussion_councils (council_id);

-- Additional provisions a discussion relates to (the primary is discussions.provision_id).
create table public.discussion_provisions (
  discussion_id uuid not null references public.discussions(id) on delete cascade,
  provision_id uuid not null references public.provisions(id) on delete cascade,
  provision_version_id uuid references public.provision_versions(id) on delete set null,
  primary key (discussion_id, provision_id)
);
create index discussion_provisions_provision on public.discussion_provisions (provision_id);

create table public.contribution_links (
  id uuid primary key default gen_random_uuid(),
  contribution_id uuid not null references public.contributions(id) on delete cascade,
  url text not null check (url ~* '^https?://' and char_length(url) <= 2000),
  label text check (char_length(label) <= 200),
  created_at timestamptz not null default now()
);
create index contribution_links_contribution on public.contribution_links (contribution_id);

create table public.replies (
  id uuid primary key references public.contributions(id) on delete cascade,
  discussion_id uuid not null references public.discussions(id) on delete cascade,
  parent_reply_id uuid references public.replies(id) on delete cascade,
  depth smallint not null default 0 check (depth between 0 and 8)
);
create index replies_discussion on public.replies (discussion_id);
create index replies_parent on public.replies (parent_reply_id);

create table public.questions (
  id uuid primary key references public.contributions(id) on delete cascade,
  provision_id uuid not null references public.provisions(id) on delete restrict,
  provision_version_id uuid references public.provision_versions(id) on delete restrict,
  council_id uuid references public.councils(id) on delete set null,
  scheme_id uuid references public.planning_schemes(id) on delete set null,
  accepted_answer_id uuid,
  last_activity_at timestamptz not null default now()
);
create index questions_provision on public.questions (provision_id, last_activity_at desc);

create table public.answers (
  id uuid primary key references public.contributions(id) on delete cascade,
  question_id uuid not null references public.questions(id) on delete cascade
);
create index answers_question on public.answers (question_id);
alter table public.questions add constraint questions_accepted_answer_fk
  foreign key (accepted_answer_id) references public.answers(id) on delete set null deferrable initially deferred;

-- ---------------------------------------------------------------------
-- Votes and reputation
-- ---------------------------------------------------------------------
create table public.votes (
  id uuid primary key default gen_random_uuid(),
  contribution_id uuid not null references public.contributions(id) on delete cascade,
  voter_id uuid not null references public.profiles(id) on delete cascade,
  value smallint not null check (value in (-1, 1)),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (contribution_id, voter_id)
);
create index votes_voter on public.votes (voter_id, created_at desc);

create type public.reputation_reason as enum (
  'upvote_received', 'downvote_received', 'accepted_answer', 'evidence_confirmed', 'moderation_adjustment'
);
create table public.reputation_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  amount integer not null,
  reason public.reputation_reason not null,
  contribution_id uuid references public.contributions(id) on delete cascade,
  actor_id uuid references public.profiles(id) on delete set null,
  note text,
  created_at timestamptz not null default now()
);
create unique index reputation_events_once
  on public.reputation_events (reason, contribution_id, actor_id)
  where reason in ('upvote_received', 'downvote_received', 'accepted_answer', 'evidence_confirmed');
create index reputation_events_user on public.reputation_events (user_id, created_at desc);

-- ---------------------------------------------------------------------
-- Attachments (evidence). Files live in Supabase Storage (or the local
-- development storage adapter); rows here hold metadata and state.
-- ---------------------------------------------------------------------
create type public.scan_status as enum ('pending', 'clean', 'infected', 'error', 'not_configured');
create table public.attachments (
  id uuid primary key default gen_random_uuid(),
  uploader_id uuid not null references public.profiles(id) on delete cascade,
  contribution_id uuid references public.contributions(id) on delete cascade,
  decision_id uuid references public.decisions(id) on delete cascade,
  storage_bucket text not null,
  storage_path text not null unique,
  original_filename text not null check (char_length(original_filename) <= 255),
  declared_mime_type text not null,
  detected_mime_type text,
  size_bytes integer check (size_bytes > 0 and size_bytes <= 20971520),
  sha256 text,
  scan_status public.scan_status not null default 'pending',
  status public.moderation_status not null default 'pending',
  redaction_confirmed boolean not null default false,
  uploaded_at timestamptz,
  removed_at timestamptz,
  replaced_by_id uuid references public.attachments(id) on delete set null,
  created_at timestamptz not null default now(),
  check (declared_mime_type in ('application/pdf', 'image/png', 'image/jpeg', 'image/webp'))
);
create index attachments_contribution on public.attachments (contribution_id);
create index attachments_decision on public.attachments (decision_id);
create index attachments_status on public.attachments (status, created_at desc);
