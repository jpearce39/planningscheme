# Ingestion

PlanThread never invents planning content. Every provision, version and scheme record comes from an import job. Each job is logged, validated and published in a single transaction, or not published at all.

## Current status

No official planning scheme content has been imported in this repository.

- The development environment could not reach official Victorian government hosts, so no official source adapter has been run against real pages.
- The only content in the database comes from `fixtures/synthetic.ts`. It is invented test material, marked `is_synthetic`, and shown with a "Synthetic test data" badge on every page that displays it.
- The Word document converter (`npm run convert-schemes`, below) has been run on a set of 83 Word documents downloaded from the planning schemes site (82 schemes plus the Victoria Planning Provisions, December 2026). The material is published under CC BY 4.0 (attribution "© State of Victoria"); the converter records that licence, the changes made, and each document's download URL (`--rights full_text_permitted --rights-note … --source-list download-log.csv`), and clause pages show them. On 20 December 2026 the output was imported into the project's hosted Supabase database with `npm run ingest -- --dir` (83 published jobs). Checked counts afterwards: 1,562 statewide provisions, 11,304 council provisions, 105,714 scheme-to-provision links across 82 schemes, and every stored version carries the "© State of Victoria" rights note. The repository itself still contains no official text. The 79 council schemes were then linked to councils from `data/councils.csv` (`npm run ingest -- --councils data/councils.csv`). Alpine Resorts, French Island and Sandstone Island, and Port of Melbourne have no council and are left unlinked.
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

## Converting Word documents

`npm run convert-schemes` turns a folder of planning scheme Word documents (`.docx`) into one statewide bundle and one bundle per scheme. Each clause is stored once.

```bash
# 1. Calibrate on one document first: shows the styles, detected scheme name and clauses
npm run convert-schemes -- --inspect "/path/to/Nillumbik.docx"

# 2. Convert the whole folder
npm run convert-schemes -- --input /path/to/word-docs --out converted \
  --rights full_text_permitted --rights-note "<licence or permission relied on>" \
  --source-url "https://…" --retrieved 2026-12-20 --councils councils.csv
```

### How duplicates are removed

1. **Word → HTML** (`lib/ingestion/word/convert.ts`, using mammoth).
   - Headings and tables are kept. Images and running headers/footers are dropped.
   - Paragraph styles with heading-like names, and short all-bold paragraphs, count as heading candidates.
   - Documents convert in parallel child processes (`--concurrency`, default 4). Results are cached in `converted/extracted/`, so later runs only re-classify. Use `--refresh` to re-convert.
2. **Split into clauses** (`split.ts`).
   - New clauses start at headings like `55.04-6 Overlooking objective`, `15.01-1S Urban design`, `SCHEDULE 1 TO CLAUSE 32.08 …` and `SCHEDULE 1 TO THE GENERAL RESIDENTIAL ZONE`.
   - Headings inside tables are found, as are a clause number and its title in separate paragraphs.
   - Contents-page entries (dot leaders) are ignored. A repeated heading keeps the copy with the most text.
   - Amendment stamps next to headings (`21/11/2025 VC250`) become each clause's amendment code and date.
   - The scheme exports keep each clause number and stamp in a floating text box beside the heading. Text boxes are inlined into their paragraph before conversion (`textboxes.ts`), otherwise the numbers would be lost.
   - Local policies numbered `15.01-1L-02` are recognised. Numbers with a dash but no dot (`10-12 Golf Road`) are addresses, not clauses, and a top-level number (`24 …`) is only a heading when it carries an amendment stamp.
3. **Fingerprint** (`normalize.ts`).
   - Curly/straight quotes, dash types, non-breaking spaces, paragraph breaks and the stamps themselves are removed.
   - The rest is hashed, so two copies get the same fingerprint exactly when their wording is the same.
