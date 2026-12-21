import "server-only";
import type { ZodError } from "zod";
import { getCurrentUser, contributionBlocker, type CurrentUser } from "@/lib/auth";
import { rateLimit, RATE_LIMIT_MESSAGE, type LimitName } from "@/lib/rate-limit";
import { pgErrorMessage } from "@/lib/db";
import { DomainError } from "@/lib/domain/discussions";

export interface ActionState {
  ok?: boolean;
  message?: string;
  error?: string;
  fieldErrors?: Record<string, string[]>;
  id?: string;
  status?: string;
  redirectTo?: string;
  /**
   * What the person typed, sent back when the form is rejected so it can be
   * shown again (React clears uncontrolled fields after an action). Never
   * include passwords or other secrets.
   */
  values?: Record<string, string>;
}

/** Non-secret form values to send back with a rejected submission (each cut to 400 characters). */
export function echoValues(fd: FormData, keys: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of keys) {
    const v = fd.get(k);
    if (typeof v === "string" && v) out[k] = v.slice(0, 400);
  }
  return out;
}

export function zodState(err: ZodError): ActionState {
  const fieldErrors: Record<string, string[]> = {};
  for (const issue of err.issues) {
    const key = issue.path.join(".") || "form";
    (fieldErrors[key] ??= []).push(issue.message);
  }
  return { ok: false, error: "Please correct the highlighted fields.", fieldErrors };
}

/** Signed-in, verified, active user who is within the rate limit. */
export async function requireContributor(limit: LimitName): Promise<{ user: CurrentUser } | { state: ActionState }> {
  const user = await getCurrentUser();
  const blocker = contributionBlocker(user);
  if (blocker || !user) return { state: { ok: false, error: blocker ?? "Sign in to contribute." } };
  if (!(await rateLimit(limit, `user:${user.id}`))) return { state: { ok: false, error: RATE_LIMIT_MESSAGE } };
  return { user };
}

/** Maps database / domain errors to safe user-facing messages. */
export function errorState(err: unknown): ActionState {
  if (err instanceof DomainError) return { ok: false, error: err.message };
  const msg = pgErrorMessage(err);
  const known: [RegExp, string][] = [
    [/cannot vote on your own/i, "You cannot vote on your own contribution."],
    [/votes can only be cast on published/i, "Votes can only be cast on published contributions."],
    [/row-level security/i, "You do not have permission to do that."],
    [/permission denied/i, "You do not have permission to do that."],
    [/accepted answer must be/i, "Only a published answer to this question can be accepted."],
    [/schedule discussions must be/i, "Schedule discussions must be attached to a schedule."],
    [/statewide discussions must be/i, "Statewide discussions must be attached to a statewide provision."],
    [/only council or schedule discussions/i, "Only council or schedule discussions can be linked to councils."],
    [/decisions_normalized_citation_key|duplicate key.*normalized_citation/i, "A decision with this neutral citation already exists."],
    [/normalized_source_url/i, "A decision with this source URL already exists."],
    [/reports_one_open_per_reporter/i, "You have already reported this. A moderator will review it."],
    [/not permitted/i, "You do not have permission to do that."],
  ];
  for (const [re, text] of known) if (re.test(msg)) return { ok: false, error: text };
  console.error("[planthread] action failed:", msg);
  return { ok: false, error: "Something went wrong. Please try again." };
}

export function str(fd: FormData, key: string): string | undefined {
  const v = fd.get(key);
  return typeof v === "string" ? v : undefined;
}
export function strs(fd: FormData, key: string): string[] {
  return fd.getAll(key).filter((v): v is string => typeof v === "string" && v !== "");
}
