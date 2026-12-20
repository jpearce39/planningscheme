import { parseDocument } from "htmlparser2";
import render from "dom-serializer";
import { type ChildNode, type Element, isTag, isText } from "domhandler";
import { NO_CONTENT_RE, cleanHeadingText, displayTitle, parseBareClauseNumber, parseHeading, type Heading } from "./headings";
import { AMENDMENT_CODE_RE, STAMP_DATE_RE, fingerprint, isStampOnly, mergeStamps, normalizeForFingerprint, readStamps, type Stamp } from "./normalize";

export interface ExtractedClause {
  /** Identity of the clause within a scheme: "c:55.04-6", "s:32.08:1", "sn:general residential zone:1". */
  key: string;
  heading: Heading;
  html: string;
  /** Normalised text used for the fingerprint. */
  text: string;
  hash: string;
  stamps: Stamp[];
  imagesOmitted: number;
}

export interface ExtractedScheme {
  file: string;
  schemeName: string;
  clauses: ExtractedClause[];
  warnings: string[];
  /** Paragraph style names seen in the document, with counts (for calibration). */
  styles: Record<string, number>;
  /** The Victoria Planning Provisions document: the reference for statewide text, not a scheme. */
  reference?: boolean;
  /** Where this document was downloaded from (from --source-list). */
  sourceUrl?: string | null;
}

/**
 * A top-level clause number with no dot ("24 Mayfield Street Abbotsford") is
 * only trusted when the heading carries an amendment stamp, as every real
 * top-level clause heading in the scheme exports does. Addresses in lists of
 * incorporated documents otherwise read as clause headings.
 */
function plausible(h: Heading, stamped: boolean): boolean {
  if (h.kind !== "clause" || h.clauseNumber.includes(".")) return true;
  return stamped;
}

