import { expect, test, type Page } from "@playwright/test";

/**
 * Signed-in journey: register, verify, contribute, moderate.
 * Runs serially; a fresh account is created on every run.
 */
const run = Date.now().toString(36);
const user = { email: `e2e_${run}@example.invalid`, username: `e2e_${run}`, password: `E2e-password-${run}-long` };
const admin = { email: process.env.E2E_ADMIN_EMAIL ?? "admin@example.invalid", password: process.env.E2E_ADMIN_PASSWORD ?? "dev-admin-password-123" };
const discussionTitle = `E2E council experience ${run}`;
const passageTitle = `E2E passage note ${run}`;
// Each run looks like its own client so local rate limits do not block reruns.
test.use({ extraHTTPHeaders: { "x-forwarded-for": `203.0.113.${(parseInt(run.slice(-3), 36) % 250) + 1}` } });

async function signIn(page: Page, who: { email: string; password: string }, next = "/dashboard") {
  await page.goto(`/login?next=${encodeURIComponent(next)}`);
  await page.getByLabel("Email").fill(who.email);
  await page.getByLabel("Password").fill(who.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
}

test.describe.serial("community journey", () => {
  test("register and verify email", async ({ page }) => {
    await page.goto("/register");
    await page.getByLabel("Email").fill(user.email);
    await page.getByLabel("Username").fill(user.username);
    await page.getByLabel("Display name").fill(`E2E ${run}`);
    await page.getByLabel("Password").fill(user.password);
    await page.locator("input[name=acceptTerms]").check();
    await page.getByRole("button", { name: "Create account" }).click();
    await page.waitForURL(/\/dashboard/);

    await page.goto("/dev/mailbox");
    const link = page.locator("a[href*='verify-email']").first();
    await expect(link).toBeVisible();
    await link.click();
    await page.getByRole("button", { name: "Confirm my email address" }).click();
    await expect(page.getByRole("link", { name: "Go to your dashboard" })).toBeVisible();
  });

  test("create a council-specific discussion (queued for moderation)", async ({ page }) => {
    await signIn(page, user, "/schemes/nillumbik/clause/55");
    await page.getByRole("button", { name: "New discussion" }).first().click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Title").fill(discussionTitle);
    await dialog.locator("input[name=scope][value=council]").check();
    await dialog.locator("select[name=category]").selectOption("council_interpretation");
    await dialog.getByLabel("Your discussion").fill("End-to-end test content describing a synthetic council experience. Not real.");
    await dialog.getByRole("button", { name: "Post discussion" }).click();
    await expect(page.getByText(/reviewed by a moderator before they become public/)).toBeVisible();
  });

  test("highlight a passage and start a discussion on it", async ({ page }) => {
    await signIn(page, user, "/schemes/nillumbik/clause/55.04-6");
    await page.getByRole("button", { name: "Choose a passage" }).click();
    const picker = page.getByRole("dialog");
    await expect(picker).toBeVisible();
    // Choose the first paragraph and its full text.
    await picker.getByRole("button", { name: "Discuss this passage" }).click();
    const form = page.getByRole("dialog", { name: "Start a discussion" });
    await expect(form).toBeVisible();
    await expect(form.locator("input[name=anchorExact]")).toHaveCount(1);
    await form.getByLabel("Title").fill(passageTitle);
    await form.getByLabel("Your discussion").fill("End-to-end passage note on a synthetic fixture paragraph.");
    await form.getByRole("button", { name: "Post discussion" }).click();
    await expect(page.getByText(/reviewed by a moderator before they become public/)).toBeVisible();
  });

  test("submit a VCAT decision linked to multiple provisions", async ({ page }) => {
    await signIn(page, user, "/decisions/new");
    await page.getByLabel("Case name").fill(`E2E Synthetic Applicant v Fixture Council ${run}`);
    await page.getByLabel("Neutral citation").fill(`[2099] VCAT ${(parseInt(run.slice(-4), 36) % 90000) + 1000}`);
    await page.getByLabel("Official source link").fill(`https://example.invalid/e2e-decision/${run}`);
    const combo = page.getByRole("combobox", { name: /Provisions this decision/ });
    for (const q of ["55.04-6", "32.08"]) {
      await combo.fill(q);
      await page.getByRole("listbox").getByRole("option").first().click();
    }
    await expect(page.getByRole("list", { name: "Selected provisions" }).locator("li")).toHaveCount(2);
    await page.getByRole("button", { name: "Submit decision" }).click();
    await expect(page).toHaveURL(/\/decisions\/[0-9a-f-]{36}/);
    await expect(page.getByText(/55\.04-6/).first()).toBeVisible();
  });

  test("upvote, bookmark, follow a council and report", async ({ page }) => {
    await signIn(page, user, "/schemes/nillumbik/clause/55");
    const up = page.getByRole("button", { name: /^Useful/ }).first();
    await up.click();
    await expect(up).toHaveAttribute("aria-pressed", "true");

    await page.getByRole("button", { name: "Bookmark" }).first().click();
    await expect(page.getByRole("button", { name: "Bookmarked" }).first()).toBeVisible();
    await page.goto("/bookmarks");
    await expect(page.getByText(/55/).first()).toBeVisible();

    await page.goto("/councils/nillumbik");
    await page.getByRole("button", { name: /^Follow/ }).first().click();
    await expect(page.getByRole("button", { name: /Following/ }).first()).toBeVisible();

    await page.goto("/schemes/nillumbik/clause/55");
    await page.locator("section[aria-labelledby='sw-h'] h3 a").first().click();
    await page.getByRole("button", { name: "Report" }).first().click();
    const dialog = page.getByRole("dialog", { name: "Report content" });
    const opt = await dialog.locator("select[name=reason] option:not([value=''])").first().getAttribute("value");
    await dialog.locator("select[name=reason]").selectOption(opt!);
    await dialog.getByRole("button", { name: "Send report" }).click();
    await expect(page.getByText("Thank you. A moderator will review your report.")).toBeVisible();
  });

  test("admin approves the queued discussion and it becomes public", async ({ page, browser }) => {
    await signIn(page, admin, "/admin/moderation");
    const card = page.locator("li", { hasText: discussionTitle }).first();
    await expect(card).toBeVisible();
    await card.locator("select").first().selectOption("approve");
    await card.getByRole("button", { name: "Apply" }).click();
    await expect(page.locator("li", { hasText: discussionTitle })).toHaveCount(0, { timeout: 15_000 });

    const anon = await browser.newPage();
    await anon.goto("/schemes/nillumbik/clause/55");
    await expect(anon.getByText(discussionTitle)).toBeVisible();
    await anon.goto("/schemes/banyule/clause/55");
    await expect(anon.getByText(discussionTitle)).toHaveCount(0);
    await anon.close();
  });
});
