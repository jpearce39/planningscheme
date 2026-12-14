import "server-only";
import { cookies } from "next/headers";
import { env } from "@/lib/env";
import { withServiceDb } from "@/lib/db";
import { hashPassword, verifyPassword, randomToken, sha256, hmac, safeEqual } from "./password";
import type { AuthProvider, AuthResult, SignUpInput } from "./types";
import { enqueueEmail } from "@/lib/email";

/**
 * DEVELOPMENT-ONLY authentication provider.
 *
 * Stores credentials in the local `auth.users` shim table (scrypt hashes)
 * and sessions in `planthread_local.sessions`. Verification and reset
 * emails are written to the email outbox and shown in /dev/mailbox.
 * It exists so PlanThread runs and can be tested without Supabase
 * credentials. Production deployments must use Supabase Auth.
 */
const COOKIE = "pt_session";
const SESSION_DAYS = 30;

function sign(id: string) {
  return `${id}.${hmac(env().AUTH_SECRET!, id)}`;
}
function unsign(value: string | undefined): string | null {
  if (!value) return null;
  const [id, sig] = value.split(".");
  if (!id || !sig) return null;
  return safeEqual(sig, hmac(env().AUTH_SECRET!, id)) ? id : null;
}

async function createSession(userId: string) {
  const expires = new Date(Date.now() + SESSION_DAYS * 86400_000);
  const [row] = await withServiceDb((tx) => tx<{ id: string }[]>`
    insert into planthread_local.sessions (user_id, expires_at) values (${userId}, ${expires}) returning id`);
  const store = await cookies();
  store.set(COOKIE, sign(row!.id), {
    httpOnly: true,
    sameSite: "lax",
    secure: env().NODE_ENV === "production" && env().NEXT_PUBLIC_SITE_URL.startsWith("https"),
    path: "/",
    expires,
  });
}

async function issueToken(userId: string, kind: "verify_email" | "reset_password", hours: number) {
  const token = randomToken();
  await withServiceDb((tx) => tx`
    insert into planthread_local.tokens (user_id, kind, token_hash, expires_at)
    values (${userId}, ${kind}, ${sha256(token)}, ${new Date(Date.now() + hours * 3600_000)})`);
  return token;
}

async function sendVerification(userId: string, email: string) {
  const token = await issueToken(userId, "verify_email", 48);
  const link = `${env().NEXT_PUBLIC_SITE_URL}/verify-email?token=${encodeURIComponent(token)}`;
  await enqueueEmail({
    to: email,
    userId,
    category: "auth",
    subject: "Verify your PlanThread email address",
    body: `Confirm your email address to start contributing to PlanThread:\n\n${link}\n\nThis link expires in 48 hours.`,
  });
}

