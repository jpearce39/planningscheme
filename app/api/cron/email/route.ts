import { NextResponse, type NextRequest } from "next/server";
import { deliverQueuedEmails } from "@/lib/email";
import { cronAuthorized, jsonError } from "@/lib/http/guard";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  if (!cronAuthorized(req)) return jsonError(401, "Unauthorized");
  return NextResponse.json(await deliverQueuedEmails());
}
