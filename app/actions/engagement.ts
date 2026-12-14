"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { withUserDb } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { rateLimit, RATE_LIMIT_MESSAGE } from "@/lib/rate-limit";
import { type ActionState, errorState, str } from "@/lib/actions";
import { toggleBookmark, toggleFollow, markNotificationsRead, updateNotificationPrefs } from "@/lib/domain/engagement";

const uuid = z.string().uuid();

export async function toggleBookmarkAction(_prev: ActionState, fd: FormData): Promise<ActionState & { active?: boolean }> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Sign in to bookmark." };
  if (!(await rateLimit("generic", `user:${user.id}`))) return { ok: false, error: RATE_LIMIT_MESSAGE };
  const type = str(fd, "type");
  const id = uuid.safeParse(str(fd, "id"));
  const schemeId = str(fd, "schemeId");
  if (!id.success || !["provision", "contribution", "decision"].includes(type ?? "")) return { ok: false, error: "Invalid request." };
  try {
    const active = await withUserDb(user.id, (tx) =>
      toggleBookmark(tx,
        type === "provision" ? { type: "provision", provisionId: id.data, schemeId: schemeId && uuid.safeParse(schemeId).success ? schemeId : null }
        : type === "contribution" ? { type: "contribution", contributionId: id.data }
        : { type: "decision", decisionId: id.data }));
    refresh();
    return { ok: true, active, message: active ? "Bookmarked." : "Bookmark removed." };
  } catch (err) {
    return errorState(err);
  }
}

export async function toggleFollowAction(_prev: ActionState, fd: FormData): Promise<ActionState & { active?: boolean }> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Sign in to follow." };
  if (!(await rateLimit("generic", `user:${user.id}`))) return { ok: false, error: RATE_LIMIT_MESSAGE };
  const type = str(fd, "type");
  const id = uuid.safeParse(str(fd, "id"));
  if (!id.success || !["council", "provision", "contribution"].includes(type ?? "")) return { ok: false, error: "Invalid request." };
  try {
    const active = await withUserDb(user.id, (tx) =>
      toggleFollow(tx,
        type === "council" ? { type: "council", councilId: id.data }
        : type === "provision" ? { type: "provision", provisionId: id.data }
        : { type: "contribution", contributionId: id.data }));
    refresh();
    return { ok: true, active, message: active ? "Following." : "Unfollowed." };
  } catch (err) {
    return errorState(err);
  }
}

export async function markNotificationsReadAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Sign in first." };
  const id = str(fd, "id");
  await withUserDb(user.id, (tx) => markNotificationsRead(tx, id && uuid.safeParse(id).success ? [id] : "all"));
  refresh();
  return { ok: true };
}

export async function updateNotificationPrefsAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Sign in first." };
  const b = (k: string) => fd.get(k) === "on";
  await withUserDb(user.id, (tx) => updateNotificationPrefs(tx, {
    replies: b("replies"), mentions: b("mentions"), acceptedAnswers: b("acceptedAnswers"), followedProvisions: b("followedProvisions"),
    followedCouncils: b("followedCouncils"), provisionChanges: b("provisionChanges"), moderation: b("moderation"), emailEnabled: b("emailEnabled"),
  }));
  refresh();
  return { ok: true, message: "Notification preferences saved." };
}
