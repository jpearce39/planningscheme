import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { withServiceDb, withUserDb } from "@/lib/db";
import { storage } from "@/lib/storage";
import { safeFilename } from "@/lib/storage/files";
import { removeAttachment, UploadError } from "@/lib/domain/attachments";
import { jsonError, sameOrigin } from "@/lib/http/guard";
import { isUuid } from "@/lib/utils";

/**
 * Authorised download. Visibility is decided by RLS as the viewer (published,
 * clean files on visible content; uploaders and moderators see their queue).
 * Files are served as downloads with a sandboxing CSP, never inline as HTML.
 */
export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return jsonError(404, "Not found.");
  const user = await getCurrentUser();
  const visible = await withUserDb(user?.id ?? null, (tx) => tx`select id from public.attachments where id = ${id} and removed_at is null`);
  if (!visible.length) return jsonError(404, "Not found.");
  const [a] = await withServiceDb((tx) => tx<{ storageBucket: string; storagePath: string; originalFilename: string; detectedMimeType: string | null; uploadedAt: Date | null }[]>`
    select storage_bucket, storage_path, original_filename, detected_mime_type, uploaded_at from public.attachments where id = ${id}`);
  if (!a?.uploadedAt || !a.detectedMimeType) return jsonError(404, "Not found.");
  const filename = safeFilename(a.originalFilename);
  const signed = await storage().signedDownloadUrl(a.storageBucket, a.storagePath, 60, filename);
  if (signed) return NextResponse.redirect(signed, { status: 302, headers: { "Cache-Control": "no-store" } });
  const data = await storage().read(a.storageBucket, a.storagePath);
  return new NextResponse(new Uint8Array(data), {
    headers: {
      "Content-Type": a.detectedMimeType,
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  });
}

export async function DELETE(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(req)) return jsonError(403, "Cross-origin request refused.");
  const { id } = await ctx.params;
  if (!isUuid(id)) return jsonError(404, "Not found.");
  const user = await getCurrentUser();
  if (!user) return jsonError(401, "Sign in first.");
  try {
    await removeAttachment(user.id, id, user.isModerator);
    return new NextResponse(null, { status: 204 });
  } catch (err) {
    if (err instanceof UploadError) return jsonError(404, err.message);
    throw err;
  }
}
