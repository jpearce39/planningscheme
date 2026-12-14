import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CheckCircle2 } from "lucide-react";
import { contributionBlocker, getCurrentUser } from "@/lib/auth";
import { withUserDb } from "@/lib/db";
import { getQuestion, listAnswers } from "@/lib/domain/questions";
import { isFollowing } from "@/lib/domain/engagement";
import { UserText } from "@/components/community/user-text";
import { VoteButtons } from "@/components/community/vote-buttons";
import { ReplyForm } from "@/components/community/reply-form";
import { ReportDialog } from "@/components/community/report-dialog";
import { FollowButton, CopyLinkButton } from "@/components/community/toggle-buttons";
import { DeleteContributionButton, EditContributionDialog } from "@/components/community/contribution-actions";
import { ModerationBadge } from "@/components/community/badges";
import { AcceptAnswerButton } from "@/components/community/accept-answer";
import { Alert, Badge } from "@/components/ui/misc";
import { formatDate, isUuid, relativeTime } from "@/lib/utils";

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  if (!isUuid(id)) return { title: "Question not found" };
  const q = await withUserDb(null, (tx) => getQuestion(tx, id, null));
  return { title: q?.title ?? "Question not found" };
}

export default async function QuestionPage({ params }: Props) {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const viewer = await getCurrentUser();
  const userId = viewer?.id ?? null;
  const data = await withUserDb(userId, async (tx) => {
    const q = await getQuestion(tx, id, userId);
    if (!q) return null;
    return { q, answers: await listAnswers(tx, id, userId), following: userId ? await isFollowing(tx, userId, { type: "contribution", contributionId: id }) : false };
  });
  if (!data) notFound();
  const { q, answers } = data;
  const own = viewer?.id === q.authorId;
  const accepted = answers.find((a) => a.id === q.acceptedAnswerId);
  const ordered = accepted ? [accepted, ...answers.filter((a) => a.id !== accepted.id)] : answers;
  const provisionHref = q.schemeSlug ? `/schemes/${q.schemeSlug}/clause/${q.provisionSlug}?tab=questions`
    : q.provisionOwnerScheme ? `/schemes/${q.provisionOwnerScheme}/clause/${q.provisionSlug}?tab=questions` : `/clauses/${q.provisionSlug}?tab=questions`;

  return (
    <main className="mx-auto w-full max-w-3xl space-y-6 px-4 py-8">
      <nav aria-label="Breadcrumb" className="text-xs text-muted-foreground">
        <Link className="hover:underline" href={provisionHref}>← Clause {q.provisionClause} {q.provisionTitle}</Link>
      </nav>
      <article className="space-y-3" aria-labelledby="q-title">
        <div className="flex flex-wrap gap-1.5">
          <Badge tone="blue">Question</Badge>
          {q.councilName ? <Badge tone="warning">Council: {q.councilName}</Badge> : <Badge tone="teal">Statewide</Badge>}
          <ModerationBadge status={q.status} />
          {!q.onCurrentVersion && <Badge tone="neutral">Asked about an earlier version</Badge>}
        </div>
        <h1 id="q-title" className="text-xl font-semibold">{q.title}</h1>
        <p className="text-xs text-muted-foreground">
          Asked by <Link className="font-medium text-foreground hover:underline" href={`/profile/${q.authorUsername}`}>{q.authorDisplayName}</Link> · {formatDate(q.createdAt)}
        </p>
        {q.deletedAt ? <p className="italic text-muted-foreground">This question was deleted by its author.</p> : <UserText text={q.body} />}
        <div className="flex flex-wrap items-center gap-1.5 border-y py-2">
          <VoteButtons contributionId={q.id} upvotes={q.upvotes} downvotes={q.downvotes} myVote={q.myVote} own={own} signedIn={!!viewer} />
          <FollowButton type="contribution" id={q.id} initial={data.following} signedIn={!!viewer} size="xs" label="Follow question" />
          <CopyLinkButton path={`/questions/${q.id}`} size="xs" />
          {own && !q.deletedAt && <EditContributionDialog id={q.id} title={q.title} body={q.body} />}
          {own && !q.deletedAt && <DeleteContributionButton id={q.id} />}
          {!own && <ReportDialog targetType="contribution" targetId={q.id} signedIn={!!viewer} />}
        </div>
      </article>

      <section aria-labelledby="ans-h" className="space-y-3">
        <h2 id="ans-h" className="text-sm font-semibold">{answers.length} {answers.length === 1 ? "answer" : "answers"}</h2>
        <p className="text-xs text-muted-foreground">An accepted answer is the one the asker found most helpful. It is not confirmed to be legally correct.</p>
        {ordered.map((a) => {
          const isAccepted = a.id === q.acceptedAnswerId;
          const ownAnswer = viewer?.id === a.authorId;
          return (
            <article key={a.id} id={`answer-${a.id}`} className={`rounded-md border bg-surface p-3 ${isAccepted ? "border-success" : ""}`}>
              {isAccepted && <p className="mb-1 inline-flex items-center gap-1 text-xs font-medium text-success"><CheckCircle2 className="size-3.5" /> Accepted by the asker</p>}
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <Link className="font-medium text-foreground hover:underline" href={`/profile/${a.authorUsername}`}>{a.authorDisplayName}</Link>
                <span>{relativeTime(a.createdAt)}</span>
                <ModerationBadge status={a.status} />
              </div>
              {a.deletedAt ? <p className="mt-1 text-sm italic text-muted-foreground">Deleted by its author.</p> : <UserText text={a.body} className="mt-1 text-sm" />}
              {!a.deletedAt && (
                <div className="mt-2 flex flex-wrap items-center gap-1">
                  <VoteButtons contributionId={a.id} upvotes={a.upvotes} downvotes={a.downvotes} myVote={a.myVote} own={ownAnswer} signedIn={!!viewer} compact />
                  {own && a.status === "published" && <AcceptAnswerButton questionId={q.id} answerId={isAccepted ? null : a.id} accepted={isAccepted} />}
                  {ownAnswer && <EditContributionDialog id={a.id} body={a.body} />}
                  {ownAnswer && <DeleteContributionButton id={a.id} />}
                  {!ownAnswer && <ReportDialog targetType="contribution" targetId={a.id} signedIn={!!viewer} />}
                </div>
              )}
            </article>
          );
        })}
        {q.status === "published" && !q.deletedAt ? (
          <div className="space-y-2">
            <h3 className="text-sm font-medium">Your answer</h3>
            <ReplyForm questionId={q.id} signedIn={!!viewer} blocker={contributionBlocker(viewer)} />
          </div>
        ) : q.status !== "published" && own ? (
          <Alert tone="info">Answers open once a moderator approves the question.</Alert>
        ) : null}
      </section>
    </main>
  );
}
