/**
 * Victorian planning scheme Word exports put each clause number and its
 * amendment stamp ("15.01-1S", "02/09/2025", "VC283") in a floating text box
 * anchored inside the heading paragraph. mammoth does not read text boxes, so
 * the number would be lost and the heading would read just "Urban design".
 *
 * inlineTextBoxes() replaces every drawing or VML picture that holds a text box
 * with a plain run of the text box's text, so the heading paragraph reads
 * "15.01-1S 02/09/2025 VC283 Urban design". Images inside text boxes are
 * dropped (images are not kept anyway). The XML is only rewritten as text: no
 * part of the document is executed or fetched.
 */

const TEXT_RE = /<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:(?:tab|br)\b[^>]*\/>/g;

/** Text of a text box's paragraphs, joined with spaces. Entities are kept as they are. */
function textBoxText(fragment: string): string {
  const paragraphs = fragment.split(/<\/w:p>/);
  const out: string[] = [];
  for (const p of paragraphs) {
    let t = "";
    for (const m of p.matchAll(TEXT_RE)) t += m[1] ?? " ";
    t = t.replace(/\s+/g, " ").trim();
    if (t) out.push(t);
  }
  return out.join(" ");
}

/** Index just past the element closing `tag` that matches the opening at `start`, counting nesting. */
function matchingClose(xml: string, tag: string, start: number): number {
  const open = `<${tag}`;
  const close = `</${tag}>`;
  let depth = 0;
  let i = start;
  while (i < xml.length) {
    const nextOpen = xml.indexOf(open, i);
    const nextClose = xml.indexOf(close, i);
    if (nextClose < 0) return -1;
    if (nextOpen >= 0 && nextOpen < nextClose) {
      const after = xml.charAt(nextOpen + open.length);
      // "<w:drawing" must not match "<w:drawingXyz"
      if (after === ">" || after === " " || after === "/" || after === "\n" || after === "\t" || after === "\r") {
        // self-closing <w:pict/> has no content
        const end = xml.indexOf(">", nextOpen);
        if (xml.charAt(end - 1) !== "/") depth++;
        else if (depth === 0) return end + 1;
      }
      i = nextOpen + open.length;
      continue;
    }
    depth--;
    i = nextClose + close.length;
    if (depth === 0) return i;
  }
  return -1;
}

export function inlineTextBoxes(xml: string): { xml: string; count: number } {
  if (!xml.includes("txbxContent")) return { xml, count: 0 };
  let out = "";
  let count = 0;
  let i = 0;
  const OPEN_RE = /<w:(drawing|pict)[\s>]/g;
  while (i < xml.length) {
    OPEN_RE.lastIndex = i;
    const m = OPEN_RE.exec(xml);
    if (!m) break;
    const start = m.index;
    const tag = `w:${m[1]}`;
    const end = matchingClose(xml, tag, start);
    if (end < 0) break;
    const element = xml.slice(start, end);
    out += xml.slice(i, start);
    const boxStart = element.indexOf("<w:txbxContent");
    if (boxStart >= 0) {
      const boxEnd = matchingClose(element, "w:txbxContent", boxStart);
      const text = textBoxText(element.slice(boxStart, boxEnd < 0 ? element.length : boxEnd));
      out += text ? `<w:t xml:space="preserve">${text} </w:t>` : "";
      count++;
    } else {
      out += element;
    }
    i = end;
  }
  out += xml.slice(i);
  return { xml: out, count };
}
