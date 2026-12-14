"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { withUserDb } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { type ActionState, zodState, errorState, str } from "@/lib/actions";
import { updateOwnProfile } from "@/lib/domain/profiles";
import { PROFESSION_LABELS } from "@/lib/labels";
import { detectPersonalInformation, personalInformationMessage } from "@/lib/pii";

const professions = Object.keys(PROFESSION_LABELS) as [string, ...string[]];

export async function updateProfileAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Sign in first." };
  const parsed = z.object({
    displayName: z.string().trim().min(1).max(80),
    bio: z.string().trim().max(1000).optional(),
    profession: z.enum(professions).optional(),
    professionDetail: z.string().trim().max(200).optional(),
    organisation: z.string().trim().max(200).optional(),
  }).safeParse({
    displayName: str(fd, "displayName"), bio: str(fd, "bio") || undefined, profession: str(fd, "profession") || undefined,
    professionDetail: str(fd, "professionDetail") || undefined, organisation: str(fd, "organisation") || undefined,
  });
  if (!parsed.success) return zodState(parsed.error);
  const pii = personalInformationMessage(detectPersonalInformation(`${parsed.data.bio ?? ""}`));
  if (pii) return { ok: false, error: pii };
  try {
    await withUserDb(user.id, (tx) => updateOwnProfile(tx, user.id, {
      displayName: parsed.data.displayName, bio: parsed.data.bio ?? null, profession: parsed.data.profession ?? null,
      professionDetail: parsed.data.professionDetail ?? null, organisation: parsed.data.organisation ?? null,
    }));
    refresh();
    return { ok: true, message: "Profile updated." };
  } catch (err) {
    return errorState(err);
  }
}

export async function requestProfessionalVerificationAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Sign in first." };
  const parsed = z.object({ profession: z.enum(professions), evidenceNote: z.string().trim().min(20).max(2000) })
    .safeParse({ profession: str(fd, "profession"), evidenceNote: str(fd, "evidenceNote") });
  if (!parsed.success) return zodState(parsed.error);
  try {
    await withUserDb(user.id, (tx) => tx`insert into public.professional_verifications (profession, evidence_note) values (${parsed.data.profession}, ${parsed.data.evidenceNote})`);
    return { ok: true, message: "Request submitted. A moderator will review it; your profile will show 'verified' only if it is approved." };
  } catch (err) {
    const e = errorState(err);
    return /duplicate/i.test(String(err)) ? { ok: false, error: "You already have a pending request." } : e;
  }
}
