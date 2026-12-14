import { diffWordsWithSpace } from "diff";

export interface DiffSegment {
  type: "same" | "added" | "removed";
  text: string;
}

/** Word-level diff between two plain texts. */
export function diffText(before: string, after: string): DiffSegment[] {
  return diffWordsWithSpace(before, after).map((p) => ({
    type: p.added ? "added" : p.removed ? "removed" : "same",
    text: p.value,
  }));
}

export function diffStats(segments: DiffSegment[]) {
  let added = 0;
  let removed = 0;
  for (const s of segments) {
    const words = s.text.trim() ? s.text.trim().split(/\s+/).length : 0;
    if (s.type === "added") added += words;
    if (s.type === "removed") removed += words;
  }
  return { added, removed, identical: added === 0 && removed === 0 };
}
