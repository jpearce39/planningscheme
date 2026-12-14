import { expect, test } from "@playwright/test";

test.describe("mobile viewer", () => {
  test("reads a provision and opens the navigation and discussion drawers", async ({ page }) => {
    await page.goto("/schemes/nillumbik/clause/55");
    await expect(page.locator("#provision-title")).toBeVisible();

    const nav = page.locator("#viewer-left");
    await expect(nav).not.toBeInViewport();
    await page.locator("button[aria-controls='viewer-left']").click();
    await expect(nav).toBeInViewport();
    await page.getByRole("button", { name: "Close contents" }).click();
    await expect(nav).not.toBeInViewport();

    const panel = page.locator("#viewer-right");
    await page.locator("button[aria-controls='viewer-right']").click();
    await expect(panel).toBeInViewport();
    await expect(panel.locator("#sw-h")).toBeVisible();
    await page.getByRole("button", { name: "Close panel" }).click();
    await expect(panel).not.toBeInViewport();
  });

  test("no horizontal scrolling on key pages", async ({ page }) => {
    for (const path of ["/", "/schemes", "/schemes/nillumbik/clause/55", "/decisions", "/compare?clause=32.08&schemes=nillumbik,banyule", "/search?q=garden"]) {
      await page.goto(path);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, path).toBeLessThanOrEqual(1);
    }
  });
});
