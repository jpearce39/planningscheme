"use server";

import { randomUUID } from "node:crypto";
import { refresh } from "next/cache";
import { z } from "zod";
import { withUserDb } from "@/lib/db";
import { type ActionState, zodState, requireContributor, errorState, str, strs } from "@/lib/actions";
import { decisionInputSchema, createDecision, findDuplicateDecisions, linkDecisionToProvision, linkDecisionToCouncil, suggestCorrection } from "@/lib/domain/decisions";
import { detectPersonalInformation, personalInformationMessage } from "@/lib/pii";

export async function submitDecisionAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const parsed = decisionInputSchema.safeParse({
    caseName: str(fd, "caseName"),
    neutralCitation: str(fd, "neutralCitation") ?? "",
    decisionDate: str(fd, "decisionDate"),
    tribunal: str(fd, "tribunal"),
    tribunalOther: str(fd, "tribunalOther") || undefined,
    officialSourceUrl: str(fd, "officialSourceUrl"),
    alternativeSourceUrl: str(fd, "alternativeSourceUrl"),
    isRedDot: fd.get("isRedDot") === "on",
    summary: str(fd, "summary") || undefined,
    keyPrinciples: (str(fd, "keyPrinciples") ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean),
    provisionIds: strs(fd, "provisionIds"),
    councilIds: strs(fd, "councilIds"),
  });
  if (!parsed.success) return zodState(parsed.error);
  const pii = personalInformationMessage(detectPersonalInformation(`${parsed.data.summary ?? ""}\n${parsed.data.keyPrinciples.join("\n")}`));
  if (pii) return { ok: false, error: pii };
  const guard = await requireContributor("decision");
  if ("state" in guard) return guard.state;
  try {
    const dupes = await withUserDb(guard.user.id, (tx) => findDuplicateDecisions(tx, parsed.data.neutralCitation, parsed.data.officialSourceUrl));
    if (dupes.length) {
      return { ok: false, error: `This decision appears to exist already (${dupes[0]!.neutralCitation}). Link it to provisions or suggest a correction instead.`, id: dupes[0]!.id };
    }
    const d = await withUserDb(guard.user.id, (tx) => createDecision(tx, parsed.data));
    return { ok: true, id: d.id, status: d.status, redirectTo: `/decisions/${d.id}`,
      message: d.status === "published" ? "Decision added. A moderator will check the source before it is marked verified." : "Decision submitted for moderation." };
  } catch (err) {
    return errorState(err);
  }
}

export async function linkDecisionAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const parsed = z.object({
    decisionId: z.string().uuid(),
    provisionIds: z.array(z.string().uuid()).max(20),
    councilIds: z.array(z.string().uuid()).max(20),
    note: z.string().trim().max(1000).optional(),
  }).safeParse({ decisionId: str(fd, "decisionId"), provisionIds: strs(fd, "provisionIds"), councilIds: strs(fd, "councilIds"), note: str(fd, "note") || undefined });
  if (!parsed.success) return zodState(parsed.error);
  if (!parsed.data.provisionIds.length && !parsed.data.councilIds.length) return { ok: false, error: "Choose at least one provision or council." };
  const guard = await requireContributor("contribution");
  if ("state" in guard) return guard.state;
  try {
    await withUserDb(guard.user.id, async (tx) => {
      for (const p of parsed.data.provisionIds) await linkDecisionToProvision(tx, parsed.data.decisionId, p, parsed.data.note);
      for (const c of parsed.data.councilIds) await linkDecisionToCouncil(tx, parsed.data.decisionId, c);
    });
    refresh();
    return { ok: true, id: randomUUID(), message: "Links added." };
  } catch (err) {
    return errorState(err);
  }
}

export async function suggestCorrectionAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const parsed = z.object({ decisionId: z.string().uuid(), field: z.string(), suggestion: z.string().trim().min(5).max(4000) })
    .safeParse({ decisionId: str(fd, "decisionId"), field: str(fd, "field"), suggestion: str(fd, "suggestion") });
  if (!parsed.success) return zodState(parsed.error);
  const guard = await requireContributor("report");
  if ("state" in guard) return guard.state;
  try {
    await withUserDb(guard.user.id, (tx) => suggestCorrection(tx, parsed.data.decisionId, parsed.data.field, parsed.data.suggestion));
    return { ok: true, message: "Thanks. A moderator will review your suggested correction." };
  } catch (err) {
    return errorState(err);
  }
}
