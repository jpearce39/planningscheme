"use client";
import { useActionState, useEffect, useId, useState } from "react";
import Link from "next/link";
import { useRouter, usePathname, useSearchParams } from "next/navigation";
import { Quote } from "lucide-react";
import { createDiscussionAction } from "@/app/actions/community";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui/form";
import { Alert } from "@/components/ui/misc";
import { CATEGORY_LABELS, EVIDENCE_DESCRIPTIONS, EVIDENCE_LABELS, type EvidenceClass } from "@/lib/labels";
import type { ActionState } from "@/lib/actions";

export interface PassageAnchor {
  blockId: string;
  start: number;
  end: number;
  exact: string;
}

export interface DiscussionTarget {
  provisionId: string;
  provisionVersionId: string | null;
  provisionLabel: string;
  schemeId: string | null;
  /** Statewide provisions allow statewide or council scope; local ones council; schedules schedule. */
  provisionKind: "statewide" | "local" | "schedule";
  councils: { id: string; name: string }[];
  currentCouncilId: string | null;
}

export function DiscussionFormDialog({ target, anchor, open, onOpenChange, signedIn, blocker }: {
  target: DiscussionTarget;
  anchor: PassageAnchor | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  signedIn: boolean;
  blocker: string | null;
}) {
  const [state, action, pending] = useActionState<ActionState, FormData>(createDiscussionAction, {});
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const id = useId();
  const scopes = target.provisionKind === "statewide" ? (["statewide", "council"] as const)
    : target.provisionKind === "schedule" ? (["schedule"] as const) : (["council"] as const);
  const [scope, setScope] = useState<string>(scopes[0]);
  const [evidence, setEvidence] = useState<EvidenceClass>("unverified_report");

  useEffect(() => {
    if (state.ok && state.id && state.status === "published") {
      const next = new URLSearchParams(sp.toString());
      next.set("thread", state.id);
      next.set("tab", "discussions");
      onOpenChange(false);
      router.push(`${pathname}?${next.toString()}`, { scroll: false });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- react to a new result only
  }, [state]);

  const fe = state.fieldErrors ?? {};
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent wide title="Start a discussion" description={`On ${target.provisionLabel}. Share interpretation or experience; this is not legal advice.`}>
        {!signedIn ? (
          <div className="space-y-3 text-sm">
            <p>You need an account to start a discussion.</p>
            <div className="flex gap-2">
              <Button asChild><Link href={`/login?next=${encodeURIComponent(pathname)}`}>Sign in</Link></Button>
              <Button asChild variant="outline"><Link href="/register">Create an account</Link></Button>
            </div>
          </div>
        ) : blocker ? (
          <Alert tone="warning">{blocker}</Alert>
        ) : state.ok ? (
          <div className="space-y-3">
            <Alert tone="success" title="Thank you">{state.message}</Alert>
            {state.status !== "published" && (
              <p className="text-sm text-muted-foreground">You can see it, with its moderation status, on your <Link className="underline" href="/dashboard">dashboard</Link>.</p>
            )}
          </div>
        ) : (
          <form action={action} className="space-y-4">
            <input type="hidden" name="provisionId" value={target.provisionId} />
            {target.provisionVersionId && <input type="hidden" name="provisionVersionId" value={target.provisionVersionId} />}
            {target.schemeId && <input type="hidden" name="schemeId" value={target.schemeId} />}
            {anchor && (
              <>
                <input type="hidden" name="anchorBlockId" value={anchor.blockId} />
                <input type="hidden" name="anchorStart" value={anchor.start} />
                <input type="hidden" name="anchorEnd" value={anchor.end} />
                <input type="hidden" name="anchorExact" value={anchor.exact} />
                <figure className="rounded-md border-l-4 border-highlight-active bg-surface-muted px-3 py-2 text-sm">
                  <figcaption className="mb-1 flex items-center gap-1 text-xs font-medium text-muted-foreground"><Quote className="size-3" aria-hidden /> Selected passage</figcaption>
                  <blockquote className="font-serif italic">{anchor.exact}</blockquote>
                </figure>
              </>
            )}

            <Field label="Title" htmlFor={`${id}-title`} error={fe.title}>
              <Input id={`${id}-title`} name="title" required minLength={5} maxLength={200} aria-invalid={!!fe.title} />
            </Field>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Category" htmlFor={`${id}-category`} error={fe.category}>
                <Select id={`${id}-category`} name="category" defaultValue="practical_experience">
                  {Object.entries(CATEGORY_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </Select>
              </Field>
              <fieldset className="space-y-1.5">
                <legend className="text-sm font-medium">Scope</legend>
                <div className="flex flex-wrap gap-3 text-sm">
                  {scopes.map((s) => (
                    <label key={s} className="inline-flex items-center gap-1.5">
                      <input type="radio" name="scope" value={s} checked={scope === s} onChange={() => setScope(s)} className="accent-[var(--secondary)]" />
                      {s === "statewide" ? "Statewide provision" : s === "council" ? "Specific council(s)" : "This schedule"}
                    </label>
                  ))}
                </div>
                <p className="text-xs text-muted-foreground">
                  {scope === "statewide"
                    ? "Shown wherever this statewide provision applies, in every council."
                    : "Shown as experience with the chosen council(s) only. It will not appear as another council's interpretation."}
                </p>
              </fieldset>
            </div>

            {scope !== "statewide" && (
              <fieldset className="space-y-1.5">
                <legend className="text-sm font-medium">Council(s) this relates to</legend>
                {fe.councilIds && <p role="alert" className="text-xs text-danger">{fe.councilIds[0]}</p>}
                <div className="grid max-h-40 gap-1 overflow-y-auto rounded-md border p-2 text-sm sm:grid-cols-2">
                  {target.councils.map((c) => (
                    <label key={c.id} className="inline-flex items-center gap-1.5">
                      <Checkbox name="councilIds" value={c.id} defaultChecked={c.id === target.currentCouncilId} /> {c.name}
                    </label>
                  ))}
                </div>
              </fieldset>
            )}

            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">What supports this?</legend>
              <p className="text-xs text-muted-foreground">Evidence labels describe the support you provide, not whether you are right.</p>
              <div className="grid gap-2 sm:grid-cols-2">
                {(Object.keys(EVIDENCE_LABELS) as EvidenceClass[]).map((k) => (
                  <label key={k} className="flex cursor-pointer gap-2 rounded-md border p-2 text-sm has-[:checked]:border-secondary has-[:checked]:bg-secondary-soft">
                    <input type="radio" name="evidenceClass" value={k} checked={evidence === k} onChange={() => setEvidence(k)} className="mt-1 accent-[var(--secondary)]" />
                    <span>
                      <span className="font-medium">{EVIDENCE_LABELS[k]}</span>
                      <span className="block text-xs text-muted-foreground">{EVIDENCE_DESCRIPTIONS[k]}</span>
                    </span>
                  </label>
                ))}
              </div>
              {evidence !== "unverified_report" && (
                <Field label="Describe the evidence" htmlFor={`${id}-en`} hint="e.g. “Council RFI letter, March 2026” or the official document name. Moderators may check it." error={fe.evidenceNote}>
                  <Input id={`${id}-en`} name="evidenceNote" maxLength={2000} />
                </Field>
              )}
            </fieldset>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="When did this happen? (optional)" htmlFor={`${id}-date`} hint="Experience can become outdated as policy changes." error={fe.experienceDate}>
                <Input id={`${id}-date`} type="date" name="experienceDate" max={new Date().toISOString().slice(0, 10)} />
              </Field>
              <Field label="Supporting links (optional)" htmlFor={`${id}-links`} hint="One per line, optionally “Label | https://…”" error={fe["links.0.url"] ?? fe.links}>
                <Textarea id={`${id}-links`} name="links" rows={2} className="min-h-0" />
              </Field>
            </div>

            <Field label="Your discussion" htmlFor={`${id}-body`} error={fe.body} hint="Do not include addresses, names of private individuals, phone numbers or other personal information.">
              <Textarea id={`${id}-body`} name="body" required minLength={10} maxLength={20000} rows={7} aria-invalid={!!fe.body} />
            </Field>

            {state.error && <Alert tone="danger">{state.error}</Alert>}
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs text-muted-foreground">By posting you agree to the <Link className="underline" href="/guidelines" target="_blank">community guidelines</Link>.</p>
              <Button type="submit" disabled={pending}>{pending ? "Posting…" : "Post discussion"}</Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
