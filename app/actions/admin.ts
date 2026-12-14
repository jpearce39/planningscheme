"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { createHash } from "node:crypto";
import { getSql, withServiceDb } from "@/lib/db";
import { getCurrentUser, type CurrentUser } from "@/lib/auth";
import { env } from "@/lib/env";
import { type ActionState, str } from "@/lib/actions";
import { audit } from "@/lib/audit";
import * as mod from "@/lib/domain/moderation";
import { releaseFromQuarantine } from "@/lib/domain/attachments";
import { runBundleImport } from "@/lib/ingestion/pipeline";
import { runImportSource } from "@/lib/ingestion/run-source";
import { addDecisionSource, getDecisionSourceText, reviewSummary, storeAiDraft } from "@/lib/domain/summaries";
import { AiUnavailableError, draftDecisionSummary } from "@/lib/ai/summarize";

/*
 * Every action here re-checks the caller's role on the server. Client-sent
 * user IDs are only ever *targets*, never the acting identity.
 */

const uuid = z.string().uuid();
const reasonOf = (fd: FormData) => (str(fd, "reason") ?? "").trim().slice(0, 2000) || null;

async function staff(role: "moderator" | "admin"): Promise<CurrentUser | null> {
  const user = await getCurrentUser();
  if (!user || user.accountStatus !== "active") return null;
  if (role === "admin" ? !user.isAdmin : !user.isModerator) return null;
  return user;
}

function fail(err: unknown): ActionState {
  const message = err instanceof Error ? err.message : "Something went wrong.";
  // Domain functions throw deliberate, user-safe messages; database errors are generic.
  if (err && typeof err === "object" && "code" in err) {
    console.error("[planthread] admin action failed:", message);
    return { ok: false, error: "The change could not be saved." };
  }
  return { ok: false, error: message };
}

const FORBIDDEN: ActionState = { ok: false, error: "You do not have permission to do that." };

// ---------------------------------------------------------------- content
export async function moderateContributionAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await staff("moderator");
  if (!user) return FORBIDDEN;
  const id = uuid.safeParse(str(fd, "id"));
  const action = z.enum(["approve", "reject", "request_changes", "remove", "restore"]).safeParse(str(fd, "action"));
  if (!id.success || !action.success) return { ok: false, error: "Invalid request." };
  try {
    await withServiceDb((tx) => mod.moderateContribution(tx, user.id, id.data, action.data, reasonOf(fd)));
    refresh();
    return { ok: true, message: "Saved." };
  } catch (err) {
    return fail(err);
  }
}

export async function moderateDecisionAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await staff("moderator");
  if (!user) return FORBIDDEN;
  const id = uuid.safeParse(str(fd, "id"));
  const action = z.enum(["approve", "reject", "remove", "verify", "dispute"]).safeParse(str(fd, "action"));
  if (!id.success || !action.success) return { ok: false, error: "Invalid request." };
  try {
    await withServiceDb((tx) => mod.moderateDecision(tx, user.id, id.data, action.data, reasonOf(fd)));
    refresh();
    return { ok: true, message: "Saved." };
  } catch (err) {
    return fail(err);
  }
}

export async function moderateAttachmentAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await staff("moderator");
  if (!user) return FORBIDDEN;
  const id = uuid.safeParse(str(fd, "id"));
  const action = z.enum(["approve", "reject"]).safeParse(str(fd, "action"));
  if (!id.success || !action.success) return { ok: false, error: "Invalid request." };
  try {
    if (action.data === "approve") await releaseFromQuarantine(id.data);
    await withServiceDb((tx) => mod.moderateAttachment(tx, user.id, id.data, action.data, reasonOf(fd)));
    refresh();
    return { ok: true, message: action.data === "approve" ? "File released." : "File rejected." };
  } catch (err) {
    return fail(err);
  }
}

