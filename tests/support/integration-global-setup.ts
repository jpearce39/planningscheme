import { execFileSync } from "node:child_process";
import { loadEnvFiles } from "../../scripts/load-env";

/**
 * Integration tests run against a dedicated database (TEST_DATABASE_URL,
 * default: the dev URL with database name planthread_test). It is reset and
 * migrated before the run. Never point this at a database you care about.
 */
export function testDatabaseUrl(): string {
  loadEnvFiles();
  if (process.env.TEST_DATABASE_URL) return process.env.TEST_DATABASE_URL;
  const dev = process.env.DATABASE_URL;
  if (!dev) throw new Error("Set TEST_DATABASE_URL (or DATABASE_URL) for integration tests.");
  const u = new URL(dev);
  u.pathname = "/planthread_test";
  return u.toString();
}

export default function setup() {
  const url = testDatabaseUrl();
  if (!/test/i.test(new URL(url).pathname)) throw new Error(`Refusing to reset ${url}: the database name must contain "test".`);
  execFileSync("npx", ["tsx", "scripts/db-migrate.ts", "--reset"], { stdio: "inherit", env: { ...process.env, DATABASE_URL: url, NODE_ENV: "test" } });
  execFileSync("npx", ["tsx", "scripts/seed-fixtures.ts"], { stdio: "inherit", env: { ...process.env, DATABASE_URL: url, NODE_ENV: "test" } });
}
