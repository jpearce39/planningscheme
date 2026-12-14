import "server-only";
import type { Queryable, Tx } from "@/lib/db";
import { audit } from "@/lib/audit";

/*
 * All functions here run in a service (owner) transaction. Callers MUST
 * have verified the acting user's moderator/admin role server-side first.
 */

export type ContributionModerationAction = "approve" | "reject" | "request_changes" | "remove" | "restore";

const statusFor: Record<ContributionModerationAction, string> = {
  approve: "published",
  reject: "rejected",
  request_changes: "changes_requested",
  remove: "removed",
  restore: "published",
};

async function logAction(tx: Tx, moderatorId: string, action: string, targetType: string, targetId: string, targetUserId: string | null, reason: string | null, metadata: Record<string, unknown> = {}) {
  await tx`insert into public.moderation_actions (moderator_id, action, target_type, target_id, target_user_id, reason, metadata)
           values (${moderatorId}, ${action}, ${targetType}, ${targetId}, ${targetUserId}, ${reason}, ${tx.json(metadata as never)})`;
  await audit(tx, moderatorId, `moderation.${action}`, targetType, targetId, { reason, ...metadata });
}

async function notifyModeration(tx: Tx, userId: string | null, title: string, body: string | null, link: string | null, moderatorId: string) {
  if (!userId) return;
  await tx`select public.notify_user(${userId}, 'moderation', ${title}, ${body}, ${link}, ${moderatorId}, null, null)`;
}

export async function moderateContribution(tx: Tx, moderatorId: string, contributionId: string, action: ContributionModerationAction, reason: string | null) {
  const [c] = await tx<{ id: string; authorId: string; kind: string; title: string | null; status: string }[]>`
    select id, author_id, kind::text as kind, title, status::text as status from public.contributions where id = ${contributionId} for update`;
  if (!c) throw new Error("Contribution not found");
  if ((action === "reject" || action === "request_changes") && !reason) throw new Error("A reason is required");
  await tx`update public.contributions set status = ${statusFor[action]}, status_reason = ${reason} where id = ${contributionId}`;
  await logAction(tx, moderatorId, action, "contribution", contributionId, c.authorId, reason, { previous_status: c.status, kind: c.kind });
  const [{ link } = { link: null }] = await tx<{ link: string | null }[]>`select public.contribution_link(${contributionId}) as link`;
  const label = c.title ? `"${c.title}"` : `your ${c.kind}`;
  const message = {
    approve: `${label} was approved and is now public.`,
    reject: `${label} was not approved.`,
    request_changes: `A moderator requested changes to ${label}.`,
    remove: `${label} was removed by a moderator.`,
    restore: `${label} was restored.`,
  }[action];
  await notifyModeration(tx, c.authorId, message, reason, link, moderatorId);
  if (action === "approve" || action === "restore") {
    await tx`select public.evaluate_trust(${c.authorId})`;
  }
}

export async function moderateDecision(
  tx: Tx, moderatorId: string, decisionId: string,
  action: "approve" | "reject" | "remove" | "verify" | "dispute", reason: string | null,
) {
  const [d] = await tx<{ id: string; submittedBy: string | null; caseName: string; status: string }[]>`
    select id, submitted_by, case_name, status::text as status from public.decisions where id = ${decisionId} for update`;
  if (!d) throw new Error("Decision not found");
  if (action === "verify") {
    if (!reason) throw new Error("Record what you checked (source and date)");
    await tx`update public.decisions set verification_status = 'source_checked', verified_by = ${moderatorId}, verified_at = now(),
             verification_note = ${reason} where id = ${decisionId}`;
    await logAction(tx, moderatorId, "verify_decision", "decision", decisionId, d.submittedBy, reason);
    return;
  }
  if (action === "dispute") {
    await tx`update public.decisions set verification_status = 'disputed', verification_note = ${reason} where id = ${decisionId}`;
    await logAction(tx, moderatorId, "verify_decision", "decision", decisionId, d.submittedBy, reason, { result: "disputed" });
    return;
  }
  const status = action === "approve" ? "published" : action === "reject" ? "rejected" : "removed";
  await tx`update public.decisions set status = ${status}, status_reason = ${reason} where id = ${decisionId}`;
  await logAction(tx, moderatorId, action === "approve" ? "approve" : action, "decision", decisionId, d.submittedBy, reason);
  await notifyModeration(tx, d.submittedBy, `Decision submission ${d.caseName}: ${status === "published" ? "published" : status}`, reason, `/decisions/${decisionId}`, moderatorId);
}

