import Link from "next/link";
import { AlertTriangle, ExternalLink, FileWarning, GitCompare, History, Info, Landmark, Layers, Link2 } from "lucide-react";
import type { CurrentUser } from "@/lib/auth";
import { contributionBlocker } from "@/lib/auth";
import type { ProvisionRow, RelatedProvision, VersionListItem, VersionRow } from "@/lib/domain/provisions";
import type { AnnotationMarker } from "@/lib/domain/provisions";
import { PROVISION_TYPE_LABELS, isScheduleType, isStatewideType } from "@/lib/provisions/clause";
import { diffStats, diffText } from "@/lib/diff";
import { formatDate, formatDateTime, cn } from "@/lib/utils";
import { Alert, Badge } from "@/components/ui/misc";
import { SyntheticBadge } from "@/components/community/badges";
import { BookmarkButton, CopyLinkButton, FollowButton } from "@/components/community/toggle-buttons";
import type { DiscussionTarget } from "@/components/community/discussion-form";
import { ProvisionText } from "./provision-text";
import { DiffView } from "./diff-view";

const RELATIONSHIP_LABELS: Record<string, string> = {
  parent: "Part of",
  child: "Contains",
  schedule_to: "Schedule",
  local_variation_of: "Local variation",
  references: "References",
  related: "Related",
  supersedes: "Supersedes",
};

export interface ProvisionCenterProps {
  provision: ProvisionRow;
  version: VersionRow | null;
  versions: VersionListItem[];
  compareWith: VersionRow | null;
  markers: AnnotationMarker[];
  related: RelatedProvision[];
  schedules: { id: string; slug: string; clauseNumber: string | null; title: string; scheduleNumber: string | null }[];
  scheme: { id: string; slug: string; name: string; councilName: string | null; officialSourceUrl: string | null; isSynthetic: boolean } | null;
  hasLocalVariation: boolean;
  applyingSchemes: { schemeSlug: string; schemeName: string; slug: string }[];
  basePath: string;
  searchParams: Record<string, string | undefined>;
  viewer: CurrentUser | null;
  bookmarked: boolean;
  following: boolean;
  target: DiscussionTarget;
}

function provisionHref(scheme: ProvisionCenterProps["scheme"], r: { slug: string; schemeSlug?: string | null; ownerSchemeName?: string | null }) {
  if (scheme && r.schemeSlug) return `/schemes/${scheme.slug}/clause/${r.schemeSlug}`;
  if (!r.ownerSchemeName) return `/clauses/${r.slug}`;
  return null;
}

function withParams(basePath: string, sp: Record<string, string | undefined>, set: Record<string, string | null>) {
  const next = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) if (v) next.set(k, v);
  for (const [k, v] of Object.entries(set)) {
    if (v === null) next.delete(k);
    else next.set(k, v);
  }
  const qs = next.toString();
  return qs ? `${basePath}?${qs}` : basePath;
}

