import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ExternalLink } from "lucide-react";
import { getCurrentUser } from "@/lib/auth";
import { withUserDb } from "@/lib/db";
import { getSchemeBySlug, listSchemes, popularProvisionsForCouncil, schemeContents } from "@/lib/domain/schemes";
import { groupIntoSections } from "@/lib/provisions/sections";
import { SchemeContents } from "@/components/viewer/scheme-contents";
import { listRecentDiscussions } from "@/lib/domain/discussions";
import { isFollowing } from "@/lib/domain/engagement";
import { ViewerShell } from "@/components/viewer/viewer-shell";
import { LeftPanel } from "@/components/viewer/left-panel";
import { SchemeStatusBadges } from "@/components/viewer/scheme-status";
import { DiscussionCard } from "@/components/community/discussion-card";
import { FollowButton } from "@/components/community/toggle-buttons";
import { Alert, EmptyState, SectionHeading } from "@/components/ui/misc";
import { formatDate } from "@/lib/utils";

type Props = { params: Promise<{ scheme: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { scheme } = await params;
  const s = await withUserDb(null, (tx) => getSchemeBySlug(tx, scheme));
  return { title: s?.name ?? "Scheme not found" };
}

export default async function SchemePage({ params }: Props) {
  const { scheme: slug } = await params;
  const viewer = await getCurrentUser();
  const userId = viewer?.id ?? null;
  const data = await withUserDb(userId, async (tx) => {
    const scheme = await getSchemeBySlug(tx, slug);
    if (!scheme) return null;
    const [allSchemes, popular, discussions, following, contents] = await Promise.all([
      listSchemes(tx),
      scheme.councilId ? popularProvisionsForCouncil(tx, scheme.councilId, scheme.slug) : Promise.resolve([]),
      scheme.councilId ? listRecentDiscussions(tx, { councilId: scheme.councilId, limit: 8, userId }) : Promise.resolve([]),
      userId && scheme.councilId ? isFollowing(tx, userId, { type: "council", councilId: scheme.councilId }) : Promise.resolve(false),
      schemeContents(tx, scheme.id),
    ]);
    return { scheme, allSchemes, popular, discussions, following, sections: groupIntoSections(contents) };
  });
  if (!data) notFound();
  const { scheme } = data;

  return (
    <ViewerShell
      rightLabel="Council discussion"
      left={<LeftPanel scheme={scheme} allSchemes={data.allSchemes} currentProvisionId={null} viewer={viewer} switchHrefs={{}} />}
      center={
        <div className="mx-auto max-w-3xl space-y-6 px-4 py-6 sm:px-6">
          <header className="space-y-2">
            <SchemeStatusBadges s={scheme} />
            <h1 className="text-2xl font-semibold tracking-tight">{scheme.name}</h1>
            <p className="text-sm text-muted-foreground">
              {scheme.councilName ? <>Planning authority: <Link className="underline" href={`/councils/${scheme.councilSlug}`}>{scheme.councilName}</Link></> : scheme.authorityName}
            </p>
            <div className="flex flex-wrap gap-2">
              {scheme.councilId && <FollowButton type="council" id={scheme.councilId} initial={data.following} signedIn={!!viewer} label={`Follow ${scheme.councilName}`} />}
              {scheme.officialSourceUrl && (
                <a href={scheme.officialSourceUrl} target="_blank" rel="noopener noreferrer" className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border-strong bg-surface px-2.5 text-[0.8125rem] font-medium hover:bg-surface-muted">
                  <ExternalLink className="size-4" /> Official scheme
                </a>
              )}
            </div>
          </header>

          {scheme.isSynthetic && (
            <Alert tone="warning" title="Synthetic test scheme">
              This scheme record and all its text are fictional fixtures used to develop and test PlanThread. They are not the real {scheme.name.replace(" Planning Scheme", "")} planning scheme.
            </Alert>
          )}
          {!scheme.isSynthetic && scheme.contentStatus !== "complete" && (
            <Alert tone="info" title="Not fully imported">
              Only {scheme.contentStatus === "partial" ? "part of" : "metadata for"} this scheme is in PlanThread. Use the official scheme for anything not shown.
            </Alert>
          )}

          <dl className="grid gap-3 rounded-md border bg-surface p-4 text-sm sm:grid-cols-3">
            <div><dt className="text-xs text-muted-foreground">Provisions in PlanThread</dt><dd className="text-lg font-semibold tabular-nums">{scheme.provisionCount}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Latest amendment recorded</dt><dd>{scheme.currentAmendmentCode ?? "Not recorded"}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Last checked against source</dt><dd>{scheme.lastCheckedAt ? formatDate(scheme.lastCheckedAt) : "Never"}</dd></div>
          </dl>

          <section className="space-y-2" aria-labelledby="contents-main-h">
            <SectionHeading><span id="contents-main-h">Contents</span></SectionHeading>
            {data.sections.length ? (
              <SchemeContents schemeSlug={scheme.slug} sections={data.sections} />
            ) : <EmptyState title="No provisions imported" />}
          </section>

          {data.popular.length > 0 && (
            <section className="space-y-2" aria-labelledby="pop-h">
              <SectionHeading><span id="pop-h">Most discussed for {scheme.councilName}</span></SectionHeading>
              <ul className="space-y-1 text-sm">
                {data.popular.map((p) => (
                  <li key={p.provisionId}>
                    {p.slug ? <Link className="text-accent-foreground hover:underline" href={`/schemes/${scheme.slug}/clause/${p.slug}`}>{p.clauseNumber} {p.title}</Link> : <span>{p.clauseNumber} {p.title}</span>}
                    <span className="text-xs text-muted-foreground"> · {p.discussionCount} discussions</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      }
      right={
        <div className="space-y-3 p-3">
          <h2 className="text-sm font-semibold">Recent discussion about {scheme.councilName ?? "this scheme"}</h2>
          <p className="text-xs text-muted-foreground">Council-specific experience and interpretation. Not the council&apos;s official position.</p>
          {data.discussions.length ? data.discussions.map((d) => <DiscussionCard key={d.id} d={d} viewerId={userId} showProvision />) : <EmptyState title="No council-specific discussions yet" />}
        </div>
      }
    />
  );
}
