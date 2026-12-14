import { NextResponse, type NextRequest } from "next/server";
import { getSql } from "@/lib/db";
import { env } from "@/lib/env";
import { runImportSource } from "@/lib/ingestion/run-source";
import { cronAuthorized, jsonError } from "@/lib/http/guard";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Scheduled check of enabled import sources whose usage rights are recorded. Disabled sources never run. */
export async function GET(req: NextRequest) {
  if (!cronAuthorized(req)) return jsonError(401, "Unauthorized");
  const sql = getSql();
  const sources = await sql<{ slug: string }[]>`
    select slug from public.import_sources where enabled and rights_status <> 'unknown' order by last_checked_at nulls first limit 5`;
  const results: Record<string, unknown> = {};
  for (const s of sources) {
    try {
      results[s.slug] = await runImportSource(sql, s.slug, { trigger: "scheduled", userAgent: env().INGEST_USER_AGENT });
    } catch (err) {
      results[s.slug] = { error: err instanceof Error ? err.message : String(err) };
    }
  }
  return NextResponse.json({ ran: sources.length, results });
}
