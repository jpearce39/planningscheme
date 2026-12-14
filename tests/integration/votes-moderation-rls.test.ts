import { beforeAll, describe, expect, it } from "vitest";
import { getSql, withServiceDb, withUserDb } from "@/lib/db";
import { castVote, createDiscussion, createReply, editContribution, getDiscussion, getRevisions } from "@/lib/domain/discussions";
import { moderateContribution } from "@/lib/domain/moderation";
import { createUser, provisionInScheme } from "../support/factories";

async function newDiscussion(authorId: string, title = "A discussion for testing votes") {
  const p = await provisionInScheme("banyule", "55");
  return withUserDb(authorId, (tx) => createDiscussion(tx, {
    title, body: "Body text long enough to be valid.", category: "general", scope: "statewide",
    evidenceClass: "unverified_report", provisionId: p.provisionId, councilIds: [], links: [],
  }));
}

describe("voting", () => {
  let author: { id: string };
  let voter: { id: string };
  let discussionId: string;
  beforeAll(async () => {
    author = await createUser();
    voter = await createUser();
    discussionId = (await newDiscussion(author.id)).id;
  });

  it("blocks self-votes", async () => {
    await expect(withUserDb(author.id, (tx) => castVote(tx, discussionId, 1))).rejects.toThrow(/own/i);
  });

  it("counts one vote per user; voting again changes rather than duplicates", async () => {
    await withUserDb(voter.id, (tx) => castVote(tx, discussionId, 1));
    let c = await withUserDb(voter.id, (tx) => castVote(tx, discussionId, 1));
    expect(c.upvotes).toBe(1);
    c = await withUserDb(voter.id, (tx) => castVote(tx, discussionId, -1));
    expect([c.upvotes, c.downvotes]).toEqual([0, 1]);
    c = await withUserDb(voter.id, (tx) => castVote(tx, discussionId, 0));
    expect([c.upvotes, c.downvotes]).toEqual([0, 0]);
  });

  it("rejects a raw duplicate insert at the database level", async () => {
    await withUserDb(voter.id, (tx) => castVote(tx, discussionId, 1));
    await expect(withUserDb(voter.id, (tx) => tx`insert into public.votes (contribution_id, value) values (${discussionId}, 1)`)).rejects.toThrow();
  });

  it("ignores a client-supplied voter id (identity comes from the session)", async () => {
    const other = await createUser();
    await expect(withUserDb(voter.id, (tx) => tx`insert into public.votes (contribution_id, voter_id, value) values (${discussionId}, ${other.id}, 1)`)).rejects.toThrow();
  });

  it("anonymous visitors cannot vote", async () => {
    await expect(withUserDb(null, (tx) => castVote(tx, discussionId, 1))).rejects.toThrow();
  });
});

describe("moderation and row-level security", () => {
  let newbie: { id: string };
  let other: { id: string };
  let mod: { id: string };
  let pendingId: string;

  beforeAll(async () => {
    newbie = await createUser({ trust: "new", ageDays: 0 });
    other = await createUser();
    mod = await createUser({ role: "moderator" });
    const d = await newDiscussion(newbie.id, "First post from a new account");
    pendingId = d.id;
    expect(d.status).toBe("pending");
  });

  it("hides pending content from anonymous visitors and other members", async () => {
    expect(await withUserDb(null, (tx) => getDiscussion(tx, pendingId, null))).toBeNull();
    expect(await withUserDb(other.id, (tx) => getDiscussion(tx, pendingId, other.id))).toBeNull();
  });

  it("shows pending content to its author and to moderators", async () => {
    expect(await withUserDb(newbie.id, (tx) => getDiscussion(tx, pendingId, newbie.id))).not.toBeNull();
    expect(await withUserDb(mod.id, (tx) => getDiscussion(tx, pendingId, mod.id))).not.toBeNull();
  });

  it("does not let an author publish their own content or forge authorship", async () => {
    await withUserDb(newbie.id, (tx) => tx`update public.contributions set status = 'published' where id = ${pendingId}`).catch(() => null);
    const [row] = await getSql()<{ status: string }[]>`select status::text as status from public.contributions where id = ${pendingId}`;
    expect(row?.status).toBe("pending");
    await expect(withUserDb(newbie.id, (tx) => tx`insert into public.contributions (kind, title, body, author_id) values ('discussion', 'Forged', 'Forged body text here', ${other.id})`)).rejects.toThrow();
  });

  it("does not let a member grant themselves a role or raise their trust level", async () => {
    await expect(withUserDb(newbie.id, (tx) => tx`insert into public.user_roles (user_id, role) values (${newbie.id}, 'admin')`)).rejects.toThrow();
    await withUserDb(newbie.id, (tx) => tx`update public.profiles set trust_level = 'trusted' where id = ${newbie.id}`).catch(() => null);
    const [p] = await getSql()<{ trustLevel: string }[]>`select trust_level::text as trust_level from public.profiles where id = ${newbie.id}`;
    expect(p?.trustLevel).toBe("new");
  });

  it("publishes after moderator approval and logs the action", async () => {
    await withServiceDb((tx) => moderateContribution(tx, mod.id, pendingId, "approve", null));
    expect(await withUserDb(null, (tx) => getDiscussion(tx, pendingId, null))).not.toBeNull();
    const log = await getSql()`select 1 from public.moderation_actions where target_id = ${pendingId} and action = 'approve' and moderator_id = ${mod.id}`;
    expect(log).toHaveLength(1);
    const audit = await getSql()`select 1 from public.audit_logs where entity_id = ${pendingId}::text and action = 'moderation.approve'`;
    expect(audit).toHaveLength(1);
  });

  it("requires a reason to reject", async () => {
    const d = await newDiscussion(newbie.id, "Another post needing review");
    await expect(withServiceDb((tx) => moderateContribution(tx, mod.id, d.id, "reject", null))).rejects.toThrow(/reason/);
  });

  it("keeps edit history and prevents editing other people's posts", async () => {
    const author = await createUser();
    const d = await newDiscussion(author.id, "Post that will be edited");
    await withUserDb(author.id, (tx) => editContribution(tx, { id: d.id, body: "Updated body text that is long enough." }));
    const revs = await withUserDb(author.id, (tx) => getRevisions(tx, d.id));
    expect(revs.length).toBeGreaterThanOrEqual(1);
    await expect(withUserDb(other.id, (tx) => editContribution(tx, { id: d.id, body: "Hijacked body text here." }))).rejects.toThrow();
  });

  it("only lets verified members reply", async () => {
    const unverified = await createUser({ verified: false });
    const d = await newDiscussion(other.id, "Thread for reply permissions");
    await expect(withUserDb(unverified.id, (tx) => createReply(tx, { discussionId: d.id, body: "I should not be able to post." }))).rejects.toThrow();
    const ok = await withUserDb(other.id, (tx) => createReply(tx, { discussionId: d.id, body: "A reply from a verified member." }));
    expect(ok.status).toBe("published");
  });
});
