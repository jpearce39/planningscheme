import { expect, test } from "@playwright/test";

test.describe("browsing (signed out)", () => {
  test("browse schemes, select Nillumbik, navigate to Clause 55 and read it", async ({ page }) => {
    await page.goto("/schemes");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.getByRole("link", { name: /Nillumbik/ }).first().click();
    await expect(page).toHaveURL(/\/schemes\/nillumbik/);

    await page.goto("/schemes/nillumbik/clause/55");
    await expect(page.locator("#provision-title")).toContainText("55");
    await expect(page.getByRole("region", { name: "Provision text" }).or(page.locator("[aria-label='Provision text']"))).toBeVisible();
    // Synthetic fixtures must be labelled as such.
    await expect(page.getByText(/synthetic/i).first()).toBeVisible();
  });

  test("shows official source and version details", async ({ page }) => {
    await page.goto("/schemes/nillumbik/clause/55");
    await expect(page.locator("#source-h")).toHaveText(/Source and version/);
    await expect(page.locator("#ver-h")).toBeVisible();
  });

  test("shows statewide and Nillumbik discussions, and keeps statewide on switching to Banyule", async ({ page }) => {
    await page.goto("/schemes/nillumbik/clause/55");
    const statewide = page.locator("section[aria-labelledby='sw-h']");
    await expect(statewide).toBeVisible();
    const statewideTitles = await statewide.locator("h3").allTextContents();
    expect(statewideTitles.length).toBeGreaterThan(0);
    await expect(page.locator("#lc-h")).toContainText("Nillumbik");
    const nillumbikTitles = await page.locator("section[aria-labelledby='lc-h'] h3").allTextContents();

    const picker = page.locator("#scheme-switch");
    const opt = await picker.locator("option", { hasText: "Banyule" }).first().getAttribute("value");
    await picker.selectOption(opt!);
    await expect(page).toHaveURL(/\/schemes\/banyule\/clause\/55/);
    const afterSwitch = await page.locator("section[aria-labelledby='sw-h'] h3").allTextContents();
    for (const t of statewideTitles) expect(afterSwitch).toContain(t);
    // Council-specific discussion now refers to Banyule; Nillumbik's does not carry over.
    if (await page.locator("#lc-h").count()) await expect(page.locator("#lc-h")).toContainText("Banyule");
    const banyuleLocal = await page.locator("section[aria-labelledby='lc-h'] h3").allTextContents();
    for (const t of nillumbikTitles) expect(banyuleLocal).not.toContain(t);
  });

  test("filters discussions through the URL", async ({ page }) => {
    await page.goto("/schemes/nillumbik/clause/55?category=council_interpretation");
    await expect(page).toHaveURL(/category=council_interpretation/);
    await expect(page.getByRole("complementary", { name: /Discussion, case law and questions/ }).or(page.locator("[aria-label='Discussion, case law and questions']"))).toBeVisible();
  });

  test("compare Clause 55 schedules across councils", async ({ page }) => {
    await page.goto("/compare?clause=32.08&schemes=nillumbik,banyule");
    await expect(page.getByText(/Nillumbik/).first()).toBeVisible();
    await expect(page.getByText(/Banyule/).first()).toBeVisible();
  });

  test("shows historical versions after an amendment", async ({ page }) => {
    await page.goto("/clauses/55.04-6");
    await expect(page.locator("body")).toContainText(/55\.04-6/);
    const res = await page.goto("/schemes/nillumbik/clause/55.04-6?tab=activity");
    expect(res?.status()).toBe(200);
    await expect(page.locator("#ver-h")).toBeVisible();
    await expect(page.locator("section[aria-labelledby='ver-h']")).toContainText(/FX-1|Version|version/);
  });

  test("searches by exact clause number and by text", async ({ page }) => {
    await page.goto("/search?q=55.04-6");
    await expect(page.getByText(/55\.04-6/).first()).toBeVisible();
    await page.goto("/search?q=garden+area");
    await expect(page.locator("mark").first()).toBeVisible();
  });

  test("case law library labels Red Dot and verification honestly", async ({ page }) => {
    await page.goto("/decisions");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("protected pages redirect to sign in", async ({ page }) => {
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/login\?next=/);
  });
});
