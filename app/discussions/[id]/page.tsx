import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { withUserDb } from "@/lib/db";
import { getDiscussion, listReplies } from "@/lib/domain/discussions";
import { isBookmarked, isFollowing } from "@/lib/domain/engagement";
import { ThreadView } from "@/components/community/thread-view";
import { listAttachments } from "@/lib/domain/attachments";
import { isUuid } from "@/lib/utils";

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  if (!isUuid(id)) return { title: "Discussion not found" };
  const d = await withUserDb(null, (tx) => getDiscussion(tx, id, null));
  return d ? { title: d.title, robots: d.status === "published" ? undefined : { index: false } } : { title: "Discussion not found" };
}

export default async function DiscussionPage({ params }: Props) {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const viewer = await getCurrentUser();
  const userId = viewer?.id ?? null;
  const data = await withUserDb(userId, async (tx) => {
    const d = await getDiscussion(tx, id, userId);
    if (!d) return null;
    return {
      d,
      replies: await listReplies(tx, d.id, userId),
      attachments: await listAttachments(tx, { contributionId: d.id }),
      bookmarked: userId ? await isBookmarked(tx, userId, { type: "contribution", contributionId: d.id }) : false,
      following: userId ? await isFollowing(tx, userId, { type: "contribution", contributionId: d.id }) : false,
    };
  });
  if (!data) notFound();
  const { d } = data;

  // Link back to the provision in the scheme the discussion was written from, or statewide.
  const provisionHref = d.provisionSlug
    ? d.schemeSlug
      ? `/schemes/${d.schemeSlug}/clause/${d.provisionSlug}?thread=${d.id}`
      : d.provisionOwnerScheme ? `/schemes/${d.provisionOwnerScheme}/clause/${d.provisionSlug}?thread=${d.id}` : `/clauses/${d.provisionSlug}?thread=${d.id}`
    : null;

  return (
    <main className="mx-auto w-full max-w-3xl space-y-4 px-4 py-8">
      <nav aria-label="Breadcrumb" className="text-xs text-muted-foreground">
        {d.decisionId ? <Link className="hover:underline" href={`/decisions/${d.decisionId}`}>← {d.decisionCaseName}</Link>
          : provisionHref ? <Link className="hover:underline" href={provisionHref}>← Back to Clause {d.provisionClause} in context</Link>
          : <Link className="hover:underline" href="/">← Home</Link>}
      </nav>
      <ThreadView d={d} replies={data.replies} viewer={viewer} bookmarked={data.bookmarked} following={data.following} attachments={data.attachments} provisionHref={provisionHref} />
    </main>
  );
}
