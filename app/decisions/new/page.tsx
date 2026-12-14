import type { Metadata } from "next";
import { requireUser, contributionBlocker } from "@/lib/auth";
import { withUserDb } from "@/lib/db";
import { listCouncils } from "@/lib/domain/schemes";
import { getProvisionById } from "@/lib/domain/provisions";
import { isUuid } from "@/lib/utils";
import { Alert, PageHeader } from "@/components/ui/misc";
import { DecisionForm } from "@/components/decisions/decision-form";

export const metadata: Metadata = { title: "Submit a decision", robots: { index: false } };

export default async function NewDecisionPage({ searchParams }: { searchParams: Promise<{ provision?: string }> }) {
  const { provision } = await searchParams;
  const user = await requireUser("/decisions/new");
  const blocker = contributionBlocker(user);
  const [councils, prov] = await withUserDb(user.id, (tx) => Promise.all([
    listCouncils(tx),
    isUuid(provision) ? getProvisionById(tx, provision) : null,
  ]));
  return (
    <main className="mx-auto w-full max-w-2xl space-y-6 px-4 py-8">
      <PageHeader title="Submit a decision" description="Add a tribunal or court decision and link it to the provisions it considers. Duplicate citations and source links are detected automatically." />
      {blocker ? <Alert tone="warning">{blocker}</Alert> : (
        <DecisionForm councils={councils.map((c) => ({ id: c.id, name: c.name }))}
          initialProvisions={prov ? [{ id: prov.id, clauseNumber: prov.clauseNumber, title: prov.title, ownerSchemeName: prov.ownerSchemeName }] : []} />
      )}
    </main>
  );
}
