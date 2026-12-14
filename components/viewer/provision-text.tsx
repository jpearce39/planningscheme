"use client";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { MessageSquarePlus, TextSelect } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Select } from "@/components/ui/form";
import { DiscussionFormDialog, type DiscussionTarget, type PassageAnchor } from "@/components/community/discussion-form";

export interface Marker {
  id: string;
  start: number;
  end: number;
  status: "anchored" | "migrated" | "historical";
  discussionId: string | null;
  discussionTitle: string | null;
}

const MAX_SELECTION = 2000;

/** Text nodes of a container with their offsets in its textContent. */
function textNodes(root: Node): { node: Text; start: number; end: number }[] {
  const out: { node: Text; start: number; end: number }[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let pos = 0;
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const len = (n as Text).data.length;
    out.push({ node: n as Text, start: pos, end: pos + len });
    pos += len;
  }
  return out;
}

function offsetOf(root: HTMLElement, container: Node, offset: number): number {
  const r = document.createRange();
  r.setStart(root, 0);
  r.setEnd(container, offset);
  return r.toString().length;
}

/** Wraps each marker range in <mark>, splitting at every boundary so overlaps work. */
function applyMarkers(root: HTMLElement, markers: Marker[], activeId: string | null) {
  if (!markers.length) return;
  const bounds = Array.from(new Set(markers.flatMap((m) => [m.start, m.end]))).sort((a, b) => a - b);
  for (const { node, start, end } of textNodes(root)) {
    const cuts = bounds.filter((b) => b > start && b < end);
    const points = [start, ...cuts, end];
    const pieces: { text: string; s: number; e: number }[] = [];
    for (let i = 0; i < points.length - 1; i++) {
      pieces.push({ text: node.data.slice(points[i]! - start, points[i + 1]! - start), s: points[i]!, e: points[i + 1]! });
    }
    const covered = pieces.map((p) => markers.filter((m) => m.start <= p.s && m.end >= p.e && p.e > p.s));
    if (!covered.some((c) => c.length)) continue;
    const frag = document.createDocumentFragment();
    pieces.forEach((p, i) => {
      const ms = covered[i]!;
      if (!ms.length) {
        frag.appendChild(document.createTextNode(p.text));
        return;
      }
      const mark = document.createElement("mark");
      mark.className = "pt-anno";
      if (ms.every((m) => m.status === "historical")) mark.classList.add("pt-anno-historical");
      if (activeId && ms.some((m) => m.id === activeId || m.discussionId === activeId)) mark.classList.add("pt-anno-active");
      mark.dataset.anno = ms.map((m) => m.id).join(" ");
      mark.title = ms.map((m) => m.discussionTitle ?? "Annotated passage").join(" · ");
      mark.textContent = p.text;
      mark.tabIndex = 0;
      mark.setAttribute("role", "button");
      mark.setAttribute("aria-label", `Open discussion: ${mark.title}. Passage: ${p.text}`);
      frag.appendChild(mark);
    });
    node.parentNode?.replaceChild(frag, node);
  }
}

