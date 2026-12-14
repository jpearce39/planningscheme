/**
 * Applies PlanThread SQL migrations to a plain PostgreSQL database.
 *
 *   npm run db:migrate            apply shim (if needed) + pending migrations
 *   npm run db:reset              DROP and recreate public/auth schemas, then migrate
 *
 * On Supabase use `supabase db push` (or `supabase start`, which applies
 * supabase/migrations automatically) instead. This script refuses to apply
 * the local shim to a database that already has a Supabase `storage` schema.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import postgres from "postgres";
import { loadEnvFiles } from "./load-env";

loadEnvFiles();

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const reset = process.argv.includes("--reset");
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    const isSupabase =
      (await sql`select 1 from information_schema.schemata where schema_name = 'storage'`).length > 0;
    if (reset) {
      if (process.env.NODE_ENV === "production") throw new Error("refusing to reset in production");
      if (isSupabase) throw new Error("refusing to reset a Supabase database; use `supabase db reset`");
      console.log("Resetting database schemas…");
      await sql.unsafe(`
        drop schema if exists public cascade;
        drop schema if exists auth cascade;
        drop schema if exists planthread_local cascade;
        create schema public;
        grant usage on schema public to public;
      `);
    }
    if (!isSupabase) {
      const shimDir = path.join(process.cwd(), "db", "shim");
      for (const f of readdirSync(shimDir).filter((x) => x.endsWith(".sql")).sort()) {
        await sql.unsafe(readFileSync(path.join(shimDir, f), "utf8"));
        console.log(`shim applied: ${f}`);
      }
    }
    await sql`create table if not exists public.planthread_migrations (
      name text primary key, applied_at timestamptz not null default now())`;
    await sql`alter table public.planthread_migrations enable row level security`;
    const applied = new Set(
      (await sql<{ name: string }[]>`select name from public.planthread_migrations`).map((r) => r.name),
    );
    const dir = path.join(process.cwd(), "supabase", "migrations");
    const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
    for (const f of files) {
      if (applied.has(f)) continue;
      const body = readFileSync(path.join(dir, f), "utf8");
      await sql.begin(async (tx) => {
        await tx.unsafe(body);
        await tx`insert into public.planthread_migrations (name) values (${f})`;
      });
      console.log(`migrated: ${f}`);
    }
    console.log("Database is up to date.");
  } finally {
    await sql.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
