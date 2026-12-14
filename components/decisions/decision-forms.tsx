"use client";
import { useActionState, useEffect, useRef } from "react";
import { createDecisionDiscussionAction } from "@/app/actions/community";
import { linkDecisionAction, suggestCorrectionAction } from "@/app/actions/decisions";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui/form";
import { Alert } from "@/components/ui/misc";
import type { ActionState } from "@/lib/actions";
import { ProvisionPicker } from "./provision-picker";

function Status({ state }: { state: ActionState }) {
  if (state.error) return <Alert tone="danger">{state.error}</Alert>;
  if (state.ok && state.message) return <Alert tone="success">{state.message}</Alert>;
  return null;
}

function useResetOnSuccess(state: ActionState) {
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => { if (state.ok) ref.current?.reset(); }, [state]);
  return ref;
}

export function DecisionDiscussionForm({ decisionId }: { decisionId: string }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(createDecisionDiscussionAction, {});
  const ref = useResetOnSuccess(state);
  return (
    <form ref={ref} action={action} className="space-y-3">
      <input type="hidden" name="decisionId" value={decisionId} />
      <Field label="Title" htmlFor="dd-title" error={state.fieldErrors?.title}>
        <Input id="dd-title" name="title" required minLength={8} maxLength={200} />
      </Field>
      <Field label="Your discussion" htmlFor="dd-body" error={state.fieldErrors?.body}>
        <Textarea id="dd-body" name="body" required minLength={20} rows={4} />
      </Field>
      <Status state={state} />
      <Button type="submit" size="sm" disabled={pending}>{pending ? "Posting…" : "Start discussion"}</Button>
    </form>
  );
}

const CORRECTION_FIELDS = {
  case_name: "Case name", neutral_citation: "Neutral citation", decision_date: "Decision date", source: "Source link",
  red_dot: "Red Dot status", summary: "Summary", provisions: "Linked provisions", other: "Something else",
} as const;

export function SuggestCorrectionForm({ decisionId }: { decisionId: string }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(suggestCorrectionAction, {});
  const ref = useResetOnSuccess(state);
  return (
    <form ref={ref} action={action} className="space-y-3">
      <input type="hidden" name="decisionId" value={decisionId} />
      <Field label="What is wrong?" htmlFor="sc-field">
        <Select id="sc-field" name="field">{Object.entries(CORRECTION_FIELDS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>
      </Field>
      <Field label="Suggested correction and where you checked it" htmlFor="sc-suggestion" error={state.fieldErrors?.suggestion}>
        <Textarea id="sc-suggestion" name="suggestion" required minLength={5} maxLength={4000} rows={3} />
      </Field>
      <Status state={state} />
      <Button type="submit" size="sm" variant="outline" disabled={pending}>{pending ? "Sending…" : "Suggest correction"}</Button>
    </form>
  );
}

export function LinkDecisionForm({ decisionId, councils }: { decisionId: string; councils: { id: string; name: string }[] }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(linkDecisionAction, {});
  return (
    <form key={state.ok ? String(Date.now()) : "form"} action={action} className="space-y-3">
      <input type="hidden" name="decisionId" value={decisionId} />
      <ProvisionPicker label="Add provisions" />
      {councils.length > 0 && (
        <fieldset>
          <legend className="text-sm font-medium">Add councils</legend>
          <div className="mt-1 grid max-h-32 gap-1 overflow-auto rounded-md border p-2">
            {councils.map((c) => <label key={c.id} className="flex items-center gap-2 text-sm"><Checkbox name="councilIds" value={c.id} /> {c.name}</label>)}
          </div>
        </fieldset>
      )}
      <Field label="Note (optional)" htmlFor="ld-note" hint="How the decision relates to the provision.">
        <Input id="ld-note" name="note" maxLength={1000} />
      </Field>
      <Status state={state} />
      <Button type="submit" size="sm" variant="outline" disabled={pending}>{pending ? "Linking…" : "Add links"}</Button>
    </form>
  );
}
