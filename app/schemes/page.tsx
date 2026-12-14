import type { Metadata } from "next";
import Link from "next/link";
import { ExternalLink } from "lucide-react";
import { withUserDb } from "@/lib/db";
import { listSchemes } from "@/lib/domain/schemes";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { Input } from "@/components/ui/form";
import { Button } from "@/components/ui/button";
import { SchemeStatusBadges } from "@/components/viewer/scheme-status";
import { formatDate } from "@/lib/utils";

export const metadata: Metadata = { title: "Planning schemes" };

export default async function SchemesPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q } = await searchParams;
  const schemes = await withUserDb(null, (tx) => listSchemes(tx, { q }));
  return (
    <main className="mx-auto w-full max-w-6xl space-y-6 px-4 py-8">
      <PageHeader
        title="Planning schemes"
        description="Victorian planning schemes available in PlanThread. Import status is shown for each: only schemes marked Imported contain official text that has been imported and validated."
      />
      <form role="search" className="flex max-w-md gap-2">
        <label htmlFor="scheme-q" className="sr-only">Filter schemes</label>
        <Input id="scheme-q" name="q" defaultValue={q} placeholder="Filter by scheme or council name" />
        <Button type="submit" variant="outline">Filter</Button>
      </form>
      {schemes.length === 0 ? (
        <EmptyState title={q ? "No schemes match your filter" : "No planning schemes have been loaded"}>
          {q ? <Link href="/schemes" className="underline">Clear the filter</Link> : "An administrator can import the scheme register and content from the admin area."}
        </EmptyState>
      ) : (
        <div className="relative overflow-x-auto rounded-md border bg-surface">
          <table className="w-full text-sm">
            <caption className="sr-only">Planning schemes and their import status</caption>
            <thead className="border-b bg-surface-muted text-left text-xs text-muted-foreground">
              <tr>
                <th scope="col" className="px-3 py-2 font-medium">Scheme</th>
                <th scope="col" className="px-3 py-2 font-medium">Planning authority</th>
                <th scope="col" className="px-3 py-2 font-medium">Status</th>
                <th scope="col" className="px-3 py-2 font-medium">Provisions</th>
                <th scope="col" className="px-3 py-2 font-medium">Last checked</th>
                <th scope="col" className="px-3 py-2 font-medium"><span className="sr-only">Official source</span></th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {schemes.map((s) => (
                <tr key={s.id} className="hover:bg-surface-muted/60">
                  <td className="px-3 py-2">
                    <Link href={`/schemes/${s.slug}`} className="font-medium hover:underline">{s.name}</Link>
                    {s.currentAmendmentCode && <div className="text-xs text-muted-foreground">Latest amendment recorded: {s.currentAmendmentCode}</div>}
                  </td>
                  <td className="px-3 py-2 text-muted-foreground">
                    {s.councilSlug ? <Link className="hover:underline" href={`/councils/${s.councilSlug}`}>{s.councilName}</Link> : s.authorityName ?? "—"}
                  </td>
                  <td className="px-3 py-2"><SchemeStatusBadges s={s} /></td>
                  <td className="px-3 py-2 tabular-nums">{s.provisionCount}</td>
                  <td className="px-3 py-2 text-muted-foreground">{s.lastCheckedAt ? formatDate(s.lastCheckedAt) : "—"}</td>
                  <td className="px-3 py-2">
                    {s.officialSourceUrl && (
                      <a href={s.officialSourceUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs text-accent-foreground hover:underline">
                        Official source <ExternalLink className="size-3" aria-hidden />
                      </a>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}
