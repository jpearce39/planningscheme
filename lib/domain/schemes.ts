import "server-only";
import type { Queryable } from "@/lib/db";

export interface SchemeSummary {
  id: string;
  slug: string;
  name: string;
  schemeCode: string | null;
  authorityName: string | null;
  authorityType: string | null;
  councilId: string | null;
  councilSlug: string | null;
  councilName: string | null;
  officialSourceUrl: string | null;
  lastCheckedAt: Date | null;
  lastSyncedAt: Date | null;
  currentAmendmentCode: string | null;
  contentStatus: "not_imported" | "metadata_only" | "partial" | "complete" | "synthetic_fixture";
  metadataVerified: boolean;
  isSynthetic: boolean;
  registrySource: string | null;
  notes: string | null;
  provisionCount: number;
}

export async function listSchemes(db: Queryable, opts: { q?: string } = {}): Promise<SchemeSummary[]> {
  const q = opts.q?.trim();
  return db<SchemeSummary[]>`
    select s.id, s.slug, s.name, s.scheme_code, a.name as authority_name, a.authority_type::text as authority_type,
           s.council_id, c.slug as council_slug, c.name as council_name, s.official_source_url, s.last_checked_at,
           s.last_synced_at, s.current_amendment_code, s.content_status, s.metadata_verified, s.is_synthetic,
           s.registry_source, s.notes,
           (select count(*)::int from public.scheme_provisions sp where sp.scheme_id = s.id) as provision_count
    from public.planning_schemes s
    left join public.planning_authorities a on a.id = s.planning_authority_id
    left join public.councils c on c.id = s.council_id
    ${q ? db`where s.name ilike ${"%" + q + "%"} or c.name ilike ${"%" + q + "%"} or s.scheme_code ilike ${q + "%"}` : db``}
    order by s.name`;
}

export async function getSchemeBySlug(db: Queryable, slug: string): Promise<SchemeSummary | null> {
  const rows = await db<SchemeSummary[]>`
    select s.id, s.slug, s.name, s.scheme_code, a.name as authority_name, a.authority_type::text as authority_type,
           s.council_id, c.slug as council_slug, c.name as council_name, s.official_source_url, s.last_checked_at,
           s.last_synced_at, s.current_amendment_code, s.content_status, s.metadata_verified, s.is_synthetic,
           s.registry_source, s.notes,
           (select count(*)::int from public.scheme_provisions sp where sp.scheme_id = s.id) as provision_count
    from public.planning_schemes s
    left join public.planning_authorities a on a.id = s.planning_authority_id
    left join public.councils c on c.id = s.council_id
    where s.slug = ${slug}`;
  return rows[0] ?? null;
}

export interface NavNode {
  provisionId: string;
  slug: string;
  clauseNumber: string | null;
  title: string;
  provisionType: string;
  parentId: string | null;
  hasChildren: boolean;
  isLocal: boolean;
}

/**
 * Navigation nodes for one level of a scheme's hierarchy. A node's parent
 * is its parent provision, or for schedules, the provision it applies to.
 * Loaded lazily so whole schemes are never sent to the browser.
 */
export async function schemeNavLevel(db: Queryable, schemeId: string, parentId: string | null): Promise<NavNode[]> {
  return db<NavNode[]>`
    with nodes as (
      select p.id, sp.slug, p.clause_number, p.title, p.provision_type, sp.sort_key,
             coalesce(p.parent_id, case when p.provision_type in ('zone_schedule','overlay_schedule') then p.applies_to_id end) as nav_parent,
             p.owner_scheme_id is not null as is_local
      from public.scheme_provisions sp
      join public.provisions p on p.id = sp.provision_id
      where sp.scheme_id = ${schemeId} and p.status = 'active'
    )
    select n.id as provision_id, n.slug, n.clause_number, n.title, n.provision_type::text as provision_type,
           n.nav_parent as parent_id, n.is_local,
           exists (select 1 from nodes c where c.nav_parent = n.id) as has_children
    from nodes n
    where ${parentId ? db`n.nav_parent = ${parentId}` : db`(n.nav_parent is null or n.nav_parent not in (select id from nodes))`}
    order by n.sort_key
    limit 500`;
}

export interface ContentsNode {
  provisionId: string;
  slug: string;
  clauseNumber: string | null;
  title: string;
  isLocal: boolean;
  children: ContentsNode[];
}

