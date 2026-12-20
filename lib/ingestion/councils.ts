import type postgres from "postgres";
import type { CouncilRow } from "./councils-csv";

export interface LinkCouncilsResult {
  linked: { scheme: string; council: string; change: "new" | "changed" | "unchanged" }[];
  unknownSchemes: string[];
  schemesWithoutCouncil: string[];
  applied: boolean;
}

/**
 * Links existing planning schemes to councils (and a municipal-council planning
 * authority of the same name), as the bundle importer does for a bundle with a
 * council. Runs in one transaction: if any scheme slug is unknown, or on a dry
 * run, nothing is changed. Clause text is not touched.
 */
export async function linkCouncils(
  sql: postgres.Sql,
  rows: CouncilRow[],
  opts: { dryRun?: boolean } = {},
): Promise<LinkCouncilsResult> {
  const result: LinkCouncilsResult = { linked: [], unknownSchemes: [], schemesWithoutCouncil: [], applied: false };
  const rollback = new Error("rollback");
  try {
    await sql.begin(async (tx) => {
      for (const r of rows) {
        const [scheme] = await tx<{ id: string; councilId: string | null }[]>`
          select id, council_id from public.planning_schemes where slug = ${r.schemeSlug} for update`;
        if (!scheme) { result.unknownSchemes.push(r.schemeSlug); continue; }
        const [authority] = await tx<{ id: string }[]>`
          insert into public.planning_authorities (name, authority_type)
          values (${r.name}, 'municipal_council')
          on conflict (name) do update set authority_type = excluded.authority_type returning id`;
        const [council] = await tx<{ id: string }[]>`
          insert into public.councils (slug, name, planning_authority_id, website_url)
          values (${r.councilSlug}, ${r.name}, ${authority!.id}, ${r.websiteUrl})
          on conflict (slug) do update set name = excluded.name,
            planning_authority_id = excluded.planning_authority_id,
            website_url = coalesce(excluded.website_url, public.councils.website_url)
          returning id`;
        const change = scheme.councilId === null ? "new" : scheme.councilId === council!.id ? "unchanged" : "changed";
        await tx`
          update public.planning_schemes
          set council_id = ${council!.id}, planning_authority_id = ${authority!.id}
          where id = ${scheme.id}`;
        result.linked.push({ scheme: r.schemeSlug, council: r.name, change });
      }
      if (result.unknownSchemes.length) throw rollback;
      const without = await tx<{ slug: string }[]>`
        select slug from public.planning_schemes where council_id is null and not is_synthetic order by slug`;
      result.schemesWithoutCouncil = without.map((w) => w.slug);
      if (opts.dryRun) throw rollback;
      await tx`
        insert into public.audit_logs (action, entity_type, details)
        values ('councils.linked', 'planning_scheme',
                ${tx.json({ source: "cli", schemes: result.linked.length, new: result.linked.filter((l) => l.change === "new").length })})`;
    });
    result.applied = true;
  } catch (e) {
    if (e !== rollback) throw e;
  }
  return result;
}
