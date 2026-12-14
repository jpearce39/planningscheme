/**
 * Generic parser that splits an official HTML document into provision
 * sections by headings that begin with a clause number (e.g.
 * "55.04-6 Daylight to existing windows objective"). Used by the HTML
 * adapter and by administrators importing a downloaded document.
 *
 * It does not guess: headings without a recognisable clause number are kept
 * inside the preceding section, and unparsed documents produce errors in the
 * validation report rather than invented structure.
 */
import { parseDocument, DomUtils } from "htmlparser2";
import render from "dom-serializer";
import type { ChildNode, Element } from "domhandler";

export interface ParsedSection {
  clauseNumber: string;
  title: string;
  html: string;
  parentClause: string | null;
  scheduleNumber: string | null;
}

const HEADING = /^(h[1-6])$/;
const CLAUSE_HEADING_RE = /^\s*(\d{1,2}(?:\.\d{1,2})?(?:-\d{1,3})?)\s+(.{2,300})$/;
const SCHEDULE_RE = /schedule\s+(\d{1,3})\s+to\s+(?:clause\s+)?(\d{1,2}\.\d{2})/i;

export function parentClauseOf(clause: string): string | null {
  if (/-\d+$/.test(clause)) return clause.replace(/-\d+$/, "");
  if (/\.\d+$/.test(clause)) return clause.replace(/\.\d+$/, "");
  return null;
}

export function parseClauseDocument(html: string): { sections: ParsedSection[]; warnings: string[] } {
  const doc = parseDocument(html);
  const body = DomUtils.findOne((e) => e.name === "body", doc.children) ?? doc;
  const warnings: string[] = [];
  const sections: ParsedSection[] = [];
  let current: { clauseNumber: string; title: string; nodes: ChildNode[]; scheduleNumber: string | null } | null = null;

  const flat: ChildNode[] = [];
  const flatten = (nodes: ChildNode[]) => {
    for (const n of nodes) {
      if (n.type === "tag" && ["div", "section", "article", "main"].includes((n as Element).name)) flatten((n as Element).children as ChildNode[]);
      else flat.push(n);
    }
  };
  flatten((body as { children: ChildNode[] }).children);

  for (const node of flat) {
    if (node.type === "tag" && HEADING.test((node as Element).name)) {
      const text = DomUtils.textContent(node).replace(/\s+/g, " ").trim();
      const m = CLAUSE_HEADING_RE.exec(text);
      if (m) {
        if (current) sections.push(finish(current));
        const sched = SCHEDULE_RE.exec(text);
        current = { clauseNumber: m[1]!, title: m[2]!.trim(), nodes: [], scheduleNumber: sched ? sched[1]! : null };
        continue;
      }
    }
    if (current) current.nodes.push(node);
    else if (node.type === "tag" || (node.type === "text" && DomUtils.textContent(node).trim())) {
      warnings.push("Content found before the first clause heading was ignored.");
    }
  }
  if (current) sections.push(finish(current));
  if (!sections.length) warnings.push("No clause headings were recognised in the document.");
  return { sections, warnings: [...new Set(warnings)] };

  function finish(c: { clauseNumber: string; title: string; nodes: ChildNode[]; scheduleNumber: string | null }): ParsedSection {
    return {
      clauseNumber: c.clauseNumber,
      title: c.title,
      html: c.nodes.map((n) => render(n)).join(""),
      parentClause: parentClauseOf(c.clauseNumber),
      scheduleNumber: c.scheduleNumber,
    };
  }
}
