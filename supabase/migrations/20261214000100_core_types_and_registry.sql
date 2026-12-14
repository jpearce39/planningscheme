-- =====================================================================
-- PlanThread 0100: extensions, shared types, planning scheme registry and
-- the normalised provision model.
-- =====================================================================

create extension if not exists pgcrypto;
create extension if not exists pg_trgm;
create extension if not exists citext;

-- ---------------------------------------------------------------------
-- Shared helpers
-- ---------------------------------------------------------------------
create or replace function public.set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ---------------------------------------------------------------------
-- Enumerations
-- ---------------------------------------------------------------------
create type public.authority_type as enum ('municipal_council', 'minister', 'other_authority');

create type public.scheme_content_status as enum (
  'not_imported',       -- registry entry only, no provision content imported
  'metadata_only',      -- clause metadata imported, no text
  'partial',            -- some provisions have text; import incomplete
  'complete',           -- full import validated against the source
  'synthetic_fixture'   -- development fixture; NOT planning law
);

-- The eight categories of material required by the product brief.
create type public.provision_type as enum (
  'vpp',                    -- Victoria Planning Provisions reference instrument
  'statewide',              -- state standard provision shared by many schemes
  'local_policy',           -- local planning policy
  'municipal_specific',     -- municipal-specific provision (e.g. MPS)
  'zone_schedule',          -- schedule to a zone
  'overlay_schedule',       -- schedule to an overlay
  'incorporated_document',  -- incorporated document
  'other'                   -- other scheme-specific material
);

create type public.content_availability as enum ('full_text', 'excerpt', 'metadata_only');
create type public.version_verification as enum ('unverified', 'verified', 'synthetic_fixture');
create type public.date_certainty as enum ('known', 'approximate', 'unknown');
create type public.provision_status as enum ('active', 'revoked');
create type public.provision_relationship_type as enum (
  'schedule_to', 'local_variation_of', 'references', 'related', 'supersedes'
);

