import type { Metadata } from "next";
import Link from "next/link";
import { Plus } from "lucide-react";
import { withUserDb } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { listDecisions } from "@/lib/domain/decisions";
import { listCouncils } from "@/lib/domain/schemes";
import { TRIBUNAL_LABELS } from "@/lib/citations";
import { Button } from "@/components/ui/button";
import { Checkbox, Input, Select } from "@/components/ui/form";
import { Alert, Card, EmptyState, PageHeader } from "@/components/ui/misc";
import { Pagination } from "@/components/community/pagination";
import { DecisionCard } from "@/components/decisions/decision-card";

export const metadata: Metadata = { title: "Decisions and case law" };

type SP = { q?: string; tribunal?: string; council?: string; clause?: string; reddot?: string; verified?: string; page?: string };

export default async function DecisionsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const user = await getCurrentUser();
  const tribunal = sp.tribunal && sp.tribunal in TRIBUNAL_LABELS ? sp.tribunal : undefined;
  const [items, councils] = await withUserDb(user?.id ?? null, (tx) => Promise.all([
    listDecisions(tx, { q: sp.q, tribunal, council: sp.council, clause: sp.clause?.trim() || undefined, redDot: sp.reddot === "1", verified: sp.verified === "1", page, userId: user?.id ?? null }),
    listCouncils(tx),
  ]));
  const total = items[0]?.totalCount ?? 0;
  const params: Record<string, string | undefined> = { q: sp.q, tribunal, council: sp.council, clause: sp.clause, reddot: sp.reddot, verified: sp.verified };

  return (
    <main className="mx-auto w-full max-w-6xl space-y-6 px-4 py-8">
      <PageHeader title="Decisions and case law"
        description="Tribunal and court decisions that members have linked to planning provisions. Each record links to its source. PlanThread does not reproduce decisions and never creates them."
        actions={<Button asChild size="sm"><Link href="/decisions/new"><Plus aria-hidden /> Submit a decision</Link></Button>} />
      <Alert tone="info">
        Decisions are records of how a tribunal resolved particular facts. They are not legal advice, Red Dot decisions are not binding precedent,
        and a decision may have been overturned or distinguished. Always read the full decision at its source.
      </Alert>
      <div className="grid gap-6 lg:grid-cols-[16rem_1fr]">
        <Card className="h-fit p-4">
          <form className="space-y-3" role="search" aria-label="Filter decisions">
            <div className="space-y-1"><label htmlFor="dq" className="text-sm font-medium">Search</label>
              <Input id="dq" name="q" defaultValue={sp.q} placeholder="Case name, citation, topic" /></div>
            <div className="space-y-1"><label htmlFor="dclause" className="text-sm font-medium">Clause</label>
              <Input id="dclause" name="clause" defaultValue={sp.clause} placeholder="e.g. 55.04" /></div>
            <div className="space-y-1"><label htmlFor="dtrib" className="text-sm font-medium">Court or tribunal</label>
              <Select id="dtrib" name="tribunal" defaultValue={tribunal ?? ""}>
                <option value="">Any</option>
                {Object.entries(TRIBUNAL_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </Select></div>
            <div className="space-y-1"><label htmlFor="dcouncil" className="text-sm font-medium">Council</label>
              <Select id="dcouncil" name="council" defaultValue={sp.council ?? ""}>
                <option value="">Any</option>
                {councils.map((c) => <option key={c.id} value={c.slug}>{c.name}</option>)}
              </Select></div>
            <label className="flex items-center gap-2 text-sm"><Checkbox name="reddot" value="1" defaultChecked={sp.reddot === "1"} /> Red Dot only</label>
            <label className="flex items-center gap-2 text-sm"><Checkbox name="verified" value="1" defaultChecked={sp.verified === "1"} /> Source-checked only</label>
            <div className="flex gap-2"><Button type="submit" size="sm">Apply</Button>
              <Button asChild size="sm" variant="ghost"><Link href="/decisions">Reset</Link></Button></div>
          </form>
        </Card>
        <section aria-label="Decisions" className="space-y-3">
          <p className="text-sm text-muted-foreground" aria-live="polite">{total} {total === 1 ? "decision" : "decisions"}</p>
          {items.length === 0 ? (
            <EmptyState title="No decisions match">Try removing a filter, or <Link className="underline" href="/decisions/new">submit a decision</Link> with a link to its source.</EmptyState>
          ) : (
            <ul className="space-y-2">{items.map((d) => <li key={d.id}><DecisionCard d={d} /></li>)}</ul>
          )}
          <Pagination page={page} total={total} pageSize={20} basePath="/decisions" params={params} />
        </section>
      </div>
    </main>
  );
}
