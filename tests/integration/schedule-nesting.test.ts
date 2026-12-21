/**
 * Schedules to clauses outside the zones and overlays (e.g. "Schedule to
 * Clause 51.01") sit under the clause they apply to in the scheme contents.
 * Clause numbers 58.x are used so they do not collide with other fixtures.
 */
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { getSql, withUserDb } from "@/lib/db";
import { runBundleImport } from "@/lib/ingestion/pipeline";
import { getSchemeBySlug, navAncestors, schemeContents, schemeNavLevel } from "@/lib/domain/schemes";
import { schedulesFor } from "@/lib/domain/provisions";

const slug = `test-sched-${randomUUID().slice(0, 8)}`;
const source = { name: "Integration test fixture", rightsStatus: "full_text_permitted", rightsNote: "Synthetic test data" };
const statewide = [
  { ref: "state:58", scope: "statewide", clauseNumber: "58", title: "[Synthetic] Provisions for specified areas", type: "statewide", availability: "full_text", html: "<p>Parent.</p>", relationships: [] },
  { ref: "state:58.01", scope: "statewide", clauseNumber: "58.01", parentRef: "state:58", title: "[Synthetic] Specific sites and exclusions", type: "statewide", availability: "full_text", html: "<p>Clause.</p>", relationships: [] },
];

describe("schedules to non-zone clauses", () => {
  beforeAll(async () => {
    const s = await runBundleImport(getSql(), { format: "planthread-bundle/1", synthetic: true, source, scheme: null, provisions: statewide }, { trigger: "cli" });
    expect(s.status).toBe("published");
    const r = await runBundleImport(getSql(), {
      format: "planthread-bundle/1", synthetic: true, source,
      scheme: { slug, name: `Synthetic ${slug} Planning Scheme`, metadataVerified: false },
      provisions: [
        ...statewide,
        { ref: "local:58.01-schedule", scope: "local", clauseNumber: "58.01", slug: "58.01-schedule", appliesToRef: "state:58.01",
          title: "[Synthetic] Schedule to Clause 58.01 Specific sites and exclusions", type: "municipal_specific",
          availability: "full_text", html: "<p>Schedule.</p>", relationships: [] },
      ],
    }, { trigger: "cli" });
    expect(r.report?.issues.filter((i) => i.severity === "error")).toEqual([]);
    expect(r.status).toBe("published");
  });

  it("nests the schedule under its clause in the contents and the tree", async () => {
    await withUserDb(null, async (tx) => {
      const scheme = (await getSchemeBySlug(tx, slug))!;
      const roots = await schemeContents(tx, scheme.id);
      const c58 = roots.find((n) => n.clauseNumber === "58")!;
      expect(roots.map((n) => n.slug)).not.toContain("58.01-schedule");
      const c5801 = c58.children.find((n) => n.clauseNumber === "58.01" && !n.isLocal)!;
      expect(c5801.children.map((n) => n.slug)).toEqual(["58.01-schedule"]);

      const top = await schemeNavLevel(tx, scheme.id, null);
      expect(top.map((n) => n.slug)).not.toContain("58.01-schedule");
      const under = await schemeNavLevel(tx, scheme.id, c5801.provisionId);
      expect(under.map((n) => n.slug)).toEqual(["58.01-schedule"]);
      expect(await navAncestors(tx, under[0]!.provisionId)).toEqual([c58.provisionId, c5801.provisionId]);

      expect((await schedulesFor(tx, c5801.provisionId, scheme.id)).map((x) => x.slug)).toEqual(["58.01-schedule"]);
    });
  });
});
