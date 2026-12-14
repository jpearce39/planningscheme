import "server-only";
import type { Queryable } from "@/lib/db";
import type { ProvisionType } from "@/lib/provisions/clause";

export interface ProvisionRow {
  id: string;
  ownerSchemeId: string | null;
  ownerSchemeSlug: string | null;
  ownerSchemeName: string | null;
  slug: string;
  clauseNumber: string | null;
  title: string;
  provisionType: ProvisionType;
  parentId: string | null;
  appliesToId: string | null;
  scheduleNumber: string | null;
  status: "active" | "revoked";
  isSynthetic: boolean;
}

export interface VersionRow {
  id: string;
  provisionId: string;
  versionLabel: string;
  contentHtml: string | null;
  contentText: string | null;
  contentHash: string;
  availability: "full_text" | "excerpt" | "metadata_only";
  amendmentCode: string | null;
  amendmentTitle: string | null;
  amendmentSourceUrl: string | null;
  effectiveFrom: Date | null;
  effectiveCertainty: "known" | "approximate" | "unknown";
  supersededOn: Date | null;
  isCurrent: boolean;
  publishedAt: Date | null;
  sourceUrl: string | null;
  sourceRetrievedAt: Date | null;
  verificationStatus: "unverified" | "verified" | "synthetic_fixture";
  rightsNote: string | null;
  importedAt: Date;
}

const provisionColumns = (db: Queryable) => db`
  p.id, p.owner_scheme_id, os.slug as owner_scheme_slug, os.name as owner_scheme_name, p.slug, p.clause_number,
  p.title, p.provision_type::text as provision_type, p.parent_id, p.applies_to_id, p.schedule_number,
  p.status, p.is_synthetic`;

const versionColumns = (db: Queryable) => db`
  v.id, v.provision_id, v.version_label, v.content_html, v.content_text, v.content_hash, v.availability,
  coalesce(a.code, v.amendment_code) as amendment_code, a.title as amendment_title, a.source_url as amendment_source_url,
  v.effective_from, v.effective_certainty, v.superseded_on, v.is_current, v.published_at, v.source_url,
  v.source_retrieved_at, v.verification_status, v.rights_note, v.imported_at`;

export async function getProvisionById(db: Queryable, id: string): Promise<ProvisionRow | null> {
  const rows = await db<ProvisionRow[]>`
    select ${provisionColumns(db)} from public.provisions p
    left join public.planning_schemes os on os.id = p.owner_scheme_id where p.id = ${id}`;
  return rows[0] ?? null;
}

/** Statewide provisions are addressed by slug in the null (state) namespace. */
export async function getStatewideProvisionBySlug(db: Queryable, slug: string): Promise<ProvisionRow | null> {
  const rows = await db<ProvisionRow[]>`
    select ${provisionColumns(db)} from public.provisions p
    left join public.planning_schemes os on os.id = p.owner_scheme_id
    where p.owner_scheme_id is null and p.slug = ${slug}`;
  return rows[0] ?? null;
}

export interface SchemeProvisionContext {
  schemeProvisionId: string;
  schemeSlug: string;
  hasLocalVariation: boolean;
  lastSeenAt: Date;
  provision: ProvisionRow;
}

export async function getSchemeProvision(db: Queryable, schemeId: string, slug: string): Promise<SchemeProvisionContext | null> {
  const rows = await db<(ProvisionRow & { schemeProvisionId: string; schemeSlug: string; hasLocalVariation: boolean; lastSeenAt: Date })[]>`
    select sp.id as scheme_provision_id, s.slug as scheme_slug, sp.has_local_variation, sp.last_seen_at,
           ${provisionColumns(db)}
    from public.scheme_provisions sp
    join public.planning_schemes s on s.id = sp.scheme_id
    join public.provisions p on p.id = sp.provision_id
    left join public.planning_schemes os on os.id = p.owner_scheme_id
    where sp.scheme_id = ${schemeId} and sp.slug = ${slug}`;
  const r = rows[0];
  if (!r) return null;
  const { schemeProvisionId, schemeSlug, hasLocalVariation, lastSeenAt, ...provision } = r;
  return { schemeProvisionId, schemeSlug, hasLocalVariation, lastSeenAt, provision };
}

