import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { finalizeUpload, UploadError } from "@/lib/domain/attachments";
import { jsonError, sameOrigin } from "@/lib/http/guard";
import { isUuid } from "@/lib/utils";

/** Step 3: verify type by content, scan, and place the file in the moderation queue. */
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(req)) return jsonError(403, "Cross-origin request refused.");
  const { id } = await ctx.params;
  if (!isUuid(id)) return jsonError(404, "Not found.");
  const user = await getCurrentUser();
  if (!user) return jsonError(401, "Sign in to upload.");
  try {
    const res = await finalizeUpload(user.id, id);
    return NextResponse.json(res, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    if (err instanceof UploadError) return jsonError(400, err.message);
    console.error("[planthread] finalize upload failed", err);
    return jsonError(500, "The upload could not be completed.");
  }
}
