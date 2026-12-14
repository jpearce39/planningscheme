import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { withUserDb } from "@/lib/db";
import { getStatewideProvisionBySlug } from "@/lib/domain/provisions";
import { flatParams, loadProvisionView } from "@/lib/domain/viewer";
import { ViewerShell } from "@/components/viewer/viewer-shell";
import { ProvisionCenter } from "@/components/viewer/provision-center";
import { RightPanel } from "@/components/viewer/right-panel";
import { SyntheticBadge } from "@/components/community/badges";

type Props = { params: Promise<{ clause: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { clause } = await params;
  const p = await withUserDb(null, (tx) => getStatewideProvisionBySlug(tx, clause));
  return { title: p ? `${p.clauseNumber ? `Clause ${p.clauseNumber} ` : ""}${p.title}` : "Provision not found" };
}

/**
 * Scheme-independent view of a statewide provision. Shows statewide
 * discussion; council-specific discussion is shown for all councils and
 * labelled with the council it relates to.
 */
export default async function StatewideClausePage({ params, searchParams }: Props) {
  const { clause } = await params;
  const sp = flatParams(await searchParams);
  const viewer = await getCurrentUser();
  const userId = viewer?.id ?? null;
  const data = await withUserDb(userId, async (tx) => {
    const provision = await getStatewideProvisionBySlug(tx, clause);
    if (!provision) return null;
    const view = await loadProvisionView(tx, { provision, scheme: null, versionId: sp.version, compareId: sp.compare, userId });
    return { provision, view };
  });
  if (!data) notFound();
  const { provision, view } = data;
  const basePath = `/clauses/${provision.slug}`;

  return (
    <ViewerShell
      rightLabel="Discussion"
      openRightInitially={!!sp.thread}
      left={
        <div className="space-y-3 p-3">
          <h2 className="text-[0.7rem] font-semibold uppercase tracking-wide text-muted-foreground">Read in a planning scheme</h2>
          <p className="text-xs text-muted-foreground">Choose a scheme to see its schedules and council-specific discussion alongside this provision.</p>
          {view.applying.length ? (
            <ul className="space-y-0.5">
              {view.applying.map((s) => (
                <li key={s.schemeSlug}>
                  <Link className="flex items-center justify-between gap-1 rounded px-1.5 py-1 text-[0.8125rem] hover:bg-surface-muted" href={`/schemes/${s.schemeSlug}/clause/${s.slug}`}>
                    {s.schemeName} {s.isSynthetic && <SyntheticBadge />}
                  </Link>
                </li>
              ))}
            </ul>
          ) : <p className="text-xs text-muted-foreground">No imported scheme applies this provision yet.</p>}
        </div>
      }
      center={
        <ProvisionCenter
          provision={provision}
          version={view.version}
          versions={view.versions}
          compareWith={view.compareWith}
          markers={view.markers}
          related={view.related}
          schedules={[]}
          scheme={null}
          hasLocalVariation={false}
          applyingSchemes={view.applying}
          basePath={basePath}
          searchParams={sp}
          viewer={viewer}
          bookmarked={view.bookmarked}
          following={view.following}
          target={view.target}
        />
      }
      right={
        <RightPanel
          basePath={basePath}
          searchParams={sp}
          viewer={viewer}
          provisionId={provision.id}
          scheme={null}
          councils={view.councils.map((c) => ({ id: c.id, slug: c.slug, name: c.name }))}
          target={view.target}
          versions={view.versions}
        />
      }
    />
  );
}
