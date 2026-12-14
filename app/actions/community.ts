"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { withUserDb } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { rateLimit, RATE_LIMIT_MESSAGE } from "@/lib/rate-limit";
import { type ActionState, zodState, requireContributor, errorState, str, strs } from "@/lib/actions";
import {
  createDiscussionSchema, createReplySchema, editContributionSchema, voteSchema, createQuestionSchema,
  createAnswerSchema, reportSchema, createDecisionDiscussionSchema, parseLinkLines,
} from "@/lib/validation/community";
import { createDiscussion, createReply, editContribution, softDeleteContribution, castVote, createDecisionDiscussion } from "@/lib/domain/discussions";
import { createQuestion, createAnswer, acceptAnswer } from "@/lib/domain/questions";
import { detectPersonalInformation, personalInformationMessage } from "@/lib/pii";

function piiState(...texts: (string | undefined)[]): ActionState | null {
  const msg = personalInformationMessage(detectPersonalInformation(texts.filter(Boolean).join("\n")));
  return msg ? { ok: false, error: msg } : null;
}

const published = (status: string) =>
  status === "published" ? "Published." : "Submitted. New contributors' posts are reviewed by a moderator before they become public.";

export async function createDiscussionAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const anchorStart = str(fd, "anchorStart");
  const parsed = createDiscussionSchema.safeParse({
    title: str(fd, "title"),
    body: str(fd, "body"),
    category: str(fd, "category"),
    scope: str(fd, "scope"),
    evidenceClass: str(fd, "evidenceClass") || "unverified_report",
    evidenceNote: str(fd, "evidenceNote") || undefined,
    experienceDate: str(fd, "experienceDate"),
    provisionId: str(fd, "provisionId"),
    provisionVersionId: str(fd, "provisionVersionId"),
    schemeId: str(fd, "schemeId"),
    councilIds: strs(fd, "councilIds"),
    links: parseLinkLines(str(fd, "links")),
    anchor: anchorStart
      ? { blockId: str(fd, "anchorBlockId"), exact: str(fd, "anchorExact"), start: anchorStart, end: str(fd, "anchorEnd") }
      : undefined,
  });
  if (!parsed.success) return zodState(parsed.error);
  const pii = piiState(parsed.data.title, parsed.data.body, parsed.data.evidenceNote);
  if (pii) return pii;
  const guard = await requireContributor("contribution");
  if ("state" in guard) return guard.state;
  try {
    const d = await withUserDb(guard.user.id, (tx) => createDiscussion(tx, parsed.data));
    refresh();
    return { ok: true, id: d.id, status: d.status, message: published(d.status) };
  } catch (err) {
    return errorState(err);
  }
}

export async function createDecisionDiscussionAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const parsed = createDecisionDiscussionSchema.safeParse({ title: str(fd, "title"), body: str(fd, "body"), decisionId: str(fd, "decisionId") });
  if (!parsed.success) return zodState(parsed.error);
  const pii = piiState(parsed.data.title, parsed.data.body);
  if (pii) return pii;
  const guard = await requireContributor("contribution");
  if ("state" in guard) return guard.state;
  try {
    const d = await withUserDb(guard.user.id, (tx) => createDecisionDiscussion(tx, parsed.data));
    refresh();
    return { ok: true, id: d.id, status: d.status, message: published(d.status) };
  } catch (err) {
    return errorState(err);
  }
}

export async function createReplyAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const parsed = createReplySchema.safeParse({ discussionId: str(fd, "discussionId"), parentReplyId: str(fd, "parentReplyId"), body: str(fd, "body") });
  if (!parsed.success) return zodState(parsed.error);
  const pii = piiState(parsed.data.body);
  if (pii) return pii;
  const guard = await requireContributor("contribution");
  if ("state" in guard) return guard.state;
  try {
    const r = await withUserDb(guard.user.id, (tx) => createReply(tx, parsed.data));
    refresh();
    return { ok: true, id: r.id, status: r.status, message: published(r.status) };
  } catch (err) {
    return errorState(err);
  }
}

export async function editContributionAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const parsed = editContributionSchema.safeParse({ id: str(fd, "id"), title: str(fd, "title") || undefined, body: str(fd, "body") });
  if (!parsed.success) return zodState(parsed.error);
  const pii = piiState(parsed.data.title, parsed.data.body);
  if (pii) return pii;
  const guard = await requireContributor("contribution");
  if ("state" in guard) return guard.state;
  try {
    const r = await withUserDb(guard.user.id, (tx) => editContribution(tx, parsed.data));
    refresh();
    return { ok: true, status: r.status, message: r.status === "published" ? "Saved." : "Saved. Your edit will be reviewed by a moderator." };
  } catch (err) {
    return errorState(err);
  }
}

