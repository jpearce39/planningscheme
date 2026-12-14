import postgres from "postgres";
import { loadEnvFiles } from "./load-env";

loadEnvFiles();

export function scriptSql() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  return postgres(url, {
    max: 2,
    prepare: process.env.DATABASE_POOLED !== "true",
    transform: { column: { from: postgres.toCamel } },
    onnotice: () => {},
  });
}

export function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

export function flag(name: string): boolean {
  return process.argv.includes(`--${name}`);
}
