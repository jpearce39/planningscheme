import { Fragment } from "react";
import { cn } from "@/lib/utils";

const URL_RE = /(https:\/\/[^\s<>"')\]]+)/g;

/**
 * Renders user-written plain text safely: no HTML is interpreted. Blank lines
 * become paragraphs and https links become external links (rel=nofollow).
 */
export function UserText({ text, className }: { text: string; className?: string }) {
  const paragraphs = text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  return (
    <div className={cn("community-text space-y-3 text-[0.9375rem] leading-relaxed", className)}>
      {paragraphs.map((p, i) => (
        <p key={i} className="whitespace-pre-line break-words">
          {p.split(URL_RE).map((part, j) =>
            j % 2 === 1 ? (
              <a key={j} href={part} rel="nofollow ugc noopener noreferrer" target="_blank" className="text-accent-foreground underline underline-offset-2">
                {part}
              </a>
            ) : (
              <Fragment key={j}>{part}</Fragment>
            ),
          )}
        </p>
      ))}
    </div>
  );
}

/** Renders text containing ts_headline markers (⟦ … ⟧) as <mark>. Never interprets HTML. */
export function Highlighted({ text, start = "⟦", stop = "⟧" }: { text: string; start?: string; stop?: string }) {
  const out: React.ReactNode[] = [];
  let rest = text;
  let k = 0;
  while (rest.length) {
    const a = rest.indexOf(start);
    if (a < 0) {
      out.push(<Fragment key={k++}>{rest}</Fragment>);
      break;
    }
    const b = rest.indexOf(stop, a + start.length);
    if (b < 0) {
      out.push(<Fragment key={k++}>{rest.replace(start, "")}</Fragment>);
      break;
    }
    if (a > 0) out.push(<Fragment key={k++}>{rest.slice(0, a)}</Fragment>);
    out.push(<mark key={k++} className="rounded-sm bg-highlight px-0.5 text-foreground">{rest.slice(a + start.length, b)}</mark>);
    rest = rest.slice(b + stop.length);
  }
  return <>{out}</>;
}
