import type postgres from "postgres";
import { ADAPTERS } from "./adapters";
import { runBundleImport, createJob, upsertRegistryRecords, log } from "./pipeline";
import { SourceAccessError } from "./http";

/**
 * Runs one configured import source. Used by the scheduled job, the admin
 * "Run now" button and the CLI. Disabled sources never run on schedule.
 */
export async function runImportSource(
  sql: postgres.Sql,
  sourceSlug: string,
  opts: { trigger: "manual" | "scheduled" | "cli"; userAgent: string; createdBy?: string | null; dryRun?: boolean },
) {
  const [src] = await sql<{ id: string; slug: string; name: string; adapter: string; enabled: boolean; config: Record<string, unknown>; minRequestIntervalMs: number; rightsStatus: string }[]>`
    select id, slug, name, adapter, enabled, config, min_request_interval_ms, rights_status::text as rights_status
    from public.import_sources where slug = ${sourceSlug}`;
  if (!src) throw new Error(`Unknown import source ${sourceSlug}`);
  if (opts.trigger === "scheduled" && !src.enabled) return { skipped: true as const, reason: "source disabled" };
  const adapter = ADAPTERS[src.adapter];
  if (!adapter) throw new Error(`Unknown adapter ${src.adapter}`);

  const logs: { level: string; code: string; message: string }[] = [];
  const ctx = {
    config: src.config,
    userAgent: opts.userAgent,
    minIntervalMs: src.minRequestIntervalMs,
    log: (level: "info" | "warning" | "error", code: string, message: string, context?: Record<string, unknown>) => {
      logs.push({ level, code, message });
      log(level, `adapter.${code}`, { source: src.slug, message, ...context });
    },
  };

  try {
    if (adapter.discoverSchemes) {
      const jobId = await createJob(sql, { kind: "registry", trigger: opts.trigger, sourceId: src.id, createdBy: opts.createdBy });
      const records = await adapter.discoverSchemes(ctx);
      const n = opts.dryRun ? 0 : await upsertRegistryRecords(sql, records, src.name, true);
      await sql`update public.import_jobs set status = ${opts.dryRun ? "dry_run" : "published"}, finished_at = now(),
                stats = ${sql.json({ records: records.length, upserted: n })} where id = ${jobId}`;
      await sql`update public.import_sources set last_checked_at = now(), last_available = true where id = ${src.id}`;
      return { skipped: false as const, jobId, status: "published", records: records.length };
    }
    if (adapter.fetchBundle) {
      const bundle = await adapter.fetchBundle(ctx, (src.config.schemeSlug as string | null) ?? null);
      await sql`update public.import_sources set last_checked_at = now(), last_available = true where id = ${src.id}`;
      const result = await runBundleImport(sql, bundle, { trigger: opts.trigger, sourceId: src.id, createdBy: opts.createdBy, dryRun: opts.dryRun });
      for (const l of logs.filter((x) => x.level !== "info")) {
        await sql`insert into public.import_errors (job_id, severity, code, message) values (${result.jobId}, ${l.level}, ${l.code}, ${l.message})`;
      }
      return { skipped: false as const, ...result };
    }
    throw new Error(`Adapter ${adapter.id} has no operations`);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await sql`update public.import_sources set last_checked_at = now(), last_available = ${!(err instanceof SourceAccessError)} where id = ${src.id}`;
    const jobId = await createJob(sql, { kind: "scheme_content", trigger: opts.trigger, sourceId: src.id, createdBy: opts.createdBy });
    await sql`update public.import_jobs set status = 'failed', finished_at = now(), error_message = ${message} where id = ${jobId}`;
    await sql`insert into public.import_errors (job_id, severity, code, message) values (${jobId}, 'error', ${err instanceof SourceAccessError ? "source_unavailable" : "adapter_error"}, ${message})`;
    log("error", "source.failed", { source: src.slug, message });
    return { skipped: false as const, jobId, status: "failed", error: message };
  }
}
