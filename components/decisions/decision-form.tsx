"use client";
import { useActionState, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { submitDecisionAction } from "@/app/actions/decisions";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui/form";
import { Alert } from "@/components/ui/misc";
import { TRIBUNAL_LABELS } from "@/lib/citations";
import type { ActionState } from "@/lib/actions";
import { ProvisionPicker, type PickedProvision } from "./provision-picker";

export function DecisionForm({ councils, initialProvisions = [] }: { councils: { id: string; name: string }[]; initialProvisions?: PickedProvision[] }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(submitDecisionAction, {});
  const router = useRouter();
  useEffect(() => {
    if (state.ok && state.redirectTo) router.push(state.redirectTo);
  }, [state, router]);
  const fe = state.fieldErrors ?? {};
  return (
    <form action={action} className="space-y-5">
      <Alert tone="info" title="Only submit real decisions">
        Every decision must link to a source where it can be checked (for example AustLII or the tribunal&apos;s own site). Records are
        marked “Not yet source-checked” until a moderator confirms the citation against the source.
      </Alert>
      <Field label="Case name" htmlFor="caseName" error={fe.caseName}>
        <Input id="caseName" name="caseName" required maxLength={300} placeholder="As it appears in the decision" />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Neutral citation" htmlFor="neutralCitation" hint="Format: [YYYY] VCAT N" error={fe.neutralCitation}>
          <Input id="neutralCitation" name="neutralCitation" required placeholder="[YYYY] VCAT N" />
        </Field>
        <Field label="Decision date" htmlFor="decisionDate" error={fe.decisionDate}>
          <Input id="decisionDate" name="decisionDate" type="date" />
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Court or tribunal" htmlFor="tribunal" error={fe.tribunal}>
          <Select id="tribunal" name="tribunal" defaultValue="vcat">
            {Object.entries(TRIBUNAL_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </Select>
        </Field>
        <Field label="If other, name it" htmlFor="tribunalOther" error={fe.tribunalOther}>
          <Input id="tribunalOther" name="tribunalOther" maxLength={120} />
        </Field>
      </div>
      <Field label="Official source link" htmlFor="officialSourceUrl" hint="https link to the decision text" error={fe.officialSourceUrl}>
        <Input id="officialSourceUrl" name="officialSourceUrl" type="url" inputMode="url" placeholder="https://" />
      </Field>
      <Field label="Alternative source link (optional)" htmlFor="alternativeSourceUrl" error={fe.alternativeSourceUrl}>
        <Input id="alternativeSourceUrl" name="alternativeSourceUrl" type="url" inputMode="url" placeholder="https://" />
      </Field>
      <label className="flex items-start gap-2 text-sm">
        <Checkbox name="isRedDot" className="mt-0.5" />
        <span>VCAT has marked this a Red Dot decision <span className="text-muted-foreground">(of interest, not binding precedent)</span></span>
      </label>
      <Field label="Your summary (optional)" htmlFor="summary" hint="Describe what the decision says in your own words. Do not include personal information about parties or neighbours." error={fe.summary}>
        <Textarea id="summary" name="summary" rows={5} maxLength={10000} />
      </Field>
      <Field label="Key principles (optional, one per line)" htmlFor="keyPrinciples" error={fe.keyPrinciples}>
        <Textarea id="keyPrinciples" name="keyPrinciples" rows={3} />
      </Field>
      <ProvisionPicker initial={initialProvisions} label="Provisions this decision considers" />
      {councils.length > 0 && (
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Responsible authority / council (optional)</legend>
          <div className="grid max-h-40 gap-1 overflow-auto rounded-md border p-2 sm:grid-cols-2">
            {councils.map((c) => (
              <label key={c.id} className="flex items-center gap-2 text-sm"><Checkbox name="councilIds" value={c.id} /> {c.name}</label>
            ))}
          </div>
        </fieldset>
      )}
      {state.error && (
        <Alert tone="danger">
          {state.error}
          {state.id && <> <Link className="underline" href={`/decisions/${state.id}`}>View the existing record</Link></>}
        </Alert>
      )}
      {state.ok && <Alert tone="success">{state.message}</Alert>}
      <Button type="submit" disabled={pending}>{pending ? "Submitting…" : "Submit decision"}</Button>
    </form>
  );
}
