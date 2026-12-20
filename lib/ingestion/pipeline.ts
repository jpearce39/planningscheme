/**
 * Planning scheme ingestion pipeline.
 *
 *  1. discover / receive a bundle      (adapters)
 *  2. validate bundle structure        (zod)
 *  3. resolve provision identities     (owner scheme + slug + source id)
 *  4. sanitise, canonicalise, hash     (lib/content/html)
 *  5. compare with current versions    (hash comparison)
 *  6. stage new immutable versions     (published_at null)
 *  7. validate                         (report; errors block publication)
 *  8. publish atomically               (flip current, supersede, migrate annotations, notify)
 *
 * Steps 3-8 run in ONE database transaction. Any error or failed validation
 * rolls everything back, so the published content is never left half
 * updated. Re-running the same bundle is a no-op (idempotent).
 *
 * This module deliberately avoids `server-only` so the CLI can use it.
 */
import type postgres from "postgres";
import { bundleSchema, type ImportBundle, type BundleProvision } from "./types";
import { canonicalizeProvisionHtml, metadataHash, blockAt, extractText } from "@/lib/content/html";
import { clauseSortKey, provisionSlug } from "@/lib/provisions/clause";
import { migrateAnchor } from "@/lib/annotations/anchor";

type Tx = postgres.TransactionSql;

export interface ValidationIssue {
  severity: "info" | "warning" | "error";
  code: string;
  message: string;
  ref?: string;
}

export interface ImportReport {
  totals: { provisions: number; added: number; changed: number; unchanged: number; metadataOnly: number; missing: number; localVariations: number };
  issues: ValidationIssue[];
  missingRefs: string[];
  changedRefs: string[];
  addedRefs: string[];
  rights: { status: string; note: string | null };
  completeness: "complete" | "partial";
  published: boolean;
  dryRun: boolean;
}

export class ValidationFailed extends Error {
  constructor(readonly report: ImportReport) {
    super("Import validation failed");
  }
}
class DryRunRollback extends Error {
  constructor(readonly report: ImportReport) {
    super("dry run");
  }
}

export function log(level: "info" | "warning" | "error", event: string, data: Record<string, unknown> = {}) {
  const line = JSON.stringify({ ts: new Date().toISOString(), level, component: "ingestion", event, ...data });
  if (level === "error") console.error(line);
  else console.log(line);
}

export function parseBundle(input: unknown): { ok: true; bundle: ImportBundle } | { ok: false; issues: ValidationIssue[] } {
  const r = bundleSchema.safeParse(input);
  if (r.success) return { ok: true, bundle: r.data };
  return {
    ok: false,
    issues: r.error.issues.slice(0, 200).map((i) => ({ severity: "error", code: "bundle_schema", message: `${i.path.join(".")}: ${i.message}` })),
  };
}

function slugFor(p: BundleProvision) {
  return p.slug ?? provisionSlug(p.clauseNumber ?? null, p.title, p.scheduleNumber ?? null);
}

interface Resolved {
  ref: string;
  bp: BundleProvision;
  provisionId: string;
  isNewIdentity: boolean;
  ownerSchemeId: string | null;
  slug: string;
}

/** Creates the job row (in its own transaction so it survives rollback). */
export async function createJob(sql: postgres.Sql, opts: { kind: "registry" | "scheme_content" | "manual"; trigger: "manual" | "scheduled" | "cli"; sourceId?: string | null; schemeSlug?: string | null; createdBy?: string | null; idempotencyKey?: string | null }) {
  const [job] = await sql<{ id: string }[]>`
    insert into public.import_jobs (source_id, scheme_id, kind, status, trigger, created_by, idempotency_key, started_at, attempts)
    values (${opts.sourceId ?? null}, (select id from public.planning_schemes where slug = ${opts.schemeSlug ?? ""}), ${opts.kind},
            'running', ${opts.trigger}, ${opts.createdBy ?? null}, ${opts.idempotencyKey ?? null}, now(), 1)
    returning id`;
  return job!.id;
}

