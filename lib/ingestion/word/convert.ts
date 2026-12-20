import { readFile } from "node:fs/promises";
import JSZip from "jszip";
import mammoth from "mammoth";
import { inlineTextBoxes } from "./textboxes";

/**
 * Converts a .docx file to HTML with mammoth.
 *
 * - Paragraph styles whose names look like headings ("Heading 2",
 *   "Clause Heading", "VPP Title" …) and short paragraphs that are entirely
 *   bold are emitted as <h4> so the splitter can recognise clause headings
 *   whatever the document's own style names are.
 * - Images are dropped without being decoded (they make up most of the file
 *   size and are not needed for text comparison).
 * - Text boxes are inlined into the paragraph that anchors them first (see
 *   textboxes.ts): the scheme exports keep clause numbers and amendment
 *   stamps in text boxes beside each heading.
 * - External file links are never followed and nothing in the document is
 *   executed: mammoth only reads the document XML.
 */

const HEADING_STYLE = "PlanThread Heading";
const HEADING_NAME_RE = /head|title|clause|schedule/i;

interface MammothElement {
  type: string;
  styleId?: string | null;
  styleName?: string | null;
  isBold?: boolean;
  value?: string;
  children?: MammothElement[];
}

function runsText(el: MammothElement): { text: string; allBold: boolean } {
  let text = "";
  let allBold = true;
  const walk = (e: MammothElement, bold: boolean) => {
    if (e.type === "text") {
      text += e.value ?? "";
      if (!bold && (e.value ?? "").trim()) allBold = false;
      return;
    }
    const b = e.type === "run" ? !!e.isBold : bold;
    for (const c of e.children ?? []) walk(c, b);
  };
  walk(el, false);
  return { text, allBold };
}

export interface ConvertedDocument {
  html: string;
  styles: Record<string, number>;
  /** Text boxes whose text was inlined into the surrounding paragraph. */
  textBoxes: number;
  messages: string[];
}

/**
 * Returns the .docx with text boxes inlined in word/document.xml and the
 * embedded media removed (images are dropped from the output anyway, and they
 * are most of each file's size).
 */
async function prepareDocx(path: string): Promise<{ buffer: Buffer; textBoxes: number }> {
  const zip = await JSZip.loadAsync(await readFile(path));
  const doc = zip.file("word/document.xml");
  if (!doc) throw new Error("not a Word document (word/document.xml is missing)");
  const { xml, count } = inlineTextBoxes(await doc.async("string"));
  zip.file("word/document.xml", xml);
  for (const name of Object.keys(zip.files)) if (name.startsWith("word/media/")) zip.remove(name);
  const buffer = await zip.generateAsync({ type: "nodebuffer", compression: "STORE" });
  return { buffer, textBoxes: count };
}

export async function convertDocx(path: string): Promise<ConvertedDocument> {
  const { buffer, textBoxes } = await prepareDocx(path);
  const styles: Record<string, number> = {};
  const transform = (el: MammothElement): MammothElement => {
    if (el.type === "paragraph") {
      const name = el.styleName ?? el.styleId ?? "(no style)";
      styles[name] = (styles[name] ?? 0) + 1;
      const { text, allBold } = runsText(el);
      const t = text.trim();
      const headingStyle = HEADING_NAME_RE.test(name) && !/^heading [1-6]$/i.test(name);
      const boldShort = allBold && t.length > 0 && t.length <= 200;
      if (headingStyle || boldShort) return { ...el, styleName: HEADING_STYLE, styleId: null };
      return el;
    }
    if (el.children) return { ...el, children: el.children.map(transform) };
    return el;
  };

  const result = await mammoth.convertToHtml(
    { buffer },
    {
      styleMap: [`p[style-name='${HEADING_STYLE}'] => h4:fresh`],
      includeDefaultStyleMap: true,
      ignoreEmptyParagraphs: true,
      externalFileAccess: false,
      convertImage: mammoth.images.imgElement(async () => ({ src: "" })),
      transformDocument: transform,
    },
  );
  return {
    html: result.value,
    styles,
    textBoxes,
    messages: [...new Set(result.messages.map((m) => m.message))].filter((m) => !/^Could not find image file/i.test(m)).slice(0, 50),
  };
}
