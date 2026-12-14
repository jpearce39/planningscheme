import "server-only";
import { createHash, randomUUID } from "node:crypto";
import type { Queryable } from "@/lib/db";
import { withServiceDb, withUserDb } from "@/lib/db";
import { storage, QUARANTINE_BUCKET, EVIDENCE_BUCKET } from "@/lib/storage";
import { scanFile } from "@/lib/storage/scanner";
import { sniffMime, validateDeclaredFile, ALLOWED_TYPES, type AllowedMime, MAX_UPLOAD_BYTES } from "@/lib/storage/files";
import { audit } from "@/lib/audit";

export interface AttachmentListItem {
  id: string;
  originalFilename: string;
  detectedMimeType: string | null;
  sizeBytes: number | null;
  status: string;
  scanStatus: string;
  uploaderId: string;
  createdAt: Date;
}

/** Attachments visible to the viewer (RLS decides). */
export async function listAttachments(db: Queryable, target: { contributionId?: string; decisionId?: string }) {
  return db<AttachmentListItem[]>`
    select id, original_filename, detected_mime_type, size_bytes, status::text as status, scan_status::text as scan_status, uploader_id, created_at
    from public.attachments
    where removed_at is null and uploaded_at is not null
      and ${target.contributionId ? db`contribution_id = ${target.contributionId}` : db`decision_id = ${target.decisionId ?? null}`}
    order by created_at`;
}

export class UploadError extends Error {}

/** Step 1: register an upload. The caller must already be an authenticated contributor. */
export async function beginUpload(userId: string, input: { filename: string; mime: string; size: number; contributionId?: string; decisionId?: string; redactionConfirmed: boolean }) {
  const problem = validateDeclaredFile(input.filename, input.mime, input.size);
  if (problem) throw new UploadError(problem);
  if (!input.redactionConfirmed) throw new UploadError("Confirm that you have removed personal and confidential information.");
  if (!!input.contributionId === !!input.decisionId) throw new UploadError("Attach the file to one discussion, answer or decision.");

  // Ownership is checked as the user (RLS) so nobody can attach to others' content.
  const owns = await withUserDb(userId, async (tx) => {
    if (input.contributionId) {
      const r = await tx`select 1 from public.contributions where id = ${input.contributionId} and author_id = ${userId} and deleted_at is null`;
      return r.length > 0;
    }
    const r = await tx`select 1 from public.decisions where id = ${input.decisionId!} and submitted_by = ${userId}`;
    return r.length > 0;
  });
  if (!owns) throw new UploadError("You can only attach evidence to your own contributions.");

  const count = await withServiceDb((tx) => tx<{ n: number }[]>`
    select count(*)::int as n from public.attachments where removed_at is null
      and ${input.contributionId ? tx`contribution_id = ${input.contributionId}` : tx`decision_id = ${input.decisionId!}`}`);
  if ((count[0]?.n ?? 0) >= 10) throw new UploadError("A contribution can have at most 10 attachments.");

  const id = randomUUID();
  const ext = ALLOWED_TYPES[input.mime as AllowedMime].ext[0];
  const objectPath = `${userId}/${id}.${ext}`;
  await withServiceDb((tx) => tx`
    insert into public.attachments (id, uploader_id, contribution_id, decision_id, storage_bucket, storage_path, original_filename,
                                    declared_mime_type, size_bytes, redaction_confirmed)
    values (${id}, ${userId}, ${input.contributionId ?? null}, ${input.decisionId ?? null}, ${QUARANTINE_BUCKET}, ${objectPath},
            ${input.filename}, ${input.mime}, ${input.size}, true)`);
  const target = await storage().createUploadTarget(QUARANTINE_BUCKET, objectPath, id, input.mime);
  return { id, target };
}

/** Step 3: verify the uploaded bytes and scan them. Never publishes. */
export async function finalizeUpload(userId: string, attachmentId: string) {
  const [a] = await withServiceDb((tx) => tx<{ id: string; uploaderId: string; storageBucket: string; storagePath: string; declaredMimeType: string; originalFilename: string; uploadedAt: Date | null }[]>`
    select id, uploader_id, storage_bucket, storage_path, declared_mime_type, original_filename, uploaded_at
    from public.attachments where id = ${attachmentId}`);
  if (!a || a.uploaderId !== userId) throw new UploadError("Attachment not found.");
  if (a.uploadedAt) return { status: "already_finalized" as const };
  let data: Buffer;
  try {
    data = await storage().read(a.storageBucket, a.storagePath);
  } catch {
    throw new UploadError("The file has not been uploaded.");
  }
  const fail = async (message: string) => {
    await storage().remove(a.storageBucket, a.storagePath);
    await withServiceDb((tx) => tx`update public.attachments set status = 'rejected', removed_at = now() where id = ${attachmentId}`);
    throw new UploadError(message);
  };
  if (data.length === 0 || data.length > MAX_UPLOAD_BYTES) await fail("Files must be between 1 byte and 20 MB.");
  const detected = sniffMime(data.subarray(0, 16));
  if (!detected || detected !== a.declaredMimeType) await fail("The file contents do not match an allowed PDF or image type.");
  const scan = await scanFile(data, a.originalFilename);
  const sha = createHash("sha256").update(data).digest("hex");
  if (scan.status === "infected") {
    await storage().remove(a.storageBucket, a.storagePath);
    await withServiceDb(async (tx) => {
      await tx`update public.attachments set scan_status = 'infected', status = 'rejected', removed_at = now(), sha256 = ${sha} where id = ${attachmentId}`;
      await audit(tx, null, "attachment.infected", "attachment", attachmentId, { signature: scan.signature ?? null });
    });
    throw new UploadError("The file failed the malware scan and was deleted.");
  }
  await withServiceDb((tx) => tx`
    update public.attachments set detected_mime_type = ${detected}, size_bytes = ${data.length}, sha256 = ${sha},
      scan_status = ${scan.status}, uploaded_at = now() where id = ${attachmentId}`);
  return { status: "awaiting_review" as const, scan: scan.status };
}

/** Moves an approved file out of quarantine. Caller must be a moderator. */
export async function releaseFromQuarantine(attachmentId: string) {
  const [a] = await withServiceDb((tx) => tx<{ storageBucket: string; storagePath: string }[]>`
    select storage_bucket, storage_path from public.attachments where id = ${attachmentId}`);
  if (!a) throw new Error("Attachment not found");
  if (a.storageBucket === QUARANTINE_BUCKET) {
    await storage().move(QUARANTINE_BUCKET, EVIDENCE_BUCKET, a.storagePath);
    await withServiceDb((tx) => tx`update public.attachments set storage_bucket = ${EVIDENCE_BUCKET} where id = ${attachmentId}`);
  }
}

export async function removeAttachment(userId: string, attachmentId: string, isModerator: boolean) {
  const [a] = await withServiceDb((tx) => tx<{ uploaderId: string; storageBucket: string; storagePath: string }[]>`
    select uploader_id, storage_bucket, storage_path from public.attachments where id = ${attachmentId} and removed_at is null`);
  if (!a || (a.uploaderId !== userId && !isModerator)) throw new UploadError("Attachment not found.");
  await storage().remove(a.storageBucket, a.storagePath);
  await withServiceDb(async (tx) => {
    await tx`update public.attachments set removed_at = now() where id = ${attachmentId}`;
    await audit(tx, userId, "attachment.removed", "attachment", attachmentId);
  });
}
