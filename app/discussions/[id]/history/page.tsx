import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { withUserDb } from "@/lib/db";
import { getDiscussion, getRevisions } from "@/lib/domain/discussions";
import { diffText } from "@/lib/diff";
import { DiffView } from "@/components/viewer/diff-view";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { formatDateTime, isUuid } from "@/lib/utils";

export const metadata: Metadata = { title: "Edit history", robots: { index: false } };

export default async function HistoryPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const viewer = await getCurrentUser();
  const data = await withUserDb(viewer?.id ?? null, async (tx) => {
    const d = await getDiscussion(tx, id, viewer?.id ?? null);
    if (!d || d.deletedAt) return null;
    return { d, revisions: await getRevisions(tx, id) };
  });
  if (!data) notFound();
  const { d, revisions } = data;
  // Revisions hold the text *before* each edit; pair each with the text that replaced it.
  const versions = [{ title: d.title, body: d.body, at: d.editedAt ?? d.createdAt, label: "Current" }, ...revisions.map((r) => ({ title: r.title, body: r.body, at: r.createdAt, label: "Earlier" }))];

  return (
    <main className="mx-auto w-full max-w-3xl space-y-6 px-4 py-8">
      <PageHeader eyebrow={<Link className="hover:underline" href={`/discussions/${d.id}`}>← Back to discussion</Link>} title="Edit history" description={d.title} />
      {revisions.length === 0 ? (
        <EmptyState title="This discussion has not been edited" />
      ) : (
        <ol className="space-y-6">
          {versions.slice(0, -1).map((v, i) => {
            const prev = versions[i + 1]!;
            return (
              <li key={i} className="space-y-2">
                <h2 className="text-sm font-semibold">Edit saved {formatDateTime(v.at)}</h2>
                {prev.title !== v.title && <p className="text-sm">Title changed from “{prev.title}” to “{v.title}”.</p>}
                <DiffView segments={diffText(prev.body, v.body)} className="whitespace-pre-wrap rounded-md border bg-surface p-3 text-sm leading-relaxed" />
              </li>
            );
          })}
        </ol>
      )}
    </main>
  );
}
