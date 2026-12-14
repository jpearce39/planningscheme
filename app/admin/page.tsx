import Link from "next/link";
import { requireRole } from "@/lib/auth";
import { withServiceDb } from "@/lib/db";
import { overviewStats, recentModerationHistory } from "@/lib/domain/moderation";
import { integrationStatus } from "@/lib/env";
import { formatDateTime } from "@/lib/utils";
import { Alert, Card, Stat } from "@/components/ui/misc";

export default async function AdminOverview() {
  const user = await requireRole("moderator");
  const [s, history] = await withServiceDb((tx) => Promise.all([overviewStats(tx), recentModerationHistory(tx, 10)]));
  const integ = integrationStatus();
  return (
    <div className="space-y-6">
      {integ.auth.developmentOnly && <Alert tone="warning">The development authentication provider is active. Configure Supabase Auth before production use.</Alert>}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Pending contributions" value={s.pendingContributions} href="/admin/moderation" />
        <Stat label="Pending decisions" value={s.pendingDecisions} href="/admin/moderation#decisions" />
        <Stat label="Files in quarantine" value={s.pendingAttachments} href="/admin/moderation#files" />
        <Stat label="Open reports" value={s.openReports} href="/admin/reports" />
        <Stat label="Members" value={s.users} href="/admin/users" />
        <Stat label="Discussions / questions" value={`${s.discussions} / ${s.questions}`} />
        <Stat label="Published decisions" value={s.decisions} />
        <Stat label="Schemes with content" value={`${s.importedSchemes} of ${s.schemes}`} href={user.isAdmin ? "/admin/imports" : undefined} />
      </div>
      {s.importFailures > 0 && <Alert tone="danger">{s.importFailures} import job(s) failed in the last 30 days. <Link className="underline" href="/admin/imports">Review imports</Link>.</Alert>}
      <Card className="p-4">
        <h2 className="mb-2 font-semibold">Recent moderation</h2>
        {history.length === 0 ? <p className="text-sm text-muted-foreground">No moderation actions yet.</p> : (
          <ul className="divide-y text-sm">
            {history.map((h) => (
              <li key={h.id} className="py-1.5">
                <span className="font-medium">{h.action}</span> on {h.targetType}{h.targetUsername ? ` by @${h.targetUsername}` : ""} — @{h.moderatorUsername ?? "system"}
                <span className="text-muted-foreground"> · {formatDateTime(h.createdAt)}{h.reason ? ` · “${h.reason}”` : ""}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