export async function confirmEvidenceAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await staff("moderator");
  if (!user) return FORBIDDEN;
  const id = uuid.safeParse(str(fd, "id"));
  const result = z.enum(["source_confirmed", "unable_to_confirm"]).safeParse(str(fd, "result"));
  if (!id.success || !result.success) return { ok: false, error: "Invalid request." };
  const note = reasonOf(fd);
  if (result.data === "source_confirmed" && !note) return { ok: false, error: "Record what source you checked." };
  try {
    await withServiceDb((tx) => mod.confirmEvidence(tx, user.id, id.data, result.data, note));
    refresh();
    return { ok: true, message: "Saved." };
  } catch (err) {
    return fail(err);
  }
}

export async function resolveReportAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await staff("moderator");
  if (!user) return FORBIDDEN;
  const id = uuid.safeParse(str(fd, "id"));
  const outcome = z.enum(["actioned", "dismissed"]).safeParse(str(fd, "outcome"));
  if (!id.success || !outcome.success) return { ok: false, error: "Invalid request." };
  try {
    await withServiceDb((tx) => mod.resolveReport(tx, user.id, id.data, outcome.data, reasonOf(fd)));
    refresh();
    return { ok: true, message: "Report resolved." };
  } catch (err) {
    return fail(err);
  }
}

export async function resolveCorrectionAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await staff("moderator");
  if (!user) return FORBIDDEN;
  const id = uuid.safeParse(str(fd, "id"));
  const outcome = z.enum(["approved", "rejected"]).safeParse(str(fd, "outcome"));
  if (!id.success || !outcome.success) return { ok: false, error: "Invalid request." };
  try {
    await withServiceDb((tx) => mod.resolveCorrection(tx, user.id, id.data, outcome.data, reasonOf(fd)));
    refresh();
    return { ok: true, message: "Saved." };
  } catch (err) {
    return fail(err);
  }
}

export async function reviewProfessionalAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await staff("moderator");
  if (!user) return FORBIDDEN;
  const id = uuid.safeParse(str(fd, "id"));
  const outcome = z.enum(["approved", "rejected"]).safeParse(str(fd, "outcome"));
  if (!id.success || !outcome.success) return { ok: false, error: "Invalid request." };
  try {
    await withServiceDb((tx) => mod.reviewProfessional(tx, user.id, id.data, outcome.data, reasonOf(fd)));
    refresh();
    return { ok: true, message: "Saved." };
  } catch (err) {
    return fail(err);
  }
}

// ---------------------------------------------------------------- users
export async function setTrustAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await staff("moderator");
  if (!user) return FORBIDDEN;
  const id = uuid.safeParse(str(fd, "userId"));
  const level = z.enum(["new", "trusted"]).safeParse(str(fd, "level"));
  if (!id.success || !level.success) return { ok: false, error: "Invalid request." };
  try {
    await withServiceDb((tx) => mod.setTrust(tx, user.id, id.data, level.data, str(fd, "locked") === "on", reasonOf(fd)));
    refresh();
    return { ok: true, message: "Trust level updated." };
  } catch (err) {
    return fail(err);
  }
}

export async function setAccountStatusAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await staff("moderator");
  if (!user) return FORBIDDEN;
  const id = uuid.safeParse(str(fd, "userId"));
  const status = z.enum(["active", "suspended", "banned"]).safeParse(str(fd, "status"));
  if (!id.success || !status.success) return { ok: false, error: "Invalid request." };
  if (status.data === "banned" && !user.isAdmin) return { ok: false, error: "Only administrators can ban accounts." };
  const reason = reasonOf(fd);
  if (status.data !== "active" && !reason) return { ok: false, error: "A reason is required." };
  let until: Date | null = null;
  if (status.data === "suspended") {
    const days = z.coerce.number().int().min(1).max(365).safeParse(str(fd, "days"));
    if (!days.success) return { ok: false, error: "Choose a suspension length between 1 and 365 days." };
    until = new Date(Date.now() + days.data * 86_400_000);
  }
  try {
    await withServiceDb(async (tx) => {
      const [target] = await tx<{ isAdmin: boolean }[]>`select public.has_role(${id.data}, 'admin') as is_admin`;
      if (target?.isAdmin && !user.isAdmin) throw new Error("Moderators cannot change an administrator's account.");
      await mod.setAccountStatus(tx, user.id, id.data, status.data, until, reason);
    });
    refresh();
    return { ok: true, message: "Account status updated." };
  } catch (err) {
    return fail(err);
  }
}

