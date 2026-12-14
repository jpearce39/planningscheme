import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/misc";
import { Prose } from "@/components/content/prose";
import { REPORT_REASON_LABELS } from "@/lib/labels";

export const metadata: Metadata = { title: "Community guidelines" };

export default function GuidelinesPage() {
  return (
    <main className="mx-auto w-full max-w-3xl space-y-6 px-4 py-8">
      <PageHeader title="Community guidelines" description="How to contribute useful, fair and safe discussion." />
      <Prose>
        <h2>Be accurate about what you know</h2>
        <ul>
          <li>Choose the evidence label that honestly describes your support: an official source, documented experience, professional interpretation, or an unverified report.</li>
          <li>Link to sources wherever you can. Say when you are describing one application or one officer&apos;s view.</li>
          <li>Pick the right scope. Use “council-specific” for one council&apos;s practice. Do not present it as statewide.</li>
        </ul>
        <h2>Protect people&apos;s privacy</h2>
        <ul>
          <li>Do not post names, addresses, phone numbers or emails of neighbours, objectors, applicants or council officers.</li>
          <li>Refer to properties generally (for example “a corner lot in the GRZ”) unless the information is already in a public decision.</li>
          <li>Redact uploaded documents before you share them.</li>
        </ul>
        <h2>Be respectful</h2>
        <p>Critique interpretations, not people. Harassment, discrimination and personal attacks are removed.</p>
        <h2>No fabrication</h2>
        <p>Never invent decisions, citations, council positions or quotations. Submitting fabricated material leads to removal and can lead to a ban.</p>
        <h2>Moderation</h2>
        <ul>
          <li><strong>New</strong> accounts&apos; contributions are reviewed before they are published.</li>
          <li><strong>Trusted</strong> accounts publish immediately, and their contributions can still be reported.</li>
          <li><strong>Moderators and administrators</strong> review reports and record a reason for every action.</li>
        </ul>
        <p>You can report content for: {Object.values(REPORT_REASON_LABELS).join(", ").toLowerCase()}.</p>
        <h2>Right of reply</h2>
        <p>Anyone discussed in a contribution, including a council, can ask to respond. Moderators may pin a response or correct the record.</p>
      </Prose>
    </main>
  );
}
