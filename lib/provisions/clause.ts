/**
 * Clause number utilities. A clause number is display metadata, never an
 * identity: provisions are identified by UUID and (owner scheme, slug).
 */

/**
 * Matches clause numbers such as 55, 55.04, 55.04-6, 52.06-9 and the
 * planning policy framework forms 15.01-1S (state), 15.01-1R (regional)
 * and 15.01-1L (local).
 */
export const CLAUSE_NUMBER_RE = /^\d{1,2}(?:\.\d{1,2})?(?:-\d{1,3}(?:[SRL](?:[-.]\d{1,3})?|-\d{1,3}L)?)?$/i;

export function isClauseNumber(q: string): boolean {
  return CLAUSE_NUMBER_RE.test(q.trim());
}

/** Canonical display form: "15.01-1s" -> "15.01-1S". */
export function normalizeClauseNumber(q: string): string {
  return q.trim().replace(/[srl](?=[-.]\d+$|$)/, (m) => m.toUpperCase());
}

/**
 * Natural sort key so that 55.04-10 sorts after 55.04-9 and schedules sort
 * after their parent clause.
 */
export function clauseSortKey(clauseNumber: string | null | undefined, scheduleNumber?: string | null): string {
  if (!clauseNumber) return `zz~${scheduleNumber ?? ""}`;
  const parts = clauseNumber.split(/[.\-]/).map((p) => p.toLowerCase().replace(/^\d+/, (d) => d.padStart(4, "0")));
  let key = parts.join(".");
  if (scheduleNumber) key += `~s${scheduleNumber.padStart(3, "0")}`;
  return key;
}

/** URL-safe slug, e.g. "55.04-6", "32.08-schedule-1", "incorporated-document-x". */
export function provisionSlug(clauseNumber: string | null, title: string, scheduleNumber?: string | null): string {
  const base = clauseNumber
    ? clauseNumber.toLowerCase().replace(/[^a-z0-9.\-]+/g, "-")
    : title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
  const slug = scheduleNumber ? `${base}-schedule-${scheduleNumber.toLowerCase().replace(/[^a-z0-9]+/g, "-")}` : base;
  return slug.replace(/-+/g, "-").replace(/^-|-$/g, "") || "provision";
}

/** "55.04-6" -> ["55", "55.04", "55.04-6"]; "15.01-1L-02" -> ["15", "15.01", "15.01-1L", "15.01-1L-02"] */
export function clauseAncestors(clauseNumber: string): string[] {
  const out: string[] = [];
  const m = /^(\d{1,2})(?:\.(\d{1,2}))?(?:-(\d{1,3}[SRL]?)(?:([-.])(\d{1,3}L?))?)?$/i.exec(clauseNumber);
  if (!m) return [clauseNumber];
  out.push(m[1]!);
  if (m[2]) out.push(`${m[1]}.${m[2]}`);
  if (m[3]) out.push(`${m[1]}.${m[2]}-${m[3].toUpperCase()}`);
  if (m[5]) out.push(`${m[1]}.${m[2]}-${m[3]!.toUpperCase()}${m[4]}${m[5].toUpperCase()}`);
  return out;
}

export const PROVISION_TYPE_LABELS = {
  vpp: "Victoria Planning Provisions",
  statewide: "Statewide provision",
  local_policy: "Local planning policy",
  municipal_specific: "Municipal-specific provision",
  zone_schedule: "Zone schedule",
  overlay_schedule: "Overlay schedule",
  incorporated_document: "Incorporated document",
  other: "Other scheme material",
} as const;

export type ProvisionType = keyof typeof PROVISION_TYPE_LABELS;

export function isStatewideType(t: ProvisionType) {
  return t === "vpp" || t === "statewide";
}
export function isScheduleType(t: ProvisionType) {
  return t === "zone_schedule" || t === "overlay_schedule";
}
