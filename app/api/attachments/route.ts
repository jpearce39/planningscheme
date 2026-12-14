import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getCurrentUser, contributionBlocker } from "@/lib/auth";
import { rateLimit } from "@/lib/rate-limit";
import { beginUpload, UploadError } from "@/lib/domain/attachments";
import { jsonError, sameOrigin } from "@/lib/http/guard";

const schema = z.object({
  filename: z.string().min(1).max(200),
  mime: z.string().max(100),
  size: z.number().int().positive(),
  contributionId: z.string().uuid().optional(),
  decisionId: z.string().uuid().optional(),
  redactionConfirmed: z.boolean(),
});

/** Step 1 of an upload: validate metadata and return a short-lived upload target. */
export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return jsonError(403, "Cross-origin request refused.");
  const user = await getCurrentUser();
  const blocker = contributionBlocker(user);
  if (!user || blocker) return jsonError(401, blocker ?? "Sign in to upload.");
  if (!(await rateLimit("upload", `user:${user.id}`))) return jsonError(429, "Too many uploads. Please wait and try again.");
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return jsonError(400, "Invalid upload request.");
  try {
    const { id, target } = await beginUpload(user.id, parsed.data);
    return NextResponse.json({ id, upload: target }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    if (err instanceof UploadError) return jsonError(400, err.message);
    console.error("[planthread] begin upload failed", err);
    return jsonError(500, "The upload could not be started.");
  }
}
