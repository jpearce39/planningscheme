import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ExternalLink } from "lucide-react";
import { withUserDb } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { getCouncilBySlug, getSchemeBySlug, popularProvisionsForCouncil } from "@/lib/domain/schemes";
import { listRecentDiscussions } from "@/lib/domain/discussions";
import { listDecisions } from "@/lib/domain/decisions";
import { isFollowing } from "@/lib/domain/engagement";
import { Alert, Card, EmptyState, PageHeader, SectionHeading } from "@/components/ui/misc";
import { Button } from "@/components/ui/button";
import { DiscussionCard } from "@/components/community/discussion-card";
import { FollowButton } from "@/components/community/toggle-buttons";
import { SyntheticBadge } from "@/components/community/badges";
import { SchemeStatusBadges } from "@/components/viewer/scheme-status";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const c = await withUserDb(null, (tx) => getCouncilBySlug(tx, slug));
  return { title: c ? c.name : "Council not found" };
}

export default async function CouncilPage({ params }: Props) {
  const { slug } = await params;
  const user = await getCurrentUser();
  const data = await withUserDb(user?.id ?? null, async (tx) => {
    const council = await getCouncilBySlug(tx, slug);
    if (!council) return null;
    const [scheme, popular, discussions, decisions, following] = await Promise.all([
      council.schemeSlug ? getSchemeBySlug(tx, council.schemeSlug) : null,
      popularProvisionsForCouncil(tx, council.id, council.schemeSlug),
      listRecentDiscussions(tx, { councilId: council.id, limit: 15, userId: user?.id ?? null }),
      listDecisions(tx, { council: council.slug }, 8),
      user ? isFollowing(tx, user.id, { type: "council", councilId: council.id }) : false,
    ]);
    return { council, scheme, popular, discussions, decisions, following };
  });
  if (!data) notFound();
  const { council, scheme, popular, discussions, decisions, following } = data;

  return (
    <main className="mx-auto w-full max-w-6xl space-y-8 px-4 py-8">
      <PageHeader
        eyebrow="Council"
        title={<span className="inline-flex flex-wrap items-center gap-2">{council.name}{council.isSynthetic && <SyntheticBadge />}</span>}
        description={council.description ?? undefined}
        actions={
          <div className="flex flex-wrap gap-2">
            <FollowButton type="council" id={council.id} initial={following} signedIn={!!user} label="Follow council" />
            {council.websiteUrl && (
              <Button asChild variant="outline" size="sm">
                <a href={council.websiteUrl} target="_blank" rel="noopener noreferrer">Council website <ExternalLink aria-hidden /></a>
              </Button>
            )}
          </div>
        }
      />
      {council.isSynthetic && (
        <Alert tone="warning" title="Synthetic test council">This record is development fixture data. It is not an official council record.</Alert>
      )}

      <div className="grid gap-8 lg:grid-cols-[1fr_20rem]">
        <section aria-labelledby="council-discussions" className="space-y-3">
          <SectionHeading as="h2"><span id="council-discussions">Council-specific discussions</span></SectionHeading>
          <p className="text-sm text-muted-foreground">Discussions their authors scoped to {council.name}. Statewide discussions appear on each provision page.</p>
          {discussions.length === 0 ? (
            <EmptyState title="No council-specific discussions yet">Open a provision in this council&apos;s scheme to start one.</EmptyState>
          ) : (
            <ul className="space-y-2">
              {discussions.map((d) => <li key={d.id}><DiscussionCard d={d} viewerId={user?.id ?? null} showProvision /></li>)}
            </ul>
          )}
        </section>

        <aside className="space-y-6">
          <Card className="space-y-3 p-4">
            <h2 className="font-medium">Planning scheme</h2>
            {scheme ? (
              <>
                <Link href={`/schemes/${scheme.slug}`} className="block font-medium text-secondary hover:underline">{scheme.name}</Link>
                <SchemeStatusBadges s={scheme} />
                {scheme.officialSourceUrl && (
                  <a className="inline-flex items-center gap-1 text-sm underline" href={scheme.officialSourceUrl} target="_blank" rel="noopener noreferrer">
                    Official source <ExternalLink className="size-3.5" aria-hidden />
                  </a>
                )}
              </>
            ) : <p className="text-sm text-muted-foreground">No planning scheme is linked to this council yet.</p>}
          </Card>

          <Card className="space-y-2 p-4">
            <h2 className="font-medium">Most discussed provisions</h2>
            {popular.length === 0 ? <p className="text-sm text-muted-foreground">None yet.</p> : (
              <ul className="space-y-1 text-sm">
                {popular.map((p) => (
                  <li key={p.provisionId} className="flex justify-between gap-2">
                    {p.slug && council.schemeSlug ? (
                      <Link className="hover:underline" href={`/schemes/${council.schemeSlug}/clause/${p.slug}`}>{p.clauseNumber} {p.title}</Link>
                    ) : <span>{p.clauseNumber} {p.title}</span>}
                    <span className="tabular-nums text-muted-foreground">{p.discussionCount}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card className="space-y-2 p-4">
            <h2 className="font-medium">Decisions involving this council</h2>
            {decisions.length === 0 ? <p className="text-sm text-muted-foreground">No decisions linked yet.</p> : (
              <ul className="space-y-1.5 text-sm">
                {decisions.map((d) => (
                  <li key={d.id}><Link className="hover:underline" href={`/decisions/${d.id}`}>{d.caseName}</Link>
                    {d.neutralCitation && <span className="block text-xs text-muted-foreground">{d.neutralCitation}</span>}</li>
                ))}
              </ul>
            )}
            <Link className="text-sm underline" href={`/decisions?council=${council.slug}`}>Browse decisions</Link>
          </Card>
        </aside>
      </div>
    </main>
  );
}
