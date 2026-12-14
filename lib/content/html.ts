/**
 * Sanitisation and canonicalisation of official provision HTML.
 *
 * Imported HTML is untrusted. It is (1) sanitised with an allow-list (no
 * scripts, styles, event handlers, iframes or unknown URL schemes), then
 * (2) canonicalised so that the stored HTML's DOM textContent equals the
 * stored plain text exactly. That property is what makes text-position
 * annotation selectors portable between server and browser.
 */
import sanitizeHtml from "sanitize-html";
import { parseDocument, DomUtils } from "htmlparser2";
import render from "dom-serializer";
import type { ChildNode, Element, Text, Document } from "domhandler";
import { createHash } from "node:crypto";

const ALLOWED_TAGS = [
  "h1", "h2", "h3", "h4", "h5", "h6", "p", "ul", "ol", "li", "table", "thead", "tbody", "tfoot",
  "tr", "th", "td", "caption", "colgroup", "col", "blockquote", "strong", "b", "em", "i", "u",
  "sub", "sup", "br", "a", "span", "div", "section", "dl", "dt", "dd", "figure", "figcaption", "abbr", "hr",
];

const ALLOWED_CLASSES = ["note", "clause-ref", "table-note", "objective", "standard", "requirement", "decision-guideline"];

/** Elements that carry annotatable text and get a structural block id. */
export const TEXT_BLOCKS = new Set(["p", "li", "h1", "h2", "h3", "h4", "h5", "h6", "td", "th", "dt", "dd", "caption", "figcaption"]);
/** Containers whose whitespace-only children are layout noise. */
const BLOCK_CONTAINERS = new Set(["root", "div", "section", "ul", "ol", "table", "thead", "tbody", "tfoot", "tr", "dl", "blockquote", "figure", "colgroup"]);
const ALL_BLOCKS = new Set([...TEXT_BLOCKS, ...BLOCK_CONTAINERS, "hr"]);

export function sanitizeProvisionHtml(input: string): string {
  return sanitizeHtml(input, {
    allowedTags: ALLOWED_TAGS,
    allowedAttributes: {
      a: ["href", "title", "rel", "target"],
      td: ["colspan", "rowspan", "scope"],
      th: ["colspan", "rowspan", "scope"],
      abbr: ["title"],
      "*": ["class"],
    },
    allowedClasses: { "*": ALLOWED_CLASSES },
    allowedSchemes: ["http", "https", "mailto"],
    allowedSchemesAppliedToAttributes: ["href"],
    allowProtocolRelative: false,
    disallowedTagsMode: "discard",
    nonTextTags: ["script", "style", "textarea", "option", "noscript", "iframe", "object", "embed", "template"],
    transformTags: {
      a: (tagName, attribs) => {
        const href = attribs.href ?? "";
        const external = /^https?:/i.test(href);
        return {
          tagName,
          attribs: {
            ...attribs,
            ...(external ? { rel: "noopener noreferrer nofollow", target: "_blank" } : {}),
          },
        };
      },
    },
  });
}

function isElement(n: ChildNode): n is Element {
  return n.type === "tag";
}
function isText(n: ChildNode): n is Text {
  return n.type === "text";
}

