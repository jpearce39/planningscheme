/**
 * Builds small synthetic planning scheme Word documents for converter tests.
 * All names and wording are invented; nothing here is real planning law.
 *
 * The documents deliberately include the awkward layouts the converter has
 * to handle: a contents page, amendment stamps in a table beside the
 * heading, a clause number and title in separate paragraphs, all-caps
 * schedule headings in two forms, typographic differences (curly quotes,
 * en dashes, non-breaking spaces), an image, and a running header.
 */
import { AlignmentType, Document, Header, HeadingLevel, ImageRun, Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType } from "docx";

type Block = Paragraph | Table;

const PNG_1PX = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=", "base64");

const bold = (text: string) => new Paragraph({ children: [new TextRun({ text, bold: true })] });
const body = (text: string) => new Paragraph({ children: [new TextRun(text)] });
const h = (text: string, level: (typeof HeadingLevel)[keyof typeof HeadingLevel] = HeadingLevel.HEADING_2) => new Paragraph({ text, heading: level });

/** Heading with its amendment stamp in a two-column table, as in printed ordinances. */
function stampedHeading(stamp: string, heading: string): Table {
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [new TableRow({
      children: [
        new TableCell({ width: { size: 15, type: WidthType.PERCENTAGE }, children: stamp.split("\n").map(body) }),
        new TableCell({ width: { size: 85, type: WidthType.PERCENTAGE }, children: [bold(heading)] }),
      ],
    })],
  });
}

export interface SyntheticSchemeOptions {
  name: string; // "Alpha"
  /** Overlooking clause wording and stamp date (to simulate an out-of-date copy). */
  overlookingWord?: string;
  overlookingStamp?: string;
  /** Use typographic quotes/dashes/nbsp in 15.01-1S (should not count as a difference). */
  typographic?: boolean;
  /** Write "SCHEDULE 1 TO THE GENERAL RESIDENTIAL ZONE" instead of naming the clause. */
  scheduleByName?: boolean;
  /** Put "55.04" and its title in separate paragraphs. */
  splitNumber?: boolean;
  gardenArea: string;
  extra?: Block[];
  /** Renumbers clauses (e.g. to avoid colliding with other fixtures in a shared test database). */
  renumber?: (clause: string) => string;
}

export function syntheticSchemeBlocks(o: SyntheticSchemeOptions): Block[] {
  const upper = o.name.toUpperCase();
  const q = o.typographic ? ["“", "”"] : ['"', '"'];
  const dash = o.typographic ? "–" : "-";
  const sp = o.typographic ? "\u00a0" : " ";
  const n = o.renumber ?? ((c: string) => c);
  return [
    new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: `${upper} PLANNING SCHEME`, bold: true, size: 40 })] }),
    body(`This is a synthetic test document for the ${o.name} Planning Scheme. It is not real planning law.`),
    bold("CONTENTS"),
    bold(`${n("15.01-1S")} Urban design ........ 3`),
    bold(`${n("32.08")} GENERAL RESIDENTIAL ZONE ........ 7`),
    bold(`${n("55")} TWO OR MORE DWELLINGS ON A LOT ........ 12`),

    stampedHeading("02/03/2024\nC10" + o.name.toLowerCase(), `${n("02.03")} STRATEGIC DIRECTIONS`),
    body(`[Synthetic] The ${o.name} council directs test development towards fictional activity centres.`),

    h(`${n("15.01-1S")} Urban design`),
    body(`[Synthetic] Objective: to create ${q[0]}test places${q[1]} that are safe,${sp}functional and of good quality ${dash} statewide wording.`),

    ...(/alpha$/i.test(o.name)
      ? [h(`${n("15.01-1L")} Urban design in Alpha`), body("[Synthetic] Alpha-specific strategy: encourage fictional laneway activation.")]
      : []),

    stampedHeading("31/07/2023\nVC900", `${n("32.08")} GENERAL RESIDENTIAL ZONE`),
    h("Purpose", HeadingLevel.HEADING_4),
    body("[Synthetic] To encourage a test diversity of housing types in a fictional residential zone."),
    body("A schedule to this zone may specify a synthetic minimum garden area."),

    stampedHeading("15/05/2025\nC20" + o.name.toLowerCase(), o.scheduleByName ? "SCHEDULE 1 TO THE GENERAL RESIDENTIAL ZONE" : `SCHEDULE 1 TO CLAUSE ${n("32.08")} GENERAL RESIDENTIAL ZONE`),
    body(`Shown on the planning scheme map as GRZ1.`),
    body(`[Synthetic] Minimum garden area: ${o.gardenArea} test units.`),

    stampedHeading("01/01/2024\nVC901", `${n("55")} TWO OR MORE DWELLINGS ON A LOT`),
    body("[Synthetic] This clause applies to a fictional application for two or more test dwellings."),
    new Paragraph({ children: [new ImageRun({ type: "png", data: PNG_1PX, transformation: { width: 1, height: 1 } })] }),

    ...(o.splitNumber ? [bold(n("55.04")), bold("AMENITY IMPACTS")] : [bold(`${n("55.04")} AMENITY IMPACTS`)]),
    body("[Synthetic] Amenity standards for test dwellings."),

    stampedHeading(o.overlookingStamp ?? "20/06/2025\nVC910", `${n("55.04-6")} Overlooking objective`),
    body(`[Synthetic] To limit ${o.overlookingWord ?? "views"} into existing secluded private open space in this fixture.`),
    new Table({
      rows: [
        new TableRow({ children: [new TableCell({ children: [body("Distance")] }), new TableCell({ children: [body("Screen height")] })] }),
        new TableRow({ children: [new TableCell({ children: [body("9 test units")] }), new TableCell({ children: [body("1.7 test units")] })] }),
      ],
    }),
    ...(o.extra ?? []),
  ];
}

export async function syntheticSchemeDocx(o: SyntheticSchemeOptions): Promise<Buffer> {
  const doc = new Document({
    sections: [{
      headers: { default: new Header({ children: [body(`${o.name} Planning Scheme — running header`)] }) },
      children: syntheticSchemeBlocks(o),
    }],
  });
  return Packer.toBuffer(doc);
}

export const extraCapitalCity = (n: (c: string) => string = (c) => c): Block[] => [
  stampedHeading("10/10/2024\nVC905", `${n("37.04")} CAPITAL CITY ZONE`),
  body("[Synthetic] A fictional zone that appears in only one test scheme."),
  bold(`SCHEDULE TO CLAUSE ${n("52.03")} SPECIFIC SITES AND EXCLUSIONS`),
  body("[Synthetic] Fictional site exclusions."),
];
