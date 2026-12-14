import type { Metadata } from "next";
import Link from "next/link";
import { requireRole } from "@/lib/auth";
import { withServiceDb } from "@/lib/db";
import { listImportJobs, listImportSources } from "@/lib/domain/moderation";
import { listSchemes } from "@/lib/domain/schemes";
import { runImportSourceAction, saveImportSourceAction, setImportSourceEnabledAction, uploadBundleAction } from "@/app/actions/admin";
import { CONTENT_STATUS_LABELS } from "@/lib/labels";
import { formatDateTime } from "@/lib/utils";
import { ActionForm } from "@/components/ui/action-form";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui/form";
import { Alert, Badge, Card, EmptyState } from "@/components/ui/misc";

export const metadata: Metadata = { title: "Schemes and imports" };

const RIGHTS_LABELS: Record<string, string> = {
  unknown: "Rights not yet assessed", metadata_only: "Metadata only", excerpts_only: "Excerpts only", full_text_permitted: "Full text permitted",
};

export default async function ImportsPage() {
  await requireRole("admin");
  const [sources, jobs, schemes] = await withServiceDb((tx) => Promise.all([listImportSources(tx), listImportJobs(tx), listSchemes(tx)]));
  return (
    <div className="space-y-8">
      <Alert tone="info" title="How content gets in">
        Sources are disabled until an administrator records the usage rights and enables them. Fetching respects robots.txt and each source&apos;s
        minimum request interval, never bypasses anti-bot controls, and stops on access restrictions. Every import is validated before it is published,
        and a failed validation publishes nothing.
      </Alert>

      <section className="space-y-3" aria-labelledby="src-h">
        <h2 id="src-h" className="font-semibold">Import sources</h2>
        {sources.length === 0 ? <EmptyState title="No import sources configured">Register a source below once you have confirmed you may use it. See docs/ingestion.md.</EmptyState> : (
          <ul className="space-y-3">
            {sources.map((s) => (
              <li key={s.id}>
                <Card className="space-y-2 p-4">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-medium">{s.name}</span>
                    <Badge tone="outline">{s.adapter}</Badge>
                    <Badge tone={s.rightsStatus === "unknown" ? "warning" : "teal"}>{RIGHTS_LABELS[s.rightsStatus] ?? s.rightsStatus}</Badge>
                    <Badge tone={s.enabled ? "success" : "neutral"}>{s.enabled ? "Enabled" : "Disabled"}</Badge>
                    {s.lastAvailable === false && <Badge tone="danger">Last check: unavailable</Badge>}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {s.baseUrl ?? "no base URL"} · min interval {s.minRequestIntervalMs} ms · last checked {s.lastCheckedAt ? formatDateTime(s.lastCheckedAt) : "never"}
                  </p>
                  {s.rightsNote && <p className="text-sm">{s.rightsNote}</p>}
                  <div className="flex flex-wrap gap-3">
                    <ActionForm action={setImportSourceEnabledAction} submitLabel={s.enabled ? "Disable" : "Enable"} size="xs" variant="outline" className="flex items-end gap-2">
                      <input type="hidden" name="id" value={s.id} />
                      <input type="hidden" name="enabled" value={s.enabled ? "false" : "true"} />
                    </ActionForm>
                    {s.enabled && (
                      <ActionForm action={runImportSourceAction} submitLabel="Run now" pendingLabel="Running…" size="xs" className="flex items-end gap-2">
                        <input type="hidden" name="source" value={s.slug} />
                        <label className="flex items-center gap-1 text-xs"><Checkbox name="dryRun" defaultChecked /> Dry run (validate only)</label>
                      </ActionForm>
                    )}
                  </div>
                </Card>
              </li>
            ))}
          </ul>
        )}
      </section>

      <details className="rounded-md border bg-surface p-4">
        <summary className="cursor-pointer text-sm font-medium">Register or update an import source</summary>
        <ActionForm action={saveImportSourceAction} submitLabel="Save source" className="mt-3 grid gap-3 sm:grid-cols-2">
          <Field label="Slug" htmlFor="is-slug"><Input id="is-slug" name="slug" required pattern="[a-z0-9-]{2,80}" /></Field>
          <Field label="Name" htmlFor="is-name"><Input id="is-name" name="name" required /></Field>
          <Field label="Adapter" htmlFor="is-adapter"><Select id="is-adapter" name="adapter"><option value="html-document">html-document (official HTML documents)</option><option value="ckan-registry">ckan-registry (scheme register CSV)</option></Select></Field>
          <Field label="Base URL (https)" htmlFor="is-base"><Input id="is-base" name="baseUrl" type="url" /></Field>
          <Field label="Rights status" htmlFor="is-rights"><Select id="is-rights" name="rightsStatus">{Object.entries(RIGHTS_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>
          <Field label="Minimum interval between requests (ms)" htmlFor="is-interval"><Input id="is-interval" name="minRequestIntervalMs" type="number" min={1000} defaultValue={2000} /></Field>
          <Field label="Rights basis (licence, permission, terms checked)" htmlFor="is-note" className="sm:col-span-2"><Input id="is-note" name="rightsNote" /></Field>
          <Field label="Adapter configuration (JSON). See docs/ingestion.md" htmlFor="is-config" className="sm:col-span-2"><Textarea id="is-config" name="config" rows={5} className="font-mono text-xs" defaultValue="{}" /></Field>
        </ActionForm>
      </details>

      <section className="space-y-3" aria-labelledby="bundle-h">
        <h2 id="bundle-h" className="font-semibold">Upload an import bundle</h2>
        <p className="text-sm text-muted-foreground">
          A JSON bundle (format in docs/ingestion.md) prepared from an authorised source. Bundles are parsed as data only: HTML is sanitised and scripts are never executed.
          Uploading the same bundle twice is detected.
        </p>
        <Card className="p-4">
          <ActionForm action={uploadBundleAction} submitLabel="Validate and import" pendingLabel="Importing…" className="space-y-3">
            <div className="space-y-1">
              <label htmlFor="bundle" className="text-sm font-medium">Bundle file (.json, max 4 MB; use the CLI for larger bundles)</label>
              <input id="bundle" name="bundle" type="file" accept="application/json,.json" required className="block text-sm" />
            </div>
            <label className="flex items-center gap-2 text-sm"><Checkbox name="dryRun" defaultChecked /> Dry run: validate and report without publishing</label>
          </ActionForm>
        </Card>
      </section>

      <section className="space-y-3" aria-labelledby="jobs-h">
        <h2 id="jobs-h" className="font-semibold">Recent import jobs</h2>
        {jobs.length === 0 ? <EmptyState title="No import jobs yet" /> : (
          <div className="relative overflow-x-auto rounded-md border bg-surface">
            <table className="w-full text-sm">
              <thead className="border-b bg-surface-muted text-left text-xs text-muted-foreground">
                <tr><th className="px-3 py-2" scope="col">Started</th><th className="px-3 py-2" scope="col">Kind</th><th className="px-3 py-2" scope="col">Status</th>
                  <th className="px-3 py-2" scope="col">Source / scheme</th><th className="px-3 py-2" scope="col">Result</th></tr>
              </thead>
              <tbody className="divide-y">
                {jobs.map((j) => {
                  const issues = Array.isArray((j.validationReport as { issues?: unknown[] }).issues) ? (j.validationReport as { issues: { severity?: string; message?: string }[] }).issues : [];
                  return (
                    <tr key={j.id} className="align-top">
                      <td className="px-3 py-2 whitespace-nowrap">{formatDateTime(j.createdAt)}<div className="text-xs text-muted-foreground">{j.trigger}{j.createdByUsername ? ` · @${j.createdByUsername}` : ""}</div></td>
                      <td className="px-3 py-2">{j.kind}</td>
                      <td className="px-3 py-2"><Badge tone={j.status === "published" ? "success" : j.status.includes("fail") ? "danger" : "neutral"}>{j.status}</Badge></td>
                      <td className="px-3 py-2">{j.sourceName ?? "Uploaded bundle"}{j.schemeName ? ` · ${j.schemeName}` : ""}</td>
                      <td className="px-3 py-2 text-xs">
                        {Object.entries(j.stats).filter(([, v]) => typeof v === "number").map(([k, v]) => `${k}: ${v}`).join(" · ") || "—"}
                        {j.errorMessage && <p className="text-danger">{j.errorMessage}</p>}
                        {issues.length > 0 && (
                          <details><summary className="cursor-pointer">{issues.length} validation issue(s)</summary>
                            <ul className="mt-1 list-disc pl-4">{issues.slice(0, 50).map((i, n) => <li key={n}>{i.severity ? `[${i.severity}] ` : ""}{i.message}</li>)}</ul></details>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="space-y-3" aria-labelledby="schemes-h">
        <h2 id="schemes-h" className="font-semibold">Scheme content status</h2>
        <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {schemes.map((s) => (
            <li key={s.id}><Card className="p-3 text-sm"><Link className="font-medium hover:underline" href={`/schemes/${s.slug}`}>{s.name}</Link>
              <div className="text-xs text-muted-foreground">{CONTENT_STATUS_LABELS[s.contentStatus]} · {s.provisionCount} provisions · synced {s.lastSyncedAt ? formatDateTime(s.lastSyncedAt) : "never"}</div></Card></li>
          ))}
        </ul>
      </section>
    </div>
  );
}
