"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTransition } from "react";
import { SlidersHorizontal } from "lucide-react";
import { CATEGORY_LABELS, EVIDENCE_LABELS, SORT_LABELS } from "@/lib/labels";
import { cn } from "@/lib/utils";

const sel = "h-7 rounded border border-border-strong bg-surface px-1.5 text-xs focus-visible:outline-2 focus-visible:outline-ring";

export function FiltersBar({ councils, currentCouncilName, show = ["scope", "council", "sort", "category", "evidence", "date", "version"] }: {
  councils: { slug: string; name: string }[];
  currentCouncilName: string | null;
  show?: ("scope" | "council" | "sort" | "category" | "evidence" | "date" | "version")[];
}) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [pending, start] = useTransition();

  function set(key: string, value: string, def: string) {
    const next = new URLSearchParams(sp.toString());
    if (value === def) next.delete(key);
    else next.set(key, value);
    next.delete("page");
    next.delete("thread");
    start(() => router.replace(`${pathname}?${next.toString()}`, { scroll: false }));
  }
  const v = (k: string, d: string) => sp.get(k) ?? d;
  const has = (k: (typeof show)[number]) => show.includes(k);

  return (
    <fieldset className={cn("flex flex-wrap items-center gap-1.5", pending && "opacity-70")} aria-busy={pending}>
      <legend className="sr-only">Filter and sort</legend>
      <SlidersHorizontal className="size-3.5 text-muted-foreground" aria-hidden />
      {has("scope") && (
        <label className="sr-only" htmlFor="f-scope">Scope</label>
      )}
      {has("scope") && (
        <select id="f-scope" className={sel} value={v("scope", "all")} onChange={(e) => set("scope", e.target.value, "all")}>
          <option value="all">All scopes</option>
          <option value="statewide">Statewide</option>
          <option value="council">Council-specific</option>
          <option value="schedule">Schedules</option>
        </select>
      )}
      {has("council") && (
        <>
          <label className="sr-only" htmlFor="f-council">Council</label>
          <select id="f-council" className={sel} value={v("council", "current")} onChange={(e) => set("council", e.target.value, "current")}>
            <option value="current">{currentCouncilName ? `${currentCouncilName} only` : "Every council (labelled)"}</option>
            <option value="all">All councils</option>
            {councils.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}
          </select>
        </>
      )}
      {has("sort") && (
        <>
          <label className="sr-only" htmlFor="f-sort">Sort</label>
          <select id="f-sort" className={sel} value={v("sort", "useful")} onChange={(e) => set("sort", e.target.value, "useful")}>
            {Object.entries(SORT_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </>
      )}
      {(has("category") || has("evidence") || has("date") || has("version")) && (
        <details className="group w-full" open={["category", "evidence", "date", "dversion"].some((k) => sp.get(k))}>
          <summary className="cursor-pointer select-none text-xs text-accent-foreground">More filters</summary>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
      {has("category") && (
        <>
          <label className="sr-only" htmlFor="f-cat">Category</label>
          <select id="f-cat" className={sel} value={v("category", "all")} onChange={(e) => set("category", e.target.value, "all")}>
            <option value="all">All categories</option>
            {Object.entries(CATEGORY_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </>
      )}
      {has("evidence") && (
        <>
          <label className="sr-only" htmlFor="f-ev">Evidence</label>
          <select id="f-ev" className={sel} value={v("evidence", "all")} onChange={(e) => set("evidence", e.target.value, "all")}>
            <option value="all">Any evidence</option>
            {Object.entries(EVIDENCE_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </>
      )}
      {has("date") && (
        <>
          <label className="sr-only" htmlFor="f-date">Date</label>
          <select id="f-date" className={sel} value={v("date", "all")} onChange={(e) => set("date", e.target.value, "all")}>
            <option value="all">Any time</option>
            <option value="30d">Last 30 days</option>
            <option value="12m">Last 12 months</option>
          </select>
        </>
      )}
      {has("version") && (
        <>
          <label className="sr-only" htmlFor="f-ver">Provision version</label>
          <select id="f-ver" className={sel} value={v("dversion", "all")} onChange={(e) => set("dversion", e.target.value, "all")}>
            <option value="all">All versions</option>
            <option value="current">Current version</option>
            <option value="historical">Earlier versions</option>
          </select>
        </>
      )}
          </div>
        </details>
      )}
    </fieldset>
  );
}
