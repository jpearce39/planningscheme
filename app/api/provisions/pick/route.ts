import { NextResponse, type NextRequest } from "next/server";
import { withUserDb } from "@/lib/db";
import { pickProvisions } from "@/lib/domain/provisions";
import { clientIpHash, rateLimit } from "@/lib/rate-limit";

export async function GET(request: NextRequest) {
  const q = (request.nextUrl.searchParams.get("q") ?? "").slice(0, 80);
  if (!(await rateLimit("search", await clientIpHash()))) return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  const items = q.trim().length < 1 ? [] : await withUserDb(null, (tx) => pickProvisions(tx, q));
  return NextResponse.json({ items }, { headers: { "Cache-Control": "no-store" } });
}
