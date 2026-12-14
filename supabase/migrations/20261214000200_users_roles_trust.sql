-- =====================================================================
-- PlanThread 0200: profiles, roles, trust levels, professional details
-- =====================================================================

create type public.trust_level as enum ('new', 'trusted');
create type public.account_status as enum ('active', 'suspended', 'banned');
create type public.app_role as enum ('moderator', 'admin');
create type public.profession as enum (
  'building_designer', 'town_planner', 'architect', 'planning_lawyer',
  'planning_consultant', 'developer', 'council_officer', 'property_owner', 'other'
);
create type public.review_status as enum ('pending', 'approved', 'rejected');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username citext not null unique check (username ~ '^[a-z0-9_]{3,30}$'),
  display_name text not null check (char_length(display_name) between 1 and 80),
  bio text check (char_length(bio) <= 1000),
  profession public.profession,
  profession_detail text check (char_length(profession_detail) <= 200),
  organisation text check (char_length(organisation) <= 200),
  profession_verified boolean not null default false,
  trust_level public.trust_level not null default 'new',
  trust_locked boolean not null default false,
  account_status public.account_status not null default 'active',
  suspended_until timestamptz,
  reputation integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index profiles_username_trgm on public.profiles using gin ((username::text) gin_trgm_ops);
create trigger profiles_updated before update on public.profiles
  for each row execute function public.set_updated_at();

create table public.notification_preferences (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  replies boolean not null default true,
  mentions boolean not null default true,
  accepted_answers boolean not null default true,
  followed_provisions boolean not null default true,
  followed_councils boolean not null default true,
  provision_changes boolean not null default true,
  moderation boolean not null default true,
  email_enabled boolean not null default false,
  updated_at timestamptz not null default now()
);

create table public.user_roles (
  user_id uuid not null references public.profiles(id) on delete cascade,
  role public.app_role not null,
  granted_by uuid references public.profiles(id) on delete set null,
  granted_at timestamptz not null default now(),
  primary key (user_id, role)
);

create table public.professional_verifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  profession public.profession not null,
  evidence_note text not null check (char_length(evidence_note) <= 2000),
  status public.review_status not null default 'pending',
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  review_note text,
  created_at timestamptz not null default now()
);
create unique index professional_verifications_one_pending
  on public.professional_verifications (user_id) where status = 'pending';

-- Configurable trust promotion rules (single row).
create table public.trust_settings (
  id boolean primary key default true check (id),
  require_verified_email boolean not null default true,
  min_account_age_days integer not null default 7 check (min_account_age_days >= 0),
  min_approved_contributions integer not null default 3 check (min_approved_contributions >= 0),
  violation_lookback_days integer not null default 90 check (violation_lookback_days >= 0),
  reputation_min_voter_age_days integer not null default 3 check (reputation_min_voter_age_days >= 0),
  reputation_daily_cap integer not null default 200 check (reputation_daily_cap >= 0),
  updated_at timestamptz not null default now()
);
insert into public.trust_settings (id) values (true) on conflict do nothing;

-- ---------------------------------------------------------------------
-- Role / state helpers (security definer: they read tables that ordinary
-- users cannot read directly).
-- ---------------------------------------------------------------------
create or replace function public.has_role(check_role public.app_role) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.user_roles r
    where r.user_id = auth.uid()
      and (r.role = check_role or r.role = 'admin')
  )
$$;

create or replace function public.is_moderator() returns boolean
language sql stable security definer set search_path = public as $$
  select public.has_role('moderator')
$$;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_roles r where r.user_id = auth.uid() and r.role = 'admin')
$$;

create or replace function public.email_confirmed(uid uuid) returns boolean
language sql stable security definer set search_path = public, auth as $$
  select coalesce((select u.email_confirmed_at is not null from auth.users u where u.id = uid), false)
$$;

-- An account may write community content when it is active (or a suspension
-- has lapsed) and its email address has been verified.
create or replace function public.can_contribute() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and (p.account_status = 'active'
           or (p.account_status = 'suspended' and p.suspended_until is not null and p.suspended_until < now()))
  ) and public.email_confirmed(auth.uid())
$$;

-- Content from trusted users and staff publishes immediately.
create or replace function public.publishes_immediately(uid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles p where p.id = uid and p.trust_level = 'trusted')
      or exists (select 1 from public.user_roles r where r.user_id = uid)
$$;

-- ---------------------------------------------------------------------
-- Profile creation when an auth user is created (works for Supabase Auth
-- and the local development auth provider alike).
-- ---------------------------------------------------------------------
create or replace function public.handle_new_auth_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  requested text := lower(coalesce(new.raw_user_meta_data ->> 'username', ''));
  final_username text;
begin
  if requested ~ '^[a-z0-9_]{3,30}$'
     and not exists (select 1 from public.profiles where username = requested) then
    final_username := requested;
  else
    final_username := 'user_' || substr(replace(new.id::text, '-', ''), 1, 10);
  end if;
  insert into public.profiles (id, username, display_name)
  values (
    new.id,
    final_username,
    coalesce(nullif(left(new.raw_user_meta_data ->> 'display_name', 80), ''), final_username)
  );
  insert into public.notification_preferences (user_id) values (new.id);
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_auth_user();