export const localProvider: AuthProvider = {
  name: "local",

  async getSessionUserId() {
    const store = await cookies();
    const id = unsign(store.get(COOKIE)?.value);
    if (!id) return null;
    const rows = await withServiceDb((tx) => tx<{ userId: string }[]>`
      select s.user_id from planthread_local.sessions s
      join auth.users u on u.id = s.user_id
      where s.id = ${id} and s.revoked_at is null and s.expires_at > now()`);
    return rows[0]?.userId ?? null;
  },

  async signUp(input: SignUpInput): Promise<AuthResult> {
    const email = input.email.trim().toLowerCase();
    const hash = await hashPassword(input.password);
    const result = await withServiceDb(async (tx) => {
      const existing = await tx`select 1 from auth.users where lower(email) = ${email}`;
      if (existing.length) return { exists: true as const };
      const taken = await tx`select 1 from public.profiles where username = ${input.username}`;
      if (taken.length) return { taken: true as const };
      const [u] = await tx<{ id: string }[]>`
        insert into auth.users (email, encrypted_password, raw_user_meta_data)
        values (${email}, ${hash}, ${tx.json({ username: input.username, display_name: input.displayName })})
        returning id`;
      return { id: u!.id };
    });
    if ("taken" in result) return { ok: false, error: "That username is already taken." };
    // Do not reveal whether an email is registered.
    if ("exists" in result) return { ok: true, message: "Check your inbox to verify your email address." };
    await sendVerification(result.id, email);
    await createSession(result.id);
    return { ok: true, message: "Account created. Check your inbox to verify your email address." };
  },

  async signIn(email, password) {
    const rows = await withServiceDb((tx) => tx<{ id: string; encryptedPassword: string | null; bannedUntil: Date | null }[]>`
      select id, encrypted_password, banned_until from auth.users where lower(email) = ${email.trim().toLowerCase()} and deleted_at is null`);
    const user = rows[0];
    const ok = await verifyPassword(password, user?.encryptedPassword);
    if (!user || !ok) return { ok: false, error: "Incorrect email or password." };
    await withServiceDb((tx) => tx`update auth.users set last_sign_in_at = now() where id = ${user.id}`);
    await createSession(user.id);
    return { ok: true };
  },

  async signOut() {
    const store = await cookies();
    const id = unsign(store.get(COOKIE)?.value);
    if (id) await withServiceDb((tx) => tx`update planthread_local.sessions set revoked_at = now() where id = ${id}`);
    store.delete(COOKIE);
  },

  async requestPasswordReset(email) {
    const rows = await withServiceDb((tx) => tx<{ id: string }[]>`select id from auth.users where lower(email) = ${email.trim().toLowerCase()}`);
    if (rows[0]) {
      const token = await issueToken(rows[0].id, "reset_password", 1);
      await enqueueEmail({
        to: email.trim().toLowerCase(),
        userId: rows[0].id,
        category: "auth",
        subject: "Reset your PlanThread password",
        body: `Reset your password using this link (valid for 1 hour):\n\n${env().NEXT_PUBLIC_SITE_URL}/reset-password?token=${encodeURIComponent(token)}\n\nIf you did not request this, ignore this email.`,
      });
    }
    return { ok: true, message: "If an account exists for that email, a reset link has been sent." };
  },

  async resetPassword(newPassword, token) {
    if (!token) return { ok: false, error: "This reset link is invalid or has expired." };
    const hash = await hashPassword(newPassword);
    const done = await withServiceDb(async (tx) => {
      const [t] = await tx<{ id: string; userId: string }[]>`
        update planthread_local.tokens set used_at = now()
        where token_hash = ${sha256(token)} and kind = 'reset_password' and used_at is null and expires_at > now()
        returning id, user_id`;
      if (!t) return false;
      await tx`update auth.users set encrypted_password = ${hash}, updated_at = now() where id = ${t.userId}`;
      await tx`update planthread_local.sessions set revoked_at = now() where user_id = ${t.userId} and revoked_at is null`;
      return true;
    });
    return done ? { ok: true, message: "Password updated. Please sign in." } : { ok: false, error: "This reset link is invalid or has expired." };
  },

  async verifyEmail(token) {
    const ok = await withServiceDb(async (tx) => {
      const [t] = await tx<{ userId: string }[]>`
        update planthread_local.tokens set used_at = now()
        where token_hash = ${sha256(token)} and kind = 'verify_email' and used_at is null and expires_at > now()
        returning user_id`;
      if (!t) return false;
      await tx`update auth.users set email_confirmed_at = coalesce(email_confirmed_at, now()) where id = ${t.userId}`;
      return true;
    });
    return ok ? { ok: true, message: "Email verified. You can now contribute." } : { ok: false, error: "This verification link is invalid or has expired." };
  },

  async resendVerification(email) {
    const rows = await withServiceDb((tx) => tx<{ id: string }[]>`
      select id from auth.users where lower(email) = ${email.trim().toLowerCase()} and email_confirmed_at is null`);
    if (rows[0]) await sendVerification(rows[0].id, email.trim().toLowerCase());
    return { ok: true, message: "If the address needs verification, a new link has been sent." };
  },
};
