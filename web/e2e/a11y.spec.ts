import { expect, test } from "./helpers/fixtures";
import { seriousViolations } from "./helpers/axe";

const PAGES = ["/app", "/app/markets", "/app/markets/INFY", "/app/research", "/app/news?scope=all", "/app/settings?tab=privacy", "/app/billing", "/app/portfolio/compare", "/app/portfolio/mirror", "/app/settings?tab=notifications"];

test.describe("accessibility (axe, WCAG 2.1 AA, serious + critical)", () => {
  for (const path of PAGES) {
    test(`${path}`, async ({ proPage }) => {
      await proPage.goto(path);
      await proPage.waitForLoadState("networkidle");
      expect(await seriousViolations(proPage)).toEqual([]);
    });
  }

  test("the stock chart's open menus pass, light and dark", async ({ proPage }) => {
    await proPage.emulateMedia({ reducedMotion: "reduce" }); // no fade-in: axe reads the menu's settled colours
    await proPage.goto("/app/markets/TCS");
    await proPage.waitForLoadState("networkidle");
    for (const dark of [false, true]) {
      await proPage.evaluate((d) => document.documentElement.classList.toggle("dark", d), dark);
      for (const menu of ["chart-signals-menu", "chart-studies-menu"]) {
        await proPage.getByTestId(menu).click();
        await expect(proPage.getByTestId(menu)).toHaveAttribute("aria-expanded", "true");
        expect(await seriousViolations(proPage)).toEqual([]);
        await proPage.keyboard.press("Escape");
      }
    }
  });

  test("dark theme passes too", async ({ proPage }) => {
    await proPage.goto("/app/research");
    await proPage.getByRole("button", { name: "Switch to dark theme" }).click();
    expect(await seriousViolations(proPage)).toEqual([]);
    await proPage.getByRole("button", { name: "Switch to light theme" }).click();
  });
});
