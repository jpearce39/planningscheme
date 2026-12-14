"use client";
import { useActionState, useId } from "react";
import Link from "next/link";
import { Flag } from "lucide-react";
import { reportAction } from "@/app/actions/community";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Field, Select, Textarea } from "@/components/ui/form";
import { Alert } from "@/components/ui/misc";
import { REPORT_REASON_LABELS } from "@/lib/labels";
import type { ActionState } from "@/lib/actions";

export function ReportDialog({ targetType, targetId, signedIn, size = "xs" }: {
  targetType: "contribution" | "decision" | "attachment" | "profile"; targetId: string; signedIn: boolean; size?: "xs" | "sm";
}) {
  const [state, action, pending] = useActionState<ActionState, FormData>(reportAction, {});
  const id = useId();
  if (!signedIn) {
    return (
      <Button asChild variant="ghost" size={size}>
        <Link href="/login"><Flag /> Report</Link>
      </Button>
    );
  }
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="ghost" size={size}><Flag /> Report</Button>
      </DialogTrigger>
      <DialogContent
        title="Report content"
        description="Reports go to moderators. If this is about you or your organisation, choose “Correction or right of reply” to have your response considered."
      >
        {state.ok ? (
          <Alert tone="success">{state.message}</Alert>
        ) : (
          <form action={action} className="space-y-3">
            <input type="hidden" name="targetType" value={targetType} />
            <input type="hidden" name="targetId" value={targetId} />
            <Field label="Reason" htmlFor={`${id}-reason`} error={state.fieldErrors?.reason}>
              <Select id={`${id}-reason`} name="reason" required defaultValue="">
                <option value="" disabled>Choose a reason</option>
                {Object.entries(REPORT_REASON_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </Select>
            </Field>
            <Field label="Details (optional)" htmlFor={`${id}-details`} hint="Explain what is wrong. Do not include personal information about anyone else.">
              <Textarea id={`${id}-details`} name="details" rows={4} maxLength={4000} />
            </Field>
            {state.error && <Alert tone="danger">{state.error}</Alert>}
            <div className="flex justify-end">
              <Button type="submit" disabled={pending}>{pending ? "Sending…" : "Send report"}</Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
