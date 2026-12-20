# PlanThread

**Understand the rules. Discuss the interpretation.**

PlanThread is a free, independent research and discussion platform for Victorian planning schemes. It shows provision text next to community discussion, case law and questions, keeping statewide, council-specific and schedule-specific discussion apart.

PlanThread is not affiliated with or endorsed by the Victorian Government, the Department responsible for planning, VCAT or any council. Nothing on it is legal advice.

> **Content status.** This repository contains **no official planning scheme content**. The development database is filled with clearly labelled **synthetic test fixtures** (`fixtures/synthetic.ts`). Official text must be imported through the ingestion pipeline by an administrator who has confirmed the rights basis. See [docs/ingestion.md](docs/ingestion.md).

## Features

**Viewer**
- Three columns: navigation (scheme switcher, tree, search, bookmarks, recently viewed), provision text (source, version, amendment, related provisions), and a panel with Discussions, Case law, Questions and Activity tabs.
- Panels can be resized and collapsed. On phones they become drawers.
- Filters, tabs and threads are kept in the URL.

**Discussion**
- Scopes: statewide, council or schedule, never mixed.
- Seven categories and four evidence classes. Evidence classes describe the support given, not whether a claim is correct.
- Threaded replies, votes (no self-voting, one vote each), bookmarks, reports, sharing.
- Editing with revision history; deleted posts are retained for moderation.

**Annotations**
- Discuss a selected passage, or choose one with the keyboard through "Choose a passage".
- Annotations move to a new version only when the quoted text is found unambiguously; otherwise they stay on the version they were written about.

**Case law and Q&A**
- Library with duplicate detection by normalised citation and source URL.
- Red Dot decisions are labelled "not binding".
- Decisions are "unverified" until a moderator checks the source.
- Links to several provisions and councils, and suggested corrections.
- Q&A with accepted answers.

**Compare and search**
- Compare one clause across up to four schemes, with a diff of local schedules.
- Full-text search with highlighted excerpts, plus exact clause numbers (e.g. `55.04-6`).

**Accounts**
- Registration with email verification, password reset and profiles.
- Professional verification (reviewed by moderators).
- Reputation, a dashboard, followed councils and provisions, notifications and email preferences.

**Moderation**
- Trust levels: NEW (posts are queued), TRUSTED, and moderator/admin roles.
- Queues for posts, evidence checks, files, decisions, corrections and professional claims.
- Reports with categories, including right of reply.
- All actions logged, with an audit log.

**Evidence uploads**
- PDF and images up to 20 MB.
- Type detection by content, a private quarantine bucket, a scanner hook, moderator release and signed URLs.

**AI case summaries**
- Off by default.
- Grounded in stored source text and checked for verbatim quotes.
- Draft → moderator review → approve.

**Security**
- Postgres Row Level Security on every table and column-level grants.
- Server-side authorisation, nonce-based CSP, origin checks, rate limiting and an audit log.

## Stack

Next.js 16 (App Router, TypeScript strict) · Tailwind CSS 4 · Radix primitives · Lucide · Zod · PostgreSQL / Supabase (Auth, Storage) · postgres.js · Vitest + Testing Library · Playwright + axe · Vercel.

## Quick start (local)

Requirements: Node 22+, and Docker or a local PostgreSQL 15+.

```bash
npm install
cp .env.example .env.local        # then set AUTH_SECRET (see the comment in the file)
docker compose up -d              # local PostgreSQL on 127.0.0.1:5432
npm run db:migrate                # applies the local Supabase shim + migrations
npm run db:seed:fixtures -- --amend --with-community   # synthetic fixtures (dev only)
npm run admin:bootstrap -- --email you@example.invalid # prints a one-time random password
npm run dev
```

Open <http://localhost:3000/schemes/nillumbik/clause/55>.

With `AUTH_PROVIDER=local`, verification and reset emails are not sent. They appear at <http://localhost:3000/dev/mailbox>, which only exists in development.

To use Supabase locally instead, run `npx supabase start`. Set `DATABASE_URL` to its database (port 54322), set `AUTH_PROVIDER=supabase` and `STORAGE_PROVIDER=supabase`, and fill in the keys it prints.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` / `build` / `start` | Next.js |
| `npm run lint` / `typecheck` | ESLint, `tsc --noEmit` |
| `npm test` | Unit and component tests (Vitest, jsdom) |
| `npm run test:integration` | Integration tests against a throwaway database (`TEST_DATABASE_URL`, default `…/planthread_test`; the name must contain "test") |
| `npm run test:e2e` | Playwright (desktop + Pixel 7), including axe WCAG checks. Needs a seeded database and an admin; see `playwright.config.ts` |
| `npm run db:migrate` / `db:reset` | Plain-PostgreSQL migrations (refused on Supabase) |
| `npm run db:seed:fixtures` | Synthetic fixtures (refused in production) |
| `npm run admin:bootstrap` | Create or promote a local admin (local auth provider) |
| `npm run convert-schemes` | Convert planning scheme Word documents into import bundles, removing duplicated clauses; see [docs/ingestion.md](docs/ingestion.md#converting-word-documents) |
| `npm run ingest` | Import bundles or run configured sources; see [docs/ingestion.md](docs/ingestion.md) |

To create the integration test database once:

```bash
psql postgres://postgres:postgres@localhost:5432/postgres -c "create database planthread_test"
```

## Routes

`/`, `/schemes`, `/schemes/[scheme]`, `/schemes/[scheme]/clause/[clause]`, `/clauses/[clause]`, `/councils`, `/councils/[slug]`, `/decisions`, `/decisions/new`, `/decisions/[id]`, `/discussions/[id]` (+ `/history`), `/questions/[id]`, `/compare`, `/search`, `/bookmarks`, `/notifications`, `/dashboard`, `/settings`, `/profile/[username]`, `/admin/*`, `/about`, `/legal`, `/privacy`, `/guidelines`, auth pages, and API routes under `/api`.

## Documentation

- [docs/architecture.md](docs/architecture.md): data model, RLS, scopes, versions, security
- [docs/ingestion.md](docs/ingestion.md): bundle format, sources, rights, current import status
- [docs/deployment.md](docs/deployment.md): Vercel + Supabase deployment and go-live checklist

## Environment variables

All variables are listed and explained in [.env.example](.env.example).

- Only `NEXT_PUBLIC_*` values reach the browser.
- The database URL, the service role key, the API keys and `CRON_SECRET` are read only on the server, through `lib/env.ts`.
