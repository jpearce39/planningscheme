/**
 * Planning scheme sections: clauses are grouped by their first digit
 * (00, 10, 20 … 90), as in the official ordinance contents.
 */

/** Section key ("00", "10" … "90") of a clause number, or null when it has none. */
export function sectionOf(clauseNumber: string | null | undefined): string | null {
  const m = /^(\d)\d(?:$|[.\-\s])/.exec((clauseNumber ?? "").trim());
  return m ? `${m[1]}0` : null;
}

/**
 * Section headings as the official planning schemes site shows them
 * (planning-schemes.app.planning.vic.gov.au, ordinance contents, December 2026).
 * A section that is missing here falls back to the title of its own
 * top-level clause (e.g. clause 10), or to "Clauses 30–39".
 */
export const SECTION_TITLES: Record<string, string> = {
  "00": "PURPOSE AND VISION",
  "10": "PLANNING POLICY FRAMEWORK",
  "30": "ZONES",
  "40": "OVERLAYS",
  "50": "PARTICULAR PROVISIONS",
  "60": "GENERAL PROVISIONS",
  "70": "OPERATIONAL PROVISIONS",
};

export interface Section<T> {
  key: string;
  title: string;
  items: T[];
}

/**
 * Groups top-level items into sections, keeping their order. Items without a
 * clause number go into a final "Other provisions" section.
 */
export function groupIntoSections<T extends { clauseNumber: string | null; title: string }>(items: T[]): Section<T>[] {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const key = sectionOf(item.clauseNumber) ?? "other";
    let list = map.get(key);
    if (!list) map.set(key, (list = []));
    list.push(item);
  }
  const keys = [...map.keys()].sort((a, b) => (a === "other" ? 1 : b === "other" ? -1 : a.localeCompare(b)));
  return keys.map((key) => {
    const list = map.get(key)!;
    if (key === "other") return { key, title: "Other provisions", items: list };
    const own = list.find((i) => i.clauseNumber?.trim() === key);
    const title = SECTION_TITLES[key] ?? (own ? own.title : `Clauses ${key}–${key[0]}9`);
    return { key, title, items: list };
  });
}
