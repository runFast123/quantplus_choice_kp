import { expect, expectNoHorizontalOverflow, test } from "./helpers/fixtures";

/**
 * Pulse Value (ADR-070): the stock page's Value tab shows the value against the price, the seven checks and the
 * business's strength; Markets filters to stocks priced below their value. Needs company_financials loaded
 * (pipelines/eod/fundamentals.py), as TCS and COALINDIA are.
 */
test.describe("Pulse Value @mobile", () => {
  test("the Value tab: value against price, seven checks, strength, no method name", async ({ proPage }) => {
    await proPage.goto("/app/markets/TCS#value");
    const tabs = proPage.getByRole("tablist", { name: "Stock details" });
    await expect(tabs.getByRole("tab", { name: "Value" })).toHaveAttribute("aria-selected", "true");
    await expect(proPage.getByTestId("pulse-value")).toContainText(/Price is \d+% (below|above) its Pulse Value|about at its Pulse Value/);
    await expect(proPage.getByTestId("value-checklist").locator(":scope > li")).toHaveCount(7);
    await expect(proPage.getByTestId("business-strength")).toContainText(/Strong|Fair|Weak/);
    await expect(proPage.locator("main")).not.toContainText(/graham/i);
    await expectNoHorizontalOverflow(proPage);
  });

  test("Markets: below Pulse Value, most below first", async ({ proPage }) => {
    await proPage.goto("/app/markets?value=below&sort=value");
    const rows = proPage.locator("tbody tr");
    await expect(rows.first()).toBeVisible();
    await expect(proPage.locator("main")).toContainText("COALINDIA");
  });
});
