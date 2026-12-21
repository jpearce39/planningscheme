import { describe, expect, it } from "vitest";
import { groupIntoSections, sectionOf } from "@/lib/provisions/sections";

describe("scheme sections", () => {
  it("puts each clause in the section of its first digit", () => {
    expect(sectionOf("02.03")).toBe("00");
    expect(sectionOf("01")).toBe("00");
    expect(sectionOf("11.01-1S")).toBe("10");
    expect(sectionOf("21.05")).toBe("20");
    expect(sectionOf("32.08")).toBe("30");
    expect(sectionOf("43.02")).toBe("40");
    expect(sectionOf("72.04")).toBe("70");
    expect(sectionOf("15.01-1L-02")).toBe("10");
    expect(sectionOf(null)).toBeNull();
    expect(sectionOf("Schedule")).toBeNull();
    expect(sectionOf("123")).toBeNull();
  });

  it("groups in section order, keeps item order, and titles a section from its own clause", () => {
    const items = [
      { clauseNumber: "02", title: "Municipal Planning Strategy" },
      { clauseNumber: "10", title: "Planning Policy Framework" },
      { clauseNumber: "11", title: "Settlement" },
      { clauseNumber: null, title: "Incorporated document" },
      { clauseNumber: "32", title: "Residential Zones" },
      { clauseNumber: "01", title: "Purposes of this planning scheme" },
    ];
    const s = groupIntoSections(items);
    expect(s.map((x) => x.key)).toEqual(["00", "10", "30", "other"]);
    expect(s[0]!.items.map((i) => i.clauseNumber)).toEqual(["02", "01"]);
    expect(s[1]!.title).toBe("Planning Policy Framework");
    expect(s[2]!.title).toBe("Clauses 30–39");
    expect(s[3]!.title).toBe("Other provisions");
  });
});
