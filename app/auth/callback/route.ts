import { NextResponse, type NextRequest } from "next/server";
import { env } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/auth/supabase-provider";
import { safeRedirectPath } from "@/lib/utils";

/** Supabase Auth redirect target (email confirmation, password recovery). */
export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const next = safeRedirectPath(url.searchParams.get("next") ?? undefined, "/dashboard");
  if (env().AUTH_PROVIDER !== "supabase") return NextResponse.redirect(new URL("/login", url.origin));
  const code = url.searchParams.get("code");
  if (code) {
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(new URL(next, url.origin));
  }
  return NextResponse.redirect(new URL("/login?error=link", url.origin));
}
