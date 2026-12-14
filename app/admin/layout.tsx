import type { Metadata } from "next";
import { requireRole } from "@/lib/auth";
import { withServiceDb } from "@/lib/db";
import { overviewStats } from "@/lib/domain/moderation";
import { AdminNav } from "@/components/admin/admin-nav";

export const metadata: Metadata = { title: { template: "%s · Admin · PlanThread", default: "Admin" }, robots: { index: false, follow: false } };

/** Moderator or admin only. Each page and every server action re-checks the role. */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await requireRole("moderator");
  const s = await withServiceDb((tx) => overviewStats(tx));
  return (
    <main className="mx-auto w-full max-w-7xl space-y-6 px-4 py-6">
      <div>
        <h1 className="text-xl font-semibold">Administration</h1>
        <p className="text-sm text-muted-foreground">Signed in as @{user.username} ({user.isAdmin ? "administrator" : "moderator"}). Every action is logged with its reason.</p>
      </div>
      <AdminNav isAdmin={user.isAdmin} counts={{ moderation: s.pendingContributions + s.pendingDecisions + s.pendingAttachments, reports: s.openReports }} />
      {children}
    </main>
  );
}
