import type { Metadata } from "next";
import Link from "next/link";
import { getSiteStatus } from "@/lib/domain/site";
import { PageHeader } from "@/components/ui/misc";
import { Prose } from "@/components/content/prose";
import { EVIDENCE_DESCRIPTIONS, EVIDENCE_LABELS, EVIDENCE_CLASSES } from "@/lib/labels";

export const metadata: Metadata = { title: "About PlanThread" };

export default async function AboutPage() {
  const s = await getSiteStatus();
  return (
    <main className="mx-auto w-full max-w-3xl space-y-6 px-4 py-8">
      <PageHeader title="About PlanThread" description="Understand the rules. Discuss the interpretation." />
      <Prose>
        <p>
          PlanThread is a free, independent research and discussion platform for Victorian planning schemes. It places the text of planning
          provisions beside community discussion, practical experience, questions and links to tribunal decisions, so that people can see both
          what a provision says and how it has been understood in practice.
        </p>
        <p>
          PlanThread is not a government website. It is not affiliated with or endorsed by the Victorian Government, the Department of Transport
          and Planning, VCAT or any council. Nothing on PlanThread is legal advice.
        </p>

        <h2 id="scopes">Statewide, council and schedule discussions</h2>
        <p>Every discussion has a scope chosen by its author:</p>
        <ul>
          <li><strong>Statewide</strong> discussions are about provisions that apply in every scheme (for example Clause 55). They appear in every council&apos;s view of that provision.</li>
          <li><strong>Council-specific</strong> discussions describe one or more named councils&apos; interpretation or practice. They appear only for those councils and are always labelled.</li>
          <li><strong>Schedule</strong> discussions attach to one scheme&apos;s local schedule and never appear on another council&apos;s schedule.</li>
        </ul>

        <h2 id="evidence">Evidence labels</h2>
        <p>Labels describe the kind of support a contributor provided. They do not say whether a claim is correct.</p>
        <ul>{EVIDENCE_CLASSES.map((e) => <li key={e}><strong>{EVIDENCE_LABELS[e]}:</strong> {EVIDENCE_DESCRIPTIONS[e]}</li>)}</ul>
        <p>Moderators may separately mark that they checked a cited source exists and says what is claimed (“source confirmed”).</p>

        <h2 id="versions">Versions and annotations</h2>
        <p>
          When a provision is amended, PlanThread keeps earlier versions. Passage-level annotations stay attached to the version they were written
          on. They move to a new version only when the same passage can be found unambiguously. Otherwise they are shown as historical, linked to the original wording.
        </p>

        <h2 id="data">Data sources and import status</h2>
        {!s.databaseReachable ? <p>The database is currently unreachable, so import status cannot be shown.</p> : (
          <ul>
            <li>Planning schemes recorded: {s.schemeCount}</li>
            <li>Schemes with imported and validated official text: {s.importedSchemeCount}</li>
            <li>Synthetic development fixtures: {s.syntheticSchemeCount}</li>
          </ul>
        )}
        <p>
          Official text is imported only from sources the operator is authorised to use, through the ingestion pipeline in the admin area. Each
          provision page shows its source link, version, effective date and amendment. Provisions without imported text show their metadata and a
          link to the official source instead. Content marked <strong>Synthetic</strong> is development test data written for this software. It is not
          planning law and should never be relied on. See the <Link href="/schemes">scheme list</Link> for the status of each scheme.
        </p>

        <h2 id="ai">AI-assisted summaries</h2>
        <p>
          AI-assisted summaries of decisions are disabled by default. When an operator enables them, drafts are produced only from decision text
          the operator has stored. They are checked automatically for verbatim quotes and paragraph references, and are published only after a moderator approves them.
          Published AI-assisted summaries are labelled as such.
        </p>
      </Prose>
    </main>
  );
}
