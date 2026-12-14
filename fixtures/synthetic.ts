/**
 * SYNTHETIC DEVELOPMENT FIXTURES
 *
 * Every provision below is fictional test content. Clause numbers are used
 * only as stable test identifiers so the viewer, scheme comparison and the
 * critical cross-council tests have something to navigate. The titles and
 * text are NOT taken from, and do not describe, any Victorian planning
 * scheme. All rows created from these bundles are flagged is_synthetic /
 * verification_status = 'synthetic_fixture' and shown with a warning banner.
 *
 * Scheme and council names (Nillumbik, Banyule) are used because the brief's
 * acceptance tests name them; their metadata is marked unverified and the
 * content synthetic.
 */
import type { ImportBundle } from "@/lib/ingestion/types";

const PORTAL = "https://planning-schemes.app.planning.vic.gov.au/";
const BANNER = `<p class="note">SYNTHETIC TEST TEXT. This is fictional fixture content used to develop and test PlanThread. It is not part of any Victorian planning scheme and must not be relied on.</p>`;

const source = (name: string): ImportBundle["source"] => ({
  name,
  url: null,
  retrievedAt: "2026-01-01T00:00:00.000Z",
  rightsStatus: "full_text_permitted",
  rightsNote: "Synthetic content authored for PlanThread development. No third-party rights.",
});

const sw = (clause: string, title: string, html: string | null, extra: Partial<ImportBundle["provisions"][number]> = {}): ImportBundle["provisions"][number] => ({
  ref: `state:${clause}`,
  scope: "statewide",
  clauseNumber: clause,
  title,
  type: "statewide",
  parentRef: clause.includes("-") ? `state:${clause.replace(/-\d+$/, "")}` : clause.includes(".") ? `state:${clause.replace(/\.\d+$/, "")}` : null,
  availability: html ? "full_text" : "metadata_only",
  html: html ? BANNER + html : null,
  amendmentCode: "FX-0 (synthetic)",
  effectiveFrom: null,
  effectiveCertainty: "unknown",
  relationships: [],
  ...extra,
});

export function statewideBundle(version: 1 | 2 = 1): ImportBundle {
  const standardText = version === 1
    ? `<h3>Objective</h3><p>To test that windows facing a fixture boundary are assessed against a synthetic distance of 9 test units.</p>
       <h3>Standard FX-6</h3><p>A habitable room window in a test building should be located at least 9 test units from a fixture boundary.</p>
       <ul><li>This list item exists to test list rendering.</li><li>A second list item tests annotation across items.</li></ul>
       <h3>Decision guidelines</h3><p>Before deciding on a test application, the fixture authority must consider the synthetic design response.</p>`
    : `<h3>Objective</h3><p>To test that windows facing a fixture boundary are assessed against a synthetic distance of 9 test units.</p>
       <h3>Standard FX-6</h3><p>A habitable room window in a test building should be located at least 12 test units from a fixture boundary, unless screened.</p>
       <ul><li>This list item exists to test list rendering.</li><li>A second list item tests annotation across items.</li></ul>
       <h3>Decision guidelines</h3><p>Before deciding on a test application, the fixture authority must consider the synthetic design response.</p>`;
  const v2 = version === 2 ? { amendmentCode: "FX-1 (synthetic)", effectiveFrom: "2026-06-01", effectiveCertainty: "approximate" as const } : {};
  return {
    format: "planthread-bundle/1",
    synthetic: true,
    completeness: "partial",
    source: source("PlanThread synthetic statewide fixture"),
    scheme: null,
    amendments: [
      { code: "FX-0 (synthetic)", scope: "statewide", title: "Synthetic baseline fixture (not a real amendment)", gazettalDate: null, dateCertainty: "unknown", sourceUrl: null },
      ...(version === 2 ? [{ code: "FX-1 (synthetic)", scope: "statewide" as const, title: "Synthetic test amendment changing standard FX-6 (not a real amendment)", gazettalDate: "2026-06-01", dateCertainty: "approximate" as const, sourceUrl: null }] : []),
    ],
    provisions: [
      sw("55", "[Synthetic] Multi-dwelling development (test fixture)",
        `<h2>Purpose</h2><p>To provide a synthetic parent provision for testing statewide discussions shared across schemes.</p><p>This provision is shared by every fixture scheme that applies it.</p>`),
      sw("55.01", "[Synthetic] Application requirements (test fixture)",
        `<p>An application for a test development must be accompanied by a synthetic site analysis.</p><table><caption>Synthetic requirements table</caption><thead><tr><th>Item</th><th>Requirement</th></tr></thead><tbody><tr><td>Site plan</td><td>Required at a fixture scale of 1:100</td></tr><tr><td>Elevations</td><td>Required for each test frontage</td></tr></tbody></table>`),
      sw("55.04", "[Synthetic] Amenity impacts (test fixture)",
        `<p>This synthetic clause groups amenity standards used to test subclause navigation.</p>`),
      sw("55.04-6", "[Synthetic] Window separation standard (test fixture)", standardText, v2),
      sw("32.08", "[Synthetic] Residential zone (test fixture)",
        `<h2>Purpose</h2><p>To provide a synthetic zone so that council schedules can be tested.</p><p>A schedule to this zone may specify a synthetic minimum garden area in test units.</p>`,
        { parentRef: null }),
      sw("43.02", "[Synthetic] Design overlay (test fixture)",
        `<p>A synthetic overlay used to test overlay schedules and comparisons.</p>`, { parentRef: null }),
      sw("52.06", "[Synthetic] Parking provision (metadata-only test fixture)", null, { parentRef: null, sourceUrl: PORTAL }),
    ],
  };
}

