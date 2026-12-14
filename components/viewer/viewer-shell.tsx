"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { MessagesSquare, PanelLeftClose, PanelLeftOpen, PanelRightClose, PanelRightOpen, ListTree, X } from "lucide-react";
import { cn } from "@/lib/utils";

const LS_KEY = "pt:viewer-layout:v1";
const LIMITS = { left: [200, 460], right: [300, 640] } as const;

interface Layout { left: number; right: number; leftOpen: boolean; rightOpen: boolean }
const DEFAULT: Layout = { left: 280, right: 400, leftOpen: true, rightOpen: true };

function clamp(v: number, [min, max]: readonly [number, number]) {
  return Math.min(max, Math.max(min, v));
}

/**
 * Three-column research layout. Desktop: resizable, collapsible sidebars
 * (drag or use arrow keys on the separators). Below the lg breakpoint the
 * sidebars become slide-over drawers opened from the toolbar.
 */
export function ViewerShell({ left, center, right, rightLabel = "Discussion", openRightInitially }: {
  left: React.ReactNode; center: React.ReactNode; right: React.ReactNode; rightLabel?: string; openRightInitially?: boolean;
}) {
  const [layout, setLayout] = useState<Layout>(DEFAULT);
  const [mobile, setMobile] = useState<"left" | "right" | null>(null);
  const loaded = useRef(false);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(LS_KEY);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- restore persisted layout after hydration
      if (raw) setLayout({ ...DEFAULT, ...JSON.parse(raw) });
    } catch {}
    loaded.current = true;
  }, []);
  useEffect(() => {
    if (loaded.current) localStorage.setItem(LS_KEY, JSON.stringify(layout));
  }, [layout]);
  useEffect(() => {
    // A deep link to a thread on a small screen opens the discussion drawer.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- responds to navigation state
    if (openRightInitially && window.matchMedia("(max-width: 1023px)").matches) setMobile("right");
  }, [openRightInitially]);
  useEffect(() => {
    if (!mobile) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMobile(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mobile]);

  const startDrag = useCallback((side: "left" | "right", e: React.PointerEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = side === "left" ? layout.left : layout.right;
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      setLayout((l) => ({ ...l, [side]: clamp(side === "left" ? startW + dx : startW - dx, LIMITS[side]) }));
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      document.body.style.userSelect = "";
    };
    document.body.style.userSelect = "none";
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }, [layout.left, layout.right]);

  const keyResize = (side: "left" | "right", e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 48 : 16;
    let delta = 0;
    if (e.key === "ArrowLeft") delta = side === "left" ? -step : step;
    if (e.key === "ArrowRight") delta = side === "left" ? step : -step;
    if (!delta) return;
    e.preventDefault();
    setLayout((l) => ({ ...l, [side]: clamp(l[side] + delta, LIMITS[side]) }));
  };

  const sep = (side: "left" | "right") => (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={side === "left" ? "Resize navigation panel" : "Resize discussion panel"}
      aria-valuenow={layout[side]}
      aria-valuemin={LIMITS[side][0]}
      aria-valuemax={LIMITS[side][1]}
      tabIndex={0}
      onPointerDown={(e) => startDrag(side, e)}
      onKeyDown={(e) => keyResize(side, e)}
      className="group relative hidden w-1.5 shrink-0 cursor-col-resize lg:block focus-visible:outline-2 focus-visible:outline-ring"
    >
      <span className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-border group-hover:bg-ring" />
    </div>
  );

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      {/* Toolbar: mobile drawers + desktop collapse toggles */}
      <div className="flex items-center justify-between gap-2 border-b bg-surface px-2 py-1 lg:hidden">
        <button type="button" onClick={() => setMobile("left")} className="inline-flex items-center gap-1.5 rounded-md px-2 py-1.5 text-[0.8125rem] hover:bg-surface-muted" aria-expanded={mobile === "left"} aria-controls="viewer-left">
          <ListTree className="size-4" /> Contents
        </button>
        <button type="button" onClick={() => setMobile("right")} className="inline-flex items-center gap-1.5 rounded-md px-2 py-1.5 text-[0.8125rem] hover:bg-surface-muted" aria-expanded={mobile === "right"} aria-controls="viewer-right">
          <MessagesSquare className="size-4" /> {rightLabel}
        </button>
      </div>

      <div className="flex min-h-0 flex-1">
        {mobile && <div className="fixed inset-0 z-40 bg-black/40 lg:hidden" onClick={() => setMobile(null)} aria-hidden />}

        <aside
          id="viewer-left"
          aria-label="Planning scheme navigation"
          style={{ ["--w" as string]: `${layout.left}px` }}
          className={cn(
            "z-50 flex-col border-r bg-surface max-lg:overflow-hidden",
            "fixed inset-y-0 left-0 w-[88vw] max-w-sm transition-transform lg:static lg:z-auto lg:w-[var(--w)] lg:max-w-none lg:translate-x-0 lg:transition-none",
            mobile === "left" ? "flex translate-x-0" : "flex -translate-x-full max-lg:invisible",
            !layout.leftOpen && "lg:hidden",
          )}
        >
          <div className="flex items-center justify-between border-b px-3 py-2 lg:hidden">
            <span className="text-sm font-semibold">Contents</span>
            <button type="button" onClick={() => setMobile(null)} aria-label="Close contents" className="rounded p-1 hover:bg-surface-muted"><X className="size-4" /></button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto lg:sticky lg:top-14 lg:max-h-[calc(100dvh-3.5rem)]" onClick={(e) => { if ((e.target as HTMLElement).closest("a")) setMobile(null); }}>
            {left}
          </div>
        </aside>
        {layout.leftOpen && sep("left")}

        <main className="min-w-0 flex-1">
          <div className="hidden items-center justify-between border-b px-2 py-1 lg:flex">
            <button type="button" onClick={() => setLayout((l) => ({ ...l, leftOpen: !l.leftOpen }))} className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-xs text-muted-foreground hover:bg-surface-muted" aria-pressed={layout.leftOpen}>
              {layout.leftOpen ? <PanelLeftClose className="size-4" /> : <PanelLeftOpen className="size-4" />}
              {layout.leftOpen ? "Hide contents" : "Show contents"}
            </button>
            <button type="button" onClick={() => setLayout((l) => ({ ...l, rightOpen: !l.rightOpen }))} className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-xs text-muted-foreground hover:bg-surface-muted" aria-pressed={layout.rightOpen}>
              {layout.rightOpen ? "Hide discussion" : "Show discussion"}
              {layout.rightOpen ? <PanelRightClose className="size-4" /> : <PanelRightOpen className="size-4" />}
            </button>
          </div>
          {center}
        </main>

        {layout.rightOpen && sep("right")}
        <aside
          id="viewer-right"
          aria-label="Discussion, case law and questions"
          style={{ ["--w" as string]: `${layout.right}px` }}
          className={cn(
            "z-50 flex-col border-l bg-surface max-lg:overflow-hidden",
            "fixed inset-y-0 right-0 w-[94vw] max-w-lg transition-transform lg:static lg:z-auto lg:w-[var(--w)] lg:max-w-none lg:translate-x-0 lg:transition-none",
            mobile === "right" ? "flex translate-x-0" : "flex translate-x-full max-lg:invisible",
            !layout.rightOpen && "lg:hidden",
          )}
        >
          <div className="flex items-center justify-between border-b px-3 py-2 lg:hidden">
            <span className="text-sm font-semibold">{rightLabel}</span>
            <button type="button" onClick={() => setMobile(null)} aria-label="Close panel" className="rounded p-1 hover:bg-surface-muted"><X className="size-4" /></button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto lg:sticky lg:top-14 lg:max-h-[calc(100dvh-3.5rem)]">{right}</div>
        </aside>
      </div>
    </div>
  );
}
