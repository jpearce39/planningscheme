import "server-only";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { env } from "@/lib/env";
import { withServiceDb } from "@/lib/db";
import type { AuthProvider, AuthResult } from "./types";

export async function createSupabaseServerClient() {
  const e = env();
  const store = await cookies();
  return createServerClient(e.NEXT_PUBLIC_SUPABASE_URL!, e.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        try {
          for (const { name, value, options } of list) store.set(name, value, options);
        } catch {
          // Called from a Server Component: the proxy refreshes sessions instead.
        }
      },
    },
  });
}

function friendly(message: string): string {
  if (/invalid login credentials/i.test(message)) return "Incorrect email or password.";
  if (/email not confirmed/i.test(message)) return "Please verify your email address before signing in.";
  if (/rate limit/i.test(message)) return "Too many attempts. Please wait and try again.";
  return "Authentication failed. Please try again.";
}

export const supabaseProvider: AuthProvider = {
  name: "supabase",

  async getSessionUserId() {
    const supabase = await createSupabaseServerClient();
    const { data } = await supabase.auth.getUser();
    return data.user?.id ?? null;
  },

  async signUp(input): Promise<AuthResult> {
    const taken = await withServiceDb((tx) => tx`select 1 from public.profiles where username = ${input.username}`);
    if (taken.length) return { ok: false, error: "That username is already taken." };
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.auth.signUp({
      email: input.email.trim().toLowerCase(),
      password: input.password,
      options: {
        emailRedirectTo: `${env().NEXT_PUBLIC_SITE_URL}/auth/callback?next=/dashboard`,
        data: { username: input.username, display_name: input.displayName },
      },
    });
    if (error) return { ok: false, error: friendly(error.message) };
    return { ok: true, message: "Check your inbox to verify your email address." };
  },

  async signIn(email, password) {
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
    return error ? { ok: false, error: friendly(error.message) } : { ok: true };
  },

  async signOut() {
    const supabase = await createSupabaseServerClient();
    await supabase.auth.signOut();
  },

  async requestPasswordReset(email) {
    const supabase = await createSupabaseServerClient();
    await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
      redirectTo: `${env().NEXT_PUBLIC_SITE_URL}/auth/callback?next=/reset-password`,
    });
    return { ok: true, message: "If an account exists for that email, a reset link has been sent." };
  },

  async resetPassword(newPassword) {
    const supabase = await createSupabaseServerClient();
    const { data } = await supabase.auth.getUser();
    if (!data.user) return { ok: false, error: "This reset link is invalid or has expired." };
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    return error ? { ok: false, error: friendly(error.message) } : { ok: true, message: "Password updated." };
  },

  async verifyEmail() {
    // Supabase verifies via the link in its own email, which lands on /auth/callback.
    return { ok: false, error: "Use the link in your verification email." };
  },

  async resendVerification(email) {
    const supabase = await createSupabaseServerClient();
    await supabase.auth.resend({
      type: "signup",
      email: email.trim().toLowerCase(),
      options: { emailRedirectTo: `${env().NEXT_PUBLIC_SITE_URL}/auth/callback?next=/dashboard` },
    });
    return { ok: true, message: "If the address needs verification, a new link has been sent." };
  },
};