-- ---------------------------------------------------------------------
-- Planning authorities, councils, schemes
-- ---------------------------------------------------------------------
create table public.planning_authorities (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  authority_type public.authority_type not null,
  website_url text,
  metadata_verified boolean not null default false,
  is_synthetic boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger planning_authorities_updated before update on public.planning_authorities
  for each row execute function public.set_updated_at();

create table public.councils (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null,
  planning_authority_id uuid references public.planning_authorities(id) on delete set null,
  website_url text,
  description text,
  metadata_verified boolean not null default false,
  is_synthetic boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index councils_name_trgm on public.councils using gin (name gin_trgm_ops);
create trigger councils_updated before update on public.councils
  for each row execute function public.set_updated_at();

create table public.planning_schemes (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null,
  scheme_code text unique,
  planning_authority_id uuid references public.planning_authorities(id) on delete set null,
  council_id uuid references public.councils(id) on delete set null,
  official_source_url text,
  last_checked_at timestamptz,
  last_synced_at timestamptz,
  current_amendment_code text,
  content_status public.scheme_content_status not null default 'not_imported',
  registry_source text,                  -- where this registry row came from
  metadata_verified boolean not null default false,
  is_synthetic boolean not null default false,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index planning_schemes_name_trgm on public.planning_schemes using gin (name gin_trgm_ops);
create index planning_schemes_council on public.planning_schemes (council_id);
create trigger planning_schemes_updated before update on public.planning_schemes
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- Amendments (statewide amendments have scheme_id null)
-- ---------------------------------------------------------------------
create table public.amendments (
  id uuid primary key default gen_random_uuid(),
  code text not null,
  scheme_id uuid references public.planning_schemes(id) on delete cascade,
  title text,
  description text,
  gazettal_date date,
  date_certainty public.date_certainty not null default 'unknown',
  source_url text,
  is_synthetic boolean not null default false,
  created_at timestamptz not null default now(),
  unique nulls not distinct (code, scheme_id)
);

-- ---------------------------------------------------------------------
-- Canonical provisions
-- A provision is an identity, not a clause number. Statewide provisions
-- have owner_scheme_id NULL and are shared by every scheme that applies
-- them; local provisions (schedules, local policies...) are owned by one
-- scheme. Two provisions may share a clause number.
-- ---------------------------------------------------------------------
create table public.provisions (
  id uuid primary key default gen_random_uuid(),
  owner_scheme_id uuid references public.planning_schemes(id) on delete cascade,
  slug text not null check (slug ~ '^[a-z0-9]+([.\-][a-z0-9]+)*$'),
  clause_number text,
  title text not null,
  provision_type public.provision_type not null,
  parent_id uuid references public.provisions(id) on delete set null,
  applies_to_id uuid references public.provisions(id) on delete set null,
  schedule_number text,
  sort_key text not null,
  status public.provision_status not null default 'active',
  is_synthetic boolean not null default false,
  source_identifier text,  -- identifier used by the upstream source, if any
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique nulls not distinct (owner_scheme_id, slug),
  constraint statewide_has_no_owner check (
    (provision_type in ('vpp', 'statewide') and owner_scheme_id is null)
    or (provision_type not in ('vpp', 'statewide') and owner_scheme_id is not null)
  ),
  constraint not_own_parent check (parent_id is distinct from id)
);
create index provisions_parent on public.provisions (parent_id);
create index provisions_applies_to on public.provisions (applies_to_id);
create index provisions_owner on public.provisions (owner_scheme_id, sort_key);
create index provisions_clause_number on public.provisions (clause_number);
create index provisions_title_trgm on public.provisions using gin (title gin_trgm_ops);
create index provisions_clause_trgm on public.provisions using gin (clause_number gin_trgm_ops);
create trigger provisions_updated before update on public.provisions
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- Immutable provision versions
-- ---------------------------------------------------------------------
create table public.provision_versions (
  id uuid primary key default gen_random_uuid(),
  provision_id uuid not null references public.provisions(id) on delete restrict,
  version_label text not null,
  content_html text,               -- sanitised, canonicalised HTML (null when unavailable)
  content_text text,               -- plain text derived from content_html
  content_hash text not null,      -- sha256 of canonical content (or of metadata when no text)
  availability public.content_availability not null,
  amendment_id uuid references public.amendments(id) on delete set null,
  amendment_code text,
  effective_from date,
  effective_certainty public.date_certainty not null default 'unknown',
  superseded_on date,
  superseded_by_id uuid references public.provision_versions(id) on delete set null,
  is_current boolean not null default false,
  published_at timestamptz,        -- null while staged by an import job
  source_url text,
  source_retrieved_at timestamptz,
  import_job_id uuid,
  verification_status public.version_verification not null default 'unverified',
  rights_note text,
  imported_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  constraint current_must_be_published check (not is_current or published_at is not null),
  constraint text_matches_availability check (
    (availability = 'metadata_only' and content_html is null)
    or (availability <> 'metadata_only' and content_html is not null)
  )
);
create unique index provision_versions_one_current on public.provision_versions (provision_id) where is_current;
create index provision_versions_provision on public.provision_versions (provision_id, imported_at desc);
create index provision_versions_hash on public.provision_versions (provision_id, content_hash);

-- Content of a version can never change once written. Only lifecycle
-- metadata (current flag, supersession, publication, verification) may.
create or replace function public.provision_versions_immutable() returns trigger
language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'provision versions are immutable and cannot be deleted';
  end if;
  if new.provision_id is distinct from old.provision_id
     or new.content_html is distinct from old.content_html
     or new.content_text is distinct from old.content_text
     or new.content_hash is distinct from old.content_hash
     or new.availability is distinct from old.availability
     or new.source_url is distinct from old.source_url
     or new.version_label is distinct from old.version_label
     or new.imported_at is distinct from old.imported_at then
    raise exception 'provision version content is immutable (version %)', old.id;
  end if;
  return new;
end $$;
create trigger provision_versions_immutable before update or delete on public.provision_versions
  for each row execute function public.provision_versions_immutable();

-- ---------------------------------------------------------------------
-- Scheme-specific application of provisions
-- ---------------------------------------------------------------------
create table public.scheme_provisions (
  id uuid primary key default gen_random_uuid(),
  scheme_id uuid not null references public.planning_schemes(id) on delete cascade,
  provision_id uuid not null references public.provisions(id) on delete cascade,
  slug text not null,
  sort_key text not null,
  has_local_variation boolean not null default false,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  last_import_job_id uuid,
  unique (scheme_id, provision_id),
  unique (scheme_id, slug)
);
create index scheme_provisions_provision on public.scheme_provisions (provision_id);
create index scheme_provisions_sort on public.scheme_provisions (scheme_id, sort_key);

create table public.provision_relationships (
  id uuid primary key default gen_random_uuid(),
  from_provision_id uuid not null references public.provisions(id) on delete cascade,
  to_provision_id uuid not null references public.provisions(id) on delete cascade,
  relationship public.provision_relationship_type not null,
  note text,
  created_at timestamptz not null default now(),
  unique (from_provision_id, to_provision_id, relationship),
  check (from_provision_id <> to_provision_id)
);
create index provision_relationships_to on public.provision_relationships (to_provision_id, relationship);

-- Local schedules are provisions owned by a scheme with a schedule type.
create view public.local_schedules with (security_invoker = true) as
  select p.id, p.owner_scheme_id as scheme_id, p.slug, p.clause_number, p.title,
         p.provision_type, p.schedule_number, p.applies_to_id
  from public.provisions p
  where p.provision_type in ('zone_schedule', 'overlay_schedule');