export async function setRoleAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await staff("admin");
  if (!user) return FORBIDDEN;
  const id = uuid.safeParse(str(fd, "userId"));
  const role = z.enum(["moderator", "admin"]).safeParse(str(fd, "role"));
  if (!id.success || !role.success) return { ok: false, error: "Invalid request." };
  try {
    await withServiceDb((tx) => mod.setRole(tx, user.id, id.data, role.data, str(fd, "grant") === "true", reasonOf(fd)));
    refresh();
    return { ok: true, message: "Role updated." };
  } catch (err) {
    return fail(err);
  }
}

const trustSettingsSchema = z.object({
  requireVerifiedEmail: z.boolean(),
  minAccountAgeDays: z.coerce.number().int().min(0).max(365),
  minApprovedContributions: z.coerce.number().int().min(0).max(100),
  violationLookbackDays: z.coerce.number().int().min(0).max(3650),
  reputationMinVoterAgeDays: z.coerce.number().int().min(0).max(365),
  reputationDailyCap: z.coerce.number().int().min(1).max(10000),
});

export async function updateTrustSettingsAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await staff("admin");
  if (!user) return FORBIDDEN;
  const parsed = trustSettingsSchema.safeParse({
    requireVerifiedEmail: str(fd, "requireVerifiedEmail") === "on",
    minAccountAgeDays: str(fd, "minAccountAgeDays"),
    minApprovedContributions: str(fd, "minApprovedContributions"),
    violationLookbackDays: str(fd, "violationLookbackDays"),
    reputationMinVoterAgeDays: str(fd, "reputationMinVoterAgeDays"),
    reputationDailyCap: str(fd, "reputationDailyCap"),
  });
  if (!parsed.success) return { ok: false, error: "Check the values: they must be whole numbers within range." };
  try {
    await withServiceDb((tx) => mod.updateTrustSettings(tx, user.id, parsed.data));
    refresh();
    return { ok: true, message: "Trust settings saved." };
  } catch (err) {
    return fail(err);
  }
}

// ---------------------------------------------------------------- imports
const MAX_BUNDLE_BYTES = 4 * 1024 * 1024 - 64 * 1024;

export async function uploadBundleAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await staff("admin");
  if (!user) return FORBIDDEN;
  const file = fd.get("bundle");
  if (!(file instanceof File) || file.size === 0) return { ok: false, error: "Choose a bundle file (.json)." };
  if (file.size > MAX_BUNDLE_BYTES) return { ok: false, error: "Uploaded bundles must be under 4 MB. Use the CLI for larger imports." };
  const dryRun = str(fd, "dryRun") === "on";
  let raw: unknown;
  const text = await file.text();
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: "The file is not valid JSON." };
  }
  try {
    const key = dryRun ? null : createHash("sha256").update(text).digest("hex");
    const result = await runBundleImport(getSql(), raw, { trigger: "manual", createdBy: user.id, dryRun, idempotencyKey: key });
    await withServiceDb((tx) => audit(tx, user.id, "import.bundle_uploaded", "import_job", result.jobId, { status: result.status, dryRun, filename: file.name }));
    refresh();
    if (result.error && result.status !== "published") return { ok: false, error: result.error, id: result.jobId, status: result.status };
    return { ok: true, message: result.error ?? `Import ${result.status.replace(/_/g, " ")}.`, id: result.jobId, status: result.status };
  } catch (err) {
    return fail(err);
  }
}

