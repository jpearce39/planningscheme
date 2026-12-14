import "server-only";
import { cache } from "react";
import { withUserDb } from "@/lib/db";

export interface SiteStatus {
  schemeCount: number;
  syntheticSchemeCount: number;
  importedSchemeCount: number;
  databaseReachable: boolean;
}

/** Facts the global chrome needs to describe the data honestly. */
export const getSiteStatus = cache(async (): Promise<SiteStatus> => {
  try {
    const [row] = await withUserDb(null, (tx) => tx<{ schemeCount: number; syntheticSchemeCount: number; importedSchemeCount: number }[]>`
      select count(*)::int as scheme_count,
             count(*) filter (where is_synthetic)::int as synthetic_scheme_count,
             count(*) filter (where not is_synthetic and content_status in ('partial', 'complete'))::int as imported_scheme_count
      from public.planning_schemes`);
    return { ...row!, databaseReachable: true };
  } catch (err) {
    console.error("[planthread] site status unavailable:", err instanceof Error ? err.message : err);
    return { schemeCount: 0, syntheticSchemeCount: 0, importedSchemeCount: 0, databaseReachable: false };
  }
});
