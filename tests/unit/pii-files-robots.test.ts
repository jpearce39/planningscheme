import { describe, expect, it } from "vitest";
import { detectPersonalInformation, personalInformationMessage } from "@/lib/pii";
import { safeFilename, sniffMime, validateDeclaredFile } from "@/lib/storage/files";
import { isAllowedByRobots, parseRobots } from "@/lib/ingestion/http";
import { parseCsv } from "@/lib/ingestion/adapters/ckan-registry";

describe("personal information detection", () => {
  it("flags emails and Australian phone numbers", () => {
    expect(detectPersonalInformation("contact jo@example.com").map((f) => f.kind)).toEqual(["email"]);
    expect(detectPersonalInformation("call 0412 345 678").map((f) => f.kind)).toEqual(["phone"]);
    expect(detectPersonalInformation("Clause 55.04-6 requires 9 metres")).toEqual([]);
    expect(personalInformationMessage([])).toBeNull();
  });
});

describe("upload validation", () => {
  it("accepts allowed types only, with matching extensions", () => {
    expect(validateDeclaredFile("rfi.pdf", "application/pdf", 1000)).toBeNull();
    expect(validateDeclaredFile("rfi.exe", "application/pdf", 1000)).toMatch(/not allowed/);
    expect(validateDeclaredFile("page.html", "text/html", 10)).toMatch(/not allowed/);
    expect(validateDeclaredFile("img.png", "application/pdf", 10)).toMatch(/does not match/);
    expect(validateDeclaredFile("big.pdf", "application/pdf", 21 * 1024 * 1024)).toMatch(/20 MB/);
  });
  it("sniffs the real type from magic bytes", () => {
    expect(sniffMime(new TextEncoder().encode("%PDF-1.7"))).toBe("application/pdf");
    expect(sniffMime(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe("image/png");
    expect(sniffMime(new TextEncoder().encode("<html><script>"))).toBeNull();
  });
  it("makes filenames safe for headers", () => {
    expect(safeFilename('a"b\r\n.pdf')).toBe("a_b_.pdf");
  });
});

describe("robots.txt and CSV parsing", () => {
  it("applies the most specific user-agent group", () => {
    const txt = "User-agent: *\nDisallow: /private\n\nUser-agent: PlanThread\nDisallow: /api\n";
    expect(parseRobots(txt, "PlanThread-ingest/0.1")).toEqual(["/api"]);
    expect(parseRobots(txt, "Other")).toEqual(["/private"]);
    expect(isAllowedByRobots("/api/x", ["/api"])).toBe(false);
    expect(isAllowedByRobots("/schemes", ["/api"])).toBe(true);
  });
  it("parses quoted CSV", () => {
    expect(parseCsv('a,b\n"x, y","He said ""hi"""\n')).toEqual([["a", "b"], ["x, y", 'He said "hi"']]);
  });
});
