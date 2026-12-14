import Link from "next/link";
import { History, MessageSquare, Quote } from "lucide-react";
import type { DiscussionListItem } from "@/lib/domain/discussions";
import { relativeTime, truncate, pluralise, formatDate } from "@/lib/utils";
import { CategoryBadge, EvidenceBadge, ModerationBadge, ScopeBadge, TrustedBadge, VerificationBadge } from "./badges";
import { VoteButtons } from "./vote-buttons";

export function DiscussionCard({ d, viewerId, showProvision, href }: { d: DiscussionListItem; viewerId: string | null; showProvision?: boolean; href?: string }) {
  const link = href ?? `/discussions/${d.id}`;
  return (
    <article className="group rounded-md border bg-surface p-3 hover:border-border-strong" aria-labelledby={`d-${d.id}`}>
      <div className="flex flex-wrap items-center gap-1.5">
        <ScopeBadge scope={d.scope} councils={d.councils} />
        <CategoryBadge value={d.category} />
        <EvidenceBadge value={d.evidenceClass} />
        <VerificationBadge value={d.evidenceVerification} />
        <ModerationBadge status={d.status} />
        {!d.onCurrentVersion && (
          <span className="inline-flex items-center gap-1 text-[0.7rem] text-muted-foreground" title="Written about an earlier version of the provision">
            <History className="size-3" aria-hidden /> Earlier version
          </span>
        )}
      </div>
      <h3 id={`d-${d.id}`} className="mt-1.5 text-[0.9375rem] font-semibold leading-snug">
        <Link href={link} className="hover:underline">{d.title}</Link>
      </h3>
      {d.annotationExact && (
        <p className="mt-1 flex gap-1.5 border-l-2 border-highlight-active pl-2 text-[0.8125rem] italic text-muted-foreground">
          <Quote className="mt-0.5 size-3 shrink-0" aria-hidden />
          {truncate(d.annotationExact, 160)}
        </p>
      )}
      <p className="mt-1 text-[0.8125rem] leading-relaxed text-muted-foreground">{truncate(d.excerpt.replace(/\s+/g, " "), 220)}</p>
      {showProvision && d.provisionClause && (
        <p className="mt-1 text-xs text-muted-foreground">
          On <span className="font-medium text-foreground">Clause {d.provisionClause}</span> {d.provisionTitle}
        </p>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <VoteButtons contributionId={d.id} upvotes={d.upvotes} downvotes={d.downvotes} myVote={d.myVote} signedIn={!!viewerId} compact own={false} />
        <span className="inline-flex items-center gap-1"><MessageSquare className="size-3.5" aria-hidden /> {pluralise(d.childCount, "reply", "replies")}</span>
        <span>
          <Link href={`/profile/${d.authorUsername}`} className="font-medium text-foreground hover:underline">{d.authorDisplayName}</Link>
          {" "}<TrustedBadge trust={d.authorTrust} />
        </span>
        <time dateTime={new Date(d.createdAt).toISOString()} title={formatDate(d.createdAt)}>{relativeTime(d.createdAt)}</time>
        {d.experienceDate && <span>Experience: {formatDate(d.experienceDate)}</span>}
      </div>
    </article>
  );
}
