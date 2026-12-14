import type { Metadata } from "next";
import Link from "next/link";
import { getCurrentUser } from "@/lib/auth";
import { withUserDb } from "@/lib/db";
import { search, SEARCH_TYPES, type SearchType, type SearchHit } from "@/lib/domain/search";
import { listCouncils } from "@/lib/domain/schemes";
import { clientIpHash, rateLimit, RATE_LIMIT_MESSAGE } from "@/lib/rate-limit";
import { formatDate } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/form";
import { Alert, Badge, Card, EmptyState, PageHeader } from "@/components/ui/misc";
import { Highlighted } from "@/components/community/user-text";
import { Pagination } from "@/components/community/pagination";

export const metadata: Metadata = { title: "Search" };

const TYPE_LABELS: Record<SearchType, string> = {
  provisions: "Provisions", schemes: "Planning schemes", discussions: "Discussions", questions: "Questions", decisions: "Decisions",
};

type SP = { q?: string; type?: string; council?: string; clause?: string; date?: string; sort?: string; page?: string; scheme?: string };

export default async function SearchPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const q = (sp.q ?? "").trim();
  const type = (SEARCH_TYPES as readonly string[]).includes(sp.type ?? "") ? (sp.type as SearchType) : "all";
  const date = sp.date === "30d" || sp.date === "12m" ? sp.date : "all";
  const sort = sp.sort === "newest" ? "newest" : "relevance";
  const page = Math.max(1, Number(sp.page) || 1);
  const user = await getCurrentUser();
  const allowed = q ? await rateLimit("search", user ? `user:${user.id}` : await clientIpHash()) : true;
  const [councils, res] = await withUserDb(user?.id ?? null, (tx) => Promise.all([
    listCouncils(tx),
    q && allowed ? search(tx, { q, type, council: sp.council || undefined, clause: sp.clause?.trim() || undefined, date, sort, page, userId: user?.id ?? null }) : null,
  ]));
  const groups = res ? (Object.entries(res.results) as [SearchType, SearchHit[]][]).filter(([, hits]) => hits.length > 0) : [];
  const total = groups.reduce((n, [, h]) => n + h.length, 0) + (res?.exact.length ?? 0);
  const params = { q, type: type === "all" ? undefined : type, council: sp.council, clause: sp.clause, date: date === "all" ? undefined : date, sort: sort === "relevance" ? undefined : sort, scheme: sp.scheme };

  return (
    <main className="mx-auto w-full max-w-5xl space-y-6 px-4 py-8">
      <PageHeader title="Search" description="Search provisions, planning schemes, discussions, questions and decisions. Enter a clause number such as 55.04-6 to jump to that clause." />
      <form role="search" className="space-y-3">
        {sp.scheme && <input type="hidden" name="scheme" value={sp.scheme} />}
        <div className="flex gap-2">
          <label htmlFor="sq" className="sr-only">Search terms</label>
          <Input id="sq" name="q" defaultValue={q} placeholder="e.g. overlooking, 55.04-6, front setback" className="h-10 text-base" autoFocus={!q} />
          <Button type="submit" className="h-10">Search</Button>
        </div>
        <div className="flex flex-wrap gap-2 text-sm">
          <label className="sr-only" htmlFor="stype">Result type</label>
          <Select id="stype" name="type" defaultValue={type} className="w-auto">
            <option value="all">All types</option>
            {SEARCH_TYPES.map((t) => <option key={t} value={t}>{TYPE_LABELS[t]}</option>)}
          </Select>
          <label className="sr-only" htmlFor="scouncil">Council</label>
          <Select id="scouncil" name="council" defaultValue={sp.council ?? ""} className="w-auto">
            <option value="">Any council</option>
            {councils.map((c) => <option key={c.id} value={c.slug}>{c.name}</option>)}
          </Select>
          <label className="sr-only" htmlFor="sclause">Clause</label>
          <Input id="sclause" name="clause" defaultValue={sp.clause} placeholder="Clause (e.g. 55)" className="w-36" />
          <label className="sr-only" htmlFor="sdate">Date</label>
          <Select id="sdate" name="date" defaultValue={date} className="w-auto">
            <option value="all">Any date</option><option value="30d">Last 30 days</option><option value="12m">Last 12 months</option>
          </Select>
          <label className="sr-only" htmlFor="ssort">Sort</label>
          <Select id="ssort" name="sort" defaultValue={sort} className="w-auto">
            <option value="relevance">Most relevant</option><option value="newest">Newest</option>
          </Select>
        </div>
      </form>

      {!allowed && <Alert tone="warning">{RATE_LIMIT_MESSAGE}</Alert>}
      {!q && <EmptyState title="Enter a search term">Search covers imported provision text, titles, discussions, questions and decisions.</EmptyState>}
      {res && (
        <div className="space-y-8">
          <p className="text-sm text-muted-foreground" aria-live="polite">{total === 0 ? "No results" : `${total} result${total === 1 ? "" : "s"}${type === "all" ? " (top matches per type)" : ""}`} for “{q}”.</p>
          {res.exact.length > 0 && (
            <section aria-labelledby="exact-h" className="space-y-2">
              <h2 id="exact-h" className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Clause {q}</h2>
              <ul className="space-y-2">
                {res.exact.map((p) => {
                  const href = p.ownerSchemeSlug ? `/schemes/${p.ownerSchemeSlug}/clause/${p.slug}` : sp.scheme ? `/schemes/${encodeURIComponent(sp.scheme)}/clause/${p.slug}` : `/clauses/${p.slug}`;
                  return (
                    <li key={p.id}>
                      <Card className="flex items-center justify-between gap-3 border-secondary/40 p-3">
                        <div><Link href={href} className="font-medium hover:underline">{p.clauseNumber} {p.title}</Link>
                          <div className="text-xs text-muted-foreground">{p.ownerSchemeName ?? "Statewide provision"}</div></div>
                        <Button asChild size="sm" variant="outline"><Link href={href}>Open</Link></Button>
                      </Card>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
          {groups.map(([t, hits]) => (
            <section key={t} aria-labelledby={`h-${t}`} className="space-y-2">
              <div className="flex items-baseline justify-between">
                <h2 id={`h-${t}`} className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">{TYPE_LABELS[t]}</h2>
                {type === "all" && <Link className="text-sm underline" href={`/search?${new URLSearchParams({ ...Object.fromEntries(Object.entries(params).filter(([, v]) => v) as [string, string][]), type: t })}`}>More {TYPE_LABELS[t].toLowerCase()}</Link>}
              </div>
              <ul className="space-y-2">
                {hits.map((h) => (
                  <li key={h.id}>
                    <Card className="p-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Link href={h.href} className="font-medium hover:underline">{h.title}</Link>
                        {h.badges.map((b) => <Badge key={b} tone="outline">{b}</Badge>)}
                      </div>
                      {(h.subtitle || h.date) && <p className="text-xs text-muted-foreground">{[h.subtitle, h.date ? formatDate(h.date) : null].filter(Boolean).join(" · ")}</p>}
                      {h.excerpt && <p className="mt-1 text-sm text-muted-foreground"><Highlighted text={h.excerpt} /></p>}
                    </Card>
                  </li>
                ))}
              </ul>
              {type !== "all" && <Pagination page={page} total={hits.length === 20 ? page * 20 + 1 : (page - 1) * 20 + hits.length} pageSize={20} basePath="/search" params={params} />}
            </section>
          ))}
        </div>
      )}
    </main>
  );
}