export async function moderateAttachment(tx: Tx, moderatorId: string, attachmentId: string, action: "approve" | "reject", reason: string | null) {
  const [a] = await tx<{ id: string; uploaderId: string; scanStatus: string }[]>`
    select id, uploader_id, scan_status::text as scan_status from public.attachments where id = ${attachmentId} for update`;
  if (!a) throw new Error("Attachment not found");
  if (action === "approve" && (a.scanStatus === "infected" || a.scanStatus === "pending" || a.scanStatus === "error")) {
    throw new Error("Only scanned-clean files (or files reviewed when no scanner is configured) can be approved");
  }
  await tx`update public.attachments set status = ${action === "approve" ? "published" : "rejected"} where id = ${attachmentId}`;
  await logAction(tx, moderatorId, action === "approve" ? "approve_attachment" : "reject_attachment", "attachment", attachmentId, a.uploaderId, reason);
}

export async function confirmEvidence(tx: Tx, moderatorId: string, discussionId: string, result: "source_confirmed" | "unable_to_confirm", note: string | null) {
  await tx`update public.discussions set evidence_verification = ${result} where id = ${discussionId}`;
  const [c] = await tx<{ authorId: string }[]>`select author_id from public.contributions where id = ${discussionId}`;
  await logAction(tx, moderatorId, "confirm_evidence", "contribution", discussionId, c?.authorId ?? null, note, { result });
}

export async function resolveReport(tx: Tx, moderatorId: string, reportId: string, outcome: "actioned" | "dismissed", note: string | null) {
  await tx`update public.reports set status = ${outcome}, resolved_by = ${moderatorId}, resolved_at = now(), resolution_note = ${note} where id = ${reportId}`;
  await logAction(tx, moderatorId, outcome === "actioned" ? "resolve_report" : "dismiss_report", "report", reportId, null, note);
}

export async function resolveCorrection(tx: Tx, moderatorId: string, correctionId: string, outcome: "approved" | "rejected", note: string | null) {
  const [c] = await tx<{ decisionId: string; suggestedBy: string }[]>`
    update public.decision_corrections set status = ${outcome}, resolved_by = ${moderatorId}, resolved_at = now(), resolution_note = ${note}
    where id = ${correctionId} returning decision_id, suggested_by`;
  if (!c) throw new Error("Correction not found");
  await logAction(tx, moderatorId, "resolve_correction", "decision_correction", correctionId, c.suggestedBy, note, { outcome });
  await notifyModeration(tx, c.suggestedBy, `Your suggested correction was ${outcome}`, note, `/decisions/${c.decisionId}`, moderatorId);
}

export async function reviewProfessional(tx: Tx, moderatorId: string, requestId: string, outcome: "approved" | "rejected", note: string | null) {
  const [r] = await tx<{ userId: string; profession: string }[]>`
    update public.professional_verifications set status = ${outcome}, reviewed_by = ${moderatorId}, reviewed_at = now(), review_note = ${note}
    where id = ${requestId} and status = 'pending' returning user_id, profession::text as profession`;
  if (!r) throw new Error("Request not found");
  if (outcome === "approved") {
    await tx`update public.profiles set profession = ${r.profession}, profession_verified = true where id = ${r.userId}`;
  }
  await logAction(tx, moderatorId, "review_professional", "profile", r.userId, r.userId, note, { outcome, profession: r.profession });
}

// ---------------------------------------------------------------------
// User management
// ---------------------------------------------------------------------
export async function setTrust(tx: Tx, actorId: string, userId: string, level: "new" | "trusted", locked: boolean, reason: string | null) {
  await tx`update public.profiles set trust_level = ${level}, trust_locked = ${locked} where id = ${userId}`;
  await logAction(tx, actorId, "set_trust", "profile", userId, userId, reason, { level, locked });
}

export async function setAccountStatus(tx: Tx, actorId: string, userId: string, status: "active" | "suspended" | "banned", until: Date | null, reason: string | null) {
  if (userId === actorId) throw new Error("You cannot change your own account status");
  await tx`update public.profiles set account_status = ${status}, suspended_until = ${status === "suspended" ? until : null} where id = ${userId}`;
  await tx`update auth.users set banned_until = ${status === "banned" ? new Date("2999-01-01") : status === "suspended" ? until : null} where id = ${userId}`;
  const action = status === "active" ? "unsuspend_user" : status === "suspended" ? "suspend_user" : "ban_user";
  await logAction(tx, actorId, action, "profile", userId, userId, reason, { until: until?.toISOString() ?? null });
}