function canonicalizeChildren(parent: Document | Element, parentName: string, state: { n: number }) {
  const kids = [...parent.children] as ChildNode[];
  const out: ChildNode[] = [];
  for (const k of kids) {
    if (k.type === "comment" || k.type === "directive") continue;
    if (isText(k)) {
      const collapsed = k.data.replace(/\s+/g, " ");
      if (BLOCK_CONTAINERS.has(parentName) && collapsed.trim() === "") continue;
      k.data = collapsed;
      out.push(k);
      continue;
    }
    if (isElement(k)) {
      if (TEXT_BLOCKS.has(k.name)) {
        k.attribs["data-block-id"] = `b${++state.n}`;
      }
      canonicalizeChildren(k, k.name, state);
      out.push(k);
    }
  }
  // Trim leading/trailing spaces inside text blocks for stable text.
  if (TEXT_BLOCKS.has(parentName)) {
    const first = out[0];
    const last = out[out.length - 1];
    if (first && isText(first)) first.data = first.data.replace(/^ +/, "");
    if (last && isText(last)) last.data = last.data.replace(/ +$/, "");
  }
  // Separate sibling block elements with a newline text node so that
  // textContent keeps word boundaries between blocks.
  const spaced: ChildNode[] = [];
  out.forEach((node, i) => {
    if (i > 0 && isElement(node) && ALL_BLOCKS.has(node.name)) {
      const prev = spaced[spaced.length - 1];
      if (!(prev && isText(prev) && prev.data.endsWith("\n"))) {
        spaced.push(makeText("\n", parent));
      }
    }
    spaced.push(node);
  });
  parent.children = spaced;
  spaced.forEach((n, i) => {
    n.parent = parent as never;
    n.prev = spaced[i - 1] ?? null;
    n.next = spaced[i + 1] ?? null;
  });
  // empty text nodes
  parent.children = parent.children.filter((n) => !(isText(n) && n.data === ""));
}

function makeText(data: string, parent: Document | Element): Text {
  const doc = parseDocument(" ");
  const t = doc.children[0] as Text;
  t.data = data;
  t.parent = parent as never;
  return t;
}

export interface CanonicalContent {
  html: string;
  text: string;
  hash: string;
  blocks: BlockRange[];
}

export interface BlockRange {
  id: string;
  tag: string;
  start: number;
  end: number;
}

/** Sanitise + canonicalise. Deterministic: same input always yields the same output and hash. */
export function canonicalizeProvisionHtml(input: string): CanonicalContent {
  const clean = sanitizeProvisionHtml(input);
  const doc = parseDocument(clean, { decodeEntities: true });
  canonicalizeChildren(doc, "root", { n: 0 });
  const html = render(doc, { encodeEntities: "utf8", decodeEntities: true }).trim();
  const { text, blocks } = extractText(html);
  return { html, text, blocks, hash: sha256Hex(html) };
}

/** textContent of the HTML, plus offsets of each block. Mirrors the browser's DOM textContent. */
export function extractText(html: string): { text: string; blocks: BlockRange[] } {
  const doc = parseDocument(html, { decodeEntities: true });
  let text = "";
  const blocks: BlockRange[] = [];
  const walk = (nodes: ChildNode[]) => {
    for (const n of nodes) {
      if (isText(n)) text += n.data;
      else if (isElement(n)) {
        const id = n.attribs["data-block-id"];
        const start = text.length;
        walk(n.children as ChildNode[]);
        if (id) blocks.push({ id, tag: n.name, start, end: text.length });
      }
    }
  };
  walk(doc.children as ChildNode[]);
  blocks.sort((a, b) => a.start - b.start);
  return { text, blocks };
}

export function blockAt(blocks: BlockRange[], offset: number): BlockRange | undefined {
  let best: BlockRange | undefined;
  for (const b of blocks) {
    if (offset >= b.start && offset < b.end && (!best || b.end - b.start < best.end - best.start)) best = b;
  }
  return best;
}

export function sha256Hex(input: string): string {
  return createHash("sha256").update(input, "utf8").digest("hex");
}

/** Hash for a metadata-only version (no text available). */
export function metadataHash(meta: Record<string, unknown>): string {
  return sha256Hex(`metadata:${JSON.stringify(meta, Object.keys(meta).sort())}`);
}

/** Collect hrefs found in content (used by validation reports). */
export function extractLinks(html: string): string[] {
  const doc = parseDocument(html);
  return DomUtils.findAll((el) => el.name === "a" && !!el.attribs.href, doc.children).map((a) => a.attribs.href!);
}
