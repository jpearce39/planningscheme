import type { Metadata } from "next";
import Link from "next/link";
import { requireUser, contributionBlocker } from "@/lib/auth";
import { withUserDb } from "@/lib/db";
import { listFollows, listNotifications, relevantProvisionChanges } from "@/lib/domain/engagement";
import { myContributionsWithStatus, profileContributions } from "@/lib/domain/profiles";
import { formatDate, relativeTime } from "@/lib/utils";
import { Alert, Card, PageHeader, Stat } from "@/components/ui/misc";
import { ModerationBadge, TrustedBadge } from "@/components/community/badges";

export const metadata: Metadata = { title: "Dashboard", robots: { index: false } };

export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ welcome?: string }> }) {
  const { welcome } = await searchParams;
  const user = await requireUser("/dashboard");
  const [notStatus, published, follows, changes, notes] = await withUserDb(user.id, (tx) => Promise.all([
    myContributionsWithStatus(tx, user.id),
    profileContributions(tx, user.id, 10),
    listFollows(tx, user.id),
    relevantProvisionChanges(tx, user.id),
    listNotifications(tx, user.id, { limit: 8 }),
  ]));
  const blocker = contributionBlocker(user);
  return (
    <main className="mx-auto w-full max-w-6xl space-y-6 px-4 py-8">
      <PageHeader title={`Welcome, ${user.displayName}`} description={<span className="inline-flex flex-wrap items-center gap-2">@{user.username} <TrustedBadge trust={user.trustLevel} /></span>} />
      {welcome && <Alert tone="success" title="Account created">Check your inbox for a verification link. You can read everything now and contribute once your email is verified.</Alert>}
      {blocker && <Alert tone="warning">{blocker} {!user.emailConfirmed && <Link className="underline" href="/verify-email">Resend the verification email</Link>}</Alert>}
      {user.trustLevel === "new" && !blocker && (
        <Alert tone="info">New accounts&apos; contributions are reviewed by a moderator before publication. After a few approved contributions your account can become Trusted.</Alert>
      )}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Reputation" value={user.reputation} />
        <Stat label="Awaiting or needing changes" value={notStatus.length} />
        <Stat label="Following" value={follows.length} href="/bookmarks" />
        <Stat label="Unread notifications" value={notes.filter((n) => !n.readAt).length} href="/notifications" />
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="space-y-3 p-4">
          <h2 className="font-semibold">Contributions in moderation</h2>
          {notStatus.length === 0 ? <p className="text-sm text-muted-foreground">Nothing waiting.</p> : (
            <ul className="space-y-2 text-sm">
              {notStatus.map((c) => (
                <li key={c.id} className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-1.5"><ModerationBadge status={c.status} />
                    {c.href ? <Link className="hover:underline" href={c.href}>{c.title ?? `Your ${c.kind}`}</Link> : <span>{c.title ?? c.kind}</span>}</div>
                  {c.statusReason && <p className="text-xs text-muted-foreground">Moderator note: {c.statusReason}</p>}
                  <p className="text-xs text-muted-foreground">{formatDate(c.createdAt)}</p>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card className="space-y-3 p-4">
          <h2 className="font-semibold">Changes to provisions you follow</h2>
          {changes.length === 0 ? <p className="text-sm text-muted-foreground">No amendments in the last 90 days to provisions you follow or bookmarked.</p> : (
            <ul className="space-y-2 text-sm">
              {changes.map((c) => (
                <li key={`${c.provisionId}-${c.versionLabel}`}>
                  {c.href ? <Link className="hover:underline" href={c.href}>{c.clauseNumber} {c.title}</Link> : <span>{c.clauseNumber} {c.title}</span>}
                  <p className="text-xs text-muted-foreground">{c.versionLabel}{c.amendmentCode ? ` · ${c.amendmentCode}` : ""} · {formatDate(c.publishedAt)}</p>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card className="space-y-3 p-4">
          <div className="flex items-baseline justify-between"><h2 className="font-semibold">Recent notifications</h2><Link className="text-sm underline" href="/notifications">All</Link></div>
          {notes.length === 0 ? <p className="text-sm text-muted-foreground">None yet.</p> : (
            <ul className="space-y-2 text-sm">
              {notes.map((n) => (
                <li key={n.id}>{n.link ? <Link className={n.readAt ? "hover:underline" : "font-medium hover:underline"} href={n.link}>{n.title}</Link> : n.title}
                  <span className="block text-xs text-muted-foreground">{relativeTime(n.createdAt)}</span></li>
              ))}
            </ul>
          )}
        </Card>
        <Card className="space-y-3 p-4">
          <div className="flex items-baseline justify-between"><h2 className="font-semibold">Your published contributions</h2><Link className="text-sm underline" href={`/profile/${user.username}`}>Profile</Link></div>
          {published.length === 0 ? <p className="text-sm text-muted-foreground">None yet. <Link className="underline" href="/schemes">Browse a planning scheme</Link> to start a discussion.</p> : (
            <ul className="space-y-2 text-sm">
              {published.map((c) => (
                <li key={c.id}>{c.href ? <Link className="hover:underline" href={c.href}>{c.title ?? c.kind}</Link> : c.title}
                  <span className="block text-xs text-muted-foreground">{c.kind} · score {c.voteScore} · {formatDate(c.createdAt)}</span></li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </main>
  );
}
