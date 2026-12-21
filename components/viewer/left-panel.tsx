import Link from "next/link";
import { Bookmark, Search } from "lucide-react";
import type { CurrentUser } from "@/lib/auth";
import { withUserDb } from "@/lib/db";
import { listBookmarks } from "@/lib/domain/engagement";
import { navAncestors, schemeNavLevel, type SchemeSummary } from "@/lib/domain/schemes";
import { groupIntoSections, sectionOf } from "@/lib/provisions/sections";
import { NavTree, type TreeNode } from "./nav-tree";
import { RecentlyViewed, SchemeSwitcher } from "./left-widgets";

export async function LeftPanel({ scheme, allSchemes, currentProvisionId, currentLabel, viewer, switchHrefs }: {
  scheme: SchemeSummary;
  allSchemes: { slug: string; name: string }[];
  currentProvisionId: string | null;
  currentLabel?: string;
  viewer: CurrentUser | null;
  /** scheme slug -> href of the current clause in that scheme (when it applies) */
  switchHrefs: Record<string, string>;
}) {
  const userId = viewer?.id ?? null;
  const { roots, sections, openSections, preloaded, bookmarks } = await withUserDb(userId, async (tx) => {
    const roots = await schemeNavLevel(tx, scheme.id, null);
    const preloaded: Record<string, TreeNode[]> = {};
    if (currentProvisionId) {
      // One level per ancestor, fetched together (one round trip, not one per level).
      const ancestors = await navAncestors(tx, currentProvisionId);
      const levels = await Promise.all(ancestors.map((a) => schemeNavLevel(tx, scheme.id, a)));
      ancestors.forEach((a, i) => { preloaded[a] = levels[i]!; });
    }
    // The section holding the current clause starts open: its root is an ancestor, or the clause itself.
    const currentRoot = roots.find((r) => r.provisionId === currentProvisionId || preloaded[r.provisionId]);
    const openSections = currentRoot ? [sectionOf(currentRoot.clauseNumber) ?? "other"] : [];
    const sections = groupIntoSections(roots).map((s) => ({ key: s.key, title: s.title, roots: s.items }));
    const bookmarks = userId ? (await listBookmarks(tx, userId)).filter((b) => b.targetType === "provision" && b.href).slice(0, 6) : [];
    return { roots, sections, openSections, preloaded, bookmarks };
  });

  return (
    <div className="space-y-4 py-3">
      <SchemeSwitcher
        currentSlug={scheme.slug}
        schemes={allSchemes.map((s) => ({ slug: s.slug, name: s.name, href: switchHrefs[s.slug] ?? `/schemes/${s.slug}`, applies: !!switchHrefs[s.slug] || !currentProvisionId }))}
      />
      <form action="/search" role="search" className="relative px-3">
        <input type="hidden" name="scheme" value={scheme.slug} />
        <label htmlFor="scheme-search" className="sr-only">Search this scheme</label>
        <Search className="pointer-events-none absolute left-5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <input id="scheme-search" name="q" placeholder="Search this scheme or clause no." className="h-8 w-full rounded-md border bg-background pl-7 pr-2 text-[0.8125rem] focus-visible:outline-2 focus-visible:outline-ring" />
      </form>

      <section aria-labelledby="contents-h">
        <h2 id="contents-h" className="px-3 text-[0.7rem] font-semibold uppercase tracking-wide text-muted-foreground">
          <Link href={`/schemes/${scheme.slug}`} className="hover:underline">Contents</Link>
        </h2>
        {roots.length ? (
          <NavTree schemeSlug={scheme.slug} sections={sections} openSections={openSections} preloaded={preloaded} currentId={currentProvisionId} />
        ) : (
          <p className="px-3 py-2 text-xs text-muted-foreground">No provisions have been imported for this scheme.</p>
        )}
      </section>

      {bookmarks.length > 0 && (
        <section aria-labelledby="bm-h" className="space-y-1">
          <h2 id="bm-h" className="flex items-center gap-1 px-3 text-[0.7rem] font-semibold uppercase tracking-wide text-muted-foreground"><Bookmark className="size-3" aria-hidden /> Bookmarked provisions</h2>
          <ul className="px-1.5">
            {bookmarks.map((b) => (
              <li key={b.id}><Link href={b.href!} className="block truncate rounded px-1.5 py-1 text-[0.8125rem] hover:bg-surface-muted">{b.title} <span className="text-xs text-muted-foreground">· {b.subtitle}</span></Link></li>
            ))}
          </ul>
          <Link href="/bookmarks" className="block px-3 text-xs text-accent-foreground hover:underline">All bookmarks</Link>
        </section>
      )}

      <RecentlyViewed current={currentProvisionId && currentLabel ? { href: switchHrefs[scheme.slug] ?? `/schemes/${scheme.slug}`, label: currentLabel, scheme: scheme.name.replace(/ Planning Scheme$/, ""), at: 0 } : undefined} />
      {viewer && (
        <p className="px-3 text-xs"><Link className="text-accent-foreground hover:underline" href="/dashboard">Followed councils and provisions</Link></p>
      )}
    </div>
  );
}
