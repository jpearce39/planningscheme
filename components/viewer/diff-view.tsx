import type { DiffSegment } from "@/lib/diff";

/** Accessible word diff: insertions/deletions use <ins>/<del> with text cues for screen readers. */
export function DiffView({ segments, className }: { segments: DiffSegment[]; className?: string }) {
  return (
    <div className={className ?? "whitespace-pre-wrap rounded-md border bg-surface p-3 font-serif text-sm leading-relaxed"}>
      {segments.map((s, i) =>
        s.type === "same" ? (
          <span key={i}>{s.text}</span>
        ) : s.type === "added" ? (
          <ins key={i} className="rounded-sm bg-success-soft text-success no-underline decoration-success [text-decoration-line:underline]">
            <span className="sr-only">[added: </span>{s.text}<span className="sr-only">]</span>
          </ins>
        ) : (
          <del key={i} className="rounded-sm bg-danger-soft text-danger">
            <span className="sr-only">[removed: </span>{s.text}<span className="sr-only">]</span>
          </del>
        ),
      )}
    </div>
  );
}
