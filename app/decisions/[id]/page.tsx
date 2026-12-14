import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ExternalLink, Sparkles } from "lucide-react";
import { getCurrentUser, contributionBlocker } from "@/lib/auth";
import { withUserDb } from "@/lib/db";
import { approvedSummary, getDecision } from "@/lib/domain/decisions";
import { listDecisionDiscussions } from "@/lib/domain/discussions";
import { isBookmarked } from "@/lib/domain/engagement";
import { listCouncils } from "@/lib/domain/schemes";
import { SUMMARY_SECTION_KEYS, SUMMARY_SECTION_LABELS } from "@/lib/ai/grounding";
import { TRIBUNAL_LABELS } from "@/lib/citations";
import { formatDate, isUuid } from "@/lib/utils";
import { Alert, Card, EmptyState, SectionHeading } from "@/components/ui/misc";
import { DecisionVerificationBadge, ModerationBadge, RedDotBadge, SyntheticBadge } from "@/components/community/badges";
import { BookmarkButton, CopyLinkButton } from "@/components/community/toggle-buttons";
import { ReportDialog } from "@/components/community/report-dialog";
import { DiscussionCard } from "@/components/community/discussion-card";
import { UserText } from "@/components/community/user-text";
import { DecisionDiscussionForm, LinkDecisionForm, SuggestCorrectionForm } from "@/components/decisions/decision-forms";

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  if (!isUuid(id)) return { title: "Decision not found" };
  const d = await withUserDb(null, (tx) => getDecision(tx, id));
  return d ? { title: `${d.caseName} ${d.neutralCitation}` } : { title: "Decision not found" };
}

