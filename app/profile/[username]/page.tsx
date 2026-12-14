import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BadgeCheck } from "lucide-react";
import { getCurrentUser } from "@/lib/auth";
import { withUserDb } from "@/lib/db";
import { getPublicProfile, profileContributions } from "@/lib/domain/profiles";
import { PROFESSION_LABELS, type Profession } from "@/lib/labels";
import { formatDate, truncate } from "@/lib/utils";
import { Badge, Card, EmptyState, Stat } from "@/components/ui/misc";
import { TrustedBadge } from "@/components/community/badges";
import { ReportDialog } from "@/components/community/report-dialog";
import { UserText } from "@/components/community/user-text";

type Props = { params: Promise<{ username: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { username } = await params;
  return { title: `@${username}` };
}

const KIND_LABEL: Record<string, string> = { discussion: "Discussion", reply: "Reply", question: "Question", answer: "Answer" };

export default async function ProfilePage({ params }: Props) {
  const { username } = await params;
  if (!/^[a-z0-9_]{3,30}$/i.test(username)) notFound();
  const viewer = await getCurrentUser();
  const data = await withUserDb(viewer?.id ?? null, async (tx) => {
    const p = await getPublicProfile(tx, username);
    if (!p) return null;
    return { p, items: p.accountStatus === "banned" ? [] : await profileContributions(tx, p.id) };
  });
  if (!data) notFound();
  const { p, items } = data;
  return (
    <main className="mx-auto w-full max-w-4xl space-y-6 px-4 py-8">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">{p.displayName}</h1>
          <p className="text-sm text-muted-foreground">@{p.username} · member since {formatDate(p.createdAt)}</p>
          <div className="flex flex-wrap gap-1.5">
            <TrustedBadge trust={p.trustLevel} />
            {p.profession && (
              <Badge tone={p.professionVerified ? "success" : "outline"} title={p.professionVerified ? "A moderator checked this profession." : "Self-declared, not verified."}>
                {p.professionVerified && <BadgeCheck className="size-3" aria-hidden />}
                {PROFESSION_LABELS[p.profession as Profession] ?? p.profession}{p.professionVerified ? " (verified)" : " (self-declared)"}
              </Badge>
            )}
            {p.accountStatus === "banned" && <Badge tone="danger">Account banned</Badge>}
          </div>
          {(p.professionDetail || p.organisation) && <p className="text-sm">{[p.professionDetail, p.organisation].filter(Boolean).join(" · ")}</p>}
        </div>
        {viewer && viewer.id !== p.id && <ReportDialog targetType="profile" targetId={p.id} signedIn size="sm" />}
        {viewer?.id === p.id && <Link className="text-sm underline" href="/settings">Edit profile</Link>}
      </header>
      {p.bio && <UserText text={p.bio} className="text-sm" />}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Reputation" value={p.reputation} />
        <Stat label="Contributions" value={p.contributionCount} />
        <Stat label="Upvotes received" value={p.helpfulVotes} />
        <Stat label="Accepted answers" value={p.acceptedAnswers} />
      </div>
      <p className="text-xs text-muted-foreground">Reputation reflects community votes and accepted answers. It is not a measure of professional expertise or of whether contributions are correct.</p>
      <section aria-labelledby="contrib-h" className="space-y-3">
        <h2 id="contrib-h" className="font-semibold">Recent contributions</h2>
        {items.length === 0 ? <EmptyState title="No published contributions" /> : (
          <ul className="space-y-2">
            {items.map((c) => (
              <li key={c.id}>
                <Card className="p-3">
                  <p className="text-xs text-muted-foreground">{KIND_LABEL[c.kind] ?? c.kind} · {formatDate(c.createdAt)} · score {c.voteScore}</p>
                  {c.href ? <Link className="font-medium hover:underline" href={c.href}>{c.title ?? "Untitled"}</Link> : <span className="font-medium">{c.title}</span>}
                  <p className="text-sm text-muted-foreground">{truncate(c.excerpt, 180)}</p>
                </Card>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