export async function setRole(tx: Tx, actorId: string, userId: string, role: "moderator" | "admin", grant: boolean, reason: string | null) {
  if (grant) {
    await tx`insert into public.user_roles (user_id, role, granted_by) values (${userId}, ${role}, ${actorId}) on conflict do nothing`;
  } else {
    if (userId === actorId && role === "admin") throw new Error("You cannot remove your own admin role");
    await tx`delete from public.user_roles where user_id = ${userId} and role = ${role}`;
  }
  await logAction(tx, actorId, grant ? "grant_role" : "revoke_role", "profile", userId, userId, reason, { role });
}

// ---------------------------------------------------------------------
// Queues and dashboards
// ---------------------------------------------------------------------
export async function pendingContributions(db: Queryable, limit = 50) {
  return db<{ id: string; kind: string; title: string | null; body: string; status: string; createdAt: Date; authorUsername: string; authorTrust: string; link: string | null; context: string | null; attachmentCount: number }[]>`
    select c.id, c.kind::text as kind, c.title, c.body, c.status::text as status, c.created_at, p.username::text as author_username,
           p.trust_level::text as author_trust, public.contribution_link(c.id) as link,
           coalesce(
             (select coalesce(pr.clause_number || ' ', '') || pr.title from public.discussions d join public.provisions pr on pr.id = d.provision_id where d.id = c.id),
             (select coalesce(pr.clause_number || ' ', '') || pr.title from public.questions q join public.provisions pr on pr.id = q.provision_id where q.id = c.id),
             (select 'Reply in: ' || pc.title from public.replies r join public.contributions pc on pc.id = r.discussion_id where r.id = c.id),
             (select 'Answer to: ' || pc.title from public.answers a join public.contributions pc on pc.id = a.question_id where a.id = c.id)
           ) as context,
           (select count(*)::int from public.attachments at where at.contribution_id = c.id and at.removed_at is null) as attachment_count
    from public.contributions c join public.profiles p on p.id = c.author_id
    where c.status = 'pending' and c.deleted_at is null
    order by c.created_at asc limit ${limit}`;
}

export async function pendingDecisions(db: Queryable) {
  return db<{ id: string; caseName: string; neutralCitation: string; officialSourceUrl: string | null; alternativeSourceUrl: string | null; status: string; verificationStatus: string; createdAt: Date; submittedBy: string | null; duplicates: number }[]>`
    select d.id, d.case_name, d.neutral_citation, d.official_source_url, d.alternative_source_url, d.status::text as status,
           d.verification_status::text as verification_status, d.created_at, p.username::text as submitted_by,
           (select count(*)::int from public.decisions o where o.id <> d.id and similarity(o.case_name, d.case_name) > 0.6) as duplicates
    from public.decisions d left join public.profiles p on p.id = d.submitted_by
    where d.status = 'pending' or (d.status = 'published' and d.verification_status = 'unverified')
    order by d.status desc, d.created_at asc limit 100`;
}

export async function pendingAttachments(db: Queryable) {
  return db<{ id: string; originalFilename: string; detectedMimeType: string | null; sizeBytes: number | null; scanStatus: string; createdAt: Date; uploaderUsername: string; contributionId: string | null; decisionId: string | null; redactionConfirmed: boolean }[]>`
    select a.id, a.original_filename, a.detected_mime_type, a.size_bytes, a.scan_status::text as scan_status, a.created_at,
           p.username::text as uploader_username, a.contribution_id, a.decision_id, a.redaction_confirmed
    from public.attachments a join public.profiles p on p.id = a.uploader_id
    where a.status = 'pending' and a.uploaded_at is not null and a.removed_at is null
    order by a.created_at asc limit 100`;
}

