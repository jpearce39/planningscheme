import "server-only";
import postgres from "postgres";
import { env } from "@/lib/env";

export type Sql = postgres.Sql;
export type Tx = postgres.TransactionSql;
/** Either a transaction or the root client. */
export type Queryable = postgres.Sql | postgres.TransactionSql;

const g = globalThis as { __ptSql?: postgres.Sql };

export function getSql(): postgres.Sql {
  if (!g.__ptSql) {
    const e = env();
    g.__ptSql = postgres(e.DATABASE_URL, {
      max: e.NODE_ENV === "production" ? 5 : 10,
      idle_timeout: 20,
      connect_timeout: 10,
      // Supabase's transaction pooler does not support prepared statements.
      prepare: !e.DATABASE_POOLED,
      transform: { column: { from: postgres.toCamel } },
      onnotice: () => {},
    });
  }
  return g.__ptSql;
}

/**
 * Runs `fn` in a transaction that impersonates the given user (or anon)
 * exactly as Supabase's Data API does, so Row Level Security applies.
 * Use this for every read or write made on behalf of a visitor.
 */
export async function withUserDb<T>(userId: string | null, fn: (tx: Tx) => Promise<T>): Promise<T> {
  const role = userId ? "authenticated" : "anon";
  const claims = JSON.stringify(userId ? { sub: userId, role } : { role });
  return getSql().begin(async (tx) => {
    await tx`select set_config('request.jwt.claims', ${claims}, true), set_config('role', ${role}, true)`;
    return fn(tx);
  }) as Promise<T>;
}

/**
 * Runs `fn` as the database owner (bypasses RLS). Only call this after an
 * explicit server-side authorisation check (moderation, ingestion, admin,
 * auth bookkeeping). Never pass client-supplied identities without checks.
 */
export async function withServiceDb<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  return getSql().begin(async (tx) => fn(tx)) as Promise<T>;
}

/** Postgres error helpers */
export function pgErrorCode(err: unknown): string | undefined {
  return typeof err === "object" && err !== null && "code" in err ? String((err as { code: unknown }).code) : undefined;
}
export function pgErrorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
