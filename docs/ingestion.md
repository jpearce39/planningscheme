# Ingestion

PlanThread never invents planning content. Every provision, version and scheme record comes from an import job. Each job is logged, validated and published in a single transaction, or not published at all.

## Current status

No official planning scheme content has been imported in this repository.

- The development environment could not reach official Victorian government hosts, so no official source adapter has been run against real pages.
- The only content in the database comes from `fixtures/synthetic.ts`. It is invented test material, marked `is_synthetic`, and shown with a "Synthetic test data" badge on every page that displays it.
- The `html-document` and `ckan-registry` adapters are written and unit-tested against parsing rules only. The structure of the official pages and datasets has **not** been confirmed. Treat both adapters as untested against real sources until an administrator has run them in dry-run mode and reviewed the report.

## Pipeline

```
source adapter / uploaded bundle
        │  (parse as JSON data only — nothing in it is executed)
        ▼
  bundle schema validation (zod)      ── invalid → job "validation_failed", nothing written
        ▼
  stage + validate in one transaction
   • sanitise HTML (allow-list; scripts, event handlers, javascript: URLs removed)
   • resolve provision identities (statewide provisions are shared by every scheme)
   • diff against current versions → added / changed / unchanged / missing
   • new version rows for changed text; old version kept, is_current=false
   • annotation migration: anchors move only when the quoted text is found
     unambiguously in the new text; otherwise they stay on the old version (historical)
        ▼
  errors? → rollback, job "validation_failed" with an issue list
  dry run? → rollback, job "dry_run" with the full report
  otherwise → commit, job "published"
```

Jobs, issues and reports are listed at `/admin/imports`.

## Bundle format (`planthread-bundle/1`)

Bundles come from source adapters, from the admin upload (`/admin/imports`, up to about 4 MB), or from the CLI (`npm run ingest -- --file bundle.json`, up to 200 MB). The CLI uses the file's SHA-256 as an idempotency key, so importing the same file twice does nothing the second time.

```jsonc
{
  "format": "planthread-bundle/1",
  "synthetic": false,                     // true only for test fixtures
  "completeness": "partial",              // "complete" only if every provision of the scheme is included
  "source": {
    "name": "Name of the source",
    "url": "https://…",
    "retrievedAt": "2026-12-01T00:00:00Z",
    "rightsStatus": "full_text_permitted", // unknown | metadata_only | excerpts_only | full_text_permitted
    "rightsNote": "Licence or permission relied on"
  },
  "scheme": {                             // null for statewide (VPP) content
    "slug": "nillumbik",
    "name": "Nillumbik Planning Scheme",
    "schemeCode": null,
    "authority": { "name": "…", "type": "municipal_council" },
    "council": { "slug": "nillumbik", "name": "…", "websiteUrl": "https://…" },
    "officialSourceUrl": "https://…",
    "currentAmendmentCode": "C123",
    "metadataVerified": false
  },
  "amendments": [
    { "code": "C123", "scope": "scheme", "title": "…", "gazettalDate": "2026-01-01", "dateCertainty": "known", "sourceUrl": "https://…" }
  ],
  "provisions": [
    {
      "ref": "state:55",                  // stable within the bundle
      "scope": "statewide",               // statewide | local
      "clauseNumber": "55",
      "title": "…",
      "type": "statewide",                // vpp | statewide | local_policy | municipal_specific | zone_schedule | overlay_schedule | incorporated_document | other
      "parentRef": null,
      "appliesToRef": null,               // schedules: the zone/overlay they modify
      "scheduleNumber": null,
      "sourceUrl": "https://…",
      "availability": "full_text",        // full_text | excerpt | metadata_only
      "html": "<p>…</p>",                 // sanitised on import
      "amendmentCode": "VC250",
      "effectiveFrom": "2026-01-01",
      "effectiveCertainty": "known",
      "relationships": [{ "toRef": "state:55.04", "type": "references" }]
    }
  ]
}
```

Rules enforced on import:

- If `rightsStatus` is `metadata_only` or `unknown`, provision text is not stored. Only titles and links are kept, shown as "metadata only".
- If it is `excerpts_only`, text is stored but always labelled as an excerpt (an import warning is recorded). The administrator is responsible for making sure the bundle contains excerpts only.
- A local provision cannot share an identity with a statewide one. A statewide provision is the same record in every scheme, which keeps statewide discussions shared and council discussions separate.
- Provisions that were in the scheme before but are absent from the bundle are reported as missing. Nothing is ever deleted by an import. `completeness` is recorded on the job and shown to administrators.

## Configured sources

Sources are rows in `import_sources`. They are created from `/admin/imports` and always start **disabled**.

An administrator must do three things before a source can run:

1. Record the rights basis (`rights_status` and a note). A source whose rights are `unknown` never runs on schedule.
2. Confirm the source's terms of use allow automated access.
3. Enable the source. Optionally, do a dry run first and review the report.

| Adapter | Purpose | Config |
|---|---|---|
| `html-document` | Splits configured official HTML documents into clauses by numbered headings | `schemeSlug`, `documents[]`, `allowedHosts[]`, `rightsStatus`, `rightsNote`, `localClausePattern` |
| `ckan-registry` | Reads a CSV resource from a CKAN portal as the scheme register | `resourceUrl`, `columns{name,code,authority,sourceUrl,amendment}`, `nameSuffixToStrip`, `councilNameTemplate` |

How adapters fetch (`lib/ingestion/http.ts`):

- They identify themselves with `INGEST_USER_AGENT` and honour `robots.txt`.
- They wait at least `min_request_interval_ms` between requests to a host.
- They follow only https links to hosts in the allow-list.
- They stop on 401, 403 and 429 responses. They never try to get around access controls or anti-bot measures.

The scheduled job (`/api/cron/ingest`, daily in `vercel.json`) runs at most five enabled sources per run.

## Commands

```bash
npm run ingest -- --list
npm run ingest -- --file ./bundle.json --dry-run
npm run ingest -- --file ./bundle.json
npm run ingest -- --source <slug> --dry-run
npm run db:seed:fixtures                     # synthetic fixtures (development and tests only)
npm run db:seed:fixtures -- --amend --with-community
```

`db:seed:fixtures` refuses to run when `NODE_ENV=production`.
