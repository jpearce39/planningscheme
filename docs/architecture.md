# Architecture

## Overview

- **Framework:** Next.js App Router with React Server Components. Mutations use server actions.
- **Database:** PostgreSQL (Supabase in production) accessed through `postgres.js` on the server only. No database client or credential is ever sent to the browser.
- **Auth:** `AUTH_PROVIDER` selects Supabase Auth (production) or a local development provider. Either way, the server resolves the user from the session. Client-submitted user IDs and roles are never trusted.

```
Browser ──► proxy.ts (CSP nonce, security headers, session refresh)
        ──► Server components / server actions / route handlers
              │  every query runs inside withUserDb(userId, fn):
              │     set local role authenticated|anon
              │     set local request.jwt.claims = {"sub": userId, ...}
              ▼
        PostgreSQL with Row Level Security on every public table
```

## Database access model

**`withUserDb(userId, fn)`** (`lib/db.ts`)
- Opens a transaction and switches to the `anon` or `authenticated` role.
- Sets the same JWT claims PostgREST would set, so `auth.uid()` works in policies and triggers.
- Used for all reads and writes made on behalf of a user. RLS policies and column grants are the final authority.

**`withServiceDb(fn)`**
- Bypasses RLS.
- Used only after a server-side authorisation check, for moderation actions, ingestion, audit logs, the email outbox and rate limiting.
- Every call site checks `requireRole(...)` or ownership first.

**Business rules enforced in SQL** (`20261214000500_business_rules.sql`):
- No self-voting and one vote per user per contribution.
- Trust-level gating: NEW users' posts go to the moderation queue.
- Authors cannot change `status` or `author_id`.
- Edit history is kept in `contribution_revisions`.
- Reputation events.
- Discussion scope consistency.

**Column grants** stop users writing to privileged columns: status, verification, trust level, roles, and the storage path of files.

## Main tables

| Area | Tables |
|---|---|
| Registry | `planning_authorities`, `councils`, `planning_schemes`, `amendments` |
| Provisions | `provisions` (one identity per statewide clause, owned by a scheme for local content), `scheme_provisions` (which provisions apply in which scheme, with the local slug), `provision_versions` (immutable text versions; `is_current`), `provision_relationships` |
| Users | `profiles`, `user_roles`, `professional_verifications`, `notification_preferences`, `trust_settings` |
| Community | `contributions` (base row for discussions, replies, questions, answers), `discussions`, `discussion_councils`, `discussion_provisions`, `replies`, `questions`, `answers`, `contribution_revisions`, `contribution_links`, `annotations`, `votes`, `reputation_events` |
| Case law | `decisions`, `decision_provisions`, `decision_councils`, `decision_sources`, `decision_summaries`, `decision_corrections` |
| Engagement | `bookmarks`, `follows`, `notifications`, `email_outbox` |
| Moderation | `reports`, `moderation_actions`, `audit_logs`, `rate_limits` |
| Files | `attachments` (quarantine → scan → moderator release) |
| Ingestion | `import_sources`, `import_jobs`, `import_errors`, `import_changes` |

## Discussion scope

| Scope | Stored as | Shown |
|---|---|---|
| `statewide` | Discussion on the shared statewide `provision_id`, no councils | Wherever that provision appears, in every scheme |
| `council` | Same provision plus rows in `discussion_councils` | Only when viewing a scheme of one of those councils, or with the "All councils" filter, where it is labelled with its council |
| `schedule` | Discussion on a schedule provision, which is owned by one scheme | Only in that scheme. Another council's schedule with the same number is a different provision |

These rules are covered by `tests/integration/discussion-scoping.test.ts`.

## Versions and annotations

Provision text is never edited in place. Each import that changes a provision adds a new `provision_versions` row and marks the old one as not current.

Annotations hold:
- the version they were made on,
- a block ID (`data-block-id` from canonicalised HTML),
- character offsets,
- the exact quote, with prefix and suffix context.

On a new version (`migrateAnnotations`):
- If the quoted text is found **unambiguously** in the new version, a copy of the annotation is anchored there. The original stays on the old version.
- Otherwise the annotation stays on the old version, marked historical. It is shown when viewing that version, never moved to text it was not written about.

Covered by `tests/integration/historical-annotations.test.ts`.

## Evidence and verification

- Evidence classes describe **support**, not correctness: Official source, Documented experience, Professional interpretation, Unverified report.
- A moderator can mark a cited source as checked. Doing so does not endorse the interpretation.
- Decisions start `unverified`. Only a moderator who has opened the source can mark one `source_checked`.
- Red Dot decisions are labelled as not binding.

## AI summaries

- Disabled unless `AI_SUMMARIES_ENABLED=true` and an API key is set.
- A moderator stores source text for a decision (at least 1,500 characters) and requests a draft. The model must quote the source.
- `lib/ai/grounding.ts` rejects a draft if a quote is not verbatim, a paragraph reference does not exist, or an inline quote is missing from the source.
- Drafts need moderator review and approval. Approved summaries are labelled "AI-assisted, reviewed by a moderator".

## Security

- **Headers:** a nonce-based CSP for each request, set in `proxy.ts` (`frame-ancestors 'none'`), plus nosniff, referrer policy, permissions policy and COOP (`next.config.ts`), and HSTS in production builds.
- **CSRF:** server actions check the request origin (Next.js). Route handlers that change data call `sameOrigin()`.
- **Rate limits:** a Postgres-backed fixed window (`consume_rate_limit`). Keys are hashed, and no raw IP addresses are stored.
- **Audit:** `audit_logs` records moderation, role, trust, import and file events.
- **User content:** rendered as plain text with safe links. Imported HTML is sanitised with an allow-list and never executed.
- **Uploads:**
  - PDF, PNG, JPEG and WebP only, up to 20 MB.
  - File types are detected from magic bytes.
  - Files go to a private quarantine bucket and are scanned (scanner hook).
  - A moderator must release a file before others can see it.
  - Files are served only through short-lived signed URLs, or a download with `Content-Disposition: attachment` and a sandbox CSP.
- **Privacy:**
  - Email addresses live in `auth.users` and are never selected by public queries.
  - Only admins see them, at `/admin/users`.
  - Posts are checked for email addresses and phone numbers before submission, and the form asks writers to leave out addresses and names of private individuals.
