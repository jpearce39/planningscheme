import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests. They expect a database prepared with:
 *   npm run db:reset && npm run db:seed:fixtures -- --amend --with-community
 *   ADMIN_PASSWORD=... npm run admin:bootstrap -- --email admin@example.invalid
 * and AUTH_PROVIDER=local (emails land in the development mailbox).
 *
 * Set E2E_BASE_URL to test a running server; otherwise `next dev` is started.
 */
const baseURL = process.env.E2E_BASE_URL ?? "http://localhost:3000";

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? "github" : "list",
  use: { baseURL, trace: "off", screenshot: "only-on-failure" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] }, testIgnore: /mobile\.spec/ },
    { name: "mobile", use: { ...devices["Pixel 7"] }, testMatch: /mobile\.spec/ },
  ],
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : { command: "npx next dev -p 3000", url: baseURL, reuseExistingServer: true, timeout: 120_000 },
});
