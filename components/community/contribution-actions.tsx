"use client";
import { useActionState, useId, useState } from "react";
import { Pencil, Trash2 } from "lucide-react";
import { deleteContributionAction, editContributionAction } from "@/app/actions/community";
import { Dialog, DialogContent, DialogTrigger, DialogClose } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/form";
import { Alert } from "@/components/ui/misc";
import type { ActionState } from "@/lib/actions";

export function EditContributionDialog({ id, title, body }: { id: string; title?: string | null; body: string }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(editContributionAction, {});
  const fid = useId();
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="ghost" size="xs"><Pencil /> Edit</Button>
      </DialogTrigger>
      <DialogContent wide title="Edit" description="Previous versions are kept and shown in the edit history.">
        {state.ok ? (
          <Alert tone="success">{state.message}</Alert>
        ) : (
          <form action={action} className="space-y-3">
            <input type="hidden" name="id" value={id} />
            {title != null && (
              <Field label="Title" htmlFor={`${fid}-t`} error={state.fieldErrors?.title}>
                <Input id={`${fid}-t`} name="title" defaultValue={title} required minLength={5} maxLength={200} />
              </Field>
            )}
            <Field label="Text" htmlFor={`${fid}-b`} error={state.fieldErrors?.body}>
              <Textarea id={`${fid}-b`} name="body" defaultValue={body} rows={8} required maxLength={20000} />
            </Field>
            {state.error && <Alert tone="danger">{state.error}</Alert>}
            <div className="flex justify-end"><Button type="submit" disabled={pending}>{pending ? "Saving…" : "Save changes"}</Button></div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function DeleteContributionButton({ id }: { id: string }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(deleteContributionAction, {});
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="xs"><Trash2 /> Delete</Button>
      </DialogTrigger>
      <DialogContent title="Delete this?" description="It will be removed from public view. The original text is retained for moderation and legal records.">
        {state.ok ? (
          <Alert tone="success">{state.message}</Alert>
        ) : (
          <form action={action} className="flex items-center justify-end gap-2">
            <input type="hidden" name="id" value={id} />
            {state.error && <p role="alert" className="mr-auto text-xs text-danger">{state.error}</p>}
            <DialogClose asChild><Button type="button" variant="outline">Cancel</Button></DialogClose>
            <Button type="submit" variant="danger" disabled={pending}>{pending ? "Deleting…" : "Delete"}</Button>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