export async function getCurrentVersion(db: Queryable, provisionId: string): Promise<VersionRow | null> {
  const rows = await db<VersionRow[]>`
    select ${versionColumns(db)} from public.provision_versions v
    left join public.amendments a on a.id = v.amendment_id
    where v.provision_id = ${provisionId} and v.is_current`;
  return rows[0] ?? null;
}

export async function getVersion(db: Queryable, versionId: string): Promise<VersionRow | null> {
  const rows = await db<VersionRow[]>`
    select ${versionColumns(db)} from public.provision_versions v
    left join public.amendments a on a.id = v.amendment_id
    where v.id = ${versionId}`;
  return rows[0] ?? null;
}

export type VersionListItem = Omit<VersionRow, "contentHtml" | "contentText">;

export async function listVersions(db: Queryable, provisionId: string): Promise<VersionListItem[]> {
  return db<VersionListItem[]>`
    select v.id, v.provision_id, v.version_label, v.content_hash, v.availability,
           coalesce(a.code, v.amendment_code) as amendment_code, a.title as amendment_title, a.source_url as amendment_source_url,
           v.effective_from, v.effective_certainty, v.superseded_on, v.is_current, v.published_at, v.source_url,
           v.source_retrieved_at, v.verification_status, v.rights_note, v.imported_at
    from public.provision_versions v
    left join public.amendments a on a.id = v.amendment_id
    where v.provision_id = ${provisionId} and v.published_at is not null
    order by v.published_at desc, v.imported_at desc`;
}

export interface RelatedProvision {
  id: string;
  slug: string;
  schemeSlug: string | null; // slug within the viewing scheme, when it applies there
  clauseNumber: string | null;
  title: string;
  provisionType: ProvisionType;
  relationship: string;
  direction: "outgoing" | "incoming" | "child" | "parent";
  ownerSchemeName: string | null;
}

/** Parent, children, schedules (in this scheme) and explicit relationships. */
export async function relatedProvisions(db: Queryable, provisionId: string, schemeId: string | null): Promise<RelatedProvision[]> {
  return db<RelatedProvision[]>`
    with rel as (
      select p.id, 'parent'::text as relationship, 'parent'::text as direction
        from public.provisions p where p.id = (select parent_id from public.provisions where id = ${provisionId})
      union all
      select p.id, 'child', 'child' from public.provisions p where p.parent_id = ${provisionId} and p.status = 'active'
      union all
      select r.to_provision_id, r.relationship::text, 'outgoing' from public.provision_relationships r where r.from_provision_id = ${provisionId}
      union all
      select r.from_provision_id, r.relationship::text, 'incoming' from public.provision_relationships r where r.to_provision_id = ${provisionId}
      union all
      select p.id, 'schedule_to', 'incoming' from public.provisions p
        where p.applies_to_id = ${provisionId} and p.provision_type in ('zone_schedule','overlay_schedule')
      union all
      select p.applies_to_id, 'schedule_to', 'outgoing' from public.provisions p
        where p.id = ${provisionId} and p.applies_to_id is not null
    )
    select distinct on (p.id, rel.relationship) p.id, p.slug,
           ${schemeId ? db`(select sp.slug from public.scheme_provisions sp where sp.provision_id = p.id and sp.scheme_id = ${schemeId})` : db`null::text`} as scheme_slug,
           p.clause_number, p.title, p.provision_type::text as provision_type, rel.relationship, rel.direction,
           os.name as owner_scheme_name
    from rel join public.provisions p on p.id = rel.id
    left join public.planning_schemes os on os.id = p.owner_scheme_id
    where ${schemeId
      ? db`(p.owner_scheme_id is null or p.owner_scheme_id = ${schemeId})`
      : db`true`}
    order by p.id, rel.relationship`;
}

