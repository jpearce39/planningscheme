import type { Metadata } from "next";
import Link from "next/link";
import { requireRole } from "@/lib/auth";
import { withServiceDb } from "@/lib/db";
import { listUsers } from "@/lib/domain/moderation";
import { setAccountStatusAction, setRoleAction, setTrustAction } from "@/app/actions/admin";
import { formatDate } from "@/lib/utils";
import { ActionForm } from "@/components/ui/action-form";
import { Checkbox, Input, Select } from "@/components/ui/form";
import { Badge, Card, EmptyState } from "@/components/ui/misc";

export const metadata: Metadata = { title: "Users" };

export default async function UsersPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q } = await searchParams;
  const actor = await requireRole("moderator");
  const users = await withServiceDb((tx) => listUsers(tx, q?.trim() || undefined));
  return (
    <div className="space-y-4">
      <form role="search" className="flex max-w-md gap-2">
        <label htmlFor="uq" className="sr-only">Find users</label>
        <Input id="uq" name="q" defaultValue={q} placeholder={actor.isAdmin ? "Username, name or email" : "Username or name"} />
        <button className="rounded-md border px-3 text-sm" type="submit">Search</button>
      </form>
      {!actor.isAdmin && <p className="text-xs text-muted-foreground">Email addresses are visible to administrators only.</p>}
      {users.length === 0 ? <EmptyState title="No users found" /> : (
        <ul className="space-y-3">
          {users.map((u) => {
            const roles = u.roles ?? [];
            const isTargetAdmin = roles.includes("admin");
            const canManage = u.id !== actor.id && (actor.isAdmin || !isTargetAdmin);
            return (
              <li key={u.id}>
                <Card className="space-y-3 p-4">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Link className="font-medium hover:underline" href={`/profile/${u.username}`}>@{u.username}</Link>
                    <span className="text-sm text-muted-foreground">{u.displayName}</span>
                    <Badge tone={u.trustLevel === "trusted" ? "teal" : "neutral"}>{u.trustLevel}{u.trustLocked ? " (locked)" : ""}</Badge>
                    {u.accountStatus !== "active" && <Badge tone="danger">{u.accountStatus}{u.suspendedUntil ? ` until ${formatDate(u.suspendedUntil)}` : ""}</Badge>}
                    {roles.map((r) => <Badge key={r} tone="primary">{r}</Badge>)}
                    {!u.emailConfirmed && <Badge tone="warning">email unverified</Badge>}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {actor.isAdmin && u.email ? `${u.email} · ` : ""}joined {formatDate(u.createdAt)} · {u.contributions} contributions · reputation {u.reputation}
                  </p>
                  {canManage && (
                    <div className="grid gap-3 lg:grid-cols-2">
                      <ActionForm action={setTrustAction} submitLabel="Set trust" size="xs" variant="outline" className="flex flex-wrap items-end gap-2 rounded border p-2">
                        <input type="hidden" name="userId" value={u.id} />
                        <Select aria-label="Trust level" name="level" defaultValue={u.trustLevel} className="h-7 w-auto text-xs">
                          <option value="new">NEW</option><option value="trusted">TRUSTED</option>
                        </Select>
                        <label className="flex items-center gap-1 text-xs"><Checkbox name="locked" defaultChecked={u.trustLocked} /> Lock (no automatic change)</label>
                        <Input aria-label="Reason" name="reason" placeholder="Reason" className="h-7 min-w-32 flex-1 text-xs" />
                      </ActionForm>
                      <ActionForm action={setAccountStatusAction} submitLabel="Set status" size="xs" variant="outline" className="flex flex-wrap items-end gap-2 rounded border p-2"
                        confirm="Change this account's status?">
                        <input type="hidden" name="userId" value={u.id} />
                        <Select aria-label="Account status" name="status" defaultValue={u.accountStatus} className="h-7 w-auto text-xs">
                          <option value="active">Active</option><option value="suspended">Suspended</option>
                          {actor.isAdmin && <option value="banned">Banned</option>}
                        </Select>
                        <Input aria-label="Suspension days" name="days" type="number" min={1} max={365} placeholder="Days" className="h-7 w-20 text-xs" />
                        <Input aria-label="Reason (required)" name="reason" required placeholder="Reason (required)" className="h-7 min-w-32 flex-1 text-xs" />
                      </ActionForm>
                      {actor.isAdmin && (
                        <ActionForm action={setRoleAction} submitLabel="Update role" size="xs" variant="outline" className="flex flex-wrap items-end gap-2 rounded border p-2"
                          confirm="Change this user's role?">
                          <input type="hidden" name="userId" value={u.id} />
                          <Select aria-label="Role" name="role" className="h-7 w-auto text-xs"><option value="moderator">Moderator</option><option value="admin">Admin</option></Select>
                          <Select aria-label="Grant or revoke" name="grant" className="h-7 w-auto text-xs"><option value="true">Grant</option><option value="false">Revoke</option></Select>
                          <Input aria-label="Reason" name="reason" placeholder="Reason" className="h-7 min-w-32 flex-1 text-xs" />
                        </ActionForm>
                      )}
                    </div>
                  )}
                </Card>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
