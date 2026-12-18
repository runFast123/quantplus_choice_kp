import { expect, expectNoHorizontalOverflow, test } from "./helpers/fixtures";
import { seriousViolations } from "./helpers/axe";
import { HIDDEN_RULES, LIVE_RULES } from "./helpers/rules";

/**
 * Rule health and mistake review (ADR-039), and the calmer stock page: each rule's recent record against its tested
 * range on the Signals page, five plain answers at the top of a stock, and its details one tab at a time.
 */
test.describe("rule health @mobile", () => {
  test("the Signals page shows each rule's recent record, its normal range and what its losses had in common", async ({ proPage }) => {
    await proPage.goto("/app/signals?scope=all#health");
    const cards = proPage.getByTestId("rule-health");
    await expect(cards.getByRole("region")).toHaveCount(LIVE_RULES.length); // one per live rule (ADR-086), none for a hidden one
    for (const name of HIDDEN_RULES) await expect(cards.getByRole("region", { name: `${name} health` })).toHaveCount(0);
    // Closed-trade live rules show live tracking vs tested record; entry-only long-term rules explain why they do not.
    for (const name of ["Trend Strength", "Trend Acceleration"]) {
      const card = cards.getByRole("region", { name: `${name} health` });
      await expect(card).toContainText(/finished trades|Too few trades/);
    }
    for (const name of ["Structural Momentum", "Momentum Revival"]) {
      const card = cards.getByRole("region", { name: `${name} health` });
      await expect(card.locator("[data-health]")).toHaveCount(0);
      await expect(card).toContainText("Entry-only long-term rule");
    }
    await expect(proPage.getByText("never changed or switched off on its own", { exact: false })).toBeVisible();
    await expectNoHorizontalOverflow(proPage);
  });
});

test.describe("stock page layout @mobile", () => {
  test("four answers at a glance, then one section at a time", async ({ proPage }, info) => {
    await proPage.goto("/app/markets/TCS");
    const glance = proPage.getByTestId("at-a-glance");
    for (const label of ["Long-term direction", "How hot it is", "Our rules now", "Research note"]) {
      await expect(glance.getByText(label, { exact: true })).toBeVisible();
    }
    await expect(glance.getByText("Within its year", { exact: true })).toHaveCount(0);
    const tabs = proPage.getByRole("tablist", { name: "Stock details" });
    await expect(tabs.getByRole("tab", { name: "Plan" })).toHaveAttribute("aria-selected", "true");
    for (const gone of ["Signal history", "Value", "Plan & alerts"]) await expect(tabs.getByRole("tab", { name: gone, exact: true })).toHaveCount(0);
    await expect(proPage.getByRole("heading", { name: "Key levels" })).toBeVisible();
    await expect(proPage.getByRole("heading", { name: "Backtest Lab" })).toHaveCount(0);

    await tabs.getByRole("tab", { name: "Trade logs" }).click();
    await expect(proPage).toHaveURL(/#trades$/);
    await expect(proPage.getByTestId("trade-logs")).toBeVisible();
    await expect(proPage.getByTestId("trade-log-summary").or(proPage.getByText(/No .* trades on TCS yet/))).toBeVisible();
    await expect(proPage.getByRole("heading", { name: "Key levels" })).toBeHidden();
    // An old link to the history tab opens the Trade logs.
    await proPage.goto("/app/markets/TCS#history");
    await expect(tabs.getByRole("tab", { name: "Trade logs" })).toHaveAttribute("aria-selected", "true");
    await proPage.goto("/app/markets/TCS");
    await expectNoHorizontalOverflow(proPage);
    expect(await seriousViolations(proPage)).toEqual([]);
    await proPage.screenshot({ path: info.outputPath("stock.png"), fullPage: true });

    // A link to a section opens its tab.
    await proPage.goto("/app/markets/TCS#research");
    await expect(tabs.getByRole("tab", { name: "Research & news" })).toHaveAttribute("aria-selected", "true");
    await expect(proPage.getByRole("heading", { name: "Research note" })).toBeVisible();
  });
});
