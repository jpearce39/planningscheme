import type { Metadata } from "next";
import { requireRole } from "@/lib/auth";
import { withServiceDb } from "@/lib/db";
import { getTrustSettings } from "@/lib/domain/moderation";
import { updateTrustSettingsAction } from "@/app/actions/admin";
import { integrationStatus } from "@/lib/env";
import { ActionForm } from "@/components/ui/action-form";
import { Checkbox, Field, Input } from "@/components/ui/form";
import { Badge, Card } from "@/components/ui/misc";

export const metadata: Metadata = { title: "System" };

function Row({ name, state, detail }: { name: string; state: "ok" | "off" | "warn"; detail: string }) {
  return (
    <tr>
      <th scope="row" className="px-3 py-2 text-left font-medium">{name}</th>
      <td className="px-3 py-2"><Badge tone={state === "ok" ? "success" : state === "warn" ? "warning" : "neutral"}>{state === "ok" ? "Configured" : state === "warn" ? "Attention" : "Not configured"}</Badge></td>
      <td className="px-3 py-2 text-muted-foreground">{detail}</td>
    </tr>
  );
}

export default async function SystemPage() {
  await requireRole("admin");
  const i = integrationStatus();
  const t = await withServiceDb((tx) => getTrustSettings(tx));
  return (
    <div className="space-y-8">
      <section className="space-y-2" aria-labelledby="int-h">
        <h2 id="int-h" className="font-semibold">Integrations</h2>
        <p className="text-sm text-muted-foreground">Secrets are never shown here. Only whether each integration is configured.</p>
        <div className="relative overflow-x-auto rounded-md border bg-surface">
          <table className="w-full text-sm"><tbody className="divide-y">
            <Row name="Authentication" state={i.auth.developmentOnly ? "warn" : "ok"} detail={i.auth.developmentOnly ? "Local development provider. Use Supabase Auth in production." : "Supabase Auth"} />
            <Row name="File storage" state={i.storage.provider === "supabase" ? "ok" : "warn"} detail={i.storage.provider === "supabase" ? "Supabase Storage (private bucket, signed URLs)" : "Local filesystem (development)"} />
            <Row name="Malware scanning" state={i.malwareScanner.configured ? "ok" : "warn"} detail={i.malwareScanner.configured ? `Provider: ${i.malwareScanner.provider}` : "No scanner. Uploads stay quarantined until a moderator releases them."} />
            <Row name="Email delivery" state={i.email.configured ? "ok" : "off"} detail={i.email.configured ? "Resend" : "Emails are queued but not sent."} />
            <Row name="Scheduled jobs" state={i.cron.configured ? "ok" : "off"} detail={i.cron.configured ? "CRON_SECRET set" : "CRON_SECRET not set: cron endpoints refuse all requests."} />
            <Row name="AI-assisted summaries" state={i.aiSummaries.configured ? "ok" : "off"} detail={i.aiSummaries.configured ? `Enabled (${i.aiSummaries.model}); drafts need human approval` : i.aiSummaries.enabled ? "Enabled but no API key configured" : "Disabled"} />
          </tbody></table>
        </div>
      </section>

      <section className="space-y-2" aria-labelledby="trust-h">
        <h2 id="trust-h" className="font-semibold">Trust level rules</h2>
        <p className="text-sm text-muted-foreground">NEW accounts become TRUSTED automatically once they meet all of these, unless their trust level is locked.</p>
        <Card className="p-4">
          <ActionForm action={updateTrustSettingsAction} submitLabel="Save trust settings" className="grid gap-4 sm:grid-cols-2">
            <label className="flex items-center gap-2 text-sm sm:col-span-2"><Checkbox name="requireVerifiedEmail" defaultChecked={t.requireVerifiedEmail} /> Require a verified email address</label>
            <Field label="Minimum account age (days)" htmlFor="minAccountAgeDays"><Input id="minAccountAgeDays" name="minAccountAgeDays" type="number" min={0} max={365} defaultValue={t.minAccountAgeDays} /></Field>
            <Field label="Approved contributions needed" htmlFor="minApprovedContributions"><Input id="minApprovedContributions" name="minApprovedContributions" type="number" min={0} max={100} defaultValue={t.minApprovedContributions} /></Field>
            <Field label="No upheld violations within (days)" htmlFor="violationLookbackDays"><Input id="violationLookbackDays" name="violationLookbackDays" type="number" min={0} max={3650} defaultValue={t.violationLookbackDays} /></Field>
            <Field label="Voter account age for reputation (days)" htmlFor="reputationMinVoterAgeDays"><Input id="reputationMinVoterAgeDays" name="reputationMinVoterAgeDays" type="number" min={0} max={365} defaultValue={t.reputationMinVoterAgeDays} /></Field>
            <Field label="Daily reputation cap" htmlFor="reputationDailyCap"><Input id="reputationDailyCap" name="reputationDailyCap" type="number" min={1} max={10000} defaultValue={t.reputationDailyCap} /></Field>
          </ActionForm>
        </Card>
      </section>
    </div>
  );
}
