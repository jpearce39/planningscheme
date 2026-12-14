"use client";
import { useOptimistic, useState, useTransition } from "react";
import { ArrowBigDown, ArrowBigUp } from "lucide-react";
import { voteAction } from "@/app/actions/community";
import { cn } from "@/lib/utils";

interface Props {
  contributionId: string;
  upvotes: number;
  downvotes: number;
  myVote: number | null;
  /** Viewer is the author: voting on your own content is not allowed. */
  own?: boolean;
  signedIn: boolean;
  compact?: boolean;
}

export function VoteButtons({ contributionId, upvotes, downvotes, myVote, own, signedIn, compact }: Props) {
  const [state, setState] = useState({ upvotes, downvotes, myVote: myVote ?? 0 });
  const [optimistic, setOptimistic] = useOptimistic(state);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const disabled = !signedIn || own || pending;
  const reason = !signedIn ? "Sign in to vote" : own ? "You cannot vote on your own contribution" : undefined;

  function cast(value: 1 | -1) {
    const next = optimistic.myVote === value ? 0 : value;
    setError(null);
    start(async () => {
      const up = optimistic.upvotes + (next === 1 ? 1 : 0) - (optimistic.myVote === 1 ? 1 : 0);
      const down = optimistic.downvotes + (next === -1 ? 1 : 0) - (optimistic.myVote === -1 ? 1 : 0);
      setOptimistic({ upvotes: up, downvotes: down, myVote: next });
      const res = await voteAction(contributionId, next);
      if (res.ok && res.upvotes !== undefined) setState({ upvotes: res.upvotes, downvotes: res.downvotes ?? 0, myVote: res.myVote ?? next });
      else setError(res.error ?? "Vote failed");
    });
  }

  const score = optimistic.upvotes - optimistic.downvotes;
  return (
    <div className={cn("inline-flex items-center gap-0.5", compact ? "text-xs" : "text-sm")}>
      <button
        type="button"
        onClick={() => cast(1)}
        disabled={disabled}
        aria-pressed={optimistic.myVote === 1}
        aria-label={`Useful (${optimistic.upvotes} upvotes)`}
        title={reason ?? "Mark as useful"}
        className={cn("rounded p-0.5 text-muted-foreground hover:bg-surface-muted hover:text-secondary disabled:cursor-not-allowed disabled:opacity-60", optimistic.myVote === 1 && "text-secondary")}
      >
        <ArrowBigUp className={cn(compact ? "size-4" : "size-5", optimistic.myVote === 1 && "fill-current")} />
      </button>
      <span className="min-w-5 text-center font-medium tabular-nums" aria-live="polite" title={`${optimistic.upvotes} up, ${optimistic.downvotes} down`}>
        {score}
      </span>
      <button
        type="button"
        onClick={() => cast(-1)}
        disabled={disabled}
        aria-pressed={optimistic.myVote === -1}
        aria-label={`Not useful (${optimistic.downvotes} downvotes)`}
        title={reason ?? "Mark as not useful"}
        className={cn("rounded p-0.5 text-muted-foreground hover:bg-surface-muted hover:text-danger disabled:cursor-not-allowed disabled:opacity-60", optimistic.myVote === -1 && "text-danger")}
      >
        <ArrowBigDown className={cn(compact ? "size-4" : "size-5", optimistic.myVote === -1 && "fill-current")} />
      </button>
      {error && <span role="alert" className="ml-1 text-xs text-danger">{error}</span>}
    </div>
  );
}
