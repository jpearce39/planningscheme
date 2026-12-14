import type { Metadata } from "next";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { withUserDb } from "@/lib/db";
import { listNotifications } from "@/lib/domain/engagement";
import { markNotificationsReadAction } from "@/app/actions/engagement";
import { relativeTime } from "@/lib/utils";
import { Card, EmptyState, PageHeader } from "@/components/ui/misc";
import { ActionForm } from "@/components/ui/action-form";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Notifications", robots: { index: false } };

export default async function NotificationsPage() {
  const user = await requireUser("/notifications");
  const items = await withUserDb(user.id, (tx) => listNotifications(tx, user.id, { limit: 100 }));
  const unread = items.filter((n) => !n.readAt).length;
  return (
    <main className="mx-auto w-full max-w-3xl space-y-6 px-4 py-8">
      <PageHeader title="Notifications" description={`${unread} unread`}
        actions={unread > 0 ? <ActionForm action={markNotificationsReadAction} submitLabel="Mark all as read" variant="outline" /> : undefined} />
      <p className="text-sm text-muted-foreground">Choose what you are notified about in <Link className="underline" href="/settings#notifications">settings</Link>.</p>
      {items.length === 0 ? <EmptyState title="No notifications yet" /> : (
        <ul className="space-y-2">
          {items.map((n) => (
            <li key={n.id}>
              <Card className={cn("flex items-start justify-between gap-3 p-3", !n.readAt && "border-secondary/50 bg-secondary-soft/40")}>
                <div className="min-w-0">
                  <p className="text-sm font-medium">{!n.readAt && <span className="sr-only">Unread: </span>}{n.link ? <Link className="hover:underline" href={n.link}>{n.title}</Link> : n.title}</p>
                  {n.body && <p className="text-sm text-muted-foreground">{n.body}</p>}
                  <p className="text-xs text-muted-foreground">{n.actorUsername ? `@${n.actorUsername} · ` : ""}{relativeTime(n.createdAt)}</p>
                </div>
                {!n.readAt && (
                  <ActionForm action={markNotificationsReadAction} submitLabel="Mark read" variant="ghost" size="xs" className="shrink-0">
                    <input type="hidden" name="id" value={n.id} />
                  </ActionForm>
                )}
              </Card>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
