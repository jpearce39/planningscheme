"use client";
import { useActionState, useId, useState } from "react";
import Link from "next/link";
import { MessageCirclePlus, MessageSquarePlus } from "lucide-react";
import { createQuestionAction } from "@/app/actions/community";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { Alert } from "@/components/ui/misc";
import { DiscussionFormDialog, type DiscussionTarget } from "@/components/community/discussion-form";
import type { ActionState } from "@/lib/actions";

export function NewDiscussionButton({ target, signedIn, blocker }: { target: DiscussionTarget; signedIn: boolean; blocker: string | null }) {
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState(0);
  return (
    <>
      <Button size="xs" onClick={() => { setKey((k) => k + 1); setOpen(true); }}><MessageSquarePlus /> New discussion</Button>
      <DiscussionFormDialog key={key} target={target} anchor={null} open={open} onOpenChange={setOpen} signedIn={signedIn} blocker={blocker} />
    </>
  );
}

export function NewQuestionButton({ target, signedIn, blocker }: { target: DiscussionTarget; signedIn: boolean; blocker: string | null }) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState<ActionState, FormData>(createQuestionAction, {});
  const id = useId();
  return (
    <>
      <Button size="xs" onClick={() => setOpen(true)}><MessageCirclePlus /> Ask a question</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent wide title="Ask a question" description={`About ${target.provisionLabel}. Answers come from community members and are not legal advice.`}>
          {!signedIn ? (
            <p className="text-sm"><Link className="underline" href="/login">Sign in</Link> to ask a question.</p>
          ) : blocker ? (
            <Alert tone="warning">{blocker}</Alert>
          ) : state.ok ? (
            <div className="space-y-2">
              <Alert tone="success">{state.message}</Alert>
              {state.id && <Link className="text-sm underline" href={`/questions/${state.id}`}>View your question</Link>}
            </div>
          ) : (
            <form action={action} className="space-y-3">
              <input type="hidden" name="provisionId" value={target.provisionId} />
              {target.provisionVersionId && <input type="hidden" name="provisionVersionId" value={target.provisionVersionId} />}
              {target.schemeId && <input type="hidden" name="schemeId" value={target.schemeId} />}
              <Field label="Question" htmlFor={`${id}-t`} error={state.fieldErrors?.title}>
                <Input id={`${id}-t`} name="title" required minLength={5} maxLength={200} placeholder="e.g. How is the side setback measured to an eave?" />
              </Field>
              <Field label="Council (optional)" htmlFor={`${id}-c`} hint="Leave blank if the question is about the provision generally.">
                <Select id={`${id}-c`} name="councilId" defaultValue={target.currentCouncilId ?? ""}>
                  <option value="">Any council (statewide question)</option>
                  {target.councils.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </Select>
              </Field>
              <Field label="Details" htmlFor={`${id}-b`} error={state.fieldErrors?.body} hint="Do not include addresses or other personal information.">
                <Textarea id={`${id}-b`} name="body" rows={6} required minLength={10} maxLength={20000} />
              </Field>
              {state.error && <Alert tone="danger">{state.error}</Alert>}
              <div className="flex justify-end"><Button type="submit" disabled={pending}>{pending ? "Posting…" : "Post question"}</Button></div>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
