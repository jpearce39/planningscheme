import Link from "next/link";
import { ArrowRight, BookOpenText, Columns3, Gavel, Highlighter, Search, Users } from "lucide-react";
import { getCurrentUser } from "@/lib/auth";
import { withUserDb } from "@/lib/db";
import { listSchemes } from "@/lib/domain/schemes";
import { listRecentDiscussions } from "@/lib/domain/discussions";
import { listDecisions } from "@/lib/domain/decisions";
import { getSiteStatus } from "@/lib/domain/site";
import { DiscussionCard } from "@/components/community/discussion-card";
import { SyntheticBadge } from "@/components/community/badges";
import { Button } from "@/components/ui/button";
import { Card, EmptyState, SectionHeading } from "@/components/ui/misc";
import { EVIDENCE_DESCRIPTIONS, EVIDENCE_LABELS, type EvidenceClass } from "@/lib/labels";
import { EvidenceBadge } from "@/components/community/badges";
import { formatDate } from "@/lib/utils";

export default async function HomePage() {
  const user = await getCurrentUser();
  const status = await getSiteStatus();
  const data = status.databaseReachable
    ? await withUserDb(user?.id ?? null, async (tx) => ({
        schemes: await listSchemes(tx),
        discussions: await listRecentDiscussions(tx, { limit: 5, userId: user?.id ?? null }),
        decisions: await listDecisions(tx, {}, 4),
      }))
    : { schemes: [], discussions: [], decisions: [] };

  return (
    <main className="mx-auto w-full max-w-6xl space-y-12 px-4 py-10">
      <section className="grid gap-8 lg:grid-cols-[1.4fr_1fr] lg:items-center">
        <div className="space-y-5">
          <p className="text-xs font-semibold uppercase tracking-wider text-secondary">Victorian planning schemes</p>
          <h1 className="text-3xl font-semibold leading-tight tracking-tight sm:text-4xl">
            Understand the rules.<br />
            <span className="text-secondary">Discuss the interpretation.</span>
          </h1>
          <p className="max-w-xl text-[0.9375rem] leading-relaxed text-muted-foreground">
            Read planning scheme provisions alongside practical discussion from designers, planners and residents: how councils apply them,
            what VCAT has said, and what to expect in requests for further information. Official text and community interpretation are
            always kept visibly separate.
          </p>
          <form action="/search" role="search" className="flex max-w-xl gap-2">
            <label htmlFor="home-q" className="sr-only">Search provisions, discussions and decisions</label>
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <input id="home-q" name="q" placeholder="Try “55.04-6”, “side setback” or a council name"
                className="h-10 w-full rounded-md border border-border-strong bg-surface pl-9 pr-3 text-sm focus:outline-2 focus:outline-ring" />
            </div>
            <Button type="submit" size="lg">Search</Button>
          </form>
          <div className="flex flex-wrap gap-2 text-sm">
            <Button asChild variant="outline"><Link href="/schemes">Browse planning schemes <ArrowRight /></Link></Button>
            <Button asChild variant="ghost"><Link href="/compare">Compare councils</Link></Button>
          </div>
        </div>
        <Card className="space-y-3 p-4">
          <SectionHeading>Evidence labels</SectionHeading>
          <p className="text-[0.8125rem] text-muted-foreground">
            Every discussion shows what supports it. Labels describe the evidence provided, <strong>not</strong> whether a claim is correct.
          </p>
          <ul className="space-y-2.5">
            {(Object.keys(EVIDENCE_LABELS) as EvidenceClass[]).map((k) => (
              <li key={k} className="flex flex-col gap-1">
                <span><EvidenceBadge value={k} /></span>
                <span className="text-xs text-muted-foreground">{EVIDENCE_DESCRIPTIONS[k]}</span>
              </li>
            ))}
          </ul>
        </Card>
      </section>

      <section aria-labelledby="features" className="space-y-4">
        <h2 id="features" className="sr-only">What you can do</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { icon: BookOpenText, title: "Read provisions", text: "Clause text, objectives, standards and schedules with source and version details." },
            { icon: Highlighter, title: "Discuss a passage", text: "Select a sentence and start a discussion anchored to that exact text and version." },
            { icon: Columns3, title: "Compare councils", text: "See where local schedules differ and how community experience varies by council." },
            { icon: Gavel, title: "Case law", text: "Link VCAT decisions to the provisions and councils they concern, with source links." },
          ].map((f) => (
            <Card key={f.title} className="space-y-1.5 p-4">
              <f.icon className="size-5 text-secondary" aria-hidden />
              <h3 className="text-sm font-semibold">{f.title}</h3>
              <p className="text-[0.8125rem] leading-relaxed text-muted-foreground">{f.text}</p>
            </Card>
          ))}
        </div>
      </section>

      <div className="grid gap-10 lg:grid-cols-[1.5fr_1fr]">
        <section aria-labelledby="recent" className="space-y-3">
          <SectionHeading as="h2" action={<Link className="text-xs text-accent-foreground hover:underline" href="/search?type=discussions">More</Link>}>
            <span id="recent">Recent discussions</span>
          </SectionHeading>
          {data.discussions.length ? (
            <div className="space-y-2">
              {data.discussions.map((d) => <DiscussionCard key={d.id} d={d} viewerId={user?.id ?? null} showProvision />)}
            </div>
          ) : (
            <EmptyState title="No discussions yet">Open a provision and start the first one.</EmptyState>
          )}
        </section>

        <div className="space-y-10">
          <section aria-labelledby="schemes" className="space-y-3">
            <SectionHeading action={<Link className="text-xs text-accent-foreground hover:underline" href="/schemes">All schemes</Link>}>
              <span id="schemes">Planning schemes</span>
            </SectionHeading>
            {data.schemes.length ? (
              <ul className="divide-y rounded-md border bg-surface">
                {data.schemes.slice(0, 8).map((s) => (
                  <li key={s.id}>
                    <Link href={`/schemes/${s.slug}`} className="flex items-center justify-between gap-2 px-3 py-2 text-sm hover:bg-surface-muted">
                      <span className="truncate">{s.name}</span>
                      {s.isSynthetic && <SyntheticBadge />}
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState title="No planning schemes loaded">An administrator needs to run an import. See the README.</EmptyState>
            )}
          </section>

          <section aria-labelledby="decisions" className="space-y-3">
            <SectionHeading action={<Link className="text-xs text-accent-foreground hover:underline" href="/decisions">Case law library</Link>}>
              <span id="decisions">Recently added decisions</span>
            </SectionHeading>
            {data.decisions.length ? (
              <ul className="space-y-2">
                {data.decisions.map((d) => (
                  <li key={d.id}>
                    <Link href={`/decisions/${d.id}`} className="block rounded-md border bg-surface px-3 py-2 hover:bg-surface-muted">
                      <span className="block text-sm font-medium">{d.caseName}</span>
                      <span className="text-xs text-muted-foreground">{d.neutralCitation}{d.decisionDate ? ` · ${formatDate(d.decisionDate)}` : ""}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState title="No decisions in the library yet" action={<Button asChild size="sm" variant="outline"><Link href="/decisions/new">Submit a decision</Link></Button>}>
                Members can submit VCAT decisions with a link to the source.
              </EmptyState>
            )}
          </section>

          <Card className="flex items-start gap-3 p-4">
            <Users className="mt-0.5 size-5 shrink-0 text-secondary" aria-hidden />
            <div className="space-y-1 text-[0.8125rem]">
              <p className="font-medium">Free and independent</p>
              <p className="text-muted-foreground">
                Not a government website and not legal advice. <Link className="underline" href="/about">How PlanThread works</Link>.
              </p>
            </div>
          </Card>
        </div>
      </div>
    </main>
  );
}