export async function deleteContributionAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const id = z.string().uuid().safeParse(str(fd, "id"));
  if (!id.success) return { ok: false, error: "Invalid request." };
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Sign in first." };
  try {
    await withUserDb(user.id, (tx) => softDeleteContribution(tx, id.data));
    refresh();
    return { ok: true, message: "Deleted. The original text is retained for moderation records." };
  } catch (err) {
    return errorState(err);
  }
}

export async function voteAction(contributionId: string, value: number): Promise<ActionState & { upvotes?: number; downvotes?: number; voteScore?: number; myVote?: number }> {
  const parsed = voteSchema.safeParse({ contributionId, value });
  if (!parsed.success) return { ok: false, error: "Invalid vote." };
  const guard = await requireContributor("vote");
  if ("state" in guard) return guard.state;
  try {
    const counts = await withUserDb(guard.user.id, (tx) => castVote(tx, parsed.data.contributionId, parsed.data.value as 1 | -1 | 0));
    return { ok: true, ...counts, myVote: parsed.data.value };
  } catch (err) {
    return errorState(err);
  }
}

export async function createQuestionAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const parsed = createQuestionSchema.safeParse({
    title: str(fd, "title"), body: str(fd, "body"), provisionId: str(fd, "provisionId"),
    provisionVersionId: str(fd, "provisionVersionId"), councilId: str(fd, "councilId"), schemeId: str(fd, "schemeId"),
  });
  if (!parsed.success) return zodState(parsed.error);
  const pii = piiState(parsed.data.title, parsed.data.body);
  if (pii) return pii;
  const guard = await requireContributor("contribution");
  if ("state" in guard) return guard.state;
  try {
    const q = await withUserDb(guard.user.id, (tx) => createQuestion(tx, parsed.data));
    refresh();
    return { ok: true, id: q.id, status: q.status, message: published(q.status) };
  } catch (err) {
    return errorState(err);
  }
}

export async function createAnswerAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const parsed = createAnswerSchema.safeParse({ questionId: str(fd, "questionId"), body: str(fd, "body") });
  if (!parsed.success) return zodState(parsed.error);
  const pii = piiState(parsed.data.body);
  if (pii) return pii;
  const guard = await requireContributor("contribution");
  if ("state" in guard) return guard.state;
  try {
    const a = await withUserDb(guard.user.id, (tx) => createAnswer(tx, parsed.data));
    refresh();
    return { ok: true, id: a.id, status: a.status, message: published(a.status) };
  } catch (err) {
    return errorState(err);
  }
}

export async function acceptAnswerAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const ids = z.object({ questionId: z.string().uuid(), answerId: z.string().uuid().nullable() }).safeParse({
    questionId: str(fd, "questionId"), answerId: str(fd, "answerId") || null,
  });
  if (!ids.success) return { ok: false, error: "Invalid request." };
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Sign in first." };
  try {
    const ok = await withUserDb(user.id, (tx) => acceptAnswer(tx, ids.data.questionId, ids.data.answerId));
    if (!ok) return { ok: false, error: "Only the person who asked can accept an answer." };
    refresh();
    return { ok: true, message: ids.data.answerId ? "Answer accepted." : "Acceptance removed." };
  } catch (err) {
    return errorState(err);
  }
}

export async function reportAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const parsed = reportSchema.safeParse({ targetType: str(fd, "targetType"), targetId: str(fd, "targetId"), reason: str(fd, "reason"), details: str(fd, "details") || undefined });
  if (!parsed.success) return zodState(parsed.error);
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Sign in to report content." };
  if (!(await rateLimit("report", `user:${user.id}`))) return { ok: false, error: RATE_LIMIT_MESSAGE };
  const col = { contribution: "contribution_id", decision: "decision_id", attachment: "attachment_id", profile: "profile_id" }[parsed.data.targetType];
  try {
    await withUserDb(user.id, (tx) => tx`
      insert into public.reports (target_type, ${tx(col)}, reason, details)
      values (${parsed.data.targetType}, ${parsed.data.targetId}, ${parsed.data.reason}, ${parsed.data.details ?? null})`);
    return { ok: true, message: "Thank you. A moderator will review your report." };
  } catch (err) {
    return errorState(err);
  }
}
