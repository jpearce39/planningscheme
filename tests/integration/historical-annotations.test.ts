/**
 * Critical acceptance test: an annotation stays with the provision version it
 * was written on after an amendment; it migrates only when the passage is
 * found reliably in the new text.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { getSql, withUserDb } from "@/lib/db";
import { createDiscussion, getDiscussion } from "@/lib/domain/discussions";
import { extractText } from "@/lib/content/html";
import { runBundleImport } from "@/lib/ingestion/pipeline";
import { statewideBundle } from "@/fixtures/synthetic";
import { createUser, provisionInScheme } from "../support/factories";

async function anchorFor(versionId: string, phrase: string) {
  const [v] = await getSql()<{ contentHtml: string }[]>`select content_html from public.provision_versions where id = ${versionId}`;
  const { text, blocks } = extractText(v!.contentHtml);
  const start = text.indexOf(phrase);
  if (start < 0) throw new Error(`phrase not in text: ${phrase}`);
  const block = blocks.find((b) => start >= b.start && start < b.end)!;
  return { blockId: block.id, start, end: start + phrase.length, exact: phrase };
}

describe("annotations across amendments", () => {
  let changedDiscussion: string;
  let unchangedDiscussion: string;
  let v1: string;

  beforeAll(async () => {
    const author = await createUser();
    const p = await provisionInScheme("nillumbik", "55.04-6");
    v1 = p.versionId!;
    const base = { category: "technical_interpretation", scope: "statewide" as const, evidenceClass: "unverified_report", provisionId: p.provisionId, provisionVersionId: v1, councilIds: [], links: [] };
    changedDiscussion = (await withUserDb(author.id, async (tx) => createDiscussion(tx, {
      ...base, title: "On the separation distance", body: "Discussing the distance in this standard.",
      anchor: await anchorFor(v1, "at least 9 test units from a fixture boundary"),
    }))).id;
    unchangedDiscussion = (await withUserDb(author.id, async (tx) => createDiscussion(tx, {
      ...base, title: "On the second list item", body: "Discussing a passage that the amendment does not change.",
      anchor: await anchorFor(v1, "A second list item tests annotation across items."),
    }))).id;

    const r = await runBundleImport(getSql(), statewideBundle(2), { trigger: "cli" });
    expect(r.status).toBe("published");
  });

  it("creates a new current version and keeps the original", async () => {
    const p = await provisionInScheme("nillumbik", "55.04-6");
    expect(p.versionId).not.toBe(v1);
    const [old] = await getSql()<{ isCurrent: boolean }[]>`select is_current from public.provision_versions where id = ${v1}`;
    expect(old?.isCurrent).toBe(false);
  });

  it("keeps an annotation on changed text attached to the original version as historical", async () => {
    const d = await withUserDb(null, (tx) => getDiscussion(tx, changedDiscussion, null));
    expect(d?.provisionVersionId).toBe(v1);
    expect(d?.annotationStatus).toBe("historical");
    expect(d?.annotationExact).toBe("at least 9 test units from a fixture boundary");
    expect(d?.onCurrentVersion).toBe(false);
    const copies = await getSql()`select a.id from public.annotations a join public.provision_versions v on v.id = a.provision_version_id
      where v.is_current and a.exact = 'at least 9 test units from a fixture boundary'`;
    expect(copies).toHaveLength(0);
  });

  it("migrates an annotation on unchanged text to the new version, keeping the original", async () => {
    const rows = await getSql()<{ status: string; isCurrent: boolean; migratedFromId: string | null }[]>`
      select a.status::text as status, v.is_current, a.migrated_from_id from public.annotations a
      join public.provision_versions v on v.id = a.provision_version_id
      where a.exact = 'A second list item tests annotation across items.' order by v.is_current`;
    expect(rows.map((r) => [r.status, r.isCurrent])).toEqual([["historical", false], ["migrated", true]]);
    const d = await withUserDb(null, (tx) => getDiscussion(tx, unchangedDiscussion, null));
    expect(d?.provisionVersionId).toBe(v1);
  });
});
