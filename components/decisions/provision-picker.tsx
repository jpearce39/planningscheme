"use client";
import { useEffect, useId, useState } from "react";
import { X } from "lucide-react";
import { Input } from "@/components/ui/form";

export interface PickedProvision { id: string; clauseNumber: string | null; title: string; ownerSchemeName: string | null }

/** Accessible combobox that adds provisions as removable chips. Selected ids are submitted as `name` fields. */
export function ProvisionPicker({ name = "provisionIds", initial = [], label = "Linked provisions" }: { name?: string; initial?: PickedProvision[]; label?: string }) {
  const [picked, setPicked] = useState<PickedProvision[]>(initial);
  const [q, setQ] = useState("");
  const [results, setResults] = useState<PickedProvision[]>([]);
  const [active, setActive] = useState(-1);
  const id = useId();

  useEffect(() => {
    if (!q.trim()) return;
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      fetch(`/api/provisions/pick?q=${encodeURIComponent(q)}`, { signal: ctrl.signal })
        .then((r) => (r.ok ? r.json() : { items: [] }))
        .then((d: { items: PickedProvision[] }) => { setResults(d.items); setActive(-1); })
        .catch(() => {});
    }, 200);
    return () => { clearTimeout(t); ctrl.abort(); };
  }, [q]);

  const add = (p: PickedProvision) => {
    setPicked((cur) => (cur.some((c) => c.id === p.id) ? cur : [...cur, p]));
    setQ(""); setResults([]);
  };
  const listId = `${id}-list`;
  const open = q.trim().length > 0 && results.length > 0;

  return (
    <div className="space-y-2">
      <label htmlFor={`${id}-input`} className="text-sm font-medium">{label}</label>
      {picked.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label="Selected provisions">
          {picked.map((p) => (
            <li key={p.id} className="inline-flex items-center gap-1 rounded border bg-surface-muted px-2 py-0.5 text-xs">
              <input type="hidden" name={name} value={p.id} />
              <span>{p.clauseNumber} {p.title}{p.ownerSchemeName ? ` (${p.ownerSchemeName})` : ""}</span>
              <button type="button" className="rounded p-0.5 hover:bg-border" aria-label={`Remove ${p.clauseNumber ?? ""} ${p.title}`}
                onClick={() => setPicked((cur) => cur.filter((c) => c.id !== p.id))}><X className="size-3" aria-hidden /></button>
            </li>
          ))}
        </ul>
      )}
      <div className="relative">
        <Input id={`${id}-input`} role="combobox" aria-expanded={open} aria-controls={listId} aria-autocomplete="list"
          aria-activedescendant={active >= 0 ? `${id}-opt-${active}` : undefined}
          placeholder="Type a clause number (e.g. 55.04) or title" value={q} onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (!open) return;
            if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(a + 1, results.length - 1)); }
            else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
            else if (e.key === "Enter" && active >= 0) { e.preventDefault(); add(results[active]!); }
            else if (e.key === "Escape") { setResults([]); }
          }} />
        {open && (
          <ul id={listId} role="listbox" className="absolute z-20 mt-1 max-h-64 w-full overflow-auto rounded-md border bg-surface py-1 shadow-lg">
            {results.map((r, i) => (
              <li key={r.id} id={`${id}-opt-${i}`} role="option" aria-selected={i === active}
                className={`cursor-pointer px-3 py-1.5 text-sm ${i === active ? "bg-surface-muted" : ""}`}
                onMouseDown={(e) => { e.preventDefault(); add(r); }}>
                <span className="font-medium">{r.clauseNumber}</span> {r.title}
                <span className="block text-xs text-muted-foreground">{r.ownerSchemeName ?? "Statewide provision"}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