export async function openReports(db: Queryable) {
  return db<{ id: string; targetType: string; targetId: string; reason: string; details: string | null; createdAt: Date; reporterUsername: string; targetTitle: string | null; targetLink: string | null }[]>`
    select r.id, r.target_type::text as target_type, coalesce(r.contribution_id, r.decision_id, r.attachment_id, r.profile_id) as target_id,
           r.reason::text as reason, r.details, r.created_at, p.username::text as reporter_username,
           coalesce(c.title, left(c.body, 80), d.case_name, a.original_filename, tp.username::text) as target_title,
           case when r.contribution_id is not null then public.contribution_link(r.contribution_id)
                when r.decision_id is not null then '/decisions/' || r.decision_id
                when r.profile_id is not null then '/profile/' || tp.username end as target_link
    from public.reports r join public.profiles p on p.id = r.reporter_id
    left join public.contributions c on c.id = r.contribution_id
    left join public.decisions d on d.id = r.decision_id
    left join public.attachments a on a.id = r.attachment_id
    left join public.profiles tp on tp.id = r.profile_id
    where r.status = 'open' order by r.created_at asc limit 100`;
}

export async function pendingCorrections(db: Queryable) {
  return db<{ id: string; decisionId: string; caseName: string; field: string; suggestion: string; createdAt: Date; suggestedBy: string }[]>`
    select dc.id, dc.decision_id, d.case_name, dc.field, dc.suggestion, dc.created_at, p.username::text as suggested_by
    from public.decision_corrections dc join public.decisions d on d.id = dc.decision_id join public.profiles p on p.id = dc.suggested_by
    where dc.status = 'pending' order by dc.created_at asc limit 100`;
}

export async function pendingProfessionalReviews(db: Queryable) {
  return db<{ id: string; username: string; profession: string; evidenceNote: string; createdAt: Date }[]>`
    select v.id, p.username::text as username, v.profession::text as profession, v.evidence_note, v.created_at
    from public.professional_verifications v join public.profiles p on p.id = v.user_id
    where v.status = 'pending' order by v.created_at asc`;
}

export async function evidenceAwaitingReview(db: Queryable) {
  return db<{ id: string; title: string; evidenceClass: string; evidenceNote: string | null; linkCount: number; createdAt: Date }[]>`
    select c.id, c.title, d.evidence_class::text as evidence_class, d.evidence_note,
           (select count(*)::int from public.contribution_links l where l.contribution_id = c.id) as link_count, c.created_at
    from public.discussions d join public.contributions c on c.id = d.id
    where c.status = 'published' and c.deleted_at is null and d.evidence_verification = 'not_reviewed'
      and d.evidence_class in ('official_source', 'documented_experience')
    order by c.created_at asc limit 50`;
}

export async function overviewStats(db: Queryable) {
  const [s] = await db<{
    users: number; discussions: number; questions: number; decisions: number; pendingContributions: number; pendingDecisions: number;
    openReports: number; schemes: number; importedSchemes: number; importFailures: number; pendingAttachments: number;
  }[]>`
    select
      (select count(*)::int from public.profiles) as users,
      (select count(*)::int from public.contributions where kind = 'discussion' and status = 'published' and deleted_at is null) as discussions,
      (select count(*)::int from public.contributions where kind = 'question' and status = 'published' and deleted_at is null) as questions,
      (select count(*)::int from public.decisions where status = 'published') as decisions,
      (select count(*)::int from public.contributions where status = 'pending' and deleted_at is null) as pending_contributions,
      (select count(*)::int from public.decisions where status = 'pending') as pending_decisions,
      (select count(*)::int from public.reports where status = 'open') as open_reports,
      (select count(*)::int from public.planning_schemes) as schemes,
      (select count(*)::int from public.planning_schemes where content_status in ('complete', 'partial', 'synthetic_fixture')) as imported_schemes,
      (select count(*)::int from public.import_jobs where status in ('failed', 'validation_failed') and created_at > now() - interval '30 days') as import_failures,
      (select count(*)::int from public.attachments where status = 'pending' and uploaded_at is not null and removed_at is null) as pending_attachments`;
  return s!;
}

export async function recentModerationHistory(db: Queryable, limit = 100) {
  return db<{ id: string; action: string; targetType: string; targetId: string; reason: string | null; createdAt: Date; moderatorUsername: string | null; targetUsername: string | null }[]>`
    select m.id, m.action::text as action, m.target_type, m.target_id, m.reason, m.created_at,
           mp.username::text as moderator_username, tp.username::text as target_username
    from public.moderation_actions m
    left join public.profiles mp on mp.id = m.moderator_id
    left join public.profiles tp on tp.id = m.target_user_id
    order by m.created_at desc limit ${limit}`;
}

export async function auditLog(db: Queryable, limit = 200) {
  return db<{ id: number; action: string; entityType: string; entityId: string | null; details: Record<string, unknown>; createdAt: Date; actorUsername: string | null }[]>`
    select a.id, a.action, a.entity_type, a.entity_id, a.details, a.created_at, p.username::text as actor_username
    from public.audit_logs a left join public.profiles p on p.id = a.actor_id
    order by a.created_at desc limit ${limit}`;
}

