import { NextResponse, type NextRequest } from "next/server";
import { withUserDb } from "@/lib/db";
import { getSchemeBySlug, schemeNavLevel } from "@/lib/domain/schemes";
import { isUuid } from "@/lib/utils";

/** One level of a scheme's navigation tree. Public data; read through RLS as anon. */
export async function GET(req: NextRequest, ctx: { params: Promise<{ scheme: string }> }) {
  const { scheme: slug } = await ctx.params;
  const parent = req.nextUrl.searchParams.get("parent");
  if (parent !== null && !isUuid(parent)) return NextResponse.json({ error: "Invalid parent" }, { status: 400 });
  const nodes = await withUserDb(null, async (tx) => {
    const scheme = await getSchemeBySlug(tx, slug);
    if (!scheme) return null;
    return schemeNavLevel(tx, scheme.id, parent);
  });
  if (!nodes) return NextResponse.json({ error: "Scheme not found" }, { status: 404 });
  return NextResponse.json({ nodes }, { headers: { "Cache-Control": "public, max-age=60, stale-while-revalidate=300" } });
}