export async function runImportSourceAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await staff("admin");
  if (!user) return FORBIDDEN;
  const slug = z.string().regex(/^[a-z0-9-]{2,80}$/).safeParse(str(fd, "source"));
  if (!slug.success) return { ok: false, error: "Invalid source." };
  try {
    const result = await runImportSource(getSql(), slug.data, {
      trigger: "manual", userAgent: env().INGEST_USER_AGENT, createdBy: user.id, dryRun: str(fd, "dryRun") === "on",
    });
    await withServiceDb((tx) => audit(tx, user.id, "import.source_run", "import_source", null, { source: slug.data }));
    refresh();
    if ("skipped" in result && result.skipped) return { ok: false, error: `Skipped: ${result.reason}.` };
    if ("error" in result && result.error) return { ok: false, error: String(result.error) };
    return { ok: true, message: "Import run finished. See the job list for details." };
  } catch (err) {
    return fail(err);
  }
}

export async function setImportSourceEnabledAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await staff("admin");
  if (!user) return FORBIDDEN;
  const id = uuid.safeParse(str(fd, "id"));
  if (!id.success) return { ok: false, error: "Invalid request." };
  const enabled = str(fd, "enabled") === "true";
  try {
    await withServiceDb(async (tx) => {
      const [src] = await tx<{ rightsStatus: string }[]>`select rights_status::text as rights_status from public.import_sources where id = ${id.data}`;
      if (!src) throw new Error("Source not found");
      if (enabled && (src.rightsStatus === "unknown")) {
        throw new Error("Record the source's licence or permission before enabling scheduled imports.");
      }
      await tx`update public.import_sources set enabled = ${enabled}, updated_at = now() where id = ${id.data}`;
      await audit(tx, user.id, enabled ? "import.source_enabled" : "import.source_disabled", "import_source", id.data);
    });
    refresh();
    return { ok: true, message: enabled ? "Source enabled." : "Source disabled." };
  } catch (err) {
    return fail(err);
  }
}

const importSourceSchema = z.object({
  slug: z.string().regex(/^[a-z0-9-]{2,80}$/, "Slug: 2–80 lowercase letters, numbers and hyphens"),
  name: z.string().trim().min(3).max(200),
  adapter: z.enum(["html-document", "ckan-registry"]),
  baseUrl: z.string().trim().url().refine((u) => u.startsWith("https://"), "Use an https URL").optional(),
  config: z.string().max(20000),
  rightsStatus: z.enum(["unknown", "metadata_only", "excerpts_only", "full_text_permitted"]),
  rightsNote: z.string().trim().max(2000).optional(),
  minRequestIntervalMs: z.coerce.number().int().min(1000).max(600000),
});

/** Registers (or updates) an import source. New sources are always created disabled. */
export async function saveImportSourceAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await staff("admin");
  if (!user) return FORBIDDEN;
  const parsed = importSourceSchema.safeParse({
    slug: str(fd, "slug"), name: str(fd, "name"), adapter: str(fd, "adapter"), baseUrl: str(fd, "baseUrl") || undefined,
    config: str(fd, "config") || "{}", rightsStatus: str(fd, "rightsStatus"), rightsNote: str(fd, "rightsNote") || undefined,
    minRequestIntervalMs: str(fd, "minRequestIntervalMs") || "2000",
  });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input." };
  let config: Record<string, unknown>;
  try {
    const c = JSON.parse(parsed.data.config) as unknown;
    if (!c || typeof c !== "object" || Array.isArray(c)) throw new Error();
    config = c as Record<string, unknown>;
  } catch {
    return { ok: false, error: "Configuration must be a JSON object." };
  }
  if (parsed.data.rightsStatus !== "unknown" && !parsed.data.rightsNote) return { ok: false, error: "Record the basis for the rights status (licence or permission)." };
  const d = parsed.data;
  try {
    await withServiceDb(async (tx) => {
      const [row] = await tx<{ id: string }[]>`
        insert into public.import_sources (slug, name, adapter, base_url, config, rights_status, rights_note, min_request_interval_ms, enabled)
        values (${d.slug}, ${d.name}, ${d.adapter}, ${d.baseUrl ?? null}, ${tx.json(config as never)}, ${d.rightsStatus}, ${d.rightsNote ?? null}, ${d.minRequestIntervalMs}, false)
        on conflict (slug) do update set name = excluded.name, adapter = excluded.adapter, base_url = excluded.base_url, config = excluded.config,
          rights_status = excluded.rights_status, rights_note = excluded.rights_note, min_request_interval_ms = excluded.min_request_interval_ms,
          enabled = case when excluded.rights_status = 'unknown' then false else public.import_sources.enabled end, updated_at = now()
        returning id`;
      await audit(tx, user.id, "import.source_saved", "import_source", row!.id, { slug: d.slug, adapter: d.adapter, rightsStatus: d.rightsStatus });
    });
    refresh();
    return { ok: true, message: "Source saved. Enable it once you have reviewed a dry run." };
  } catch (err) {
    return fail(err);
  }
}