export function ProvisionText({ html, markers, target, signedIn, blocker, allowAnnotate }: {
  html: string;
  markers: Marker[];
  target: DiscussionTarget;
  signedIn: boolean;
  blocker: string | null;
  /** False when viewing a historical version: new annotations attach to the current text only. */
  allowAnnotate: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const activeThread = sp.get("thread");
  const activeAnno = sp.get("anno");
  const [selection, setSelection] = useState<{ anchor: PassageAnchor; x: number; y: number } | null>(null);
  const [formAnchor, setFormAnchor] = useState<PassageAnchor | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [formKey, setFormKey] = useState(0);
  const [pickerOpen, setPickerOpen] = useState(false);

  const visibleMarkers = useMemo(() => markers.filter((m) => m.discussionId), [markers]);

  // (Re)render the canonical HTML and decorate annotations.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.innerHTML = html;
    applyMarkers(el, visibleMarkers, activeAnno ?? activeThread);
  }, [html, visibleMarkers, activeAnno, activeThread]);

  useEffect(() => {
    if (!activeAnno && !activeThread) return;
    const el = ref.current?.querySelector<HTMLElement>(".pt-anno-active");
    if (el) {
      const r = el.getBoundingClientRect();
      if (r.top < 80 || r.bottom > window.innerHeight) window.scrollBy({ top: r.top - window.innerHeight / 3, behavior: "smooth" });
    }
  }, [activeAnno, activeThread]);

  const readSelection = useCallback(() => {
    const el = ref.current;
    const sel = window.getSelection();
    if (!el || !sel || sel.isCollapsed || sel.rangeCount === 0) return setSelection(null);
    const range = sel.getRangeAt(0);
    if (!el.contains(range.startContainer) || !el.contains(range.endContainer)) return setSelection(null);
    const text = el.textContent ?? "";
    let start = offsetOf(el, range.startContainer, range.startOffset);
    let end = offsetOf(el, range.endContainer, range.endOffset);
    while (start < end && /\s/.test(text[start]!)) start++;
    while (end > start && /\s/.test(text[end - 1]!)) end--;
    if (end - start < 3 || end - start > MAX_SELECTION) return setSelection(null);
    const startEl = (range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement) as Element | null;
    const blockId = startEl?.closest("[data-block-id]")?.getAttribute("data-block-id") ?? "b0";
    const rect = range.getBoundingClientRect();
    const host = el.getBoundingClientRect();
    setSelection({ anchor: { blockId, start, end, exact: text.slice(start, end) }, x: rect.left - host.left + rect.width / 2, y: rect.top - host.top });
  }, []);

  useEffect(() => {
    if (!allowAnnotate) return;
    const onUp = () => setTimeout(readSelection, 0);
    document.addEventListener("mouseup", onUp);
    document.addEventListener("keyup", onUp);
    document.addEventListener("touchend", onUp);
    return () => {
      document.removeEventListener("mouseup", onUp);
      document.removeEventListener("keyup", onUp);
      document.removeEventListener("touchend", onUp);
    };
  }, [allowAnnotate, readSelection]);

  function openThreadFor(target: EventTarget) {
    const mark = (target as HTMLElement).closest?.("mark.pt-anno") as HTMLElement | null;
    if (!mark) return;
    const ids = (mark.dataset.anno ?? "").split(" ");
    const m = visibleMarkers.find((x) => ids.includes(x.id));
    if (!m?.discussionId) return;
    const next = new URLSearchParams(sp.toString());
    next.set("thread", m.discussionId);
    next.set("anno", m.id);
    next.set("tab", "discussions");
    router.push(`${pathname}?${next.toString()}`, { scroll: false });
  }

  function startDiscussion(anchor: PassageAnchor | null) {
    setFormAnchor(anchor);
    setFormKey((k) => k + 1);
    setFormOpen(true);
    setSelection(null);
    window.getSelection()?.removeAllRanges();
  }

  return (
    <div className="relative">
      {allowAnnotate && (
        <div className="mb-3 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span className="hidden sm:inline">Select any passage to discuss it, or</span>
          <Button type="button" size="xs" variant="outline" onClick={() => setPickerOpen(true)}>
            <TextSelect /> Choose a passage
          </Button>
          <Button type="button" size="xs" variant="outline" onClick={() => startDiscussion(null)}>
            <MessageSquarePlus /> Discuss whole provision
          </Button>
          {visibleMarkers.length > 0 && <span>{visibleMarkers.length} highlighted passage{visibleMarkers.length === 1 ? "" : "s"}. Select a highlight to open its discussion.</span>}
        </div>
      )}
      {!allowAnnotate && visibleMarkers.length > 0 && (
        <p className="mb-3 text-xs text-muted-foreground">Highlights show passages discussed on this version.</p>
      )}

      <div
        ref={ref}
        className="provision-text"
        // Canonical HTML is sanitised with a strict allow-list at import time.
        dangerouslySetInnerHTML={{ __html: html }}
        onClick={(e) => openThreadFor(e.target)}
        onKeyDown={(e) => { if (e.key === "Enter") openThreadFor(e.target); }}
      />

      {selection && (
        <div className="absolute z-30 -translate-x-1/2 -translate-y-full" style={{ left: selection.x, top: selection.y - 6 }}>
          <Button type="button" size="sm" className="shadow-lg" onMouseDown={(e) => e.preventDefault()} onClick={() => startDiscussion(selection.anchor)}>
            <MessageSquarePlus /> Discuss this passage
          </Button>
        </div>
      )}

      <PassagePicker open={pickerOpen} onOpenChange={setPickerOpen} getRoot={() => ref.current} onChoose={(a) => { setPickerOpen(false); startDiscussion(a); }} />
      <DiscussionFormDialog key={formKey} target={target} anchor={formAnchor} open={formOpen} onOpenChange={setFormOpen} signedIn={signedIn} blocker={blocker} />
    </div>
  );
}

