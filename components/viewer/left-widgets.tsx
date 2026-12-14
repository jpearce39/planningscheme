"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Clock } from "lucide-react";

const RECENT_KEY = "pt:recent:v1";
interface RecentItem { href: string; label: string; scheme: string; at: number }

/** Remembers recently viewed provisions in this browser only (no server tracking). */
export function RecentlyViewed({ current }: { current?: RecentItem }) {
  const [items, setItems] = useState<RecentItem[]>([]);
  useEffect(() => {
    let list: RecentItem[] = [];
    try { list = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]"); } catch {}
    if (current) {
      list = [current, ...list.filter((i) => i.href !== current.href)].slice(0, 8);
      localStorage.setItem(RECENT_KEY, JSON.stringify(list));
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read browser-only storage after hydration
    setItems(list.filter((i) => i.href !== current?.href).slice(0, 6));
  }, [current]);
  if (!items.length) return null;
  return (
    <section aria-labelledby="recent-h" className="space-y-1">
      <h2 id="recent-h" className="flex items-center gap-1 px-3 text-[0.7rem] font-semibold uppercase tracking-wide text-muted-foreground"><Clock className="size-3" aria-hidden /> Recently viewed</h2>
      <ul className="px-1.5">
        {items.map((i) => (
          <li key={i.href}>
            <Link href={i.href} className="block truncate rounded px-1.5 py-1 text-[0.8125rem] hover:bg-surface-muted" title={`${i.label} — ${i.scheme}`}>
              {i.label} <span className="text-xs text-muted-foreground">· {i.scheme}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * Switches the planning scheme while keeping the current clause when it
 * applies in the target scheme. Statewide discussion stays the same; council
 * discussion changes to the new council.
 */
export function SchemeSwitcher({ schemes, currentSlug }: {
  schemes: { slug: string; name: string; href: string; applies: boolean }[]; currentSlug: string;
}) {
  const router = useRouter();
  return (
    <div className="space-y-1 px-3">
      <label htmlFor="scheme-switch" className="text-[0.7rem] font-semibold uppercase tracking-wide text-muted-foreground">Planning scheme</label>
      <select
        id="scheme-switch"
        value={currentSlug}
        onChange={(e) => {
          const s = schemes.find((x) => x.slug === e.target.value);
          if (s) router.push(s.href);
        }}
        className="h-8 w-full rounded-md border border-border-strong bg-surface px-2 text-[0.8125rem] focus-visible:outline-2 focus-visible:outline-ring"
      >
        {schemes.map((s) => (
          <option key={s.slug} value={s.slug}>{s.name}{s.applies ? "" : " (clause not in scheme)"}</option>
        ))}
      </select>
    </div>
  );
}
