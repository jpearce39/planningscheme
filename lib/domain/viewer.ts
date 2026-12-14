import "server-only";
import type { Queryable } from "@/lib/db";
import {
  annotationsForVersion, getCurrentVersion, getVersion, listVersions, relatedProvisions, schedulesFor, schemesApplying,
  type ProvisionRow,
} from "./provisions";
import { isBookmarked, isFollowing } from "./engagement";
import { listCouncils } from "./schemes";
import { isScheduleType, isStatewideType } from "@/lib/provisions/clause";
import { isUuid } from "@/lib/utils";
import type { DiscussionTarget } from "@/components/community/discussion-form";

/** Everything the provision viewer needs, loaded in one RLS-scoped transaction. */
export async function loadProvisionView(db: Queryable, opts: {
  provision: ProvisionRow;
  scheme: { id: string; councilId: string | null } | null;
  versionId?: string;
  compareId?: string;
  userId: string | null;
}) {
  const { provision, scheme, userId } = opts;
  let version = opts.versionId && isUuid(opts.versionId) ? await getVersion(db, opts.versionId) : null;
  if (version && (version.provisionId !== provision.id || !version.publishedAt)) version = null;
  if (!version) version = await getCurrentVersion(db, provision.id);
  let compareWith = opts.compareId && isUuid(opts.compareId) ? await getVersion(db, opts.compareId) : null;
  if (compareWith && (compareWith.provisionId !== provision.id || !compareWith.publishedAt || compareWith.id === version?.id)) compareWith = null;

  const [versions, markers, related, schedules, applying, councils] = await Promise.all([
    listVersions(db, provision.id),
    version ? annotationsForVersion(db, version.id) : Promise.resolve([]),
    relatedProvisions(db, provision.id, scheme?.id ?? null),
    scheme ? schedulesFor(db, provision.id, scheme.id) : Promise.resolve([]),
    isStatewideType(provision.provisionType) ? schemesApplying(db, provision.id) : Promise.resolve([]),
    listCouncils(db),
  ]);
  const bookmarked = userId ? await isBookmarked(db, userId, { type: "provision", provisionId: provision.id, schemeId: scheme?.id ?? null }) : false;
  const following = userId ? await isFollowing(db, userId, { type: "provision", provisionId: provision.id }) : false;

  const target: DiscussionTarget = {
    provisionId: provision.id,
    provisionVersionId: version?.isCurrent ? version.id : null,
    provisionLabel: `${provision.clauseNumber ? `Clause ${provision.clauseNumber} ` : ""}${provision.title}`,
    schemeId: scheme?.id ?? null,
    provisionKind: isStatewideType(provision.provisionType) ? "statewide" : isScheduleType(provision.provisionType) ? "schedule" : "local",
    councils: councils.map((c) => ({ id: c.id, name: c.name })),
    currentCouncilId: scheme?.councilId ?? null,
  };

  return { version, compareWith, versions, markers, related, schedules, applying, councils, bookmarked, following, target };
}

export function flatParams(sp: Record<string, string | string[] | undefined>): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(sp)) out[k] = Array.isArray(v) ? v[0] : v;
  return out;
}
