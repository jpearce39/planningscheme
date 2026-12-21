import "server-only";
import type { Queryable } from "@/lib/db";
import { diffText, diffStats, type DiffSegment } from "@/lib/diff";
import { getCurrentVersion, getStatewideProvisionBySlug, type ProvisionRow, type VersionRow } from "./provisions";
import { decisionsForProvision } from "./decisions";

export interface LocalProvisionForCompare {
  id: string;
  slug: string;
  clauseNumber: string | null;
  title: string;
  provisionType: string;
  scheduleNumber: string | null;
  relationship: "schedule_to" | "local_variation_of";
  versionLabel: string | null;
  contentText: string | null;
  availability: string | null;
  sourceUrl: string | null;
  verificationStatus: string | null;
}

export interface SchemeComparison {
  scheme: { id: string; slug: string; name: string; councilId: string | null; councilName: string | null; councilSlug: string | null; isSynthetic: boolean; contentStatus: string };
  applies: boolean;
  schemeSlugForProvision: string | null;
  locals: (LocalProvisionForCompare & { diffAgainstBase: { segments: DiffSegment[]; added: number; removed: number; identical: boolean } | null; matchedBase: boolean })[];
  councilDiscussions: { id: string; title: string; category: string; evidenceClass: string; voteScore: number; createdAt: Date }[];
  councilDiscussionCount: number;
  decisions: { id: string; caseName: string; neutralCitation: string; isRedDot: boolean; verificationStatus: string }[];
}

export interface ComparisonResult {
  provision: ProvisionRow;
  statewideVersion: VersionRow | null;
  schemes: SchemeComparison[];
}

export async function compareProvision(db: Queryable, clauseSlug: string, schemeSlugs: string[]): Promise<ComparisonResult | null> {
  const provision = await getStatewideProvisionBySlug(db, clauseSlug);
  if (!provision) return null;
  const statewideVersion = await getCurrentVersion(db, provision.id);

  const schemes = await db<SchemeComparison["scheme"][]>`
    select s.id, s.slug, s.name, s.council_id, c.name as council_name, c.slug as council_slug, s.is_synthetic, s.content_status::text as content_status
    from public.planning_schemes s left join public.councils c on c.id = s.council_id
    where s.slug = any(${schemeSlugs}::text[])`;
  const ordered = schemeSlugs.map((slug) => schemes.find((s) => s.slug === slug)).filter((s): s is SchemeComparison["scheme"] => !!s);

  const out: SchemeComparison[] = [];
  for (const scheme of ordered) {
    const [sp] = await db<{ slug: string }[]>`select slug from public.scheme_provisions where scheme_id = ${scheme.id} and provision_id = ${provision.id}`;
    const locals = await db<LocalProvisionForCompare[]>`
      select p.id, p.slug, p.clause_number, p.title, p.provision_type::text as provision_type, p.schedule_number,
             case when p.provision_type in ('zone_schedule','overlay_schedule') or p.applies_to_id = ${provision.id} then 'schedule_to' else 'local_variation_of' end as relationship,
             v.version_label, v.content_text, v.availability::text as availability, v.source_url, v.verification_status::text as verification_status
      from public.provisions p
      left join public.provision_versions v on v.provision_id = p.id and v.is_current
      where p.owner_scheme_id = ${scheme.id} and p.status = 'active'
        and (p.applies_to_id = ${provision.id} or exists (
          select 1 from public.provision_relationships r
          where r.from_provision_id = p.id and r.to_provision_id = ${provision.id} and r.relationship in ('schedule_to','local_variation_of')))
      order by p.sort_key`;
    const discussions = scheme.councilId
      ? await db<SchemeComparison["councilDiscussions"]>`
          select c.id, c.title, d.category::text as category, d.evidence_class::text as evidence_class, c.vote_score, c.created_at
          from public.discussions d join public.contributions c on c.id = d.id
          join public.discussion_councils dc on dc.discussion_id = d.id and dc.council_id = ${scheme.councilId}
          where d.scope = 'council' and d.provision_id = ${provision.id} and c.status = 'published' and c.deleted_at is null
          order by c.vote_score desc, c.created_at desc limit 5`
      : [];
    const [{ n } = { n: 0 }] = scheme.councilId
      ? await db<{ n: number }[]>`
          select count(*)::int as n from public.discussions d join public.contributions c on c.id = d.id
          join public.discussion_councils dc on dc.discussion_id = d.id and dc.council_id = ${scheme.councilId}
          where d.scope = 'council' and d.provision_id = ${provision.id} and c.status = 'published' and c.deleted_at is null`
      : [{ n: 0 }];
    const decisions = scheme.councilId
      ? (await decisionsForProvision(db, provision.id, scheme.councilId, "current")).map((d) => ({
          id: d.id, caseName: d.caseName, neutralCitation: d.neutralCitation, isRedDot: d.isRedDot, verificationStatus: d.verificationStatus,
        }))
      : [];
    out.push({
      scheme,
      applies: !!sp,
      schemeSlugForProvision: sp?.slug ?? null,
      locals: locals.map((l) => ({ ...l, diffAgainstBase: null, matchedBase: false })),
      councilDiscussions: discussions,
      councilDiscussionCount: n,
      decisions,
    });
  }

  // Diff local provisions of each scheme against the first scheme's
  // equivalent (matched by type + schedule number).
  const base = out[0];
  if (base) {
    for (const other of out.slice(1)) {
      for (const l of other.locals) {
        const match = base.locals.find((b) => b.provisionType === l.provisionType && b.scheduleNumber === l.scheduleNumber && b.relationship === l.relationship);
        if (match && match.contentText != null && l.contentText != null) {
          const segments = diffText(match.contentText, l.contentText);
          l.diffAgainstBase = { segments, ...diffStats(segments) };
          l.matchedBase = true;
        }
      }
    }
  }
  return { provision, statewideVersion, schemes: out };
}
