/**
 * File permissions and ingestion safety.
 */
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { getSql, withServiceDb, withUserDb } from "@/lib/db";
import { createDiscussion } from "@/lib/domain/discussions";
import { beginUpload, finalizeUpload, listAttachments, UploadError } from "@/lib/domain/attachments";
import { localStorageAdapter, QUARANTINE_BUCKET } from "@/lib/storage";
import { runBundleImport } from "@/lib/ingestion/pipeline";
import { createUser, provisionInScheme } from "../support/factories";

const PDF = Buffer.from("%PDF-1.4\n% synthetic test file\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");
const PNG_HEAD = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 0, 0, 0, 0]);

async function putBytes(attachmentId: string, data: Buffer) {
  const [a] = await withServiceDb((tx) => tx<{ storagePath: string }[]>`select storage_path from public.attachments where id = ${attachmentId}`);
  await localStorageAdapter.write(QUARANTINE_BUCKET, a!.storagePath, data);
}

describe("attachments", () => {
  let owner: { id: string };
  let other: { id: string };
  let contributionId: string;

  beforeAll(async () => {
    owner = await createUser();
    other = await createUser();
    const p = await provisionInScheme("nillumbik", "55");
    contributionId = (await withUserDb(owner.id, (tx) => createDiscussion(tx, {
      title: "Discussion with an evidence attachment", body: "Test body for attachment permissions.",
      category: "general", scope: "statewide", evidenceClass: "documented_experience",
      provisionId: p.provisionId, schemeId: p.schemeId, councilIds: [], links: [],
    }))).id;
  });

  it("refuses attachments to someone else's contribution", async () => {
    await expect(beginUpload(other.id, { filename: "x.pdf", mime: "application/pdf", size: PDF.length, contributionId, redactionConfirmed: true }))
      .rejects.toBeInstanceOf(UploadError);
  });

  it("refuses files over 20MB and disallowed types", async () => {
    await expect(beginUpload(owner.id, { filename: "big.pdf", mime: "application/pdf", size: 21 * 1024 * 1024, contributionId, redactionConfirmed: true })).rejects.toBeInstanceOf(UploadError);
    await expect(beginUpload(owner.id, { filename: "run.html", mime: "text/html", size: 10, contributionId, redactionConfirmed: true })).rejects.toBeInstanceOf(UploadError);
  });

  it("requires redaction confirmation", async () => {
    await expect(beginUpload(owner.id, { filename: "x.pdf", mime: "application/pdf", size: PDF.length, contributionId, redactionConfirmed: false })).rejects.toBeInstanceOf(UploadError);
  });

  it("rejects content that does not match the declared type", async () => {
    const { id } = await beginUpload(owner.id, { filename: "fake.pdf", mime: "application/pdf", size: PNG_HEAD.length, contributionId, redactionConfirmed: true });
    await putBytes(id, PNG_HEAD);
    await expect(finalizeUpload(owner.id, id)).rejects.toBeInstanceOf(UploadError);
    const [a] = await withServiceDb((tx) => tx<{ status: string }[]>`select status::text as status from public.attachments where id = ${id}`);
    expect(a!.status).toBe("rejected");
  });

  it("keeps a valid upload quarantined and invisible to others until approved", async () => {
    const { id } = await beginUpload(owner.id, { filename: "evidence.pdf", mime: "application/pdf", size: PDF.length, contributionId, redactionConfirmed: true });
    await putBytes(id, PDF);
    const r = await finalizeUpload(owner.id, id);
    expect(r.status).toBe("awaiting_review");
    // The uploader sees it; others and anonymous users do not.
    expect((await withUserDb(owner.id, (tx) => listAttachments(tx, { contributionId }))).map((x) => x.id)).toContain(id);
    expect((await withUserDb(other.id, (tx) => listAttachments(tx, { contributionId }))).map((x) => x.id)).not.toContain(id);
    expect((await withUserDb(null, (tx) => listAttachments(tx, { contributionId }))).map((x) => x.id)).not.toContain(id);
    // Storage paths are never readable through the API role.
    await expect(withUserDb(owner.id, (tx) => tx`select storage_path from public.attachments where id = ${id}`)).rejects.toThrow();
    // Nobody but the uploader can finalise it.
    await expect(finalizeUpload(other.id, id)).rejects.toBeInstanceOf(UploadError);
  });
});

describe("ingestion", () => {
  const slug = `test-scheme-${randomUUID().slice(0, 8)}`;
  const bundle = (html: string) => ({
    format: "planthread-bundle/1",
    synthetic: true,
    completeness: "partial",
    source: { name: "Integration test fixture", rightsStatus: "full_text_permitted", rightsNote: "Synthetic test data" },
    scheme: {
      slug, name: `Synthetic ${slug} Planning Scheme`,
      council: { slug: `${slug}-council`, name: `Synthetic ${slug} Council` },
      metadataVerified: false,
    },
    provisions: [{
      ref: "local:21.99", scope: "local", clauseNumber: "21.99", title: "[Synthetic] Test local provision",
      type: "local_policy", availability: "full_text", html, effectiveCertainty: "unknown", relationships: [],
    }],
  });

  it("strips scripts and event handlers from imported content", async () => {
    const r = await runBundleImport(getSql(), bundle(`<p onclick="alert(1)">Safe text</p><script>alert(2)</script><a href="javascript:alert(3)">x</a>`), { trigger: "cli" });
    expect(r.status).toBe("published");
    const [v] = await withServiceDb((tx) => tx<{ contentHtml: string }[]>`
      select v.content_html from public.provision_versions v join public.provisions p on p.id = v.provision_id
      join public.planning_schemes s on s.id = p.owner_scheme_id where s.slug = ${slug} and v.is_current`);
    expect(v!.contentHtml).toContain("Safe text");
    expect(v!.contentHtml).not.toMatch(/<script|onclick|javascript:/i);
  });

  it("is idempotent for the same bundle key", async () => {
    const key = `test-${slug}-idem`;
    const first = await runBundleImport(getSql(), bundle("<p>Version two text</p>"), { trigger: "cli", idempotencyKey: key });
    expect(first.status).toBe("published");
    const second = await runBundleImport(getSql(), bundle("<p>Version two text</p>"), { trigger: "cli", idempotencyKey: key });
    expect(second.jobId).toBe(first.jobId);
    expect(second.report).toBeNull();
  });

  it("publishes nothing when the bundle is invalid", async () => {
    const before = await withServiceDb((tx) => tx<{ n: number }[]>`select count(*)::int as n from public.provision_versions`);
    const bad = { ...bundle("<p>x</p>"), provisions: [{ ref: "broken" }] };
    const r = await runBundleImport(getSql(), bad, { trigger: "cli" });
    expect(r.status).toBe("validation_failed");
    const after = await withServiceDb((tx) => tx<{ n: number }[]>`select count(*)::int as n from public.provision_versions`);
    expect(after[0]!.n).toBe(before[0]!.n);
  });

  it("dry runs roll back", async () => {
    const drySlugBundle = { ...bundle("<p>Dry</p>"), scheme: { ...bundle("").scheme, slug: `${slug}-dry` } };
    const r = await runBundleImport(getSql(), drySlugBundle, { trigger: "cli", dryRun: true });
    expect(r.status).toBe("dry_run");
    const rows = await withServiceDb((tx) => tx`select 1 from public.planning_schemes where slug = ${`${slug}-dry`}`);
    expect(rows.length).toBe(0);
  });
});
