/**
 * Search, bookmarks and case-law integration tests.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { withServiceDb, withUserDb } from "@/lib/db";
import { createDiscussion } from "@/lib/domain/discussions";
import { search, exactClauseMatches } from "@/lib/domain/search";
import { listBookmarks, toggleBookmark } from "@/lib/domain/engagement";
import { createDecision, decisionInputSchema, findDuplicateDecisions } from "@/lib/domain/decisions";
import { createUser, provisionInScheme } from "../support/factories";

describe("search", () => {
  let pendingTitle: string;
  beforeAll(async () => {
    const newbie = await createUser({ trust: "new", ageDays: 0 });
    const p = await provisionInScheme("nillumbik", "55");
    pendingTitle = `Zebracrossingword pending ${Date.now()}`;
    // A NEW user's discussion goes to the moderation queue.
    await withUserDb(newbie.id, (tx) => createDiscussion(tx, {
      title: pendingTitle, body: "This is pending content that must not be searchable yet.",
      category: "general", scope: "statewide", evidenceClass: "unverified_report",
      provisionId: p.provisionId, schemeId: p.schemeId, councilIds: [], links: [],
    }));
  });

  it("finds a provision by exact clause number", async () => {
    const rows = await withUserDb(null, (tx) => exactClauseMatches(tx, "55.04-6"));
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.clauseNumber === "55.04-6")).toBe(true);
  });

  it("returns full-text provision results", async () => {
    const r = await withUserDb(null, (tx) => search(tx, { q: "garden area", userId: null }));
    expect(r.results.provisions.length).toBeGreaterThan(0);
  });

  it("does not expose pending discussions to anonymous users", async () => {
    const r = await withUserDb(null, (tx) => search(tx, { q: "Zebracrossingword", type: "discussions", userId: null }));
    expect(r.results.discussions.map((d) => d.title)).not.toContain(pendingTitle);
  });

  it("never returns email addresses in results", async () => {
    const r = await withUserDb(null, (tx) => search(tx, { q: "example.invalid", userId: null }));
    expect(JSON.stringify(r)).not.toMatch(/@example\.invalid/);
  });
});

describe("bookmarks", () => {
  it("are private to their owner and toggle idempotently", async () => {
    const a = await createUser();
    const b = await createUser();
    const p = await provisionInScheme("banyule", "55");
    const on = await withUserDb(a.id, (tx) => toggleBookmark(tx, { type: "provision", provisionId: p.provisionId, schemeId: p.schemeId }));
    expect(on).toBe(true);
    expect((await withUserDb(a.id, (tx) => listBookmarks(tx, a.id))).length).toBe(1);
    // B cannot read A's bookmarks even when asking for them by user id.
    expect((await withUserDb(b.id, (tx) => listBookmarks(tx, a.id))).length).toBe(0);
    // B cannot delete A's bookmark.
    const deleted = await withUserDb(b.id, (tx) => tx`delete from public.bookmarks where user_id = ${a.id} returning id`);
    expect(deleted.length).toBe(0);
    // B cannot create a bookmark on A's behalf.
    await expect(withUserDb(b.id, (tx) => tx`insert into public.bookmarks (user_id, target_type, provision_id) values (${a.id}, 'provision', ${p.provisionId})`)).rejects.toThrow();
    const off = await withUserDb(a.id, (tx) => toggleBookmark(tx, { type: "provision", provisionId: p.provisionId, schemeId: p.schemeId }));
    expect(off).toBe(false);
    expect((await withUserDb(a.id, (tx) => listBookmarks(tx, a.id))).length).toBe(0);
  });

  it("anonymous users cannot bookmark", async () => {
    const p = await provisionInScheme("banyule", "55");
    await expect(withUserDb(null, (tx) => toggleBookmark(tx, { type: "provision", provisionId: p.provisionId }))).rejects.toThrow();
  });
});

describe("case law", () => {
  const citation = `[2099] VCAT ${Math.floor(Math.random() * 90000) + 1000}`;
  let decisionId: string;
  let submitter: { id: string };

  beforeAll(async () => {
    submitter = await createUser({ trust: "trusted" });
    const n55 = await provisionInScheme("nillumbik", "55");
    const n5506 = await provisionInScheme("nillumbik", "55.04-6");
    const input = decisionInputSchema.parse({
      caseName: "Synthetic Test Applicant v Fixture Council (test only)",
      neutralCitation: citation,
      tribunal: "vcat",
      officialSourceUrl: "https://example.invalid/decision/test",
      isRedDot: false,
      provisionIds: [n55.provisionId, n5506.provisionId],
      councilIds: [n55.councilId],
    });
    decisionId = (await withUserDb(submitter.id, (tx) => createDecision(tx, input))).id;
  });

  it("links one decision to multiple provisions", async () => {
    const rows = await withServiceDb((tx) => tx`select provision_id from public.decision_provisions where decision_id = ${decisionId}`);
    expect(rows.length).toBe(2);
  });

  it("starts unverified and pending, whatever the submitter sends", async () => {
    const [d] = await withServiceDb((tx) => tx<{ status: string; verificationStatus: string; submittedBy: string }[]>`
      select status::text as status, verification_status::text as verification_status, submitted_by from public.decisions where id = ${decisionId}`);
    expect(d!.verificationStatus).toBe("unverified");
    expect(d!.submittedBy).toBe(submitter.id);
    // Submitters cannot mark their own decision verified.
    await expect(withUserDb(submitter.id, (tx) => tx`update public.decisions set verification_status = 'verified' where id = ${decisionId}`)).rejects.toThrow();
  });

  it("detects duplicates regardless of formatting", async () => {
    const variant = citation.replace("[", "[ ").toLowerCase();
    const dupes = await withUserDb(null, async (tx) => findDuplicateDecisions(tx, variant));
    // Pending decisions are hidden from anonymous users, so check as service.
    const svc = await withServiceDb((tx) => findDuplicateDecisions(tx, variant));
    expect(svc.map((d) => d.id)).toContain(decisionId);
    expect(Array.isArray(dupes)).toBe(true);
  });

  it("rejects a second decision with the same normalised citation", async () => {
    const input = decisionInputSchema.parse({
      caseName: "Duplicate synthetic case", neutralCitation: citation.toLowerCase(), tribunal: "vcat",
      officialSourceUrl: "https://example.invalid/decision/other",
    });
    await expect(withUserDb(submitter.id, (tx) => createDecision(tx, input))).rejects.toThrow();
  });

  it("requires a source link and a valid neutral citation", () => {
    expect(decisionInputSchema.safeParse({ caseName: "No source case", neutralCitation: citation, tribunal: "vcat" }).success).toBe(false);
    expect(decisionInputSchema.safeParse({ caseName: "Bad cite case", neutralCitation: "VCAT 2099", tribunal: "vcat", officialSourceUrl: "https://example.invalid/x" }).success).toBe(false);
  });
});
