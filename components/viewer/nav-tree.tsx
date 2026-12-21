"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ChevronRight, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

export interface TreeNode {
  provisionId: string;
  slug: string;
  clauseNumber: string | null;
  title: string;
  provisionType: string;
  hasChildren: boolean;
  isLocal: boolean;
}

/**
 * Lazily-loaded scheme navigation (WAI-ARIA tree pattern). The server
 * pre-loads the root level and the ancestors of the current provision.
 */
export interface TreeSection {
  key: string;
  title: string;
  roots: TreeNode[];
}

export function NavTree({ schemeSlug, sections, preloaded, currentId, openSections }: {
  schemeSlug: string;
  /** Top-level clauses grouped into the scheme's sections (00, 10, 20 …). */
  sections: TreeSection[];
  preloaded: Record<string, TreeNode[]>;
  currentId: string | null;
  /** Sections open at first render, e.g. the one holding the current clause. */
  openSections: string[];
}) {
  const [children, setChildren] = useState<Record<string, TreeNode[]>>(preloaded);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(Object.keys(preloaded)));
  const [openSec, setOpenSec] = useState<Set<string>>(() => new Set(openSections));
  const [loading, setLoading] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const treeRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    // Scroll only the sidebar, never the window.
    const el = treeRef.current?.querySelector<HTMLElement>('[aria-current="page"]');
    const box = treeRef.current?.closest<HTMLElement>(".overflow-y-auto");
    if (el && box) {
      const top = el.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;
      box.scrollTop = Math.max(0, top - box.clientHeight / 3);
    }
  }, []);

  async function toggle(node: TreeNode) {
    const id = node.provisionId;
    if (expanded.has(id)) {
      setExpanded((s) => { const n = new Set(s); n.delete(id); return n; });
      return;
    }
    if (!children[id]) {
      setLoading((s) => new Set(s).add(id));
      try {
        const res = await fetch(`/api/schemes/${encodeURIComponent(schemeSlug)}/nav?parent=${id}`);
        if (!res.ok) throw new Error();
        const json = (await res.json()) as { nodes: TreeNode[] };
        setChildren((c) => ({ ...c, [id]: json.nodes }));
        setError(null);
      } catch {
        setError("Could not load this section. Try again.");
        return;
      } finally {
        setLoading((s) => { const n = new Set(s); n.delete(id); return n; });
      }
    }
    setExpanded((s) => new Set(s).add(id));
  }

  /** Arrow-key navigation between visible tree items. */
  function onKeyDown(e: React.KeyboardEvent<HTMLUListElement>) {
    const items = Array.from(treeRef.current?.querySelectorAll<HTMLElement>('[data-tree-item="true"]') ?? []);
    const i = items.indexOf(document.activeElement as HTMLElement);
    if (i < 0) return;
    const go = (j: number) => { e.preventDefault(); items[Math.max(0, Math.min(items.length - 1, j))]?.focus(); };
    if (e.key === "ArrowDown") go(i + 1);
    else if (e.key === "ArrowUp") go(i - 1);
    else if (e.key === "Home") go(0);
    else if (e.key === "End") go(items.length - 1);
    else if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      const li = (document.activeElement as HTMLElement).closest<HTMLElement>("[role=treeitem]");
      const btn = li?.querySelector<HTMLButtonElement>(":scope > div > button[data-toggle]") ?? (li?.hasAttribute("data-section") ? li.querySelector<HTMLButtonElement>(":scope > button") : null);
      const isOpen = li?.getAttribute("aria-expanded") === "true";
      if (e.key === "ArrowRight" && btn && !isOpen) { e.preventDefault(); btn.click(); }
      if (e.key === "ArrowLeft" && btn && isOpen) { e.preventDefault(); btn.click(); }
    }
  }

  const render = (nodes: TreeNode[], depth: number): React.ReactNode =>
    nodes.map((n) => {
      const open = expanded.has(n.provisionId);
      const isCurrent = n.provisionId === currentId;
      return (
        <li key={n.provisionId} role="treeitem" aria-expanded={n.hasChildren ? open : undefined} aria-selected={isCurrent} aria-level={depth + 1}>
          <div className={cn("flex items-start gap-0.5 rounded pr-1", isCurrent && "bg-secondary-soft")} style={{ paddingLeft: depth * 12 }}>
            {n.hasChildren ? (
              <button
                type="button"
                data-toggle
                tabIndex={-1}
                onClick={() => toggle(n)}
                aria-label={`${open ? "Collapse" : "Expand"} ${n.clauseNumber ?? ""} ${n.title}`}
                className="mt-0.5 rounded p-0.5 text-muted-foreground hover:bg-surface-muted"
              >
                {loading.has(n.provisionId) ? <Loader2 className="size-3.5 animate-spin" /> : <ChevronRight className={cn("size-3.5 transition-transform", open && "rotate-90")} />}
              </button>
            ) : (
              <span className="w-[1.125rem] shrink-0" />
            )}
            <Link
              href={`/schemes/${schemeSlug}/clause/${n.slug}`}
              data-tree-item="true"
              aria-current={isCurrent ? "page" : undefined}
              className={cn("min-w-0 flex-1 rounded px-1 py-0.5 text-[0.8125rem] leading-snug hover:underline", isCurrent ? "font-semibold text-foreground" : "text-foreground/85")}
            >
              {n.clauseNumber && <span className="mr-1 font-mono text-[0.75rem] text-muted-foreground">{n.clauseNumber}</span>}
              {n.title}
              {n.isLocal && <span className="ml-1 rounded bg-warning-soft px-1 text-[0.625rem] font-medium text-warning" title="Local provision of this scheme">Local</span>}
            </Link>
          </div>
          {open && children[n.provisionId] && (
            <ul role="group">{render(children[n.provisionId]!, depth + 1)}</ul>
          )}
        </li>
      );
    });

  return (
    <div>
      {error && <p role="alert" className="px-3 py-1 text-xs text-danger">{error}</p>}
      <ul ref={treeRef} role="tree" aria-label="Scheme contents" className="space-y-px p-2" onKeyDown={onKeyDown}>
        {sections.map((sec) => {
          const open = openSec.has(sec.key);
          const toggleSection = () =>
            setOpenSec((set) => { const n = new Set(set); if (n.has(sec.key)) n.delete(sec.key); else n.add(sec.key); return n; });
          return (
            <li key={sec.key} role="treeitem" aria-expanded={open} aria-selected={false} aria-level={1} data-section="">
              <button
                type="button"
                data-tree-item="true"
                onClick={toggleSection}
                className="flex w-full items-start gap-0.5 rounded px-0.5 py-1 text-left text-[0.8125rem] font-semibold leading-snug hover:bg-surface-muted"
              >
                <ChevronRight className={cn("mt-0.5 size-3.5 shrink-0 text-muted-foreground transition-transform", open && "rotate-90")} aria-hidden />
                {sec.key !== "other" && <span className="mr-1 font-mono text-[0.75rem] text-muted-foreground">{sec.key}</span>}
                {sec.title}
              </button>
              {open && <ul role="group">{render(sec.roots, 1)}</ul>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