async function finishJob(sql: postgres.Sql, jobId: string, status: string, report: ImportReport | null, errorMessage: string | null) {
  await sql.begin(async (tx) => {
    await tx`update public.import_jobs set status = ${status}, finished_at = now(),
             published_at = ${status === "published" ? new Date() : null},
             validation_report = ${tx.json((report ?? {}) as never)}, stats = ${tx.json((report?.totals ?? {}) as never)},
             error_message = ${errorMessage} where id = ${jobId}`;
    for (const issue of (report?.issues ?? []).slice(0, 1000)) {
      await tx`insert into public.import_errors (job_id, severity, code, message, provision_ref)
               values (${jobId}, ${issue.severity}, ${issue.code}, ${issue.message}, ${issue.ref ?? null})`;
    }
    if (errorMessage) {
      await tx`insert into public.import_errors (job_id, severity, code, message) values (${jobId}, 'error', 'job_failed', ${errorMessage})`;
    }
  });
}

/**
 * Runs a full import of a bundle. Returns the report. Never throws for
 * validation problems (they are recorded on the job); throws only if the
 * job bookkeeping itself fails.
 */
export async function runBundleImport(
  sql: postgres.Sql,
  rawBundle: unknown,
  opts: { trigger: "manual" | "scheduled" | "cli"; createdBy?: string | null; sourceId?: string | null; dryRun?: boolean; idempotencyKey?: string | null },
): Promise<{ jobId: string; status: string; report: ImportReport | null; error?: string }> {
  const parsed = parseBundle(rawBundle);
  const schemeSlug = parsed.ok ? parsed.bundle.scheme?.slug ?? null : null;
  if (opts.idempotencyKey) {
    const prior = await sql<{ id: string; status: string }[]>`select id, status from public.import_jobs where idempotency_key = ${opts.idempotencyKey}`;
    if (prior[0] && prior[0].status === "published") {
      log("info", "import.skipped_duplicate", { jobId: prior[0].id });
      return { jobId: prior[0].id, status: "published", report: null, error: "This exact bundle has already been published." };
    }
    if (prior[0]) await sql`update public.import_jobs set idempotency_key = null where id = ${prior[0].id}`;
  }
  const jobId = await createJob(sql, { kind: opts.trigger === "manual" ? "manual" : "scheme_content", trigger: opts.trigger, sourceId: opts.sourceId, schemeSlug, createdBy: opts.createdBy, idempotencyKey: opts.idempotencyKey });
  log("info", "import.started", { jobId, schemeSlug, dryRun: !!opts.dryRun });

  if (!parsed.ok) {
    const report = emptyReport(false, !!opts.dryRun);
    report.issues = parsed.issues;
    await finishJob(sql, jobId, "validation_failed", report, null);
    log("warning", "import.invalid_bundle", { jobId, issues: parsed.issues.length });
    return { jobId, status: "validation_failed", report };
  }

  try {
    const report = await sql.begin((tx) => stageValidateAndPublish(tx, parsed.bundle, jobId, !!opts.dryRun)) as ImportReport;
    await finishJob(sql, jobId, "published", report, null);
    log("info", "import.published", { jobId, ...report.totals });
    return { jobId, status: "published", report };
  } catch (err) {
    if (err instanceof ValidationFailed) {
      await finishJob(sql, jobId, "validation_failed", err.report, null);
      log("warning", "import.validation_failed", { jobId, errors: err.report.issues.filter((i) => i.severity === "error").length });
      return { jobId, status: "validation_failed", report: err.report };
    }
    if (err instanceof DryRunRollback) {
      await finishJob(sql, jobId, "dry_run", err.report, null);
      log("info", "import.dry_run", { jobId, ...err.report.totals });
      return { jobId, status: "dry_run", report: err.report };
    }
    const message = err instanceof Error ? err.message : String(err);
    await finishJob(sql, jobId, "failed", null, message);
    log("error", "import.failed", { jobId, message });
    return { jobId, status: "failed", report: null, error: message };
  }
}

function emptyReport(published: boolean, dryRun: boolean): ImportReport {
  return {
    totals: { provisions: 0, added: 0, changed: 0, unchanged: 0, metadataOnly: 0, missing: 0, localVariations: 0 },
    issues: [], missingRefs: [], changedRefs: [], addedRefs: [],
    rights: { status: "unknown", note: null }, completeness: "partial", published, dryRun,
  };
}