4. **Classify** (`classify.ts`).
   - **Scope comes from the scheme structure.** Schedules, `L` clauses (e.g. `15.01-1L`) and the municipal strategy (`02.xx`, or `21.xx`/`22.xx` in older schemes) are council content.
   - **Every other numbered clause is statewide** (Victoria Planning Provisions), even if only some schemes include it, such as the Capital City Zone.
   - Use `--overrides overrides.json` (`{"c:37.04": "local"}`) to force a clause either way.
   - **Shared text.** If the input folder has the Victoria Planning Provisions document (a file named `Victoria Planning Provisions…`, or `--vpp <file>`), its copy of each clause is the shared statewide text and it is not imported as a scheme. Clauses it lacks, and every clause when there is no such document, use the version most schemes share; ties go to the newest stamp date.
   - **Differing copies.** A scheme whose copy differs is listed in `report.md` and `variations.csv` with a word diff and a hint:
     - `older`: its stamp date is earlier than the common version's, so it is probably an out-of-date copy, not a local rule.
     - `newer`: the common version may itself be out of date.
     - `same-or-unknown`: check the diff.
   - With `--variations include` (the default), a differing copy is imported as that council's local variation, and the shared statewide text is left unchanged. With `--variations review`, differences are only reported.
   - Council clauses with identical text in several schemes stay separate records, because each belongs to its council.

### Councils

The documents name schemes, not councils. To link each scheme to its council (needed for council-specific discussion), pass a CSV:

```csv
scheme_slug,council_name,council_slug,website_url
nillumbik,Nillumbik Shire Council,nillumbik,https://…
```

`report.md` lists the scheme slugs it detected and any schemes without a council. Check the detected names, because running headers are not read.

### Importing the output

Import into a database that does **not** contain the synthetic fixtures (`npm run db:reset`, without `db:seed:fixtures`). The fixtures use some of the same clause numbers. Import the statewide bundle first, then the schemes:

```bash
npm run ingest -- --file converted/statewide.bundle.json --dry-run
npm run ingest -- --dir converted --max-minutes 8
```

`--dir` imports `statewide.bundle.json` first, then every bundle in `schemes/`. Bundles already published are skipped (the idempotency key is the file's SHA-256), so a run that stops, or reaches `--max-minutes`, can be repeated until it reports nothing left. It stops if the statewide bundle fails.

`--councils <csv>` links schemes that are already imported to councils, without re-importing any clause text. It reads the same file as `convert-schemes --councils` (`scheme_slug,council_name[,council_slug][,website_url]`). [`data/councils.csv`](../data/councils.csv) names each council after its scheme, without "Planning Scheme" (Darebin Planning Scheme → Darebin). The change runs in one transaction and is written to the audit log; an unknown scheme slug changes nothing. For a hosted Supabase database, point `DATABASE_URL` at the session pooler or the direct connection, not the transaction pooler (see [deployment.md](deployment.md)).

### Limits

- Calibrated on the December 2026 Word exports of all 82 schemes and the Victoria Planning Provisions. That run found 105,714 clauses: 1,562 statewide clauses (all with VPP text, none differing from it in any scheme) and 11,304 council clauses. Other exports, or later changes to their layout, may need the heading rules in `headings.ts` adjusted; use `--inspect` on a few files first.
- A clause whose number is not in its heading text or its text box (for example, a number that is only automatic Word list numbering) is not recognised.
- Images, maps and diagrams are not imported; the report counts what was omitted per scheme.
- Each worker may use up to `CONVERT_WORKER_MEMORY_MB` (default 4096) of memory. Lower `--concurrency` if the machine runs short of memory.

## Commands

```bash
npm run convert-schemes -- --inspect file.docx
npm run convert-schemes -- --input ./word-docs --out converted
npm run ingest -- --list
npm run ingest -- --file ./bundle.json --dry-run
npm run ingest -- --file ./bundle.json
npm run ingest -- --dir converted --max-minutes 8
npm run ingest -- --councils data/councils.csv --dry-run
npm run ingest -- --councils data/councils.csv
npm run ingest -- --source <slug> --dry-run
npm run db:seed:fixtures                     # synthetic fixtures (development and tests only)
npm run db:seed:fixtures -- --amend --with-community
```

`db:seed:fixtures` refuses to run when `NODE_ENV=production`.
