import type { Metadata } from "next";
import Link from "next/link";
import { requireRole } from "@/lib/auth";
import { withServiceDb } from "@/lib/db";
import { openReports } from "@/lib/domain/moderation";
import { resolveReportAction } from "@/app/actions/admin";
import { REPORT_REASON_LABELS, type ReportReason } from "@/lib/labels";
import { formatDateTime } from "@/lib/utils";
import { Badge, Card, EmptyState } from "@/components/ui/misc";
import { ModerationControl } from "@/components/admin/decision-controls";

export const metadata: Metadata = { title: "Reports" };

export default async function ReportsPage() {
  await requireRole("moderator");
  const reports = await withServiceDb((tx) => openReports(tx));
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">Resolving a report does not change the content itself. Use the moderation queue or the content&apos;s page to remove or restore it, then resolve the report.</p>
      {reports.length === 0 ? <EmptyState title="No open reports" /> : (
        <ul className="space-y-3">
          {reports.map((r) => (
            <li key={r.id}>
              <Card className="space-y-2 p-4">
                <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                  <Badge tone="warning">{REPORT_REASON_LABELS[r.reason as ReportReason] ?? r.reason}</Badge>
                  <Badge tone="outline">{r.targetType}</Badge> reported by @{r.reporterUsername} · {formatDateTime(r.createdAt)}
                </div>
                <p className="font-medium">{r.targetLink ? <Link className="hover:underline" href={r.targetLink}>{r.targetTitle ?? "(untitled)"}</Link> : r.targetTitle}</p>
                {r.details && <p className="whitespace-pre-wrap text-sm">{r.details}</p>}
                <ModerationControl action={resolveReportAction} id={r.id} field="outcome" reasonLabel="Resolution note (logged)"
                  options={[["actioned", "Actioned"], ["dismissed", "Dismissed"]]} />
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