export function ProvisionCenter(p: ProvisionCenterProps) {
  const { provision, version, scheme } = p;
  const statewide = isStatewideType(provision.provisionType);
  const isHistorical = !!version && !version.isCurrent;
  const current = p.versions.find((v) => v.isCurrent) ?? null;
  const synthetic = provision.isSynthetic || version?.verificationStatus === "synthetic_fixture";
  const officialHref = version?.sourceUrl ?? scheme?.officialSourceUrl ?? null;

  const diff = p.compareWith && version?.contentText != null && p.compareWith.contentText != null
    ? (() => {
        const [older, newer] = (p.compareWith.publishedAt ?? 0) < (version.publishedAt ?? 0) ? [p.compareWith, version] : [version, p.compareWith];
        const segments = diffText(older.contentText!, newer.contentText!);
        return { older, newer, segments, stats: diffStats(segments) };
      })()
    : null;

  return (
    <article className="mx-auto max-w-3xl space-y-5 px-4 py-5 sm:px-6" aria-labelledby="provision-title">
      <header className="space-y-2">
        <nav aria-label="Breadcrumb" className="text-xs text-muted-foreground">
          <ol className="flex flex-wrap items-center gap-1">
            <li><Link href="/schemes" className="hover:underline">Schemes</Link> /</li>
            {scheme ? <li><Link href={`/schemes/${scheme.slug}`} className="hover:underline">{scheme.name}</Link> /</li> : <li>Statewide provisions /</li>}
            <li aria-current="page" className="text-foreground">{provision.clauseNumber ? `Clause ${provision.clauseNumber}` : provision.title}</li>
          </ol>
        </nav>
        <div className="flex flex-wrap items-center gap-1.5">
          {statewide ? (
            <Badge tone="primary"><Landmark className="size-3" aria-hidden /> Statewide provision</Badge>
          ) : (
            <Badge tone="warning">{PROVISION_TYPE_LABELS[provision.provisionType]}{provision.ownerSchemeName ? ` · ${provision.ownerSchemeName}` : ""}</Badge>
          )}
          {synthetic && <SyntheticBadge />}
          {version && (
            <Badge tone={version.verificationStatus === "verified" ? "success" : "neutral"} title="Whether imported text has been validated against the official source">
              {version.verificationStatus === "verified" ? "Text validated against source" : version.verificationStatus === "synthetic_fixture" ? "Synthetic test text" : "Text not yet validated"}
            </Badge>
          )}
          {isHistorical && <Badge tone="blue"><History className="size-3" aria-hidden /> Historical version</Badge>}
        </div>
        <h1 id="provision-title" className="text-2xl font-semibold leading-tight tracking-tight">
          {provision.clauseNumber && <span className="mr-2 font-mono text-xl text-muted-foreground">{provision.clauseNumber}</span>}
          {provision.title}
        </h1>
        <div className="flex flex-wrap gap-1.5">
          <BookmarkButton type="provision" id={provision.id} schemeId={scheme?.id ?? null} initial={p.bookmarked} signedIn={!!p.viewer} size="xs" />
          <FollowButton type="provision" id={provision.id} initial={p.following} signedIn={!!p.viewer} size="xs" label="Follow changes" />
          <CopyLinkButton path={p.basePath + (version && !version.isCurrent ? `?version=${version.id}` : "")} size="xs" icon="link" label="Copy link" />
          {officialHref && (
            <a href={officialHref} target="_blank" rel="noopener noreferrer" className="inline-flex h-7 items-center gap-1.5 rounded-md border border-border-strong bg-surface px-2 text-xs font-medium hover:bg-surface-muted">
              <ExternalLink className="size-3.5" /> Official source
            </a>
          )}
          {statewide && <Link href={`/compare?clause=${provision.slug}`} className="inline-flex h-7 items-center gap-1.5 rounded-md border border-border-strong bg-surface px-2 text-xs font-medium hover:bg-surface-muted"><GitCompare className="size-3.5" /> Compare councils</Link>}
        </div>
      </header>

      {statewide && scheme && (
        <p className="flex gap-2 rounded-md bg-official-soft px-3 py-2 text-[0.8125rem] text-official">
          <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
          This statewide provision applies in {scheme.name} and in every other scheme that includes it. Local schedules and council experience for {scheme.councilName ?? "this council"} are shown separately.
        </p>
      )}
      {p.hasLocalVariation && (
        <Alert tone="warning" title="Local variation">
          The text published for {scheme?.name} differs from the statewide text. Check the local variation listed under related provisions and the official source.
        </Alert>
      )}
      {isHistorical && (
        <Alert tone="info" title={`You are viewing version ${version!.versionLabel}`}>
          This is not the current text. {current && <Link className="underline" href={withParams(p.basePath, p.searchParams, { version: null, compare: null })}>View current version</Link>}
        </Alert>
      )}

      {!version ? (
        <Alert tone="warning" title="No text available">No version of this provision has been published in PlanThread. Use the official source.</Alert>
      ) : version.availability === "metadata_only" || !version.contentHtml ? (
        <div className="space-y-2 rounded-md border border-dashed p-4 text-sm">
          <p className="flex items-center gap-2 font-medium"><FileWarning className="size-4 text-warning" aria-hidden /> Text not reproduced</p>
          <p className="text-muted-foreground">
            PlanThread holds only metadata for this provision because reproduction of the full text has not been confirmed as permitted. Read it at the official source.
          </p>
          {officialHref && <a className="inline-flex items-center gap-1 text-accent-foreground underline" href={officialHref} target="_blank" rel="noopener noreferrer">Open the official text <ExternalLink className="size-3.5" /></a>}
        </div>
      ) : (
        <section aria-label="Provision text" className="rounded-md border bg-surface px-4 py-4 sm:px-6">
          {version.availability === "excerpt" && <p className="mb-3 text-xs text-warning">Excerpt only. The full provision is available at the official source.</p>}
          <ProvisionText
            html={version.contentHtml}
            markers={p.markers.map((m) => ({ id: m.id, start: m.startOffset, end: m.endOffset, status: m.status, discussionId: m.discussionId, discussionTitle: m.discussionTitle }))}
            target={p.target}
            signedIn={!!p.viewer}
            blocker={contributionBlocker(p.viewer)}
            allowAnnotate={!isHistorical}
          />
        </section>
      )}

      <section aria-labelledby="source-h" className="rounded-md border bg-surface-muted/40 px-4 py-3 text-[0.8125rem]">
        <h2 id="source-h" className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Source and version</h2>
        <dl className="grid gap-x-4 gap-y-1.5 sm:grid-cols-2">
          <div><dt className="text-xs text-muted-foreground">Version</dt><dd>{version?.versionLabel ?? "—"}{version?.isCurrent ? " (current)" : ""}</dd></div>
          <div>
            <dt className="text-xs text-muted-foreground">Amendment</dt>
            <dd>{version?.amendmentCode ?? "Not recorded"}{version?.amendmentTitle ? ` — ${version.amendmentTitle}` : ""}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Effective date</dt>
            <dd>
              {version?.effectiveFrom ? formatDate(version.effectiveFrom) : "Unknown"}
              {version?.effectiveFrom && version.effectiveCertainty !== "known" && <span className="text-muted-foreground"> ({version.effectiveCertainty})</span>}
            </dd>
          </div>
          <div><dt className="text-xs text-muted-foreground">Imported</dt><dd>{version ? formatDateTime(version.importedAt) : "—"}</dd></div>
          <div className="sm:col-span-2">
            <dt className="text-xs text-muted-foreground">Source</dt>
            <dd className="break-all">
              {version?.sourceUrl ? <a className="text-accent-foreground underline" href={version.sourceUrl} target="_blank" rel="noopener noreferrer">{version.sourceUrl}</a> : "Not recorded"}
              {version?.sourceRetrievedAt && <span className="text-muted-foreground"> · retrieved {formatDate(version.sourceRetrievedAt)}</span>}
            </dd>
          </div>
          {version?.rightsNote && <div className="sm:col-span-2"><dt className="text-xs text-muted-foreground">Rights</dt><dd className="break-words"><LinkedText text={version.rightsNote} /></dd></div>}
        </dl>
        <p className="mt-2 flex gap-1.5 text-xs text-muted-foreground">
          <AlertTriangle className="mt-0.5 size-3 shrink-0" aria-hidden />
          Always confirm against the official planning scheme before relying on this text. PlanThread is not an official source.
        </p>
      </section>

      {p.schedules.length > 0 && (
        <section aria-labelledby="sch-h" className="space-y-2">
          <h2 id="sch-h" className="flex items-center gap-1.5 text-sm font-semibold"><Layers className="size-4 text-secondary" aria-hidden /> Schedules in {scheme?.name}</h2>
          <ul className="space-y-1">
            {p.schedules.map((s) => (
              <li key={s.id}>
                <Link href={`/schemes/${scheme!.slug}/clause/${s.slug}`} className="text-sm text-accent-foreground hover:underline">{s.clauseNumber ? `${s.clauseNumber} ` : ""}{s.title}</Link>
                <span className="ml-1 text-xs text-muted-foreground">(local to {scheme!.councilName ?? scheme!.name})</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {p.related.length > 0 && (
        <section aria-labelledby="rel-h" className="space-y-2">
          <h2 id="rel-h" className="flex items-center gap-1.5 text-sm font-semibold"><Link2 className="size-4 text-secondary" aria-hidden /> Related provisions</h2>
          <ul className="grid gap-1 sm:grid-cols-2">
            {p.related.map((r) => {
              const href = provisionHref(scheme, r);
              const label = `${r.clauseNumber ? `${r.clauseNumber} ` : ""}${r.title}`;
              return (
                <li key={`${r.id}-${r.relationship}`} className="text-[0.8125rem]">
                  <span className="mr-1 text-xs text-muted-foreground">{RELATIONSHIP_LABELS[r.direction === "child" ? "child" : r.relationship] ?? r.relationship}:</span>
                  {href ? <Link className="text-accent-foreground hover:underline" href={href}>{label}</Link> : label}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {statewide && p.applyingSchemes.length > 0 && (
        <section aria-labelledby="app-h" className="space-y-1">
          <h2 id="app-h" className="text-sm font-semibold">Applies in {p.applyingSchemes.length} scheme{p.applyingSchemes.length === 1 ? "" : "s"} in PlanThread</h2>
          <p className="text-[0.8125rem] text-muted-foreground">
            {p.applyingSchemes.map((s, i) => (
              <span key={s.schemeSlug}>{i > 0 && ", "}<Link className="hover:underline" href={`/schemes/${s.schemeSlug}/clause/${s.slug}`}>{s.schemeName.replace(/ Planning Scheme$/, "")}</Link></span>
            ))}
          </p>
        </section>
      )}

      <section aria-labelledby="ver-h" className="space-y-2">
        <h2 id="ver-h" className="flex items-center gap-1.5 text-sm font-semibold"><History className="size-4 text-secondary" aria-hidden /> Version history</h2>
        {p.versions.length === 0 ? (
          <p className="text-[0.8125rem] text-muted-foreground">No versions recorded.</p>
        ) : (
          <div className="relative overflow-x-auto rounded-md border">
            <table className="w-full text-[0.8125rem]">
              <caption className="sr-only">Published versions of this provision</caption>
              <thead className="bg-surface-muted text-left text-xs text-muted-foreground">
                <tr><th scope="col" className="px-3 py-1.5 font-medium">Version</th><th scope="col" className="px-3 py-1.5 font-medium">Amendment</th><th scope="col" className="px-3 py-1.5 font-medium">Effective</th><th scope="col" className="px-3 py-1.5 font-medium"><span className="sr-only">Actions</span></th></tr>
              </thead>
              <tbody className="divide-y">
                {p.versions.map((v) => {
                  const viewing = v.id === version?.id;
                  return (
                    <tr key={v.id} className={cn(viewing && "bg-secondary-soft/60")}>
                      <td className="px-3 py-1.5">{v.versionLabel}{v.isCurrent && <Badge tone="success" className="ml-1.5">Current</Badge>}</td>
                      <td className="px-3 py-1.5">{v.amendmentCode ?? "—"}</td>
                      <td className="px-3 py-1.5">{v.effectiveFrom ? formatDate(v.effectiveFrom) : "Unknown"}</td>
                      <td className="space-x-2 whitespace-nowrap px-3 py-1.5 text-right">
                        {!viewing && <Link scroll={false} className="text-accent-foreground hover:underline" href={withParams(p.basePath, p.searchParams, { version: v.isCurrent ? null : v.id, compare: null })}>View</Link>}
                        {!viewing && version && <Link scroll={false} className="text-accent-foreground hover:underline" href={withParams(p.basePath, p.searchParams, { compare: v.id })}>Compare</Link>}
                        {viewing && <span className="text-xs text-muted-foreground">Viewing</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {diff && (
          <div className="space-y-2" id="version-diff">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-medium">Changes from {diff.older.versionLabel} to {diff.newer.versionLabel}</h3>
              <Link scroll={false} className="text-xs text-accent-foreground hover:underline" href={withParams(p.basePath, p.searchParams, { compare: null })}>Close comparison</Link>
            </div>
            <p className="text-xs text-muted-foreground">
              {diff.stats.identical ? "The text is identical." : `${diff.stats.added} words added, ${diff.stats.removed} words removed.`} Additions are underlined in green; removals are struck through in red.
            </p>
            <DiffView segments={diff.segments} />
          </div>
        )}
        {p.compareWith && !diff && <p className="text-xs text-muted-foreground">One of these versions has no stored text, so it cannot be compared.</p>}
        {isScheduleType(provision.provisionType) && (
          <p className="text-xs text-muted-foreground">Schedules are local to one planning scheme and are versioned separately from the provision they apply to.</p>
        )}
      </section>
    </article>
  );
}

/** Plain text with any http(s) links (such as a licence URL in a rights note) made clickable. */
function LinkedText({ text }: { text: string }) {
  return (
    <>
      {text.split(/(https?:\/\/[^\s<>"]+[^\s<>".,;:)])/g).map((part, i) =>
        i % 2 === 1
          ? <a key={i} className="text-accent-foreground underline" href={part} target="_blank" rel="noopener noreferrer">{part}</a>
          : part,
      )}
    </>
  );
}
