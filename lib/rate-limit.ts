import "server-only";
import { headers } from "next/headers";
import { withServiceDb } from "@/lib/db";
import { sha256 } from "@/lib/auth/password";

export const LIMITS = {
  signUp: { limit: 5, windowSeconds: 3600 },
  signIn: { limit: 10, windowSeconds: 600 },
  passwordReset: { limit: 5, windowSeconds: 3600 },
  contribution: { limit: 20, windowSeconds: 3600 },
  vote: { limit: 120, windowSeconds: 3600 },
  report: { limit: 20, windowSeconds: 3600 },
  upload: { limit: 20, windowSeconds: 3600 },
  decision: { limit: 10, windowSeconds: 3600 },
  generic: { limit: 60, windowSeconds: 600 },
  search: { limit: 300, windowSeconds: 600 },
} as const;

export type LimitName = keyof typeof LIMITS;

export async function clientIpHash(): Promise<string> {
  const h = await headers();
  const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "unknown";
  return sha256(`ip:${ip}`).slice(0, 32);
}

/** Returns true when the action is allowed. Keys are hashed; no raw IPs are stored. */
export async function rateLimit(name: LimitName, subject: string): Promise<boolean> {
  const { limit, windowSeconds } = LIMITS[name];
  const key = `${name}:${sha256(subject).slice(0, 40)}`;
  const rows = await withServiceDb((tx) => tx<{ allowed: boolean }[]>`
    select public.consume_rate_limit(${key}, ${limit}, ${windowSeconds}) as allowed`);
  return rows[0]?.allowed ?? false;
}

export const RATE_LIMIT_MESSAGE = "You're doing that too often. Please wait a little and try again.";