async function upsertRegistry(tx: Tx, b: ImportBundle) {
  if (!b.scheme) return null;
  const s = b.scheme;
  let authorityId: string | null = null;
  if (s.authority) {
    const [a] = await tx<{ id: string }[]>`
      insert into public.planning_authorities (name, authority_type, is_synthetic, metadata_verified)
      values (${s.authority.name}, ${s.authority.type}, ${b.synthetic}, ${s.metadataVerified})
      on conflict (name) do update set authority_type = excluded.authority_type returning id`;
    authorityId = a!.id;
  }
  let councilId: string | null = null;
  if (s.council) {
    const [c] = await tx<{ id: string }[]>`
      insert into public.councils (slug, name, planning_authority_id, website_url, is_synthetic, metadata_verified)
      values (${s.council.slug}, ${s.council.name}, ${authorityId}, ${s.council.websiteUrl ?? null}, ${b.synthetic}, ${s.metadataVerified})
      on conflict (slug) do update set name = excluded.name, planning_authority_id = coalesce(excluded.planning_authority_id, public.councils.planning_authority_id),
        website_url = coalesce(excluded.website_url, public.councils.website_url)
      returning id`;
    councilId = c!.id;
  }
  const [scheme] = await tx<{ id: string }[]>`
    insert into public.planning_schemes (slug, name, scheme_code, planning_authority_id, council_id, official_source_url,
                                         current_amendment_code, is_synthetic, metadata_verified, registry_source, last_checked_at)
    values (${s.slug}, ${s.name}, ${s.schemeCode ?? null}, ${authorityId}, ${councilId}, ${s.officialSourceUrl ?? null},
            ${s.currentAmendmentCode ?? null}, ${b.synthetic}, ${s.metadataVerified}, ${b.source.name}, now())
    on conflict (slug) do update set name = excluded.name, scheme_code = coalesce(excluded.scheme_code, public.planning_schemes.scheme_code),
      planning_authority_id = coalesce(excluded.planning_authority_id, public.planning_schemes.planning_authority_id),
      council_id = coalesce(excluded.council_id, public.planning_schemes.council_id),
      official_source_url = coalesce(excluded.official_source_url, public.planning_schemes.official_source_url),
      current_amendment_code = coalesce(excluded.current_amendment_code, public.planning_schemes.current_amendment_code),
      last_checked_at = now()
    returning id`;
  return scheme!.id;
}