export default async function DecisionPage({ params }: Props) {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const viewer = await getCurrentUser();
  const userId = viewer?.id ?? null;
  const data = await withUserDb(userId, async (tx) => {
    const d = await getDecision(tx, id);
    if (!d) return null;
    const [summary, discussions, bookmarked, councils] = await Promise.all([
      approvedSummary(tx, d.id),
      listDecisionDiscussions(tx, d.id, userId),
      userId ? isBookmarked(tx, userId, { type: "decision", decisionId: d.id }) : false,
      listCouncils(tx),
    ]);
    return { d, summary, discussions, bookmarked, councils };
  });
  if (!data) notFound();
  const { d, summary, discussions, bookmarked, councils } = data;
  const blocker = contributionBlocker(viewer);
  const tribunal = d.tribunal === "other" && d.tribunalOther ? d.tribunalOther : TRIBUNAL_LABELS[d.tribunal as keyof typeof TRIBUNAL_LABELS] ?? d.tribunal;

  return (
    <main className="mx-auto w-full max-w-5xl space-y-6 px-4 py-8">
      <nav aria-label="Breadcrumb" className="text-xs text-muted-foreground"><Link className="hover:underline" href="/decisions">← Decisions</Link></nav>
      <header className="space-y-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {d.isSynthetic && <SyntheticBadge />}
          {d.isRedDot && <RedDotBadge />}
          <DecisionVerificationBadge value={d.verificationStatus} />
          {d.status !== "published" && <ModerationBadge status={d.status} />}
        </div>
        <h1 className="text-2xl font-semibold tracking-tight">{d.caseName}</h1>
        <p className="text-sm text-muted-foreground">{d.neutralCitation} · {tribunal}{d.decisionDate ? ` · Decided ${formatDate(d.decisionDate)}` : ""}</p>
        <div className="flex flex-wrap gap-2 pt-1">
          {d.officialSourceUrl && (
            <a href={d.officialSourceUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground hover:opacity-90">
              Read the decision at its source <ExternalLink className="size-3.5" aria-hidden />
            </a>
          )}
          {d.alternativeSourceUrl && (
            <a href={d.alternativeSourceUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 rounded-md border px-3 py-1.5 text-sm hover:bg-surface-muted">
              Alternative source <ExternalLink className="size-3.5" aria-hidden />
            </a>
          )}
          <BookmarkButton type="decision" id={d.id} initial={bookmarked} signedIn={!!viewer} />
          <CopyLinkButton path={`/decisions/${d.id}`} />
          <ReportDialog targetType="decision" targetId={d.id} signedIn={!!viewer} size="sm" />
        </div>
      </header>

      {d.status !== "published" && (
        <Alert tone="warning" title="Not published">
          Only you and moderators can see this record until it has been reviewed.{d.statusReason ? ` Moderator note: ${d.statusReason}` : ""}
        </Alert>
      )}
      {d.isRedDot && <Alert tone="info">VCAT marks Red Dot decisions as being of interest. They are not binding precedent.</Alert>}
      {d.verificationStatus === "source_checked" && (
        <p className="text-xs text-muted-foreground">
          Source checked{d.verifiedByUsername ? ` by @${d.verifiedByUsername}` : ""}{d.verifiedAt ? ` on ${formatDate(d.verifiedAt)}` : ""}: the citation and case name match the linked source.
          {d.verificationNote ? ` Note: ${d.verificationNote}` : ""}
        </p>
      )}

      <div className="grid gap-6 lg:grid-cols-[1fr_18rem]">
        <div className="space-y-6">
          {summary && (
            <Card className="space-y-3 p-5" aria-labelledby="approved-summary">
              <div className="flex flex-wrap items-center gap-2">
                <h2 id="approved-summary" className="font-semibold">Summary</h2>
                {summary.kind === "ai_draft" ? (
                  <span className="inline-flex items-center gap-1 rounded border border-secondary/40 bg-secondary-soft px-1.5 py-0.5 text-xs">
                    <Sparkles className="size-3" aria-hidden /> AI-assisted, reviewed by a moderator{summary.reviewedAt ? ` ${formatDate(summary.reviewedAt)}` : ""}
                  </span>
                ) : <span className="text-xs text-muted-foreground">Moderator-written</span>}
              </div>
              <p className="text-xs text-muted-foreground">A summary can omit nuance. It is not legal advice. Rely on the full decision.</p>
              {SUMMARY_SECTION_KEYS.map((k) => summary.sections[k] ? (
                <section key={k}>
                  <h3 className="text-sm font-medium">{SUMMARY_SECTION_LABELS[k]}</h3>
                  <p className="whitespace-pre-line text-sm leading-relaxed">{summary.sections[k]}</p>
                </section>
              ) : null)}
              {summary.sourceReferences.length > 0 && (
                <details className="text-sm">
                  <summary className="cursor-pointer font-medium">Quoted passages ({summary.sourceReferences.length})</summary>
                  <ul className="mt-2 space-y-2">
                    {summary.sourceReferences.map((r, i) => (
                      <li key={i}><blockquote className="border-l-2 pl-3 italic">“{r.quote}”</blockquote>
                        {r.paragraph && <span className="text-xs text-muted-foreground">Paragraph [{r.paragraph}]</span>}</li>
                    ))}
                  </ul>
                </details>
              )}
            </Card>
          )}
          {d.summary && (
            <Card className="space-y-2 p-5">
              <h2 className="font-semibold">Contributor&apos;s description</h2>
              <p className="text-xs text-muted-foreground">Written by {d.submittedByUsername ? <Link className="underline" href={`/profile/${d.submittedByUsername}`}>@{d.submittedByUsername}</Link> : "a member"}. Not reviewed for accuracy.</p>
              <UserText text={d.summary} className="text-sm" />
              {d.keyPrinciples.length > 0 && (
                <>
                  <h3 className="pt-2 text-sm font-medium">Key principles (as described by the contributor)</h3>
                  <ul className="list-disc space-y-1 pl-5 text-sm">{d.keyPrinciples.map((k, i) => <li key={i}>{k}</li>)}</ul>
                </>
              )}
            </Card>
          )}
          {!summary && !d.summary && (
            <EmptyState title="No summary yet">Read the full decision at its source.</EmptyState>
          )}

          <section className="space-y-3" aria-labelledby="decision-discussions">
            <SectionHeading><span id="decision-discussions">Discussions about this decision</span></SectionHeading>
            {discussions.length === 0 ? <p className="text-sm text-muted-foreground">No discussions yet.</p> : (
              <ul className="space-y-2">{discussions.map((x) => <li key={x.id}><DiscussionCard d={x} viewerId={userId} /></li>)}</ul>
            )}
            {viewer ? (blocker ? <Alert tone="warning">{blocker}</Alert> : (
              <details className="rounded-md border p-3">
                <summary className="cursor-pointer text-sm font-medium">Start a discussion about this decision</summary>
                <div className="mt-3"><DecisionDiscussionForm decisionId={d.id} /></div>
              </details>
            )) : <p className="text-sm"><Link className="underline" href={`/login?next=/decisions/${d.id}`}>Sign in</Link> to discuss this decision.</p>}
          </section>
        </div>

        <aside className="space-y-4">
          <Card className="space-y-2 p-4">
            <h2 className="font-medium">Provisions considered</h2>
            {d.provisionLinks.length === 0 ? <p className="text-sm text-muted-foreground">None linked yet.</p> : (
              <ul className="space-y-1.5 text-sm">
                {d.provisionLinks.map((p) => (
                  <li key={p.id}>
                    <Link className="hover:underline" href={p.ownerSchemeSlug ? `/schemes/${p.ownerSchemeSlug}/clause/${p.slug}?tab=caselaw` : `/clauses/${p.slug}?tab=caselaw`}>
                      {p.clauseNumber} {p.title}
                    </Link>
                    {p.note && <span className="block text-xs text-muted-foreground">{p.note}</span>}
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card className="space-y-2 p-4">
            <h2 className="font-medium">Councils</h2>
            {d.councils.length === 0 ? <p className="text-sm text-muted-foreground">None linked.</p> : (
              <ul className="space-y-1 text-sm">{d.councils.map((c) => <li key={c.slug}><Link className="hover:underline" href={`/councils/${c.slug}`}>{c.name}</Link></li>)}</ul>
            )}
          </Card>
          {viewer && !blocker && d.status === "published" && (
            <>
              <details className="rounded-md border bg-surface p-4">
                <summary className="cursor-pointer text-sm font-medium">Link to more provisions or councils</summary>
                <div className="mt-3"><LinkDecisionForm decisionId={d.id} councils={councils.map((c) => ({ id: c.id, name: c.name }))} /></div>
              </details>
              <details className="rounded-md border bg-surface p-4">
                <summary className="cursor-pointer text-sm font-medium">Suggest a correction</summary>
                <div className="mt-3"><SuggestCorrectionForm decisionId={d.id} /></div>
              </details>
            </>
          )}
          <p className="text-xs text-muted-foreground">Submitted {formatDate(d.createdAt)}{d.submittedByUsername ? <> by <Link className="underline" href={`/profile/${d.submittedByUsername}`}>@{d.submittedByUsername}</Link></> : ""}.</p>
        </aside>
      </div>
    </main>
  );
}
