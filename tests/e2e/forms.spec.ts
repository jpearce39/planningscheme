import { expect, test } from "@playwright/test";

const run = Date.now().toString(36);
test.use({ extraHTTPHeaders: { "x-forwarded-for": `198.51.100.${(parseInt(run.slice(-3), 36) % 250) + 1}` } });

test("a rejected sign-up keeps what was typed, except the password", async ({ page }) => {
  await page.goto("/register");
  await page.getByLabel("Email").fill(`keep_${run}@example.invalid`);
  await page.getByLabel("Username").fill(`keep_${run}`);
  await page.getByLabel("Display name").fill("Keep Me");
  await page.getByLabel("Password").fill("short1");
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Create account" }).click();

  await expect(page.getByText("Use at least 10 characters")).toBeVisible();
  await expect(page.getByLabel("Email")).toHaveValue(`keep_${run}@example.invalid`);
  await expect(page.getByLabel("Username")).toHaveValue(`keep_${run}`);
  await expect(page.getByLabel("Display name")).toHaveValue("Keep Me");
  await expect(page.getByRole("checkbox")).toBeChecked();
  await expect(page.getByLabel("Password")).toHaveValue("");
});

test("a failed sign-in keeps the email address", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill(`nobody_${run}@example.invalid`);
  await page.getByLabel("Password").fill("not-the-password-1");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page.getByLabel("Email")).toHaveValue(`nobody_${run}@example.invalid`);
});

test("the header has no Councils link", async ({ page }) => {
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Primary" });
  await expect(nav.getByRole("link", { name: "Planning schemes" })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Councils" })).toHaveCount(0);
});
