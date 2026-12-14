import type { Metadata } from "next";
import Link from "next/link";
import { env } from "@/lib/env";
import { PageHeader } from "@/components/ui/misc";
import { OperatorDetails, Prose } from "@/components/content/prose";

export const metadata: Metadata = { title: "Disclaimer and terms of use" };

export default function LegalPage() {
  const e = env();
  return (
    <main className="mx-auto w-full max-w-3xl space-y-6 px-4 py-8">
      <PageHeader title="Disclaimer and terms of use" />
      <Prose>
        <h2>Not legal advice</h2>
        <p>
          PlanThread is a research and discussion tool. Discussions, answers, summaries and labels are the opinions and experiences of individual
          contributors, or descriptions prepared to help navigation. They are not legal or professional advice and may be incomplete, out of date or wrong.
          Before acting, check the current official planning scheme and get advice from a qualified professional about your circumstances.
        </p>
        <h2>Independence</h2>
        <p>PlanThread is independent. It is not affiliated with, endorsed by or operated by the Victorian Government, the Department of Transport and Planning, VCAT or any council.</p>
        <h2>Accuracy of planning scheme text</h2>
        <p>
          Imported text is reproduced from the official source shown on each page, with the version and amendment recorded at import. The official
          source prevails over anything shown here. Text marked Synthetic is test data, not planning law.
        </p>
        <h2>Case law</h2>
        <p>Decision records link to their source. They are not reproductions of decisions. Red Dot decisions are not binding precedent, and any decision may have been appealed, overturned or distinguished.</p>
        <h2>Your contributions</h2>
        <ul>
          <li>Contribute only content you have the right to share, and follow the <Link href="/guidelines">community guidelines</Link>.</li>
          <li>Do not post personal information about others, including neighbours, objectors, applicants or council officers.</li>
          <li>Contributions are published under your username. You can edit or delete them. Edit history and moderation records are kept to protect the integrity of discussions.</li>
        </ul>
        <h2>Right of reply and complaints</h2>
        <p>
          If a contribution is about you or your organisation, you can report it using the Report button on that contribution and ask to respond.
          Moderators record every action they take, with reasons.
        </p>
        <OperatorDetails name={e.OPERATOR_NAME} url={e.OPERATOR_CONTACT_URL} />
      </Prose>
    </main>
  );
}
