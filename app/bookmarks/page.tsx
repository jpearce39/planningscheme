import type { Metadata } from "next";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { withUserDb } from "@/lib/db";
import { listBookmarks, listFollows } from "@/lib/domain/engagement";
import { formatDate } from "@/lib/utils";
import { Card, EmptyState, PageHeader, SectionHeading } from "@/components/ui/misc";

export const metadata: Metadata = { title: "Bookmarks", robots: { index: false } };

const TYPE_LABEL = { provision: "Provision", contribution: "Discussion or question", decision: "Decision" } as const;

export default async function BookmarksPage() {
  const user = await requireUser("/bookmarks");
  const [bookmarks, follows] = await withUserDb(user.id, (tx) => Promise.all([listBookmarks(tx, user.id), listFollows(tx, user.id)]));
  return (
    <main className="mx-auto w-full max-w-4xl space-y-8 px-4 py-8">
      <PageHeader title="Bookmarks and follows" description="Only you can see your bookmarks and follows." />
      <section className="space-y-3" aria-labelledby="bm-h">
        <SectionHeading><span id="bm-h">Bookmarks ({bookmarks.length})</span></SectionHeading>
        {bookmarks.length === 0 ? <EmptyState title="No bookmarks yet">Use the bookmark button on a provision, discussion or decision.</EmptyState> : (
          <ul className="space-y-2">
            {bookmarks.map((b) => (
              <li key={b.id}>
                <Card className="flex items-center justify-between gap-3 p-3">
                  <div className="min-w-0">
                    {b.href ? <Link className="font-medium hover:underline" href={b.href}>{b.title ?? "Untitled"}</Link> : <span className="font-medium">{b.title ?? "Unavailable"}</span>}
                    <p className="text-xs text-muted-foreground">{TYPE_LABEL[b.targetType]}{b.subtitle ? ` · ${b.subtitle}` : ""} · saved {formatDate(b.createdAt)}</p>
                  </div>
                </Card>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="space-y-3" aria-labelledby="fo-h">
        <SectionHeading><span id="fo-h">Following ({follows.length})</span></SectionHeading>
        {follows.length === 0 ? <EmptyState title="Not following anything">Follow councils, provisions or discussions to get notified about new activity.</EmptyState> : (
          <ul className="space-y-2">
            {follows.map((f) => (
              <li key={f.id}>
                <Card className="p-3">
                  {f.href ? <Link className="font-medium hover:underline" href={f.href}>{f.title}</Link> : <span>{f.title}</span>}
                  <p className="text-xs capitalize text-muted-foreground">{f.targetType} · since {formatDate(f.createdAt)}</p>
                </Card>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