/** Schedules (owned by the given scheme) that apply to a provision. */
export async function schedulesFor(db: Queryable, provisionId: string, schemeId: string) {
  return db<{ id: string; slug: string; clauseNumber: string | null; title: string; scheduleNumber: string | null }[]>`
    select p.id, sp.slug, p.clause_number, p.title, p.schedule_number
    from public.provisions p
    join public.scheme_provisions sp on sp.provision_id = p.id and sp.scheme_id = ${schemeId}
    where p.owner_scheme_id = ${schemeId}
      and p.provision_type in ('zone_schedule','overlay_schedule')
      and (p.applies_to_id = ${provisionId} or exists (
        select 1 from public.provision_relationships r
        where r.from_provision_id = p.id and r.to_provision_id = ${provisionId} and r.relationship = 'schedule_to'))
    order by p.sort_key`;
}

/** Schemes in which a provision applies (for statewide provisions). */
export async function schemesApplying(db: Queryable, provisionId: string) {
  return db<{ schemeId: string; schemeSlug: string; schemeName: string; slug: string; isSynthetic: boolean }[]>`
    select s.id as scheme_id, s.slug as scheme_slug, s.name as scheme_name, sp.slug, s.is_synthetic
    from public.scheme_provisions sp join public.planning_schemes s on s.id = sp.scheme_id
    where sp.provision_id = ${provisionId} order by s.name`;
}

export interface AnnotationMarker {
  id: string;
  blockId: string;
  exact: string;
  startOffset: number;
  endOffset: number;
  status: "anchored" | "migrated" | "historical";
  discussionId: string | null;
  discussionTitle: string | null;
  discussionStatus: string | null;
  migratedFromVersionId: string | null;
}

/**
 * Annotations to display on a version: those made against it, and those
 * reliably migrated onto it from earlier versions (the discussion stays
 * linked to the original annotation and version).
 */
export async function annotationsForVersion(db: Queryable, versionId: string): Promise<AnnotationMarker[]> {
  return db<AnnotationMarker[]>`
    select an.id, an.block_id, an.exact, an.start_offset, an.end_offset, an.status,
           d.id as discussion_id, c.title as discussion_title, c.status as discussion_status,
           orig.provision_version_id as migrated_from_version_id
    from public.annotations an
    left join public.annotations orig on orig.id = an.migrated_from_id
    left join public.discussions d on d.annotation_id = coalesce(an.migrated_from_id, an.id)
    left join public.contributions c on c.id = d.id
    where an.provision_version_id = ${versionId}
      and (d.id is null or c.deleted_at is null)
    order by an.start_offset`;
}

export async function amendmentsForProvision(db: Queryable, provisionId: string) {
  return db<{ code: string; title: string | null; gazettalDate: Date | null; dateCertainty: string; sourceUrl: string | null; isSynthetic: boolean }[]>`
    select distinct a.code, a.title, a.gazettal_date, a.date_certainty, a.source_url, a.is_synthetic
    from public.provision_versions v join public.amendments a on a.id = v.amendment_id
    where v.provision_id = ${provisionId} and v.published_at is not null
    order by a.gazettal_date desc nulls last, a.code`;
}

export interface ProvisionPick {
  id: string;
  clauseNumber: string | null;
  title: string;
  ownerSchemeName: string | null;
  provisionType: string;
}

/** Small lookup used by provision pickers (e.g. linking a decision to provisions). */
export async function pickProvisions(db: Queryable, q: string, limit = 15): Promise<ProvisionPick[]> {
  const term = q.trim();
  if (!term) return [];
  return db<ProvisionPick[]>`
    select p.id, p.clause_number, p.title, os.name as owner_scheme_name, p.provision_type::text as provision_type
    from public.provisions p left join public.planning_schemes os on os.id = p.owner_scheme_id
    where p.status = 'active' and (p.clause_number like ${term + "%"} or p.title ilike ${"%" + term + "%"})
    order by (p.clause_number = ${term}) desc, p.owner_scheme_id nulls first, p.sort_key limit ${limit}`;
}