export async function listUsers(db: Queryable, q: string | undefined, limit = 50) {
  const like = q ? `%${q}%` : null;
  return db<{ id: string; username: string; displayName: string; email: string | null; emailConfirmed: boolean; trustLevel: string; trustLocked: boolean; accountStatus: string; suspendedUntil: Date | null; reputation: number; createdAt: Date; roles: string[] | null; contributions: number }[]>`
    select p.id, p.username::text as username, p.display_name, u.email, u.email_confirmed_at is not null as email_confirmed,
           p.trust_level::text as trust_level, p.trust_locked, p.account_status::text as account_status, p.suspended_until,
           p.reputation, p.created_at,
           (select array_agg(r.role::text) from public.user_roles r where r.user_id = p.id) as roles,
           (select count(*)::int from public.contributions c where c.author_id = p.id) as contributions
    from public.profiles p join auth.users u on u.id = p.id
    ${like ? db`where p.username ilike ${like} or p.display_name ilike ${like} or u.email ilike ${like}` : db``}
    order by p.created_at desc limit ${limit}`;
}

export async function getTrustSettings(db: Queryable) {
  const [s] = await db<{ requireVerifiedEmail: boolean; minAccountAgeDays: number; minApprovedContributions: number; violationLookbackDays: number; reputationMinVoterAgeDays: number; reputationDailyCap: number }[]>`
    select require_verified_email, min_account_age_days, min_approved_contributions, violation_lookback_days,
           reputation_min_voter_age_days, reputation_daily_cap from public.trust_settings where id`;
  return s!;
}

export async function updateTrustSettings(tx: Tx, actorId: string, s: Awaited<ReturnType<typeof getTrustSettings>>) {
  await tx`update public.trust_settings set require_verified_email = ${s.requireVerifiedEmail}, min_account_age_days = ${s.minAccountAgeDays},
           min_approved_contributions = ${s.minApprovedContributions}, violation_lookback_days = ${s.violationLookbackDays},
           reputation_min_voter_age_days = ${s.reputationMinVoterAgeDays}, reputation_daily_cap = ${s.reputationDailyCap}, updated_at = now()
           where id`;
  await audit(tx, actorId, "settings.trust_updated", "trust_settings", "singleton", s);
}

export async function listImportSources(db: Queryable) {
  return db<{ id: string; slug: string; name: string; adapter: string; baseUrl: string | null; enabled: boolean; rightsStatus: string; rightsNote: string | null; minRequestIntervalMs: number; lastCheckedAt: Date | null; lastAvailable: boolean | null }[]>`
    select id, slug, name, adapter, base_url, enabled, rights_status::text as rights_status, rights_note, min_request_interval_ms, last_checked_at, last_available
    from public.import_sources order by name`;
}

export async function listImportJobs(db: Queryable, limit = 30) {
  return db<{ id: string; kind: string; status: string; trigger: string; sourceName: string | null; schemeName: string | null; stats: Record<string, unknown>; validationReport: Record<string, unknown>; errorMessage: string | null; createdAt: Date; finishedAt: Date | null; createdByUsername: string | null }[]>`
    select j.id, j.kind::text as kind, j.status::text as status, j.trigger::text as trigger, s.name as source_name, ps.name as scheme_name,
           j.stats, j.validation_report, j.error_message, j.created_at, j.finished_at, p.username::text as created_by_username
    from public.import_jobs j
    left join public.import_sources s on s.id = j.source_id
    left join public.planning_schemes ps on ps.id = j.scheme_id
    left join public.profiles p on p.id = j.created_by
    order by j.created_at desc limit ${limit}`;
}

export async function decisionsForSummaryWork(db: Queryable) {
  return db<{ id: string; caseName: string; neutralCitation: string; sources: number; drafts: number; approved: boolean }[]>`
    select d.id, d.case_name, d.neutral_citation,
           (select count(*)::int from public.decision_sources s where s.decision_id = d.id) as sources,
           (select count(*)::int from public.decision_summaries s where s.decision_id = d.id and s.status = 'draft') as drafts,
           exists (select 1 from public.decision_summaries s where s.decision_id = d.id and s.status = 'approved') as approved
    from public.decisions d where d.status = 'published' order by d.created_at desc limit 100`;
}