async function stageValidateAndPublish(tx: Tx, b: ImportBundle, jobId: string, dryRun: boolean): Promise<ImportReport> {
  const report = emptyReport(false, dryRun);
  report.rights = { status: b.source.rightsStatus, note: b.source.rightsNote ?? null };
  report.completeness = b.completeness;
  const issue = (severity: ValidationIssue["severity"], code: string, message: string, ref?: string) => report.issues.push({ severity, code, message, ref });

  // Rights gate: text is only stored where redistribution is permitted.
  const textAllowed = b.synthetic || b.source.rightsStatus === "full_text_permitted" || b.source.rightsStatus === "excerpts_only";
  if (!textAllowed && b.provisions.some((p) => p.html)) {
    issue("warning", "rights_text_dropped", "Source rights do not permit storing text; provision text was discarded and metadata only was imported.");
  }

  const schemeId = await upsertRegistry(tx, b);

  // Amendments
  const amendmentIds = new Map<string, string>();
  for (const a of b.amendments) {
    const ownerScheme = a.scope === "scheme" ? schemeId : null;
    if (a.scope === "scheme" && !schemeId) {
      issue("error", "amendment_without_scheme", `Amendment ${a.code} is scheme-specific but the bundle has no scheme.`);
      continue;
    }
    const [row] = await tx<{ id: string }[]>`
      insert into public.amendments (code, scheme_id, title, gazettal_date, date_certainty, source_url, is_synthetic)
      values (${a.code}, ${ownerScheme}, ${a.title ?? null}, ${a.gazettalDate ?? null}, ${a.dateCertainty}, ${a.sourceUrl ?? null}, ${b.synthetic})
      on conflict (code, scheme_id) do update set title = coalesce(excluded.title, public.amendments.title),
        gazettal_date = coalesce(excluded.gazettal_date, public.amendments.gazettal_date),
        source_url = coalesce(excluded.source_url, public.amendments.source_url)
      returning id`;
    amendmentIds.set(a.code, row!.id);
  }

  // Duplicate refs
  const seen = new Set<string>();
  for (const p of b.provisions) {
    if (seen.has(p.ref)) issue("error", "duplicate_ref", `Provision ref ${p.ref} appears more than once.`, p.ref);
    seen.add(p.ref);
    if (p.scope === "local" && !schemeId) issue("error", "local_without_scheme", `Local provision ${p.ref} requires a scheme.`, p.ref);
    if (p.scope === "statewide" && !["vpp", "statewide"].includes(p.type)) issue("error", "scope_type_mismatch", `Statewide provision ${p.ref} has local type ${p.type}.`, p.ref);
    if (p.scope === "local" && ["vpp", "statewide"].includes(p.type)) issue("error", "scope_type_mismatch", `Local provision ${p.ref} has statewide type ${p.type}.`, p.ref);
  }

  // 3. Resolve identities
  const resolved = new Map<string, Resolved>();
  for (const p of b.provisions) {
    if (resolved.has(p.ref)) continue;
    const owner = p.scope === "local" ? schemeId : null;
    if (p.scope === "local" && !owner) continue;
    const slug = slugFor(p);
    const sortKey = clauseSortKey(p.clauseNumber ?? null, p.scheduleNumber ?? null);
    const existing = await tx<{ id: string; sourceIdentifier: string | null; provisionType: string }[]>`
      select id, source_identifier, provision_type::text as provision_type from public.provisions
      where owner_scheme_id is not distinct from ${owner} and slug = ${slug}`;
    const ex = existing[0];
    if (ex) {
      if (ex.sourceIdentifier && p.sourceIdentifier && ex.sourceIdentifier !== p.sourceIdentifier) {
        issue("error", "identity_conflict", `Provision ${slug} exists with a different source identifier (${ex.sourceIdentifier} vs ${p.sourceIdentifier}). Not merged.`, p.ref);
        continue;
      }
      if (ex.provisionType !== p.type) {
        issue("error", "identity_type_conflict", `Provision ${slug} exists as ${ex.provisionType} but the bundle says ${p.type}.`, p.ref);
        continue;
      }
      if (b.scheme && owner === null) {
        // A scheme bundle only references shared statewide provisions; it
        // never rewrites their identity metadata.
        resolved.set(p.ref, { ref: p.ref, bp: p, provisionId: ex.id, isNewIdentity: false, ownerSchemeId: owner, slug });
        continue;
      }
      await tx`update public.provisions set title = ${p.title}, clause_number = ${p.clauseNumber ?? null}, sort_key = ${sortKey},
               schedule_number = ${p.scheduleNumber ?? null}, source_identifier = coalesce(${p.sourceIdentifier ?? null}, source_identifier),
               status = 'active' where id = ${ex.id}`;
      resolved.set(p.ref, { ref: p.ref, bp: p, provisionId: ex.id, isNewIdentity: false, ownerSchemeId: owner, slug });
    } else {
      const [row] = await tx<{ id: string }[]>`
        insert into public.provisions (owner_scheme_id, slug, clause_number, title, provision_type, schedule_number, sort_key, is_synthetic, source_identifier)
        values (${owner}, ${slug}, ${p.clauseNumber ?? null}, ${p.title}, ${p.type}, ${p.scheduleNumber ?? null}, ${sortKey}, ${b.synthetic}, ${p.sourceIdentifier ?? null})
        returning id`;
      resolved.set(p.ref, { ref: p.ref, bp: p, provisionId: row!.id, isNewIdentity: true, ownerSchemeId: owner, slug });
    }
  }

  // Parents, schedule targets and relationships (refs may point at provisions outside the bundle by ref "state:<slug>").
  const lookupRef = async (ref: string): Promise<string | null> => {
    const r = resolved.get(ref);
    if (r) return r.provisionId;
    const m = /^state:(.+)$/.exec(ref);
    if (m) {
      const [row] = await tx<{ id: string }[]>`select id from public.provisions where owner_scheme_id is null and slug = ${m[1]!}`;
      return row?.id ?? null;
    }
    return null;
  };
  for (const r of resolved.values()) {
    if (r.bp.parentRef) {
      const parentId = await lookupRef(r.bp.parentRef);
      if (!parentId) issue("error", "parent_not_found", `Parent ${r.bp.parentRef} of ${r.ref} was not found.`, r.ref);
      else await tx`update public.provisions set parent_id = ${parentId} where id = ${r.provisionId}`;
    }
    if (r.bp.appliesToRef) {
      const target = await lookupRef(r.bp.appliesToRef);
      if (!target) issue("error", "schedule_target_not_found", `Provision ${r.bp.appliesToRef} that ${r.ref} applies to was not found.`, r.ref);
      else {
        await tx`update public.provisions set applies_to_id = ${target} where id = ${r.provisionId}`;
        if (r.bp.type === "zone_schedule" || r.bp.type === "overlay_schedule") {
          await tx`insert into public.provision_relationships (from_provision_id, to_provision_id, relationship)
                   values (${r.provisionId}, ${target}, 'schedule_to') on conflict do nothing`;
        }
      }
    } else if (r.bp.type === "zone_schedule" || r.bp.type === "overlay_schedule") {
      issue("warning", "schedule_without_target", `Schedule ${r.ref} does not say which provision it applies to.`, r.ref);
    }
    for (const rel of r.bp.relationships) {
      const to = await lookupRef(rel.toRef);
      if (!to) issue("warning", "relationship_target_not_found", `Related provision ${rel.toRef} of ${r.ref} was not found.`, r.ref);
      else if (to !== r.provisionId) {
        await tx`insert into public.provision_relationships (from_provision_id, to_provision_id, relationship)
                 values (${r.provisionId}, ${to}, ${rel.type}) on conflict do nothing`;
      }
    }
  }

  // 4-6. Content, hashing, comparison and staging
  const staged: { r: Resolved; versionId: string; previousId: string | null; html: string | null; text: string | null }[] = [];
  const localVariants: Resolved[] = [];
  for (const r of resolved.values()) {
    const p = r.bp;
    report.totals.provisions++;
    let availability = p.availability;
    if (!b.synthetic && b.source.rightsStatus === "excerpts_only" && availability === "full_text") {
      issue("warning", "rights_excerpts_only", `${r.ref}: the source permits excerpts only, so this text is labelled as an excerpt.`, r.ref);
      availability = "excerpt";
    }
    let html: string | null = null;
    let text: string | null = null;
    let hash: string;
    if (availability !== "metadata_only" && p.html && textAllowed) {
      const c = canonicalizeProvisionHtml(p.html);
      if (!c.text.trim()) {
        issue("error", "empty_after_sanitise", `Text for ${r.ref} was empty after sanitisation (possible parsing error).`, r.ref);
        continue;
      }
      if (availability === "full_text" && c.text.trim().length < 20) {
        issue("warning", "suspiciously_short", `Text for ${r.ref} is unusually short (${c.text.trim().length} characters).`, r.ref);
      }
      if (/<script|javascript:/i.test(p.html)) issue("info", "unsafe_markup_removed", `Unsafe markup was removed from ${r.ref}.`, r.ref);
      html = c.html;
      text = c.text;
      hash = c.hash;
    } else {
      if (availability !== "metadata_only") {
        if (!p.html) issue("warning", "missing_text", `${r.ref} is marked ${availability} but has no text; imported as metadata only.`, r.ref);
        availability = "metadata_only";
      }
      hash = metadataHash({ title: p.title, clause: p.clauseNumber ?? null, source: p.sourceUrl ?? null });
      report.totals.metadataOnly++;
    }

    const [current] = await tx<{ id: string; contentHash: string; availability: string }[]>`
      select id, content_hash, availability::text as availability from public.provision_versions where provision_id = ${r.provisionId} and is_current`;

    // A scheme bundle must never silently rewrite shared statewide text.
    if (b.scheme && r.ownerSchemeId === null && current && current.contentHash !== hash) {
      if (availability === "metadata_only") {
        // the scheme bundle only references the statewide provision
      } else {
        // Includes the case where the statewide record has no text yet: a
        // scheme's copy is still stored against that scheme, never as the
        // shared statewide version.
        report.totals.localVariations++;
        issue("warning", "suspected_local_variation",
          `${r.ref}: the text in this scheme differs from the shared statewide version. Stored as a local variation of ${r.slug} for ${b.scheme.slug}; the statewide text was not changed.`, r.ref);
        await stageLocalVariation(tx, b, schemeId!, r, html!, text!, hash, jobId, amendmentIds, staged, localVariants);
        continue;
      }
    }
    if (current && current.contentHash === hash) {
      report.totals.unchanged++;
      continue;
    }
    if (b.scheme && r.ownerSchemeId === null && current && availability === "metadata_only") {
      report.totals.unchanged++;
      continue;
    }
    const [v] = await tx<{ id: string }[]>`
      insert into public.provision_versions (provision_id, version_label, content_html, content_text, content_hash, availability,
        amendment_id, amendment_code, effective_from, effective_certainty, source_url, source_retrieved_at, import_job_id,
        verification_status, rights_note)
      values (${r.provisionId}, ${versionLabel(p, current ? "changed" : "initial")}, ${html}, ${text}, ${hash}, ${availability},
        ${p.amendmentCode ? amendmentIds.get(p.amendmentCode) ?? null : null}, ${p.amendmentCode ?? null}, ${p.effectiveFrom ?? null},
        ${p.effectiveFrom ? p.effectiveCertainty : "unknown"}, ${p.sourceUrl ?? null}, ${b.source.retrievedAt ?? null}, ${jobId},
        ${b.synthetic ? "synthetic_fixture" : "unverified"}, ${b.source.rightsNote ?? null})
      returning id`;
    if (current) {
      report.totals.changed++;
      report.changedRefs.push(r.ref);
    } else {
      report.totals.added++;
      report.addedRefs.push(r.ref);
    }
    if (p.amendmentCode && !amendmentIds.has(p.amendmentCode)) {
      issue("warning", "amendment_not_described", `${r.ref} cites amendment ${p.amendmentCode} which is not described in the bundle.`, r.ref);
    }
    staged.push({ r, versionId: v!.id, previousId: current?.id ?? null, html, text });
  }

  // Missing provisions (previously in the scheme, absent now). Never deleted.
  if (schemeId) {
    const missing = await tx<{ slug: string }[]>`
      select sp.slug from public.scheme_provisions sp where sp.scheme_id = ${schemeId}
        and sp.provision_id <> all(${[...resolved.values()].map((r) => r.provisionId)}::uuid[])
        and not exists (select 1 from public.provision_relationships rel where rel.from_provision_id = sp.provision_id
                        and rel.relationship = 'local_variation_of'
                        and rel.to_provision_id = any(${[...resolved.values()].map((r) => r.provisionId)}::uuid[]))`;
    report.totals.missing = missing.length;
    report.missingRefs = missing.map((m) => m.slug);
    if (missing.length) {
      issue(b.completeness === "complete" ? "error" : "info", "missing_provisions",
        `${missing.length} provision(s) previously in this scheme are not in this ${b.completeness} import: ${report.missingRefs.slice(0, 20).join(", ")}${missing.length > 20 ? "…" : ""}`);
    }
  }

  if (report.issues.some((i) => i.severity === "error")) throw new ValidationFailed(report);
  if (dryRun) throw new DryRunRollback(report);

  // 8. Publish
  for (const s of staged) {
    await tx`update public.provision_versions set is_current = false, superseded_on = current_date, superseded_by_id = ${s.versionId}
             where provision_id = ${s.r.provisionId} and is_current`;
    await tx`update public.provision_versions set published_at = now(), is_current = true where id = ${s.versionId}`;
    await tx`insert into public.import_changes (job_id, provision_id, provision_ref, change_type, previous_version_id, new_version_id)
             values (${jobId}, ${s.r.provisionId}, ${s.r.ref}, ${s.previousId ? "changed" : "added"}, ${s.previousId}, ${s.versionId})`;
    if (s.previousId) {
      await migrateAnnotations(tx, s.previousId, s.versionId, s.text);
      await notifyProvisionChanged(tx, s.r.provisionId, s.r.bp);
    }
  }

  if (schemeId) {
    // Statewide provisions this scheme has its own wording for (set here, when the row is written).
    const varied = new Set(localVariants.map((l) => resolved.get(l.ref.replace(/#local$/, ""))?.provisionId).filter(Boolean));
    for (const r of [...resolved.values(), ...localVariants]) {
      await tx`
        insert into public.scheme_provisions (scheme_id, provision_id, slug, sort_key, last_import_job_id, has_local_variation)
        values (${schemeId}, ${r.provisionId}, ${r.slug}, ${clauseSortKey(r.bp.clauseNumber ?? null, r.bp.scheduleNumber ?? null)}, ${jobId},
                ${varied.has(r.provisionId)})
        on conflict (scheme_id, provision_id) do update set last_seen_at = now(), last_import_job_id = excluded.last_import_job_id,
          slug = excluded.slug, sort_key = excluded.sort_key, has_local_variation = excluded.has_local_variation`;
    }
    const status = b.synthetic
      ? "synthetic_fixture"
      : report.totals.metadataOnly === report.totals.provisions
        ? "metadata_only"
        : b.completeness === "complete" && report.totals.metadataOnly === 0
          ? "complete"
          : "partial";
    await tx`update public.planning_schemes set content_status = ${status}, last_synced_at = now(), last_checked_at = now() where id = ${schemeId}`;
  }
  report.published = true;
  return report;
}

function versionLabel(p: BundleProvision, kind: "initial" | "changed") {
  const parts = [p.amendmentCode ? `Amendment ${p.amendmentCode}` : kind === "initial" ? "Initial import" : "Updated import"];
  if (p.effectiveFrom) parts.push(`from ${p.effectiveFrom}`);
  return parts.join(" ").slice(0, 120);
}

async function stageLocalVariation(
  tx: Tx, b: ImportBundle, schemeId: string, r: Resolved, html: string, text: string, hash: string, jobId: string,
  amendmentIds: Map<string, string>, staged: { r: Resolved; versionId: string; previousId: string | null; html: string | null; text: string | null }[],
  localVariants: Resolved[],
) {
  const slug = `${r.slug}-local`.slice(0, 120);
  const [prov] = await tx<{ id: string }[]>`
    insert into public.provisions (owner_scheme_id, slug, clause_number, title, provision_type, sort_key, is_synthetic, applies_to_id)
    values (${schemeId}, ${slug}, ${r.bp.clauseNumber ?? null}, ${r.bp.title + " (local variation)"}, 'other',
            ${clauseSortKey(r.bp.clauseNumber ?? null) + "~local"}, ${b.synthetic}, ${r.provisionId})
    on conflict (owner_scheme_id, slug) do update set title = excluded.title returning id`;
  await tx`insert into public.provision_relationships (from_provision_id, to_provision_id, relationship)
           values (${prov!.id}, ${r.provisionId}, 'local_variation_of') on conflict do nothing`;
  await tx`update public.scheme_provisions set has_local_variation = true where scheme_id = ${schemeId} and provision_id = ${r.provisionId}`;
  const [current] = await tx<{ id: string; contentHash: string }[]>`select id, content_hash from public.provision_versions where provision_id = ${prov!.id} and is_current`;
  const local: Resolved = { ...r, provisionId: prov!.id, slug, ownerSchemeId: schemeId, ref: `${r.ref}#local` };
  localVariants.push(local);
  if (current?.contentHash === hash) return;
  const [v] = await tx<{ id: string }[]>`
    insert into public.provision_versions (provision_id, version_label, content_html, content_text, content_hash, availability, amendment_id,
      amendment_code, effective_from, effective_certainty, source_url, import_job_id, verification_status, rights_note)
    values (${prov!.id}, ${versionLabel(r.bp, current ? "changed" : "initial")}, ${html}, ${text}, ${hash}, ${r.bp.availability},
      ${r.bp.amendmentCode ? amendmentIds.get(r.bp.amendmentCode) ?? null : null}, ${r.bp.amendmentCode ?? null}, ${r.bp.effectiveFrom ?? null},
      ${r.bp.effectiveFrom ? r.bp.effectiveCertainty : "unknown"}, ${r.bp.sourceUrl ?? null}, ${jobId},
      ${b.synthetic ? "synthetic_fixture" : "unverified"}, ${b.source.rightsNote ?? null})
    returning id`;
  staged.push({ r: local, versionId: v!.id, previousId: current?.id ?? null, html, text });
}

/**
 * Carries annotations forward only when the quoted text can be located
 * reliably in the new version. Otherwise the annotation stays attached to
 * the original version and is marked historical.
 */
export async function migrateAnnotations(tx: Tx, fromVersionId: string, toVersionId: string, newText: string | null) {
  const anns = await tx<{ id: string; migratedFromId: string | null; provisionId: string; blockId: string; exact: string; prefix: string; suffix: string; startOffset: number; endOffset: number }[]>`
    select id, migrated_from_id, provision_id, block_id, exact, prefix, suffix, start_offset, end_offset
    from public.annotations where provision_version_id = ${fromVersionId} and status in ('anchored', 'migrated')`;
  if (!anns.length) return { migrated: 0, historical: 0 };
  const newHtml = (await tx<{ contentHtml: string | null }[]>`select content_html from public.provision_versions where id = ${toVersionId}`)[0]?.contentHtml;
  const blocks = newHtml ? extractText(newHtml).blocks : [];
  let migrated = 0;
  let historical = 0;
  for (const a of anns) {
    const result = newText
      ? migrateAnchor({ exact: a.exact, prefix: a.prefix, suffix: a.suffix, start: a.startOffset, end: a.endOffset, blockId: a.blockId }, newText)
      : ({ status: "historical", reason: "quote_not_found" } as const);
    if (result.status === "migrated" && newText) {
      const block = blockAt(blocks, result.start);
      await tx`insert into public.annotations (provision_id, provision_version_id, block_id, exact, prefix, suffix, start_offset, end_offset,
                                               status, migrated_from_id, migration_confidence)
               values (${a.provisionId}, ${toVersionId}, ${block?.id ?? a.blockId}, ${a.exact},
                       ${newText.slice(Math.max(0, result.start - 32), result.start)}, ${newText.slice(result.end, result.end + 32)},
                       ${result.start}, ${result.end}, 'migrated', ${a.migratedFromId ?? a.id}, ${result.confidence.toFixed(3)})`;
      migrated++;
    } else {
      historical++;
    }
    await tx`update public.annotations set status = 'historical' where id = ${a.id}`;
  }
  return { migrated, historical };
}

async function notifyProvisionChanged(tx: Tx, provisionId: string, p: BundleProvision) {
  const followers = await tx<{ userId: string }[]>`select user_id from public.follows where provision_id = ${provisionId}`;
  for (const f of followers) {
    await tx`select public.notify_user(${f.userId}, 'provision_changed', ${`Provision ${p.clauseNumber ?? ""} ${p.title} has changed`.trim()},
             ${p.amendmentCode ? `Amendment ${p.amendmentCode}` : "A new version was imported."}, null, null, null, ${provisionId})`;
  }
}

// ---------------------------------------------------------------------
// Registry import
// ---------------------------------------------------------------------
export async function upsertRegistryRecords(
  sql: postgres.Sql,
  records: { slug: string; name: string; schemeCode?: string | null; authorityName?: string | null; authorityType?: "municipal_council" | "minister" | "other_authority"; councilName?: string | null; councilSlug?: string | null; officialSourceUrl?: string | null; currentAmendmentCode?: string | null }[],
  sourceName: string,
  verified: boolean,
) {
  let upserted = 0;
  await sql.begin(async (tx) => {
    for (const r of records) {
      let authorityId: string | null = null;
      if (r.authorityName) {
        const [a] = await tx<{ id: string }[]>`
          insert into public.planning_authorities (name, authority_type, metadata_verified) values (${r.authorityName}, ${r.authorityType ?? "other_authority"}, ${verified})
          on conflict (name) do update set metadata_verified = public.planning_authorities.metadata_verified or excluded.metadata_verified returning id`;
        authorityId = a!.id;
      }
      let councilId: string | null = null;
      if (r.councilSlug && r.councilName) {
        const [c] = await tx<{ id: string }[]>`
          insert into public.councils (slug, name, planning_authority_id, metadata_verified) values (${r.councilSlug}, ${r.councilName}, ${authorityId}, ${verified})
          on conflict (slug) do update set name = excluded.name returning id`;
        councilId = c!.id;
      }
      await tx`
        insert into public.planning_schemes (slug, name, scheme_code, planning_authority_id, council_id, official_source_url, current_amendment_code,
                                             registry_source, metadata_verified, last_checked_at)
        values (${r.slug}, ${r.name}, ${r.schemeCode ?? null}, ${authorityId}, ${councilId}, ${r.officialSourceUrl ?? null}, ${r.currentAmendmentCode ?? null},
                ${sourceName}, ${verified}, now())
        on conflict (slug) do update set name = excluded.name, scheme_code = coalesce(excluded.scheme_code, public.planning_schemes.scheme_code),
          planning_authority_id = coalesce(excluded.planning_authority_id, public.planning_schemes.planning_authority_id),
          council_id = coalesce(excluded.council_id, public.planning_schemes.council_id),
          official_source_url = coalesce(excluded.official_source_url, public.planning_schemes.official_source_url),
          current_amendment_code = coalesce(excluded.current_amendment_code, public.planning_schemes.current_amendment_code),
          registry_source = excluded.registry_source, metadata_verified = excluded.metadata_verified, last_checked_at = now()`;
      upserted++;
    }
  });
  return upserted;
}
