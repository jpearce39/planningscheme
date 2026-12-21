import Link from "next/link";
import { ChevronRight } from "lucide-react";
import type { ContentsNode } from "@/lib/domain/schemes";
import type { Section } from "@/lib/provisions/sections";

/**
 * A scheme's full contents, grouped into sections (00, 10, 20 …) like the
 * official ordinance. Built from native <details> elements, so it works
 * without JavaScript and is keyboard and screen-reader accessible.
 */
export function SchemeContents({ schemeSlug, sections }: { schemeSlug: string; sections: Section<ContentsNode>[] }) {
  return (
    <div className="divide-y rounded-md border bg-surface">
      {sections.map((sec) => (
        <details key={sec.key} className="group/sec">
          <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2.5 text-sm font-semibold hover:bg-surface-muted [&::-webkit-details-marker]:hidden">
            <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-open/sec:rotate-90" aria-hidden />
            {sec.key !== "other" && <span className="font-mono text-xs text-muted-foreground">{sec.key}</span>}
            <span>{sec.title}</span>
            <span className="ml-auto text-xs font-normal text-muted-foreground tabular-nums">{countAll(sec.items)}</span>
          </summary>
          <ul className="pb-2 pl-4 pr-2">{sec.items.map((n) => <Item key={n.provisionId} node={n} schemeSlug={schemeSlug} />)}</ul>
        </details>
      ))}
    </div>
  );
}

function Item({ node, schemeSlug }: { node: ContentsNode; schemeSlug: string }) {
  const label = (
    <Link href={`/schemes/${schemeSlug}/clause/${node.slug}`} className="min-w-0 hover:underline">
      {node.clauseNumber && <span className="mr-1.5 font-mono text-xs text-muted-foreground">{node.clauseNumber}</span>}
      {node.title}
      {node.isLocal && <span className="ml-1.5 rounded bg-warning-soft px-1 text-[0.625rem] font-medium text-warning" title="Local provision of this scheme">Local</span>}
    </Link>
  );
  if (!node.children.length) {
    return <li className="py-0.5 pl-5 text-[0.8125rem] leading-snug">{label}</li>;
  }
  return (
    <li className="text-[0.8125rem] leading-snug">
      <details className="group/item">
        <summary className="flex cursor-pointer list-none items-start gap-1 py-0.5 [&::-webkit-details-marker]:hidden">
          <ChevronRight className="mt-0.5 size-3.5 shrink-0 text-muted-foreground transition-transform group-open/item:rotate-90" aria-label="Show sub-clauses" />
          {label}
        </summary>
        <ul className="pl-4">{node.children.map((c) => <Item key={c.provisionId} node={c} schemeSlug={schemeSlug} />)}</ul>
      </details>
    </li>
  );
}

function countAll(nodes: ContentsNode[]): number {
  return nodes.reduce((n, c) => n + 1 + countAll(c.children), 0);
}
