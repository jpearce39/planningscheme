import type { Metadata } from "next";
import { env } from "@/lib/env";
import { PageHeader } from "@/components/ui/misc";
import { OperatorDetails, Prose } from "@/components/content/prose";

export const metadata: Metadata = { title: "Privacy" };

export default function PrivacyPage() {
  const e = env();
  return (
    <main className="mx-auto w-full max-w-3xl space-y-6 px-4 py-8">
      <PageHeader title="Privacy" description="What PlanThread stores and why." />
      <Prose>
        <h2>Account information</h2>
        <ul>
          <li><strong>Email address:</strong> used only to sign in and, if you choose, to send notifications. It is never shown publicly or to other members.</li>
          <li><strong>Username, display name and optional profile details:</strong> public.</li>
          <li><strong>Professional verification requests:</strong> visible only to you and moderators. Do not submit identity documents.</li>
        </ul>
        <h2>Contributions</h2>
        <p>Discussions, replies, questions, answers, votes and reports are stored with your account. Vote totals are public, but who voted is not. Reports are visible only to moderators.</p>
        <h2>Uploads</h2>
        <p>Uploaded evidence files are kept in private storage, quarantined until checked, and served only through short-lived signed links to people allowed to see them. Redact personal information before uploading.</p>
        <h2>Security and abuse prevention</h2>
        <p>Rate limits use one-way hashes of IP addresses rather than the addresses themselves. Moderation and administrative actions are recorded in an audit log.</p>
        <h2>Cookies</h2>
        <p>PlanThread uses only cookies needed to keep you signed in. Layout preferences and recently viewed provisions are stored in your browser&apos;s local storage and never sent to the server.</p>
        <h2>Your choices</h2>
        <p>You can edit your profile and notification settings at any time, and delete your contributions. Ask the operator to delete your account or export your data.</p>
        <OperatorDetails name={e.OPERATOR_NAME} url={e.OPERATOR_CONTACT_URL} />
      </Prose>
    </main>
  );
}
