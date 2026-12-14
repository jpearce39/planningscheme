import { z } from "zod";
import { CATEGORIES, EVIDENCE_CLASSES } from "@/lib/labels";

const uuid = z.string().uuid();
const optionalUuid = z.preprocess((v) => (v === "" || v === null ? undefined : v), uuid.optional());

export const titleSchema = z.string().trim().min(5, "Title must be at least 5 characters").max(200, "Title must be at most 200 characters");
export const bodySchema = z.string().trim().min(10, "Write at least 10 characters").max(20000, "Keep it under 20,000 characters");
export const shortBodySchema = z.string().trim().min(2, "Write a little more").max(20000, "Keep it under 20,000 characters");

export const linkSchema = z.object({
  url: z.string().trim().url("Enter a full URL including https://").max(2000).refine((u) => /^https?:\/\//i.test(u), "Only http(s) links are allowed"),
  label: z.string().trim().max(200).optional(),
});

/** Parses "label | url" or bare URL lines from a textarea. */
export function parseLinkLines(raw: string | undefined | null): { url: string; label?: string }[] {
  if (!raw) return [];
  return raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 10)
    .map((line) => {
      const parts = line.split("|").map((p) => p.trim());
      if (parts.length >= 2) return { label: parts[0] || undefined, url: parts.slice(1).join("|") };
      return { url: line };
    });
}

export const anchorInputSchema = z.object({
  blockId: z.string().regex(/^b\d{1,6}$/),
  exact: z.string().min(1).max(2000),
  start: z.coerce.number().int().min(0),
  end: z.coerce.number().int().min(1),
});

export const createDiscussionSchema = z
  .object({
    title: titleSchema,
    body: bodySchema,
    category: z.enum(CATEGORIES as [string, ...string[]]),
    scope: z.enum(["statewide", "council", "schedule"]),
    evidenceClass: z.enum(EVIDENCE_CLASSES as [string, ...string[]]).default("unverified_report"),
    evidenceNote: z.string().trim().max(2000).optional(),
    experienceDate: z.preprocess((v) => (v === "" ? undefined : v), z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional()),
    provisionId: uuid,
    provisionVersionId: optionalUuid,
    schemeId: optionalUuid,
    councilIds: z.array(uuid).max(10).default([]),
    links: z.array(linkSchema).max(10).default([]),
    anchor: anchorInputSchema.optional(),
  })
  .superRefine((v, ctx) => {
    if (v.scope === "council" && v.councilIds.length === 0) {
      ctx.addIssue({ code: "custom", path: ["councilIds"], message: "Choose at least one council for a council-specific discussion" });
    }
    if (v.scope === "statewide" && v.councilIds.length > 0) {
      ctx.addIssue({ code: "custom", path: ["councilIds"], message: "Statewide discussions are not associated with councils" });
    }
    if (v.experienceDate && new Date(v.experienceDate) > new Date()) {
      ctx.addIssue({ code: "custom", path: ["experienceDate"], message: "Experience date cannot be in the future" });
    }
  });
export type CreateDiscussionInput = z.infer<typeof createDiscussionSchema>;

export const createDecisionDiscussionSchema = z.object({
  title: titleSchema,
  body: bodySchema,
  decisionId: uuid,
});

export const createReplySchema = z.object({
  discussionId: uuid,
  parentReplyId: optionalUuid,
  body: shortBodySchema,
});

export const editContributionSchema = z.object({
  id: uuid,
  title: titleSchema.optional(),
  body: shortBodySchema,
});

export const voteSchema = z.object({
  contributionId: uuid,
  value: z.coerce.number().refine((v) => v === 1 || v === -1 || v === 0, "Invalid vote"),
});

export const createQuestionSchema = z.object({
  title: titleSchema,
  body: bodySchema,
  provisionId: uuid,
  provisionVersionId: optionalUuid,
  councilId: optionalUuid,
  schemeId: optionalUuid,
});

export const createAnswerSchema = z.object({
  questionId: uuid,
  body: bodySchema,
});

export const reportSchema = z.object({
  targetType: z.enum(["contribution", "decision", "attachment", "profile"]),
  targetId: uuid,
  reason: z.enum([
    "incorrect_information", "misleading_interpretation", "harassment", "personal_information",
    "defamatory_allegation", "spam", "copyright_concern", "correction_or_right_of_reply", "other",
  ]),
  details: z.string().trim().max(4000).optional(),
});

export const DISCUSSION_FILTER_DEFAULTS = {
  scope: "all",
  council: "current",
  sort: "useful",
  category: "all",
  evidence: "all",
  date: "all",
  version: "all",
  page: 1,
} as const;

export const discussionFiltersSchema = z.object({
  scope: z.enum(["all", "statewide", "council", "schedule"]).catch("all"),
  council: z.string().regex(/^(current|all|[a-z0-9-]{1,80})$/).catch("current"),
  sort: z.enum(["useful", "upvoted", "newest", "oldest", "discussed"]).catch("useful"),
  category: z.enum(["all", ...CATEGORIES] as [string, ...string[]]).catch("all"),
  evidence: z.enum(["all", ...EVIDENCE_CLASSES] as [string, ...string[]]).catch("all"),
  date: z.enum(["30d", "12m", "all"]).catch("all"),
  version: z.enum(["current", "historical", "all"]).catch("all"),
  page: z.coerce.number().int().min(1).max(1000).catch(1),
});
export type DiscussionFilters = z.infer<typeof discussionFiltersSchema>;

export function parseDiscussionFilters(sp: Record<string, string | string[] | undefined>): DiscussionFilters {
  const pick = (k: string) => {
    const v = sp[k];
    return Array.isArray(v) ? v[0] : v;
  };
  return discussionFiltersSchema.parse({
    scope: pick("scope") ?? DISCUSSION_FILTER_DEFAULTS.scope,
    council: pick("council") ?? DISCUSSION_FILTER_DEFAULTS.council,
    sort: pick("sort") ?? DISCUSSION_FILTER_DEFAULTS.sort,
    category: pick("category") ?? DISCUSSION_FILTER_DEFAULTS.category,
    evidence: pick("evidence") ?? DISCUSSION_FILTER_DEFAULTS.evidence,
    date: pick("date") ?? DISCUSSION_FILTER_DEFAULTS.date,
    version: pick("version") ?? DISCUSSION_FILTER_DEFAULTS.version,
    page: pick("page") ?? 1,
  });
}
