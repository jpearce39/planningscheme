import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

/** Automated WCAG 2.2 A/AA checks. Automated tools catch only part of WCAG; manual review is still needed. */
const pages = [
  "/",
  "/schemes",
  "/schemes/nillumbik/clause/55",
  "/schemes/nillumbik/clause/55?tab=caselaw",
  "/clauses/55",
  "/councils/nillumbik",
  "/decisions",
  "/compare?clause=32.08&schemes=nillumbik,banyule",
  "/search?q=garden",
  "/login",
  "/register",
  "/about",
  "/guidelines",
];

for (const path of pages) {
  test(`no detectable WCAG A/AA violations: ${path}`, async ({ page }) => {
    await page.goto(path);
    const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
    const summary = results.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(" | ")}`);
    expect(summary, summary.join("\n")).toEqual([]);
  });
}