/**
 * The whole contents tree of a scheme (every active provision, nested as in
 * the navigation), for the scheme's contents page. One query; a scheme has
 * roughly 1,000 to 1,600 provisions.
 */
export async function schemeContents(db: Queryable, schemeId: string): Promise<ContentsNode[]> {
  const rows = await db<{ provisionId: string; slug: string; clauseNumber: string | null; title: string; isLocal: boolean; navParent: string | null }[]>`
    select p.id as provision_id, sp.slug, p.clause_number, p.title, p.owner_scheme_id is not null as is_local,
           coalesce(p.parent_id, case when p.provision_type in ('zone_schedule','overlay_schedule') then p.applies_to_id end) as nav_parent
    from public.scheme_provisions sp
    join public.provisions p on p.id = sp.provision_id
    where sp.scheme_id = ${schemeId} and p.status = 'active'
    order by sp.sort_key
    limit 5000`;
  const byId = new Map<string, ContentsNode>();
  for (const r of rows) byId.set(r.provisionId, { provisionId: r.provisionId, slug: r.slug, clauseNumber: r.clauseNumber, title: r.title, isLocal: r.isLocal, children: [] });
  const roots: ContentsNode[] = [];
  for (const r of rows) {
    const node = byId.get(r.provisionId)!;
    const parent = r.navParent && r.navParent !== r.provisionId ? byId.get(r.navParent) : undefined;
    (parent ? parent.children : roots).push(node);
  }
  return roots;
}

/** Ancestor chain (root first) of a provision within the scheme navigation. */
export async function navAncestors(db: Queryable, provisionId: string): Promise<string[]> {
  const rows = await db<{ id: string }[]>`
    with recursive chain as (
      select p.id, coalesce(p.parent_id, case when p.provision_type in ('zone_schedule','overlay_schedule') then p.applies_to_id end) as up, 0 as depth
      from public.provisions p where p.id = ${provisionId}
      union all
      select p.id, coalesce(p.parent_id, case when p.provision_type in ('zone_schedule','overlay_schedule') then p.applies_to_id end), c.depth + 1
      from public.provisions p join chain c on p.id = c.up
      where c.depth < 12
    )
    select id from chain order by depth desc`;
  return rows.map((r) => r.id).slice(0, -1);
}

export interface CouncilSummary {
  id: string;
  slug: string;
  name: string;
  websiteUrl: string | null;
  description: string | null;
  isSynthetic: boolean;
  metadataVerified: boolean;
  schemeSlug: string | null;
  schemeName: string | null;
}

export async function listCouncils(db: Queryable): Promise<CouncilSummary[]> {
  return db<CouncilSummary[]>`
    select c.id, c.slug, c.name, c.website_url, c.description, c.is_synthetic, c.metadata_verified,
           (select s.slug from public.planning_schemes s where s.council_id = c.id order by s.name limit 1) as scheme_slug,
           (select s.name from public.planning_schemes s where s.council_id = c.id order by s.name limit 1) as scheme_name
    from public.councils c order by c.name`;
}

export async function getCouncilBySlug(db: Queryable, slug: string): Promise<CouncilSummary | null> {
  const rows = await db<CouncilSummary[]>`
    select c.id, c.slug, c.name, c.website_url, c.description, c.is_synthetic, c.metadata_verified,
           (select s.slug from public.planning_schemes s where s.council_id = c.id order by s.name limit 1) as scheme_slug,
           (select s.name from public.planning_schemes s where s.council_id = c.id order by s.name limit 1) as scheme_name
    from public.councils c where c.slug = ${slug}`;
  return rows[0] ?? null;
}

export async function popularProvisionsForCouncil(db: Queryable, councilId: string, schemeSlug: string | null) {
  return db<{ provisionId: string; clauseNumber: string | null; title: string; slug: string | null; discussionCount: number }[]>`
    select p.id as provision_id, p.clause_number, p.title,
           (select sp.slug from public.scheme_provisions sp join public.planning_schemes s on s.id = sp.scheme_id
             where sp.provision_id = p.id and s.slug = ${schemeSlug ?? ""}) as slug,
           count(*)::int as discussion_count
    from public.discussion_councils dc
    join public.discussions d on d.id = dc.discussion_id
    join public.contributions c on c.id = d.id
    join public.provisions p on p.id = d.provision_id
    where dc.council_id = ${councilId} and c.status = 'published' and c.deleted_at is null
    group by p.id order by discussion_count desc, p.sort_key limit 10`;
}