function escapeText(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

interface Block {
  el: Element;
  text: string;
  headingTag: boolean;
}

const HEADING_TAGS = new Set(["h1", "h2", "h3", "h4", "h5", "h6"]);
const BLOCK_TAGS = new Set(["p", "ul", "ol", "table", "blockquote", "pre", ...HEADING_TAGS]);

export function textOf(node: ChildNode): string {
  if (isText(node)) return node.data;
  if (!isTag(node)) return "";
  const parts = node.children.map(textOf);
  if (node.name === "td" || node.name === "th") return `${parts.join("")} | `;
  if (node.name === "tr" || node.name === "li" || node.name === "br" || BLOCK_TAGS.has(node.name)) return `${parts.join("")}\n`;
  return parts.join("");
}

function headingCandidate(el: Element, text: string): boolean {
  if (HEADING_TAGS.has(el.name)) return true;
  if (el.name !== "p") return false;
  const t = cleanHeadingText(text);
  return t.length > 0 && t.length <= 200 && t === t.toUpperCase() && /[A-Z]{3}/.test(t);
}

function containsHeading(el: Element): boolean {
  for (const child of el.children) {
    if (!isTag(child)) continue;
    if ((HEADING_TAGS.has(child.name) || child.name === "p") && headingCandidate(child, textOf(child))) {
      const t = stripStamps(textOf(child));
      if (parseHeading(t) || parseBareClauseNumber(t)) return true;
    }
    if (containsHeading(child)) return true;
  }
  return false;
}

/** Flattens the document into blocks. Tables that hold a clause heading are opened up cell by cell. */
function collectBlocks(nodes: ChildNode[], out: Block[]) {
  for (const n of nodes) {
    if (!isTag(n)) continue;
    if (n.name === "table" && containsHeading(n)) {
      collectBlocks(n.children, out);
      continue;
    }
    if (["thead", "tbody", "tfoot", "tr", "td", "th", "div", "section", "body", "html"].includes(n.name)) {
      collectBlocks(n.children, out);
      continue;
    }
    if (BLOCK_TAGS.has(n.name)) {
      const text = textOf(n);
      out.push({ el: n, text, headingTag: HEADING_TAGS.has(n.name) });
    }
  }
}

function stripStamps(text: string): string {
  return text.replace(STAMP_DATE_RE, " ").replace(AMENDMENT_CODE_RE, " ").replace(/\s+/g, " ").trim();
}

function removeImages(el: Element): number {
  let n = 0;
  el.children = el.children.filter((c) => {
    if (isTag(c) && c.name === "img") { n++; return false; }
    if (isTag(c)) n += removeImages(c);
    return true;
  });
  return n;
}

/**
 * Regional clauses reuse one number for each region ("17.01-1R Diversified
 * economy - Gippsland", "17.01-1R Diversified economy - Metropolitan
 * Melbourne"), so their identity includes the region: the part of the title
 * after the last dash, or the whole title when there is none.
 */
export function regionKey(title: string): string {
  // One scheme has "?" where the dash should be.
  const parts = cleanHeadingText(title).split(/\s[-‐‑‒–—―−?]\s/);
  const region = parts.length > 1 ? parts[parts.length - 1]! : parts[0]!;
  return region.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "region";
}

export function clauseKey(h: Heading): string {
  if (h.kind === "clause") return /R$/.test(h.clauseNumber) ? `c:${h.clauseNumber}|${regionKey(h.title)}` : `c:${h.clauseNumber}`;
  const num = h.scheduleNumber ?? "";
  if (h.targetClause) return `s:${h.targetClause}:${num}`;
  return `sn:${(h.targetName ?? h.title).toLowerCase()}:${num}`;
}

const SCHEME_NAME_RE = /\b([A-Z][A-Za-z'’.\- ]{1,80}?) (?:Planning Scheme|PLANNING SCHEME)\b/g;
const NOT_NAME = /^(victoria|victorian|the|this|that|a|any|each|every|schedule|clause|planning)$/i;

/** Keeps the trailing capitalised words: "Schedule to the Alpha Shire" -> "Alpha Shire". */
function trailingName(capture: string): string | null {
  const words = cleanHeadingText(capture).split(" ");
  const out: string[] = [];
  for (let i = words.length - 1; i >= 0; i--) {
    const w = words[i]!;
    if (/^[A-Z]/.test(w) && !NOT_NAME.test(w)) { out.unshift(w); continue; }
    if (w === "and" && out.length && i > 0 && /^[A-Z]/.test(words[i - 1]!) && !NOT_NAME.test(words[i - 1]!)) { out.unshift(w); continue; }
    break;
  }
  if (!out.length) return null;
  const name = out.join(" ");
  return name === name.toUpperCase() ? displayTitle(name) : name;
}

export function detectSchemeName(blocks: { text: string }[], fallback: string): string {
  const counts = new Map<string, number>();
  for (const b of blocks.slice(0, 400)) {
    for (const m of b.text.matchAll(SCHEME_NAME_RE)) {
      const name = trailingName(m[1]!);
      if (name) counts.set(name, (counts.get(name) ?? 0) + 1);
    }
  }
  const best = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  return best ? `${best[0]} Planning Scheme` : fallback;
}

/**
 * Splits one scheme's HTML (from the Word conversion) into clauses.
 * Content before the first clause heading (cover page, contents) is ignored.
 */
export function splitSchemeHtml(html: string, file: string, fallbackName: string): Omit<ExtractedScheme, "styles"> {
  const doc = parseDocument(html);
  const blocks: Block[] = [];
  collectBlocks(doc.children, blocks);
  const warnings: string[] = [];
  const schemeName = detectSchemeName(blocks, fallbackName);

  interface Draft { heading: Heading; headingText: string; stamped: boolean; parts: string[]; texts: string[]; stamps: Stamp[]; images: number }
  const drafts: Draft[] = [];
  let current: Draft | null = null;
  let pendingStamps: Stamp[] = [];
  let pendingNumber: string | null = null;

  const start = (heading: Heading, extraStamps: Stamp[], headingText: string) => {
    const stamps = mergeStamps(mergeStamps([], pendingStamps), extraStamps);
    current = { heading, headingText, stamped: stamps.length > 0, parts: [], texts: [], stamps, images: 0 };
    drafts.push(current);
    pendingStamps = [];
    pendingNumber = null;
  };

  for (const b of blocks) {
    const raw = cleanHeadingText(b.text);
    if (!raw && !/<img/i.test(render(b.el))) continue;

    if (raw && isStampOnly(raw)) {
      mergeStamps(pendingStamps, readStamps(raw));
      continue;
    }

    if (raw && headingCandidate(b.el, b.text)) {
      const inlineStamps = readStamps(raw);
      const withoutStamps = stripStamps(raw);
      if (pendingNumber) {
        const h = parseHeading(`${pendingNumber} ${withoutStamps}`);
        if (h && plausible(h, inlineStamps.length + pendingStamps.length > 0)) { start(h, inlineStamps, `${pendingNumber} ${withoutStamps}`); continue; }
        pendingNumber = null;
      }
      const h = parseHeading(withoutStamps);
      if (h && plausible(h, inlineStamps.length + pendingStamps.length > 0)) { start(h, inlineStamps, withoutStamps); continue; }
      const bare = parseBareClauseNumber(withoutStamps);
      if (bare) { pendingNumber = bare; mergeStamps(pendingStamps, inlineStamps); continue; }
    }

    const cur = current as Draft | null;
    if (!cur) continue; // preamble
    if (pendingStamps.length) { mergeStamps(cur.stamps, pendingStamps); pendingStamps = []; }
    if (pendingNumber) { cur.texts.push(pendingNumber); cur.parts.push(`<p>${pendingNumber}</p>`); pendingNumber = null; }
    cur.images += removeImages(b.el);
    const blockHtml = render(b.el);
    if (!cleanHeadingText(textOf(b.el)) && !/<(img|table)/i.test(blockHtml)) continue;
    cur.parts.push(blockHtml);
    cur.texts.push(b.text);
  }

  // One clause per key: a table of contents or a repeated heading produces
  // duplicates; keep the copy with the most text.
  // In documents whose clause headings carry amendment stamps (the scheme
  // exports put one beside every real heading), an unstamped "heading" is a
  // line of body text that happens to start with a clause number, such as
  // "32.08 General Residential Zone" in a table of applied zones. It goes back
  // into the clause it interrupted.
  const clauseDrafts = drafts.filter((d) => d.heading.kind === "clause" && !NO_CONTENT_RE.test(d.heading.title));
  const stampedShare = clauseDrafts.length ? clauseDrafts.filter((d) => d.stamped).length / clauseDrafts.length : 0;
  let demoted = 0;
  if (clauseDrafts.length >= 20 && stampedShare >= 0.9) {
    for (let i = drafts.length - 1; i > 0; i--) {
      const d = drafts[i]!;
      if (d.heading.kind !== "clause" || d.stamped || NO_CONTENT_RE.test(d.heading.title)) continue;
      const prev = drafts[i - 1]!;
      prev.parts.push(`<p>${escapeText(d.headingText)}</p>`, ...d.parts);
      prev.texts.push(d.headingText, ...d.texts);
      prev.images += d.images;
      drafts.splice(i, 1);
      demoted++;
    }
  }

  const byKey = new Map<string, ExtractedClause>();
  let duplicates = 0;
  let placeholders = 0;
  for (const d of drafts) {
    // Empty placeholders ("15.02 [NO CONTENT]") end the previous clause but are not clauses.
    if (d.heading.kind === "clause" && NO_CONTENT_RE.test(d.heading.title)) { placeholders++; continue; }
    const text = normalizeForFingerprint(d.texts.join(" \n "));
    const clause: ExtractedClause = {
      key: clauseKey(d.heading),
      heading: d.heading,
      html: d.parts.join("\n"),
      text,
      hash: fingerprint(text),
      stamps: d.stamps,
      imagesOmitted: d.images,
    };
    const prev = byKey.get(clause.key);
    if (prev) {
      duplicates++;
      // Prefer the copy with an amendment stamp (contents-page entries have none), then the longest.
      const better = (clause.stamps.length > 0) !== (prev.stamps.length > 0) ? clause.stamps.length > 0 : clause.text.length > prev.text.length;
      if (better) byKey.set(clause.key, clause);
    } else {
      byKey.set(clause.key, clause);
    }
  }
  if (demoted) warnings.push(`${demoted} unstamped line(s) that looked like clause headings were kept as text of the clause before.`);
  if (placeholders) warnings.push(`${placeholders} empty "[NO CONTENT]" clause heading(s) skipped.`);
  if (duplicates) warnings.push(`${duplicates} repeated clause heading(s) (usually the table of contents); kept the stamped copy, else the one with the most text.`);
  if (!drafts.length) warnings.push("No clause headings were recognised. Run with --inspect to see the document's heading styles.");
  return { file, schemeName, clauses: [...byKey.values()], warnings };
}
