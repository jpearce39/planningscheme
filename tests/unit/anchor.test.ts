import { describe, expect, it } from "vitest";
import { buildAnchor, locateAnchor, migrateAnchor, validateAnchor } from "@/lib/annotations/anchor";

const v1 = "Objective. Windows should be at least 9 units from a boundary. Decision guidelines follow. A second list item is here.";

describe("text anchors", () => {
  const start = v1.indexOf("at least 9 units");
  const a = buildAnchor(v1, start, start + "at least 9 units from a boundary".length, "b1");

  it("builds quote and position selectors with context", () => {
    expect(a.exact).toBe("at least 9 units from a boundary");
    expect(a.prefix.length).toBeGreaterThan(0);
    expect(validateAnchor(v1, a)).toBe(true);
    expect(validateAnchor(v1, { ...a, exact: "tampered" })).toBe(false);
  });

  it("relocates an anchor when text before it changes", () => {
    const moved = "New preamble. " + v1;
    const loc = locateAnchor(moved, a);
    expect(loc && moved.slice(loc.start, loc.end)).toBe(a.exact);
  });

  it("migrates only reliable matches", () => {
    expect(migrateAnchor(a, v1.replace("9 units", "12 units"))).toEqual({ status: "historical", reason: "quote_not_found" });
    expect(migrateAnchor(a, "Intro. " + v1).status).toBe("migrated");
  });

  it("refuses to guess between ambiguous identical passages with no distinguishing context", () => {
    const s = buildAnchor("x y z", 2, 3, "b");
    const r = migrateAnchor(s, "q y q y q");
    expect(r.status).toBe("historical");
  });
});