const ref = (clause: string): ImportBundle["provisions"][number] => ({
  ref: `state:${clause}`,
  scope: "statewide",
  clauseNumber: clause,
  title: "(statewide provision applied by this scheme)",
  type: "statewide",
  availability: "metadata_only",
  html: null,
  effectiveCertainty: "unknown",
  relationships: [],
});

function schemeBundle(slug: "nillumbik" | "banyule", councilName: string, gardenArea: string, overlayHeight: string): ImportBundle {
  const name = `${slug[0]!.toUpperCase()}${slug.slice(1)} Planning Scheme`;
  return {
    format: "planthread-bundle/1",
    synthetic: true,
    completeness: "partial",
    source: source(`PlanThread synthetic fixture (${name})`),
    scheme: {
      slug,
      name,
      schemeCode: null,
      authority: { name: councilName, type: "municipal_council" },
      council: { slug, name: councilName, websiteUrl: null },
      officialSourceUrl: PORTAL,
      currentAmendmentCode: null,
      metadataVerified: false,
    },
    amendments: [],
    provisions: [
      // Statewide provisions applied by this scheme (identity only; text is shared).
      ...["55", "55.01", "55.04", "55.04-6", "32.08", "43.02", "52.06"].map((c) => ({ ...ref(c), title: titleFor(c) })),
      {
        ref: "local:32.08-schedule-1",
        scope: "local",
        clauseNumber: "32.08",
        title: `[Synthetic] Schedule 1 to the residential zone — ${name} (test fixture)`,
        type: "zone_schedule",
        appliesToRef: "state:32.08",
        scheduleNumber: "1",
        availability: "full_text",
        html: `${BANNER}<h3>Synthetic minimum garden area</h3><p>The minimum garden area for a test lot in this fixture schedule is ${gardenArea} test units.</p><p>This value differs between fixture schemes so that comparisons can be tested.</p>`,
        amendmentCode: null,
        effectiveCertainty: "unknown",
        relationships: [],
      },
      {
        ref: "local:43.02-schedule-5",
        scope: "local",
        clauseNumber: "43.02",
        title: `[Synthetic] Schedule 5 to the design overlay — ${name} (test fixture)`,
        type: "overlay_schedule",
        appliesToRef: "state:43.02",
        scheduleNumber: "5",
        availability: "full_text",
        html: `${BANNER}<p>A synthetic maximum building height of ${overlayHeight} test units applies in this fixture overlay schedule.</p>`,
        effectiveCertainty: "unknown",
        relationships: [],
      },
      {
        ref: "local:15.01-1l",
        scope: "local",
        clauseNumber: "15.01-1L",
        slug: "15.01-1l",
        title: `[Synthetic] Local design policy — ${name} (test fixture)`,
        type: "local_policy",
        availability: "full_text",
        html: `${BANNER}<h3>Strategies</h3><p>Encourage synthetic test developments to respond to a fictional local character statement.</p>`,
        effectiveCertainty: "unknown",
        relationships: [{ toRef: "state:55", type: "related" }],
      },
    ],
  };
}

function titleFor(clause: string) {
  const b = statewideBundle(1).provisions.find((p) => p.clauseNumber === clause);
  return b?.title ?? clause;
}

export const nillumbikBundle = () => schemeBundle("nillumbik", "Nillumbik Shire Council", "35", "9");
export const banyuleBundle = () => schemeBundle("banyule", "Banyule City Council", "30", "11");
