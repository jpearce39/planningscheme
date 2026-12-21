"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { authProvider } from "@/lib/auth";
import { clientIpHash, rateLimit, RATE_LIMIT_MESSAGE } from "@/lib/rate-limit";
import { safeRedirectPath } from "@/lib/utils";
import { type ActionState, zodState, str, echoValues } from "@/lib/actions";

const passwordSchema = z.string().min(10, "Use at least 10 characters").max(200)
  .refine((p) => /[a-zA-Z]/.test(p) && /[0-9]/.test(p), "Include at least one letter and one number");

const signUpSchema = z.object({
  email: z.string().trim().email("Enter a valid email address").max(254),
  password: passwordSchema,
  username: z.string().trim().toLowerCase().regex(/^[a-z0-9_]{3,30}$/, "3–30 characters: lowercase letters, numbers and underscores"),
  displayName: z.string().trim().min(1, "Enter a display name").max(80),
  acceptTerms: z.literal("on", { message: "You must accept the community guidelines and disclaimer" }),
});

export async function signUpAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  // Sent back with any rejection so the form keeps what was typed (never the password).
  const values = echoValues(fd, ["email", "username", "displayName", "acceptTerms"]);
  const parsed = signUpSchema.safeParse({
    email: str(fd, "email"), password: str(fd, "password"), username: str(fd, "username"),
    displayName: str(fd, "displayName"), acceptTerms: str(fd, "acceptTerms"),
  });
  if (!parsed.success) return { ...zodState(parsed.error), values };
  // Mass account creation safeguard: per-IP limit.
  if (!(await rateLimit("signUp", await clientIpHash()))) return { ok: false, error: RATE_LIMIT_MESSAGE, values };
  // Honeypot field (hidden from people, filled by naive bots).
  if (str(fd, "website")) return { ok: true, message: "Check your inbox to verify your email address." };
  const res = await authProvider().signUp(parsed.data);
  if (!res.ok) return { ok: false, error: res.error, values };
  if (authProvider().name === "local") redirect("/dashboard?welcome=1");
  return { ok: true, message: res.message };
}

const signInSchema = z.object({ email: z.string().trim().email("Enter a valid email address"), password: z.string().min(1, "Enter your password") });

export async function signInAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const parsed = signInSchema.safeParse({ email: str(fd, "email"), password: str(fd, "password") });
  if (!parsed.success) return zodState(parsed.error);
  const ip = await clientIpHash();
  if (!(await rateLimit("signIn", `${ip}:${parsed.data.email.toLowerCase()}`))) return { ok: false, error: RATE_LIMIT_MESSAGE };
  const res = await authProvider().signIn(parsed.data.email, parsed.data.password);
  if (!res.ok) return { ok: false, error: res.error };
  redirect(safeRedirectPath(str(fd, "next"), "/dashboard"));
}

export async function signOutAction() {
  await authProvider().signOut();
  redirect("/");
}

export async function requestPasswordResetAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const email = z.string().trim().email().safeParse(str(fd, "email"));
  if (!email.success) return { ok: false, fieldErrors: { email: ["Enter a valid email address"] } };
  if (!(await rateLimit("passwordReset", await clientIpHash()))) return { ok: false, error: RATE_LIMIT_MESSAGE };
  const res = await authProvider().requestPasswordReset(email.data);
  return res.ok ? { ok: true, message: res.message } : { ok: false, error: res.error };
}

export async function resetPasswordAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const pw = passwordSchema.safeParse(str(fd, "password"));
  if (!pw.success) return { ok: false, fieldErrors: { password: pw.error.issues.map((i) => i.message) } };
  if (str(fd, "password") !== str(fd, "confirm")) return { ok: false, fieldErrors: { confirm: ["Passwords do not match"] } };
  if (!(await rateLimit("passwordReset", await clientIpHash()))) return { ok: false, error: RATE_LIMIT_MESSAGE };
  const res = await authProvider().resetPassword(pw.data, str(fd, "token"));
  return res.ok ? { ok: true, message: res.message } : { ok: false, error: res.error };
}

export async function resendVerificationAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const email = z.string().trim().email().safeParse(str(fd, "email"));
  if (!email.success) return { ok: false, error: "Enter a valid email address" };
  if (!(await rateLimit("passwordReset", await clientIpHash()))) return { ok: false, error: RATE_LIMIT_MESSAGE };
  const res = await authProvider().resendVerification(email.data);
  return res.ok ? { ok: true, message: res.message } : { ok: false, error: res.error };
}

/** Email verification runs on an explicit POST so link scanners that prefetch URLs cannot consume the token. */
export async function verifyEmailAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const token = str(fd, "token");
  if (!token) return { ok: false, error: "This verification link is invalid or has expired." };
  if (!(await rateLimit("passwordReset", await clientIpHash()))) return { ok: false, error: RATE_LIMIT_MESSAGE };
  const res = await authProvider().verifyEmail(token);
  return res.ok ? { ok: true, message: res.message } : { ok: false, error: res.error };
}
