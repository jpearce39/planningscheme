import Link from "next/link";
import { ExternalLink, History, Quote } from "lucide-react";
import type { CurrentUser } from "@/lib/auth";
import type { DiscussionDetail, ReplyItem } from "@/lib/domain/discussions";
import { contributionBlocker } from "@/lib/auth";
import { formatDate, formatDateTime, relativeTime } from "@/lib/utils";
import { PROFESSION_LABELS, type Profession } from "@/lib/labels";
import { CategoryBadge, EvidenceBadge, ModerationBadge, ScopeBadge, TrustedBadge, VerificationBadge } from "./badges";
import { VoteButtons } from "./vote-buttons";
import { UserText } from "./user-text";
import { ReplyForm } from "./reply-form";
import { ReportDialog } from "./report-dialog";
import { BookmarkButton, CopyLinkButton, FollowButton } from "./toggle-buttons";
import { DeleteContributionButton, EditContributionDialog } from "./contribution-actions";
import { Alert } from "@/components/ui/misc";
import { Attachments, type AttachmentView } from "./attachments";

function replyTree(replies: ReplyItem[]) {
  const byParent = new Map<string | null, ReplyItem[]>();
  for (const r of replies) {
    const k = r.parentReplyId;
    byParent.set(k, [...(byParent.get(k) ?? []), r]);
  }
  return byParent;
}

function ReplyNode({ r, tree, viewer, discussionId, depth }: { r: ReplyItem; tree: Map<string | null, ReplyItem[]>; viewer: CurrentUser | null; discussionId: string; depth: number }) {
  const own = viewer?.id === r.authorId;
  const kids = tree.get(r.id) ?? [];
  const blocker = contributionBlocker(viewer);
  return (
    <li className="space-y-2">
      <article id={`reply-${r.id}`} className="scroll-mt-24 rounded-md border bg-surface px-3 py-2" aria-label={`Reply by ${r.authorDisplayName}`}>
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <Link href={`/profile/${r.authorUsername}`} className="font-medium text-foreground hover:underline">{r.authorDisplayName}</Link>
          <time dateTime={new Date(r.createdAt).toISOString()} title={formatDateTime(r.createdAt)}>{relativeTime(r.createdAt)}</time>
          {r.editedAt && !r.deletedAt && <span title={`Edited ${formatDateTime(r.editedAt)}`}>(edited)</span>}
          <ModerationBadge status={r.status} />
        </div>
        {r.deletedAt ? (
          <p className="mt-1 text-sm italic text-muted-foreground">This reply was deleted by its author.</p>
        ) : (
          <UserText text={r.body} className="mt-1 text-sm" />
        )}
        {!r.deletedAt && (
          <div className="mt-1.5 flex flex-wrap items-center gap-1">
            <VoteButtons contributionId={r.id} upvotes={r.upvotes} downvotes={r.downvotes} myVote={r.myVote} own={own} signedIn={!!viewer} compact />
            {depth < 7 && r.status === "published" && <ReplyForm discussionId={discussionId} parentReplyId={r.id} signedIn={!!viewer} blocker={blocker} compact />}
            {own && <EditContributionDialog id={r.id} body={r.body} />}
            {own && <DeleteContributionButton id={r.id} />}
            {!own && <ReportDialog targetType="contribution" targetId={r.id} signedIn={!!viewer} />}
          </div>
        )}
      </article>
      {kids.length > 0 && (
        <ul className="space-y-2 border-l-2 pl-3">
          {kids.map((k) => <ReplyNode key={k.id} r={k} tree={tree} viewer={viewer} discussionId={discussionId} depth={depth + 1} />)}
        </ul>
      )}
    </li>
  );
}

