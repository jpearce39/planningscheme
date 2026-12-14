import type { Metadata } from "next";
import Link from "next/link";
import { requireRole } from "@/lib/auth";
import { withServiceDb } from "@/lib/db";
import { decisionsForSummaryWork } from "@/lib/domain/moderation";
import { listDecisionSources, listSummaries } from "@/lib/domain/summaries";
import { getDecision } from "@/lib/domain/decisions";
import { addDecisionSourceAction, generateSummaryAction, reviewSummaryAction } from "@/app/actions/admin";
import { aiSummariesAvailable } from "@/lib/ai/summarize";
import { SUMMARY_SECTION_KEYS, SUMMARY_SECTION_LABELS } from "@/lib/ai/grounding";
import { formatDateTime, isUuid } from "@/lib/utils";
import { ActionForm } from "@/components/ui/action-form";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui/form";
import { Alert, Badge, Card, EmptyState } from "@/components/ui/misc";

export const metadata: Metadata = { title: "Case law and summaries" };

export default async function CaseLawAdminPage({ searchParams }: { searchParams: Promise<{ decision?: string }> }) {
  const { decision } = await searchParams;
  await requireRole("admin");
  const ai = aiSummariesAvailable();
  const list = await withServiceDb((tx) => decisionsForSummaryWork(tx));
  const selected = isUuid(decision)
    ? await withServiceDb(async (tx) => {
        const d = await getDecision(tx, decision);
        return d ? { d, sources: await listDecisionSources(tx, d.id), summaries: await listSummaries(tx, d.id) } : null;
      })
    : null;

  return (
    <div className="grid gap-6 lg:grid-cols-[20rem_1fr]">
      <aside className="space-y-2">
        <h2 className="font-semibold">Published decisions</h2>
        {list.length === 0 ? <p className="text-sm text-muted-foreground">No published decisions.</p> : (
          <ul className="max-h-[70vh] space-y-1 overflow-auto text-sm">
            {list.map((d) => (
              <li key={d.id}>
                <Link aria-current={d.id === decision ? "page" : undefined} className={`block rounded px-2 py-1 hover:bg-surface-muted ${d.id === decision ? "bg-surface-muted font-medium" : ""}`} href={`/admin/case-law?decision=${d.id}`}>
                  {d.caseName}
                  <span className="block text-xs text-muted-foreground">{d.neutralCitation} · {d.sources} source(s){d.drafts ? ` · ${d.drafts} draft(s)` : ""}{d.approved ? " · summary published" : ""}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </aside>

      <div className="space-y-6">
        <Alert tone={ai ? "info" : "warning"} title={ai ? "AI-assisted summaries are enabled" : "AI-assisted summaries are disabled"}>
          {ai
            ? "Drafts are generated only from source text stored below, checked automatically for verbatim quotes and paragraph references, and published only after you approve them."
            : "Set AI_SUMMARIES_ENABLED=true and ANTHROPIC_API_KEY on the server to enable drafting. You can still store source text now."}
        </Alert>
        {!selected ? <EmptyState title="Choose a decision" /> : (
          <>
            <header>
              <h2 className="text-lg font-semibold"><Link className="hover:underline" href={`/decisions/${selected.d.id}`}>{selected.d.caseName}</Link></h2>
              <p className="text-sm text-muted-foreground">{selected.d.neutralCitation} · {selected.d.verificationStatus}</p>
            </header>

            <section className="space-y-3" aria-labelledby="sources-h">
              <h3 id="sources-h" className="font-semibold">Stored source text (administrators only)</h3>
              {selected.sources.length === 0 ? <p className="text-sm text-muted-foreground">None stored.</p> : (
                <ul className="space-y-2">
                  {selected.sources.map((s) => (
                    <li key={s.id}>
                      <Card className="flex flex-wrap items-center justify-between gap-3 p-3 text-sm">
                        <div><a className="underline" href={s.sourceUrl} target="_blank" rel="noopener noreferrer">{s.sourceUrl}</a>
                          <p className="text-xs text-muted-foreground">{s.chars.toLocaleString()} characters · stored {formatDateTime(s.retrievedAt)}{s.rightsNote ? ` · ${s.rightsNote}` : ""}</p></div>
                        {ai && (
                          <ActionForm action={generateSummaryAction} submitLabel="Generate draft" pendingLabel="Drafting… (can take a minute)" size="xs">
                            <input type="hidden" name="sourceId" value={s.id} />
                          </ActionForm>
                        )}
                      </Card>
                    </li>
                  ))}
                </ul>
              )}
              <details className="rounded-md border bg-surface p-4">
                <summary className="cursor-pointer text-sm font-medium">Store decision text</summary>
                <ActionForm action={addDecisionSourceAction} submitLabel="Store source text" className="mt-3 space-y-3">
                  <input type="hidden" name="decisionId" value={selected.d.id} />
                  <Field label="Source URL (https)" htmlFor="sourceUrl"><Input id="sourceUrl" name="sourceUrl" type="url" required defaultValue={selected.d.officialSourceUrl ?? ""} /></Field>
                  <Field label="Rights note" htmlFor="rightsNote" hint="How the text was lawfully obtained and the licence that applies."><Input id="rightsNote" name="rightsNote" required minLength={10} maxLength={1000} /></Field>
                  <Field label="Full decision text" htmlFor="text" hint="Paste the text, including paragraph numbers in square brackets. It is never shown publicly."><Textarea id="text" name="text" required minLength={500} rows={8} /></Field>
                </ActionForm>
              </details>
            </section>

            <section className="space-y-3" aria-labelledby="summaries-h">
              <h3 id="summaries-h" className="font-semibold">Summaries</h3>
              {selected.summaries.length === 0 ? <p className="text-sm text-muted-foreground">No summaries yet.</p> : selected.summaries.map((s) => {
                const issues = s.validation.issues ?? [];
                const insufficient = (s.validation as { insufficientSource?: boolean }).insufficientSource;
                const approvable = s.status === "draft" && (s.kind !== "ai_draft" || (s.validation.ok && !insufficient));
                return (
                  <Card key={s.id} className="space-y-3 p-4">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge tone={s.status === "approved" ? "success" : s.status === "rejected" ? "danger" : "warning"}>{s.status}</Badge>
                      <Badge tone="outline">{s.kind === "ai_draft" ? "AI draft" : "Human"}</Badge>
                      {s.kind === "ai_draft" && <Badge tone={s.validation.ok ? "success" : "danger"}>{s.validation.ok ? "Grounding checks passed" : "Grounding checks failed"}</Badge>}
                      <span className="text-xs text-muted-foreground">{formatDateTime(s.generatedAt)}{s.model ? ` · ${s.model}` : ""}</span>
                    </div>
                    {issues.length > 0 && <Alert tone="danger" title="Grounding issues"><ul className="list-disc pl-4">{issues.map((i, n) => <li key={n}>{i.detail}</li>)}</ul></Alert>}
                    {SUMMARY_SECTION_KEYS.map((k) => s.sections[k] ? (
                      <div key={k}><h4 className="text-sm font-medium">{SUMMARY_SECTION_LABELS[k]}</h4><p className="whitespace-pre-line text-sm">{s.sections[k]}</p></div>
                    ) : null)}
                    {s.sourceReferences.length > 0 && (
                      <details><summary className="cursor-pointer text-sm">Quotes ({s.sourceReferences.length})</summary>
                        <ul className="mt-2 space-y-1 text-sm">{s.sourceReferences.map((r, n) => <li key={n}>“{r.quote}”{r.paragraph ? ` [${r.paragraph}]` : ""}</li>)}</ul></details>
                    )}
                    {s.reviewNote && <p className="text-xs text-muted-foreground">Review note: {s.reviewNote}</p>}
                    {s.status === "draft" && (
                      <ActionForm action={reviewSummaryAction} submitLabel="Record review" size="xs" className="space-y-2 rounded border p-3">
                        <input type="hidden" name="id" value={s.id} />
                        <div className="flex flex-wrap items-end gap-2">
                          <Select aria-label="Outcome" name="outcome" className="h-7 w-auto text-xs" defaultValue={approvable ? "approved" : "rejected"}>
                            {approvable && <option value="approved">Approve and publish</option>}
                            <option value="rejected">Reject</option>
                          </Select>
                          <Input aria-label="Review note" name="reason" placeholder="Review note" className="h-7 min-w-48 flex-1 text-xs" />
                        </div>
                        {approvable && <label className="flex items-center gap-2 text-xs"><Checkbox name="confirmChecked" /> I have read this draft against the full source text and it is accurate and neutral.</label>}
                        {!approvable && <p className="text-xs text-muted-foreground">This draft failed automatic checks and can only be rejected.</p>}
                      </ActionForm>
                    )}
                  </Card>
                );
              })}
            </section>
          </>
        )}
      </div>
    </div>
  );
}
