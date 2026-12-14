-- =====================================================================
-- PlanThread 0700: search vectors and Supabase Storage buckets
-- =====================================================================

alter table public.provisions add column search_tsv tsvector generated always as (
  setweight(to_tsvector('simple', coalesce(clause_number, '')), 'A') ||
  setweight(to_tsvector('english', coalesce(title, '')), 'A')
) stored;
create index provisions_tsv on public.provisions using gin (search_tsv);

alter table public.provision_versions add column search_tsv tsvector generated always as (
  to_tsvector('english', coalesce(content_text, ''))
) stored;
create index provision_versions_tsv_current on public.provision_versions using gin (search_tsv) where is_current;

-- Storage buckets exist only on Supabase. On plain PostgreSQL the local
-- filesystem storage adapter is used instead, so this block is skipped.
do $$
begin
  if exists (select 1 from information_schema.schemata where schema_name = 'storage')
     and exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'buckets') then
    -- Both buckets are private. Files are served only through short-lived
    -- signed URLs minted server-side after an authorisation check.
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values
      ('evidence-quarantine', 'evidence-quarantine', false, 20971520,
       array['application/pdf', 'image/png', 'image/jpeg', 'image/webp']),
      ('evidence', 'evidence', false, 20971520,
       array['application/pdf', 'image/png', 'image/jpeg', 'image/webp'])
    on conflict (id) do nothing;
  end if;
end $$;
