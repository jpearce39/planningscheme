"use client";
import { useActionState } from "react";
import { Check } from "lucide-react";
import { acceptAnswerAction } from "@/app/actions/community";
import { Button } from "@/components/ui/button";
import type { ActionState } from "@/lib/actions";

/** Asker-only control. Pass answerId null to withdraw acceptance. */
export function AcceptAnswerButton({ questionId, answerId, accepted }: { questionId: string; answerId: string | null; accepted: boolean }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(acceptAnswerAction, {});
  return (
    <form action={action} className="inline-flex items-center gap-1">
      <input type="hidden" name="questionId" value={questionId} />
      {answerId && <input type="hidden" name="answerId" value={answerId} />}
      <Button type="submit" variant={accepted ? "outline" : "ghost"} size="xs" disabled={pending}>
        <Check /> {accepted ? "Remove acceptance" : "Accept answer"}
      </Button>
      {state.error && <span role="alert" className="text-xs text-danger">{state.error}</span>}
    </form>
  );
}
