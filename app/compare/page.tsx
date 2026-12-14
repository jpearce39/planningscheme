import type { Metadata } from "next";
import Link from "next/link";
import { getCurrentUser } from "@/lib/auth";
import { withUserDb } from "@/lib/db";
import { compareProvision } from "@/lib/domain/compare";
import { listSchemes } from "@/lib/domain/schemes";
import { CATEGORY_LABELS, EVIDENCE_LABELS, type DiscussionCategory, type EvidenceClass } from "@/lib/labels";
import { Button } from "@/components/ui/button";
import { Checkbox, Input } from "@/components/ui/form";
import { Alert, Badge, Card, EmptyState, PageHeader } from "@/components/ui/misc";
import { DecisionVerificationBadge, RedDotBadge, SyntheticBadge } from "@/components/community/badges";
import { CopyLinkButton } from "@/components/community/toggle-buttons";
import { DiffView } from "@/components/viewer/diff-view";

export const metadata: Metadata = { title: "Compare councils" };

const MAX_SCHEMES = 4;

export default async function ComparePage({ searchParams }: { searchParams: Promise<{ clause?: string; schemes?: string | string[] }> }) {
  const sp = await searchParams;
  const clause = (sp.clause ?? "").trim().toLowerCase().replace(/^clause\s+/, "");
  const schemeSlugs = [...new Set((Array.isArray(sp.schemes) ? sp.schemes : (sp.schemes ?? "").split(",")).map((s) => s.trim()).filter(Boolean))].slice(0, MAX_SCHEMES);
  const user = await getCurrentUser();
  const [schemes, result] = await withUserDb(user?.id ?? null, (tx) => Promise.all([
    listSchemes(tx),
    clause && schemeSlugs.length ? compareProvision(tx, clause, schemeSlugs) : null,
  ]));
  const sharePath = clause && schemeSlugs.length ? `/compare?clause=${encodeURIComponent(clause)}&schemes=${schemeSlugs.map(encodeURIComponent).join(",")}` : null;

  return (
    <main className="mx-auto w-full max-w-7xl space-y-6 px-4 py-8">
      <PageHeader title="Compare councils"
        description="Compare how a statewide provision applies across planning schemes: local schedules, local variations, council-specific discussions and decisions. The statewide text is the same in every scheme."
        actions={sharePath ? <CopyLinkButton path={sharePath} label="Copy link to this comparison" /> : undefined} />

      <Card className="p-4">
        <form className="space-y-3" aria-label="Choose what to compare">
          <div className="max-w-xs space-y-1">
            <label htmlFor="cclause" className="text-sm font-medium">Statewide clause</label>
            <Input id="cclause" name="clause" defaultValue={clause} placeholder="e.g. 55 or 55.04" required />
          </div>
          <fieldset>
            <legend className="text-sm font-medium">Planning schemes (up to {MAX_SCHEMES})</legend>
            <div className="mt-1 grid max-h-48 gap-1 overflow-auto sm:grid-cols-2 lg:grid-cols-4">
              {schemes.map((s) => (
                <label key={s.id} className="flex items-center gap-2 text-sm">
                  <Checkbox name="schemes" value={s.slug} defaultChecked={schemeSlugs.includes(s.slug)} /> {s.name}
                </label>
              ))}
            </div>
          </fieldset>
          <Button type="submit" size="sm">Compare</Button>
        </form>
      </Card>

      {!clause || !schemeSlugs.length ? (
        <EmptyState title="Choose a clause and at least one scheme">For example, Clause 55 in two councils.</EmptyState>
      ) : !result ? (
        <EmptyState title={`No statewide provision “${clause}” found`}>Comparison works for statewide provisions. <Link className="underline" href={`/search?q=${encodeURIComponent(clause)}`}>Search for it</Link>.</EmptyState>
      ) : (
        <>
          <section aria-labelledby="statewide-h" className="space-y-2">
            <h2 id="statewide-h" className="font-semibold">
              Statewide: Clause {result.provision.clauseNumber} {result.provision.title} {result.provision.isSynthetic && <SyntheticBadge />}
            </h2>
            <p className="text-sm text-muted-foreground">
              {result.statewideVersion ? <>Same text in every scheme that includes it. <Link className="underline" href={`/clauses/${result.provision.slug}`}>Read the statewide provision</Link>.</> : "Text for this provision has not been imported."}
            </p>
          </section>
          {result.schemes.length < schemeSlugs.length && <Alert tone="warning">Some selected schemes were not found and are not shown.</Alert>}
          <div className="grid gap-4" style={{ gridTemplateColumns: `repeat(auto-fit, minmax(min(100%, 18rem), 1fr))` }}>
            {result.schemes.map((s, idx) => (
              <section key={s.scheme.id} aria-labelledby={`cmp-${s.scheme.slug}`} className="space-y-3 rounded-md border bg-surface p-4">
                <header className="space-y-1">
                  <h2 id={`cmp-${s.scheme.slug}`} className="font-semibold">
                    <Link className="hover:underline" href={`/schemes/${s.scheme.slug}`}>{s.scheme.name}</Link>
                  </h2>
                  <div className="flex flex-wrap gap-1.5">
                    {s.scheme.isSynthetic && <SyntheticBadge />}
                    {s.applies ? <Badge tone="success">Includes Clause {result.provision.clauseNumber}</Badge> : <Badge tone="warning">Not recorded in this scheme</Badge>}
                    {idx === 0 && result.schemes.length > 1 && <Badge tone="outline">Comparison base</Badge>}
                  </div>
                  {s.applies && s.schemeSlugForProvision && (
                    <Link className="text-sm underline" href={`/schemes/${s.scheme.slug}/clause/${s.schemeSlugForProvision}`}>Open in {s.scheme.councilName ?? s.scheme.name} viewer</Link>
                  )}
                </header>

                <div className="space-y-2">
                  <h3 className="text-sm font-medium">Local schedules and variations</h3>
                  {s.locals.length === 0 ? <p className="text-sm text-muted-foreground">None recorded for this clause.</p> : s.locals.map((l) => (
                    <div key={l.id} className="space-y-1.5 rounded border p-2">
                      <Link className="text-sm font-medium hover:underline" href={`/schemes/${s.scheme.slug}/clause/${l.slug}`}>{l.clauseNumber} {l.title}</Link>
                      {l.contentText == null ? <p className="text-xs text-muted-foreground">Text not imported.</p>
                        : l.diffAgainstBase ? (
                          <details>
                            <summary className="cursor-pointer text-xs">
                              {l.diffAgainstBase.identical ? "Identical to the comparison base" : `Differences from ${result.schemes[0]!.scheme.name}: +${l.diffAgainstBase.added} / −${l.diffAgainstBase.removed} words`}
                            </summary>
                            <DiffView segments={l.diffAgainstBase.segments} className="mt-2 max-h-80 overflow-auto whitespace-pre-wrap rounded border p-2 font-serif text-xs leading-relaxed" />
                          </details>
                        ) : (
                          <details>
                            <summary className="cursor-pointer text-xs">Show text{idx > 0 ? " (no matching schedule in the comparison base)" : ""}</summary>
                            <p className="mt-2 max-h-80 overflow-auto whitespace-pre-wrap font-serif text-xs leading-relaxed">{l.contentText}</p>
                          </details>
                        )}
                    </div>
                  ))}
                </div>

                <div className="space-y-1.5">
                  <h3 className="text-sm font-medium">{s.scheme.councilName ? `${s.scheme.councilName}-specific discussions` : "Council-specific discussions"} ({s.councilDiscussionCount})</h3>
                  {s.councilDiscussions.length === 0 ? <p className="text-sm text-muted-foreground">None yet.</p> : (
                    <ul className="space-y-1.5 text-sm">
                      {s.councilDiscussions.map((d) => (
                        <li key={d.id}>
                          <Link className="hover:underline" href={`/discussions/${d.id}`}>{d.title}</Link>
                          <span className="block text-xs text-muted-foreground">
                            {CATEGORY_LABELS[d.category as DiscussionCategory] ?? d.category} · {EVIDENCE_LABELS[d.evidenceClass as EvidenceClass] ?? d.evidenceClass} · score {d.voteScore}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="space-y-1.5">
                  <h3 className="text-sm font-medium">Decisions</h3>
                  {s.decisions.length === 0 ? <p className="text-sm text-muted-foreground">None linked.</p> : (
                    <ul className="space-y-1.5 text-sm">
                      {s.decisions.map((d) => (
                        <li key={d.id}>
                          <Link className="hover:underline" href={`/decisions/${d.id}`}>{d.caseName}</Link>
                          <span className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">{d.neutralCitation} {d.isRedDot && <RedDotBadge />} <DecisionVerificationBadge value={d.verificationStatus} /></span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </section>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">Council-specific discussions are interpretations or experiences their authors scoped to one council. They do not change the statewide provision and do not apply to other councils.</p>
        </>
      )}
    </main>
  );
}
