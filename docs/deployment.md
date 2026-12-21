# Deployment (Vercel + Supabase)

Nothing in this repository deploys automatically. These steps need your own Vercel and Supabase accounts and credentials.

## 1. Supabase project

1. Create a project in the Sydney region (`ap-southeast-2`).
2. Apply the migrations from this repository:
   ```bash
   npx supabase init        # once; keeps the existing supabase/migrations folder
   npx supabase link --project-ref <your-project-ref>
   npx supabase db push
   ```
   Do **not** run `npm run db:migrate` against Supabase. That script is for plain PostgreSQL and applies a local compatibility shim; it refuses to run if it detects a Supabase database.
3. The migrations create two **private** storage buckets, `evidence-quarantine` and `evidence`, with a 20 MB limit and allowed MIME types. Check they exist under Storage.
4. Configure Auth:
   - Turn on email confirmations.
   - Set the Site URL to your production URL.
   - Add `https://<your-domain>/auth/callback` to the redirect URLs.
   - Configure SMTP, because Supabase's default sender is rate limited.
5. Create the first administrator:
   1. Register through the site.
   2. In the SQL editor, run:
      ```sql
      insert into public.user_roles (user_id, role)
      select id, unnest(array['admin','moderator']::public.app_role[]) from auth.users where email = '<your email>';
      update public.profiles set trust_level = 'trusted', trust_locked = true
        where id = (select id from auth.users where email = '<your email>');
      ```
   `npm run admin:bootstrap` is for the local auth provider only.

## 2. Vercel project

1. Import the repository. Framework: Next.js.
2. Set the environment variables (Production and Preview):

| Variable | Value |
|---|---|
| `NEXT_PUBLIC_SITE_URL` | `https://<your-domain>` |
| `DATABASE_URL` | Supabase **transaction pooler** connection string (port 6543) |
| `DATABASE_POOLED` | `true` |
| `AUTH_PROVIDER` | `supabase` |
| `NEXT_PUBLIC_SUPABASE_URL` | project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | anon (publishable) key |
| `SUPABASE_SERVICE_ROLE_KEY` | service role key. **Server only**; never prefix it with `NEXT_PUBLIC_` |
| `STORAGE_PROVIDER` | `supabase` |
| `CRON_SECRET` | 32+ random characters (Vercel Cron sends it as a Bearer token) |
| `EMAIL_PROVIDER` / `RESEND_API_KEY` / `EMAIL_FROM` | optional notification email |
| `MALWARE_SCANNER` / `CLAMAV_SCAN_URL` | optional; without a scanner, files are held for manual moderator review |
| `AI_SUMMARIES_ENABLED` / `ANTHROPIC_API_KEY` | optional; off by default |
| `INGEST_USER_AGENT` | an honest identifier with a contact URL |
| `OPERATOR_NAME` / `OPERATOR_CONTACT_URL` | shown on /privacy and /legal |

`AUTH_SECRET` and `PLANTHREAD_ALLOW_LOCAL_AUTH` are not needed with Supabase Auth. The local provider refuses to run in production.

3. `vercel.json` pins the server functions to Vercel's Sydney region (`syd1`), next to the Supabase project in `ap-southeast-2`. Without it Vercel runs them in Washington DC (`iad1`), and each database round trip crosses the Pacific: pages that make 20 to 30 queries take several seconds. If the Supabase project is in another region, change `regions` to the nearest Vercel region.

4. Crons are defined in `vercel.json`:
   - email outbox: daily (18:11 UTC)
   - ingestion: daily (17:23 UTC)

   Both are daily so the project deploys on Vercel's Hobby plan, which rejects more frequent crons. Once notification email is turned on, a paid plan can run the email cron hourly (`11 * * * *`), or an external scheduler can call `/api/cron/email` with the `Authorization: Bearer $CRON_SECRET` header.

5. Deploy. Then check `https://<your-domain>/api/health`. It reports whether the database is reachable.

## 3. Content

A new deployment has no planning content. The synthetic fixtures are for development and tests only; `db:seed:fixtures` refuses to run in production.

To load real content, follow `docs/ingestion.md`:

1. Register an import source (disabled).
2. Record the rights basis.
3. Do a dry run and review the report.
4. Enable the source.

Or prepare a bundle and run `npm run ingest -- --file` from a machine with `DATABASE_URL` set. For long imports use the direct connection or the **session pooler** (port 5432 on the pooler host), not the transaction pooler. The direct connection is IPv6-only on the free plan, so from an IPv4-only network use the session pooler. `npm run ingest -- --dir converted` imports a whole converter output folder and can be repeated until nothing is left (see [ingestion.md](ingestion.md)).

## 4. Before going live

- [ ] The operator name and contact are set, and /legal, /privacy and /guidelines have been reviewed by the operator, ideally with legal advice.
- [ ] SMTP is configured, and verification and reset emails arrive.
- [ ] At least one moderator other than the admin.
- [ ] A malware scanner is configured, or the team has agreed to review files manually.
- [ ] Supabase backups (PITR) are enabled.
- [ ] The rights basis for each import source has been checked against the source's terms.
