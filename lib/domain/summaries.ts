import "server-only";
import type { Queryable, Tx } from "@/lib/db";
import { audit } from "@/lib/audit";
import { sha256Hex } from "@/lib/content/html";
import type { AiSummary, GroundingResult } from "@/lib/ai/grounding";

/** Admin-only data access for decision source text and summaries. Service transactions only. */

export interface DecisionSourceRow {
  id: string;
  sourceUrl: string;
  retrievedAt: Date;
  chars: number;
  rightsNote: string | null;
}

export async function listDecisionSources(db: Queryable, decisionId: string) {
  return db<DecisionSourceRow[]>`
    select id, source_url, retrieved_at, char_length(text_content) as chars, rights_note
    from public.decision_sources where decision_id = ${decisionId} order by retrieved_at desc`;
}

export async function getDecisionSourceText(db: Queryable, sourceId: string) {
  const [s] = await db<{ id: string; decisionId: string; textContent: string }[]>`
    select id, decision_id, text_content from public.decision_sources where id = ${sourceId}`;
  return s ?? null;
}

export async function addDecisionSource(tx: Tx, actorId: string, input: { decisionId: string; sourceUrl: string; text: string; rightsNote: string }) {
  const text = input.text.replace(/\r\n/g, "\n").trim();
  const hash = sha256Hex(text);
  const [row] = await tx<{ id: string }[]>`
    insert into public.decision_sources (decision_id, source_url, text_content, content_hash, rights_note, added_by)
    values (${input.decisionId}, ${input.sourceUrl}, ${text}, ${hash}, ${input.rightsNote}, ${actorId})
    on conflict (decision_id, content_hash) do update set rights_note = excluded.rights_note
    returning id`;
  await audit(tx, actorId, "decision.source_added", "decision", input.decisionId, { sourceId: row!.id, sourceUrl: input.sourceUrl, chars: text.length });
  return row!.id;
}

export interface SummaryRow {
  id: string;
  kind: "ai_draft" | "human";
  status: "draft" | "approved" | "rejected";
  sections: Record<string, string>;
  sourceReferences: { quote: string; paragraph?: string | null }[];
  validation: { ok?: boolean; issues?: { kind: string; detail: string }[] } & Record<string, unknown>;
  model: string | null;
  generatedAt: Date;
  reviewedAt: Date | null;
  reviewNote: string | null;
  sourceId: string | null;
}

export async function listSummaries(db: Queryable, decisionId: string) {
  return db<SummaryRow[]>`
    select id, kind::text as kind, status::text as status, sections, source_references, validation, model,
           generated_at, reviewed_at, review_note, source_id
    from public.decision_summaries where decision_id = ${decisionId} order by generated_at desc`;
}

export async function storeAiDraft(tx: Tx, actorId: string, input: { decisionId: string; sourceId: string; summary: AiSummary; grounding: GroundingResult; model: string }) {
  const [row] = await tx<{ id: string }[]>`
    insert into public.decision_summaries (decision_id, kind, status, source_id, sections, source_references, validation, model, created_by)
    values (${input.decisionId}, 'ai_draft', 'draft', ${input.sourceId}, ${tx.json(input.summary.sections)},
            ${tx.json(input.summary.quotes)}, ${tx.json({ ...input.grounding, insufficientSource: input.summary.insufficientSource } as never)},
            ${input.model}, ${actorId})
    returning id`;
  await audit(tx, actorId, "decision.ai_summary_drafted", "decision", input.decisionId, {
    summaryId: row!.id, model: input.model, groundingOk: input.grounding.ok, issues: input.grounding.issues.length,
  });
  return row!.id;
}

export async function reviewSummary(tx: Tx, actorId: string, summaryId: string, outcome: "approved" | "rejected", note: string | null) {
  const [s] = await tx<{ decisionId: string; validation: { ok?: boolean; insufficientSource?: boolean }; kind: string }[]>`
    select decision_id, validation, kind::text as kind from public.decision_summaries where id = ${summaryId} for update`;
  if (!s) throw new Error("Summary not found");
  if (outcome === "approved" && s.kind === "ai_draft" && (s.validation.ok !== true || s.validation.insufficientSource)) {
    throw new Error("This draft failed grounding checks and cannot be approved. Reject it and regenerate, or write a summary manually.");
  }
  if (outcome === "approved") {
    await tx`update public.decision_summaries set status = 'rejected', review_note = 'Superseded', reviewed_by = ${actorId}, reviewed_at = now()
             where decision_id = ${s.decisionId} and status = 'approved'`;
  }
  await tx`update public.decision_summaries set status = ${outcome}, reviewed_by = ${actorId}, reviewed_at = now(), review_note = ${note}
           where id = ${summaryId}`;
  await audit(tx, actorId, `decision.summary_${outcome}`, "decision", s.decisionId, { summaryId, note });
}
