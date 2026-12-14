import type { Metadata } from "next";
import { requireRole } from "@/lib/auth";
import { withServiceDb } from "@/lib/db";
import { auditLog, recentModerationHistory } from "@/lib/domain/moderation";
import { formatDateTime } from "@/lib/utils";
import { EmptyState } from "@/components/ui/misc";

export const metadata: Metadata = { title: "Audit log" };

export default async function AuditPage() {
  await requireRole("admin");
  const [history, log] = await withServiceDb((tx) => Promise.all([recentModerationHistory(tx, 100), auditLog(tx, 200)]));
  return (
    <div className="space-y-8">
      <section className="space-y-2" aria-labelledby="mh">
        <h2 id="mh" className="font-semibold">Moderation actions</h2>
        {history.length === 0 ? <EmptyState title="None yet" /> : (
          <div className="relative overflow-x-auto rounded-md border bg-surface">
            <table className="w-full text-sm">
              <thead className="border-b bg-surface-muted text-left text-xs text-muted-foreground"><tr>
                <th scope="col" className="px-3 py-2">When</th><th scope="col" className="px-3 py-2">Moderator</th><th scope="col" className="px-3 py-2">Action</th>
                <th scope="col" className="px-3 py-2">Target</th><th scope="col" className="px-3 py-2">Reason</th></tr></thead>
              <tbody className="divide-y">
                {history.map((h) => (
                  <tr key={h.id}><td className="whitespace-nowrap px-3 py-1.5">{formatDateTime(h.createdAt)}</td><td className="px-3 py-1.5">@{h.moderatorUsername ?? "system"}</td>
                    <td className="px-3 py-1.5">{h.action}</td><td className="px-3 py-1.5">{h.targetType}{h.targetUsername ? ` (@${h.targetUsername})` : ""}</td>
                    <td className="px-3 py-1.5 text-muted-foreground">{h.reason ?? "—"}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <section className="space-y-2" aria-labelledby="ah">
        <h2 id="ah" className="font-semibold">Audit log</h2>
        {log.length === 0 ? <EmptyState title="None yet" /> : (
          <div className="relative overflow-x-auto rounded-md border bg-surface">
            <table className="w-full text-sm">
              <thead className="border-b bg-surface-muted text-left text-xs text-muted-foreground"><tr>
                <th scope="col" className="px-3 py-2">When</th><th scope="col" className="px-3 py-2">Actor</th><th scope="col" className="px-3 py-2">Action</th>
                <th scope="col" className="px-3 py-2">Entity</th><th scope="col" className="px-3 py-2">Details</th></tr></thead>
              <tbody className="divide-y">
                {log.map((a) => (
                  <tr key={a.id} className="align-top"><td className="whitespace-nowrap px-3 py-1.5">{formatDateTime(a.createdAt)}</td><td className="px-3 py-1.5">{a.actorUsername ? `@${a.actorUsername}` : "system"}</td>
                    <td className="px-3 py-1.5 font-mono text-xs">{a.action}</td><td className="px-3 py-1.5 text-xs">{a.entityType}{a.entityId ? ` ${a.entityId.slice(0, 8)}` : ""}</td>
                    <td className="max-w-md px-3 py-1.5"><code className="block truncate text-xs text-muted-foreground" title={JSON.stringify(a.details)}>{JSON.stringify(a.details)}</code></td></tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
