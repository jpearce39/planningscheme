"use client";
import { useActionState, useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { Reply } from "lucide-react";
import { createAnswerAction, createReplyAction } from "@/app/actions/community";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/form";
import { Alert } from "@/components/ui/misc";
import type { ActionState } from "@/lib/actions";

/** Reply to a discussion (optionally to a specific reply), or answer a question. */
export function ReplyForm({ discussionId, questionId, parentReplyId, signedIn, blocker, compact, label }: {
  discussionId?: string; questionId?: string; parentReplyId?: string; signedIn: boolean; blocker: string | null; compact?: boolean; label?: string;
}) {
  const [state, action, pending] = useActionState<ActionState, FormData>(questionId ? createAnswerAction : createReplyAction, {});
  const [open, setOpen] = useState(!compact);
  const formRef = useRef<HTMLFormElement>(null);
  const id = useId();
  useEffect(() => {
    if (state.ok) formRef.current?.reset();
  }, [state]);

  if (!signedIn) {
    return compact ? null : (
      <p className="text-[0.8125rem] text-muted-foreground"><Link className="underline" href="/login">Sign in</Link> to {questionId ? "answer" : "reply"}.</p>
    );
  }
  if (blocker) return compact ? null : <Alert tone="warning">{blocker}</Alert>;
  if (!open) {
    return <Button variant="ghost" size="xs" onClick={() => setOpen(true)} aria-expanded={false}><Reply /> Reply</Button>;
  }
  return (
    <form ref={formRef} action={action} className="space-y-2">
      {discussionId && <input type="hidden" name="discussionId" value={discussionId} />}
      {questionId && <input type="hidden" name="questionId" value={questionId} />}
      {parentReplyId && <input type="hidden" name="parentReplyId" value={parentReplyId} />}
      <label htmlFor={id} className="sr-only">{label ?? (questionId ? "Your answer" : "Your reply")}</label>
      <Textarea id={id} name="body" rows={compact ? 3 : 4} required minLength={questionId ? 10 : 2} maxLength={20000}
        placeholder={questionId ? "Share what you know. Note any evidence or experience it is based on." : "Add to the discussion…"} />
      {state.error && <Alert tone="danger">{state.error}</Alert>}
      {state.ok && <Alert tone="success">{state.message}</Alert>}
      <div className="flex justify-end gap-2">
        {compact && <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)}>Cancel</Button>}
        <Button type="submit" size="sm" disabled={pending}>{pending ? "Posting…" : questionId ? "Post answer" : "Post reply"}</Button>
      </div>
    </form>
  );
}