/**
 * Keyboard and screen-reader friendly alternative to mouse selection: choose
 * a paragraph, then select text inside a read-only text box (Shift+Arrow keys).
 */
function PassagePicker({ open, onOpenChange, getRoot, onChoose }: {
  open: boolean; onOpenChange: (o: boolean) => void; getRoot: () => HTMLElement | null; onChoose: (a: PassageAnchor) => void;
}) {
  const [blocks, setBlocks] = useState<{ id: string; start: number; text: string }[]>([]);
  const [blockId, setBlockId] = useState<string>("");
  const [error, setError] = useState<string | null>(null);
  const areaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!open) return;
    const root = getRoot();
    if (!root) return;
    const list = Array.from(root.querySelectorAll<HTMLElement>("[data-block-id]"))
      .filter((el) => !el.querySelector("[data-block-id]"))
      .map((el) => ({ id: el.dataset.blockId!, start: offsetOf(root, el, 0), text: el.textContent ?? "" }))
      .filter((b) => b.text.trim().length > 0);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- snapshot of the rendered text when the dialog opens
    setBlocks(list);
    setBlockId(list[0]?.id ?? "");
    setError(null);
  }, [open, getRoot]);

  const block = blocks.find((b) => b.id === blockId);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent wide title="Choose a passage" description="Pick a paragraph, then select the words you want to discuss (Shift + arrow keys work). Select nothing to use the whole paragraph.">
        <div className="space-y-3">
          <Field label="Paragraph" htmlFor="pp-block">
            <Select id="pp-block" value={blockId} onChange={(e) => setBlockId(e.target.value)}>
              {blocks.map((b, i) => <option key={b.id} value={b.id}>{i + 1}. {b.text.slice(0, 90)}{b.text.length > 90 ? "…" : ""}</option>)}
            </Select>
          </Field>
          {block && (
            <Field label="Text" htmlFor="pp-text">
              <textarea id="pp-text" ref={areaRef} readOnly value={block.text} rows={6} className="w-full rounded-md border border-border-strong bg-surface-muted p-2 font-serif text-sm leading-relaxed focus-visible:outline-2 focus-visible:outline-ring" />
            </Field>
          )}
          {error && <p role="alert" className="text-xs text-danger">{error}</p>}
          <div className="flex justify-end">
            <Button
              type="button"
              disabled={!block}
              onClick={() => {
                if (!block) return;
                const ta = areaRef.current;
                let s = ta?.selectionStart ?? 0;
                let e = ta?.selectionEnd ?? 0;
                if (s === e) { s = 0; e = block.text.length; }
                while (s < e && /\s/.test(block.text[s]!)) s++;
                while (e > s && /\s/.test(block.text[e - 1]!)) e--;
                if (e - s < 3) return setError("Select at least a few words.");
                if (e - s > MAX_SELECTION) return setError(`Select at most ${MAX_SELECTION} characters.`);
                onChoose({ blockId: block.id, start: block.start + s, end: block.start + e, exact: block.text.slice(s, e) });
              }}
            >
              Discuss this passage
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
