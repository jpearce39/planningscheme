import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { withUserDb } from "@/lib/db";
import { getSchemeBySlug, listSchemes } from "@/lib/domain/schemes";
import { getSchemeProvision } from "@/lib/domain/provisions";
import { flatParams, loadProvisionView } from "@/lib/domain/viewer";
import { ViewerShell } from "@/components/viewer/viewer-shell";
import { LeftPanel } from "@/components/viewer/left-panel";
import { ProvisionCenter } from "@/components/viewer/provision-center";
import { RightPanel } from "@/components/viewer/right-panel";

type Props = {
  params: Promise<{ scheme: string; clause: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { scheme: schemeSlug, clause } = await params;
  const data = await withUserDb(null, async (tx) => {
    const scheme = await getSchemeBySlug(tx, schemeSlug);
    if (!scheme) return null;
    const ctx = await getSchemeProvision(tx, scheme.id, clause);
    return ctx ? { scheme, p: ctx.provision } : null;
  });
  if (!data) return { title: "Provision not found" };
  const label = `${data.p.clauseNumber ? `Clause ${data.p.clauseNumber} ` : ""}${data.p.title}`;
  return { title: `${label} · ${data.scheme.name}`, description: `${label} in the ${data.scheme.name}, with community discussion and linked case law.` };
}

export default async function SchemeClausePage({ params, searchParams }: Props) {
  const { scheme: schemeSlug, clause } = await params;
  const sp = flatParams(await searchParams);
  const viewer = await getCurrentUser();
  const userId = viewer?.id ?? null;

  const data = await withUserDb(userId, async (tx) => {
    const scheme = await getSchemeBySlug(tx, schemeSlug);
    if (!scheme) return null;
    const ctx = await getSchemeProvision(tx, scheme.id, clause);
    if (!ctx) return null;
    const view = await loadProvisionView(tx, {
      provision: ctx.provision, scheme: { id: scheme.id, councilId: scheme.councilId }, versionId: sp.version, compareId: sp.compare, userId,
    });
    const allSchemes = await listSchemes(tx);
    return { scheme, ctx, view, allSchemes };
  });
  if (!data) notFound();
  const { scheme, ctx, view, allSchemes } = data;
  const provision = ctx.provision;
  const basePath = `/schemes/${scheme.slug}/clause/${clause}`;
  const switchHrefs: Record<string, string> = Object.fromEntries(view.applying.map((a) => [a.schemeSlug, `/schemes/${a.schemeSlug}/clause/${a.slug}`]));
  switchHrefs[scheme.slug] = basePath;
  const councilsForFilter = view.councils.map((c) => ({ id: c.id, slug: c.slug, name: c.name }));

  return (
    <ViewerShell
      openRightInitially={!!sp.thread}
      left={
        <LeftPanel
          scheme={scheme}
          allSchemes={allSchemes}
          currentProvisionId={provision.id}
          currentLabel={`${provision.clauseNumber ?? ""} ${provision.title}`.trim()}
          viewer={viewer}
          switchHrefs={switchHrefs}
        />
      }
      center={
        <ProvisionCenter
          provision={provision}
          version={view.version}
          versions={view.versions}
          compareWith={view.compareWith}
          markers={view.markers}
          related={view.related}
          schedules={view.schedules}
          scheme={{ id: scheme.id, slug: scheme.slug, name: scheme.name, councilName: scheme.councilName, officialSourceUrl: scheme.officialSourceUrl, isSynthetic: scheme.isSynthetic }}
          hasLocalVariation={ctx.hasLocalVariation}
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
          scheme={{ id: scheme.id, slug: scheme.slug, councilId: scheme.councilId, councilName: scheme.councilName }}
          councils={councilsForFilter}
          target={view.target}
          versions={view.versions}
        />
      }
    />
  );
}
