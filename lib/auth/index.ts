import "server-only";
import { cache } from "react";
import { redirect, forbidden } from "next/navigation";
import { env } from "@/lib/env";
import { withServiceDb } from "@/lib/db";
import type { AppRole, AuthProvider, CurrentUser } from "./types";
import { localProvider } from "./local-provider";
import { supabaseProvider } from "./supabase-provider";

export type { CurrentUser, AppRole } from "./types";

export function authProvider(): AuthProvider {
  return env().AUTH_PROVIDER === "supabase" ? supabaseProvider : localProvider;
}

/** Loads the signed-in user (once per request). Identity comes only from the verified session. */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const id = await authProvider().getSessionUserId();
  if (!id) return null;
  return loadUser(id);
});

export async function loadUser(id: string): Promise<CurrentUser | null> {
  const rows = await withServiceDb((tx) => tx<{
    id: string; email: string | null; emailConfirmedAt: Date | null; username: string; displayName: string;
    trustLevel: "new" | "trusted"; accountStatus: "active" | "suspended" | "banned"; suspendedUntil: Date | null;
    reputation: number; roles: AppRole[] | null;
  }[]>`
    select p.id, u.email, u.email_confirmed_at, p.username::text as username, p.display_name, p.trust_level,
           p.account_status, p.suspended_until, p.reputation,
           (select array_agg(r.role::text) from public.user_roles r where r.user_id = p.id) as roles
    from public.profiles p join auth.users u on u.id = p.id
    where p.id = ${id}`);
  const r = rows[0];
  if (!r) return null;
  const roles = r.roles ?? [];
  return {
    id: r.id,
    email: r.email,
    emailConfirmed: !!r.emailConfirmedAt,
    username: r.username,
    displayName: r.displayName,
    trustLevel: r.trustLevel,
    accountStatus: r.accountStatus,
    suspendedUntil: r.suspendedUntil,
    reputation: r.reputation,
    roles,
    isModerator: roles.includes("moderator") || roles.includes("admin"),
    isAdmin: roles.includes("admin"),
  };
}

export async function requireUser(next = "/"): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(next)}`);
  return user;
}

export async function requireRole(role: AppRole): Promise<CurrentUser> {
  const user = await requireUser("/admin");
  if (role === "admin" ? !user.isAdmin : !user.isModerator) forbidden();
  return user;
}

/** Why a signed-in user cannot contribute yet (null when they can). */
export function contributionBlocker(user: CurrentUser | null): string | null {
  if (!user) return "Sign in to contribute.";
  if (user.accountStatus === "banned") return "This account has been banned.";
  if (user.accountStatus === "suspended" && (!user.suspendedUntil || user.suspendedUntil > new Date())) {
    return "This account is suspended.";
  }
  if (!user.emailConfirmed) return "Verify your email address to contribute.";
  return null;
}
