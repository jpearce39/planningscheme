import { afterAll } from "vitest";
import { testDatabaseUrl } from "./integration-global-setup";

process.env.DATABASE_URL = testDatabaseUrl();
process.env.AUTH_PROVIDER = "local";
process.env.STORAGE_PROVIDER = "local";
process.env.LOCAL_STORAGE_DIR = ".data/test-storage";

afterAll(async () => {
  const g = globalThis as { __ptSql?: { end: () => Promise<void> } };
  await g.__ptSql?.end();
  g.__ptSql = undefined;
});
