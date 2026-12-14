import type { Metadata } from "next";
import Link from "next/link";
import { withUserDb } from "@/lib/db";
import { listCouncils } from "@/lib/domain/schemes";
import { Card, EmptyState, PageHeader } from "@/components/ui/misc";
import { SyntheticBadge } from "@/components/community/badges";

export const metadata: Metadata = { title: "Councils" };

export default async function CouncilsPage() {
  const councils = await withUserDb(null, (tx) => listCouncils(tx));
  return (
    <main className="mx-auto w-full max-w-6xl space-y-6 px-4 py-8">
      <PageHeader title="Councils" description="Council pages collect council-specific discussions and the council's planning scheme. Council-specific interpretations never replace statewide provisions and are always labelled with the council they relate to." />
      {councils.length === 0 ? (
        <EmptyState title="No councils have been loaded">An administrator can import the council register from the admin area.</EmptyState>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {councils.map((c) => (
            <li key={c.id}>
              <Card className="h-full p-4">
                <div className="flex items-start justify-between gap-2">
                  <Link href={`/councils/${c.slug}`} className="font-medium hover:underline">{c.name}</Link>
                  {c.isSynthetic && <SyntheticBadge />}
                </div>
                {c.schemeName && <p className="mt-1 text-sm text-muted-foreground">{c.schemeName}</p>}
              </Card>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
