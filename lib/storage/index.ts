import "server-only";
import { mkdir, readFile, rename, rm, writeFile, stat } from "node:fs/promises";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { env } from "@/lib/env";

export const QUARANTINE_BUCKET = "evidence-quarantine";
export const EVIDENCE_BUCKET = "evidence";

export interface UploadTarget {
  url: string;
  method: "PUT";
  headers: Record<string, string>;
}

export interface StorageAdapter {
  name: "local" | "supabase";
  createUploadTarget(bucket: string, objectPath: string, attachmentId: string, mime: string): Promise<UploadTarget>;
  read(bucket: string, objectPath: string): Promise<Buffer>;
  move(fromBucket: string, toBucket: string, objectPath: string): Promise<void>;
  remove(bucket: string, objectPath: string): Promise<void>;
  /** A short-lived URL, or null when the app must stream the file itself. */
  signedDownloadUrl(bucket: string, objectPath: string, seconds: number, filename: string): Promise<string | null>;
}

function localRoot() {
  return path.resolve(/* turbopackIgnore: true */ process.cwd(), env().LOCAL_STORAGE_DIR);
}
function localPath(bucket: string, objectPath: string) {
  const root = localRoot();
  const p = path.resolve(/* turbopackIgnore: true */ root, bucket, objectPath);
  if (!p.startsWith(root + path.sep)) throw new Error("invalid storage path");
  return p;
}

/** Filesystem storage for development. Files are served through an authorised route. */
export const localStorageAdapter: StorageAdapter & { write(bucket: string, objectPath: string, data: Buffer): Promise<void>; size(bucket: string, objectPath: string): Promise<number | null> } = {
  name: "local",
  async createUploadTarget(_bucket, _objectPath, attachmentId, mime) {
    return { url: `/api/attachments/${attachmentId}/upload`, method: "PUT", headers: { "Content-Type": mime } };
  },
  async write(bucket, objectPath, data) {
    const p = localPath(bucket, objectPath);
    await mkdir(path.dirname(p), { recursive: true });
    await writeFile(p, data, { mode: 0o600 });
  },
  async size(bucket, objectPath) {
    try {
      return (await stat(localPath(bucket, objectPath))).size;
    } catch {
      return null;
    }
  },
  async read(bucket, objectPath) {
    return readFile(localPath(bucket, objectPath));
  },
  async move(fromBucket, toBucket, objectPath) {
    const to = localPath(toBucket, objectPath);
    await mkdir(path.dirname(to), { recursive: true });
    await rename(localPath(fromBucket, objectPath), to);
  },
  async remove(bucket, objectPath) {
    await rm(localPath(bucket, objectPath), { force: true });
  },
  async signedDownloadUrl() {
    return null;
  },
};

function supabaseAdmin() {
  const e = env();
  return createClient(e.NEXT_PUBLIC_SUPABASE_URL!, e.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** Supabase Storage (private buckets; service role used server-side only). */
export const supabaseStorageAdapter: StorageAdapter = {
  name: "supabase",
  async createUploadTarget(bucket, objectPath, _id, mime) {
    const { data, error } = await supabaseAdmin().storage.from(bucket).createSignedUploadUrl(objectPath);
    if (error || !data) throw new Error(`could not create upload URL: ${error?.message}`);
    return { url: data.signedUrl, method: "PUT", headers: { "Content-Type": mime, "x-upsert": "false" } };
  },
  async read(bucket, objectPath) {
    const { data, error } = await supabaseAdmin().storage.from(bucket).download(objectPath);
    if (error || !data) throw new Error(`download failed: ${error?.message}`);
    return Buffer.from(await data.arrayBuffer());
  },
  async move(fromBucket, toBucket, objectPath) {
    const client = supabaseAdmin();
    const data = await this.read(fromBucket, objectPath);
    const { error } = await client.storage.from(toBucket).upload(objectPath, data, { upsert: false });
    if (error) throw new Error(`move failed: ${error.message}`);
    await client.storage.from(fromBucket).remove([objectPath]);
  },
  async remove(bucket, objectPath) {
    await supabaseAdmin().storage.from(bucket).remove([objectPath]);
  },
  async signedDownloadUrl(bucket, objectPath, seconds, filename) {
    const { data, error } = await supabaseAdmin().storage.from(bucket).createSignedUrl(objectPath, seconds, { download: filename });
    if (error || !data) return null;
    return data.signedUrl;
  },
};

export function storage(): StorageAdapter {
  return env().STORAGE_PROVIDER === "supabase" ? supabaseStorageAdapter : localStorageAdapter;
}
