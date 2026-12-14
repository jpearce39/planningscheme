import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { env } from "@/lib/env";

/**
 * CSRF protection for mutating route handlers (server actions get Next's
 * built-in origin check). Requires a same-origin Origin header, falling back to
 * Sec-Fetch-Site. Requests with neither are refused.
 */
export function sameOrigin(req: NextRequest): boolean {
  const origin = req.headers.get("origin");
  const allowed = new Set([new URL(env().NEXT_PUBLIC_SITE_URL).origin, req.nextUrl.origin]);
  if (origin) return allowed.has(origin);
  return req.headers.get("sec-fetch-site") === "same-origin";
}

export function jsonError(status: number, error: string) {
  return NextResponse.json({ error }, { status, headers: { "Cache-Control": "no-store" } });
}

/** Constant-time bearer check for cron endpoints. Refuses everything if no secret is configured. */
export function cronAuthorized(req: NextRequest): boolean {
  const secret = env().CRON_SECRET;
  if (!secret || secret.length < 16) return false;
  const got = req.headers.get("authorization") ?? "";
  const want = `Bearer ${secret}`;
  if (got.length !== want.length) return false;
  let diff = 0;
  for (let i = 0; i < got.length; i++) diff |= got.charCodeAt(i) ^ want.charCodeAt(i);
  return diff === 0;
}