// ---------------------------------------------------------------- case law sources & summaries
const sourceSchema = z.object({
  decisionId: z.string().uuid(),
  sourceUrl: z.string().trim().url().refine((u) => /^https:\/\//i.test(u), "Use an https link"),
  text: z.string().min(500, "Paste the full decision text (at least 500 characters).").max(2_000_000),
  rightsNote: z.string().trim().min(10, "Record how the text was lawfully obtained and the licence that applies.").max(1000),
});

export async function addDecisionSourceAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await staff("admin");
  if (!user) return FORBIDDEN;
  const parsed = sourceSchema.safeParse({ decisionId: str(fd, "decisionId"), sourceUrl: str(fd, "sourceUrl"), text: str(fd, "text"), rightsNote: str(fd, "rightsNote") });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input." };
  try {
    const id = await withServiceDb((tx) => addDecisionSource(tx, user.id, parsed.data));
    refresh();
    return { ok: true, message: "Source text stored. It is visible to administrators only.", id };
  } catch (err) {
    return fail(err);
  }
}

export async function generateSummaryAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await staff("admin");
  if (!user) return FORBIDDEN;
  const sourceId = uuid.safeParse(str(fd, "sourceId"));
  if (!sourceId.success) return { ok: false, error: "Choose a stored source text." };
  try {
    const ctx = await withServiceDb(async (tx) => {
      const src = await getDecisionSourceText(tx, sourceId.data);
      if (!src) return null;
      const [d] = await tx<{ caseName: string; neutralCitation: string }[]>`select case_name, neutral_citation from public.decisions where id = ${src.decisionId}`;
      return d ? { src, d } : null;
    });
    if (!ctx) return { ok: false, error: "Source not found." };
    const draft = await draftDecisionSummary({ caseName: ctx.d.caseName, neutralCitation: ctx.d.neutralCitation, sourceText: ctx.src.textContent });
    const id = await withServiceDb((tx) => storeAiDraft(tx, user.id, { decisionId: ctx.src.decisionId, sourceId: ctx.src.id, ...draft }));
    refresh();
    return draft.grounding.ok && !draft.summary.insufficientSource
      ? { ok: true, message: "Draft created. Review it against the source before approving.", id }
      : { ok: false, error: "A draft was created but failed grounding checks, so it cannot be approved. See the issues listed with it.", id };
  } catch (err) {
    if (err instanceof AiUnavailableError) return { ok: false, error: err.message };
    return fail(err);
  }
}

export async function reviewSummaryAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await staff("admin");
  if (!user) return FORBIDDEN;
  const id = uuid.safeParse(str(fd, "id"));
  const outcome = z.enum(["approved", "rejected"]).safeParse(str(fd, "outcome"));
  if (!id.success || !outcome.success) return { ok: false, error: "Invalid request." };
  if (outcome.data === "approved" && str(fd, "confirmChecked") !== "on") {
    return { ok: false, error: "Confirm that you have checked the draft against the source text." };
  }
  try {
    await withServiceDb((tx) => reviewSummary(tx, user.id, id.data, outcome.data, reasonOf(fd)));
    refresh();
    return { ok: true, message: outcome.data === "approved" ? "Summary approved and published." : "Summary rejected." };
  } catch (err) {
    return fail(err);
  }
}
