import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { env } from "@/lib/env";
import { withServiceDb } from "@/lib/db";
import { localStorageAdapter } from "@/lib/storage";
import { MAX_UPLOAD_BYTES } from "@/lib/storage/files";
import { jsonError, sameOrigin } from "@/lib/http/guard";
import { isUuid } from "@/lib/utils";

/** Development-only upload target for STORAGE_PROVIDER=local (Supabase issues signed upload URLs instead). */
export async function PUT(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  if (env().STORAGE_PROVIDER !== "local") return jsonError(404, "Not found.");
  if (!sameOrigin(req)) return jsonError(403, "Cross-origin request refused.");
  const { id } = await ctx.params;
  if (!isUuid(id)) return jsonError(404, "Not found.");
  const user = await getCurrentUser();
  if (!user) return jsonError(401, "Sign in to upload.");
  const [a] = await withServiceDb((tx) => tx<{ uploaderId: string; storageBucket: string; storagePath: string; uploadedAt: Date | null; removedAt: Date | null }[]>`
    select uploader_id, storage_bucket, storage_path, uploaded_at, removed_at from public.attachments where id = ${id}`);
  if (!a || a.uploaderId !== user.id || a.uploadedAt || a.removedAt) return jsonError(404, "Not found.");
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (declared > MAX_UPLOAD_BYTES) return jsonError(413, "Files must be 20 MB or smaller.");
  if (!req.body) return jsonError(400, "Empty upload.");
  // Read with a hard cap regardless of the declared length.
  const chunks: Uint8Array[] = [];
  let total = 0;
  const reader = req.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_UPLOAD_BYTES) { await reader.cancel(); return jsonError(413, "Files must be 20 MB or smaller."); }
    chunks.push(value);
  }
  await localStorageAdapter.write(a.storageBucket, a.storagePath, Buffer.concat(chunks));
  return new NextResponse(null, { status: 204 });
}
