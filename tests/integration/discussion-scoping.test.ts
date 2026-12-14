/**
 * Critical acceptance tests: statewide vs council vs schedule scoping.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { withUserDb } from "@/lib/db";
import { createDiscussion, listProvisionDiscussions } from "@/lib/domain/discussions";
import { parseDiscussionFilters } from "@/lib/validation/community";
import { createUser, provisionInScheme } from "../support/factories";

const filters = (sp: Record<string, string> = {}) => parseDiscussionFilters(sp);

describe("discussion scoping across councils", () => {
  let author: { id: string };
  let nillumbik55: Awaited<ReturnType<typeof provisionInScheme>>;
  let banyule55: Awaited<ReturnType<typeof provisionInScheme>>;
  let nillumbikSchedule: Awaited<ReturnType<typeof provisionInScheme>>;
  let banyuleSchedule: Awaited<ReturnType<typeof provisionInScheme>>;
  let statewideId: string;
  let nillumbikOnlyId: string;
  let scheduleId: string;

  beforeAll(async () => {
    author = await createUser({ trust: "trusted" });
    nillumbik55 = await provisionInScheme("nillumbik", "55");
    banyule55 = await provisionInScheme("banyule", "55");
    nillumbikSchedule = await provisionInScheme("nillumbik", "32.08-schedule-1");
    banyuleSchedule = await provisionInScheme("banyule", "32.08-schedule-1");
    // Same statewide provision identity in both schemes.
    expect(nillumbik55.provisionId).toBe(banyule55.provisionId);

    statewideId = (await withUserDb(author.id, (tx) => createDiscussion(tx, {
      title: "Statewide test discussion on clause 55", body: "This applies to every scheme that uses clause 55.",
      category: "technical_interpretation", scope: "statewide", evidenceClass: "unverified_report",
      provisionId: nillumbik55.provisionId, schemeId: nillumbik55.schemeId, councilIds: [], links: [],
    }))).id;
    nillumbikOnlyId = (await withUserDb(author.id, (tx) => createDiscussion(tx, {
      title: "Nillumbik practice on clause 55", body: "Nillumbik officers asked for extra material in this test.",
      category: "council_interpretation", scope: "council", evidenceClass: "documented_experience",
      provisionId: nillumbik55.provisionId, schemeId: nillumbik55.schemeId, councilIds: [nillumbik55.councilId!], links: [],
    }))).id;
    scheduleId = (await withUserDb(author.id, (tx) => createDiscussion(tx, {
      title: "Nillumbik schedule garden area question", body: "Discussion attached to the Nillumbik schedule only.",
      category: "general", scope: "schedule", evidenceClass: "unverified_report",
      provisionId: nillumbikSchedule.provisionId, schemeId: nillumbikSchedule.schemeId, councilIds: [], links: [],
    }))).id;
  });

  const ids = async (ctx: { provisionId: string; schemeId: string; councilId: string | null }, sp: Record<string, string> = {}) => {
    const r = await withUserDb(null, (tx) => listProvisionDiscussions(tx, { provisionId: ctx.provisionId, scheme: { id: ctx.schemeId, councilId: ctx.councilId }, userId: null }, filters(sp)));
    return r.items.map((i) => i.id);
  };

  it("shows a statewide discussion on Clause 55 in both Banyule and Nillumbik", async () => {
    expect(await ids(nillumbik55)).toContain(statewideId);
    expect(await ids(banyule55)).toContain(statewideId);
  });

  it("does not present a Nillumbik-specific discussion as a Banyule interpretation", async () => {
    expect(await ids(nillumbik55)).toContain(nillumbikOnlyId);
    expect(await ids(banyule55)).not.toContain(nillumbikOnlyId);
    // Explicitly choosing "all councils" from Banyule shows it, still labelled with its council.
    const all = await withUserDb(null, (tx) => listProvisionDiscussions(tx, { provisionId: banyule55.provisionId, scheme: { id: banyule55.schemeId, councilId: banyule55.councilId }, userId: null }, filters({ council: "all" })));
    const item = all.items.find((i) => i.id === nillumbikOnlyId);
    expect(item?.councils.map((c) => c.slug)).toEqual(["nillumbik"]);
    expect(item?.scope).toBe("council");
  });

  it("does not attach a Nillumbik schedule discussion to the Banyule schedule", async () => {
    expect(nillumbikSchedule.provisionId).not.toBe(banyuleSchedule.provisionId);
    expect(await ids(nillumbikSchedule)).toContain(scheduleId);
    expect(await ids(banyuleSchedule)).not.toContain(scheduleId);
    // Nor when viewing the parent statewide zone from Banyule.
    const banyuleZone = await provisionInScheme("banyule", "32.08");
    const nillumbikZone = await provisionInScheme("nillumbik", "32.08");
    expect(await ids(banyuleZone)).not.toContain(scheduleId);
    expect(await ids(nillumbikZone)).toContain(scheduleId);
  });

  it("rejects a statewide discussion on a scheme-specific provision and a council discussion without councils", async () => {
    await expect(withUserDb(author.id, (tx) => createDiscussion(tx, {
      title: "Wrong scope test", body: "Statewide scope on a local schedule must fail.",
      category: "general", scope: "statewide", evidenceClass: "unverified_report",
      provisionId: nillumbikSchedule.provisionId, councilIds: [], links: [],
    }))).rejects.toThrow();
    const parsed = (await import("@/lib/validation/community")).createDiscussionSchema.safeParse({
      title: "Council scope without council", body: "This should not validate at all.", category: "general", scope: "council",
      provisionId: nillumbik55.provisionId, councilIds: [],
    });
    expect(parsed.success).toBe(false);
  });
});