export function ThreadView({ d, replies, viewer, bookmarked, following, provisionHref, attachments = [] }: {
  d: DiscussionDetail; replies: ReplyItem[]; viewer: CurrentUser | null; bookmarked: boolean; following: boolean; provisionHref: string | null; attachments?: AttachmentView[];
}) {
  const own = viewer?.id === d.authorId;
  const tree = replyTree(replies);
  const blocker = contributionBlocker(viewer);
  return (
    <div className="space-y-4">
      <article aria-labelledby="thread-title" className="space-y-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <ScopeBadge scope={d.scope} councils={d.councils} />
          <CategoryBadge value={d.category} />
          {d.scope !== "decision" && <EvidenceBadge value={d.evidenceClass} />}
          <VerificationBadge value={d.evidenceVerification} />
          <ModerationBadge status={d.status} />
        </div>
        <h2 id="thread-title" className="text-lg font-semibold leading-snug">{d.title}</h2>

        {d.status !== "published" && own && (
          <Alert tone={d.status === "pending" ? "info" : "warning"} title={d.status === "pending" ? "Awaiting moderation" : "Not public"}>
            {d.status === "pending" ? "Only you and moderators can see this until it is approved." : d.statusReason ?? "A moderator has acted on this post."}
            {d.status === "changes_requested" && " Edit the post to resubmit it."}
          </Alert>
        )}

        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          <Link href={`/profile/${d.authorUsername}`} className="font-medium text-foreground hover:underline">{d.authorDisplayName}</Link>
          <TrustedBadge trust={d.authorTrust} />
          {d.authorProfession && (
            <span title={d.authorProfessionVerified ? "Profession reviewed by a moderator. This is not a guarantee of expertise." : "Self-described"}>
              {PROFESSION_LABELS[d.authorProfession as Profession] ?? d.authorProfession}{d.authorProfessionVerified ? " (reviewed)" : " (self-described)"}
            </span>
          )}
          <span aria-hidden>·</span>
          <time dateTime={new Date(d.createdAt).toISOString()} title={formatDateTime(d.createdAt)}>{formatDate(d.createdAt)}</time>
          {d.editedAt && !d.deletedAt && <span>· edited {relativeTime(d.editedAt)} (<Link className="underline" href={`/discussions/${d.id}/history`}>history</Link>)</span>}
        </div>

        {d.decisionId && (
          <p className="text-sm">About <Link className="font-medium underline" href={`/decisions/${d.decisionId}`}>{d.decisionCaseName} {d.decisionCitation}</Link></p>
        )}
        {d.provisionClause && provisionHref && (
          <p className="text-sm text-muted-foreground">
            On <Link className="font-medium text-foreground underline" href={provisionHref}>Clause {d.provisionClause} {d.provisionTitle}</Link>
            {d.versionLabel && <> · written against version {d.versionLabel}{d.versionAmendment ? ` (${d.versionAmendment})` : ""}</>}
          </p>
        )}
        {!d.onCurrentVersion && (
          <Alert tone="info" title="Written about an earlier version">
            <span className="inline-flex items-center gap-1"><History className="size-3.5" aria-hidden /> The provision has changed since this discussion started. Check the current text before relying on it.</span>
          </Alert>
        )}

        {d.annotationExact && (
          <figure className="rounded-md border-l-4 border-highlight-active bg-surface-muted px-3 py-2">
            <figcaption className="mb-1 flex items-center gap-1 text-xs font-medium text-muted-foreground">
              <Quote className="size-3" aria-hidden /> Discussed passage
              {d.annotationStatus === "historical" && " (from an earlier version; could not be reliably located in the current text)"}
            </figcaption>
            <blockquote className="font-serif text-sm italic">{d.annotationExact}</blockquote>
          </figure>
        )}

        {d.deletedAt ? (
          <p className="text-sm italic text-muted-foreground">This discussion was deleted by its author. Replies remain for context.</p>
        ) : (
          <UserText text={d.body} />
        )}

        {(d.evidenceNote || d.links.length > 0 || d.experienceDate) && (
          <dl className="space-y-1 rounded-md border bg-surface-muted/50 px-3 py-2 text-[0.8125rem]">
            {d.evidenceNote && <div><dt className="inline font-medium">Evidence described: </dt><dd className="inline">{d.evidenceNote}</dd></div>}
            {d.experienceDate && <div><dt className="inline font-medium">Experience date: </dt><dd className="inline">{formatDate(d.experienceDate)}</dd></div>}
            {d.links.length > 0 && (
              <div>
                <dt className="font-medium">Links provided by the author</dt>
                <dd>
                  <ul className="mt-0.5 space-y-0.5">
                    {d.links.map((l) => (
                      <li key={l.id}>
                        <a href={l.url} target="_blank" rel="nofollow ugc noopener noreferrer" className="inline-flex items-center gap-1 break-all text-accent-foreground underline">
                          {l.label || l.url} <ExternalLink className="size-3 shrink-0" aria-hidden />
                        </a>
                      </li>
                    ))}
                  </ul>
                </dd>
              </div>
            )}
            <p className="pt-1 text-xs text-muted-foreground">
              Evidence labels and links are supplied by the author. {d.evidenceVerification === "source_confirmed" ? "A moderator confirmed the cited source exists and is relevant; this does not confirm the interpretation is correct." : "Sources have not been checked by a moderator."}
            </p>
          </dl>
        )}

        {!d.deletedAt && <Attachments items={attachments} contributionId={d.id} canUpload={own && !blocker} viewerId={viewer?.id ?? null} />}

        <div className="flex flex-wrap items-center gap-1.5 border-y py-2">
          <VoteButtons contributionId={d.id} upvotes={d.upvotes} downvotes={d.downvotes} myVote={d.myVote} own={own} signedIn={!!viewer} />
          <BookmarkButton type="contribution" id={d.id} initial={bookmarked} signedIn={!!viewer} size="xs" />
          <FollowButton type="contribution" id={d.id} initial={following} signedIn={!!viewer} size="xs" label="Follow thread" />
          <CopyLinkButton path={`/discussions/${d.id}`} size="xs" />
          {own && !d.deletedAt && <EditContributionDialog id={d.id} title={d.title} body={d.body} />}
          {own && !d.deletedAt && <DeleteContributionButton id={d.id} />}
          {!own && <ReportDialog targetType="contribution" targetId={d.id} signedIn={!!viewer} />}
        </div>
        <p className="text-xs text-muted-foreground">
          Community content is the author&apos;s view or experience. It is not official policy, the view of any council, or legal advice.
        </p>
      </article>

      <section aria-labelledby="replies-h" className="space-y-3">
        <h3 id="replies-h" className="text-sm font-semibold">{replies.length} {replies.length === 1 ? "reply" : "replies"}</h3>
        {replies.length > 0 && (
          <ul className="space-y-2">
            {(tree.get(null) ?? []).map((r) => <ReplyNode key={r.id} r={r} tree={tree} viewer={viewer} discussionId={d.id} depth={0} />)}
          </ul>
        )}
        {d.status === "published" && !d.deletedAt && <ReplyForm discussionId={d.id} signedIn={!!viewer} blocker={blocker} />}
      </section>
    </div>
  );
}
