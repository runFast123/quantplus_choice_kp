import { expect, test } from "./helpers/fixtures";
import { HIDDEN_RULES, LIVE_RULES } from "./helpers/rules";

/**
 * Live or Hidden (ADR-086): a hidden rule's name is nowhere a member looks. The platform admin switches rules in the
 * console (Strategies); the seed hides Apex, Recoil and Springboard.
 */
test.describe("hidden rules @mobile", () => {
  test("a stock page names no hidden rule: not in the chart menu, the trade logs, the backtest or the text", async ({ proPage }) => {
    await proPage.goto("/app/markets/TCS");
    await proPage.waitForLoadState("networkidle");
    const main = proPage.locator("main");
    for (const name of HIDDEN_RULES) await expect(main).not.toContainText(name);

    // the chart's rule menu offers the live rules only
    await proPage.getByTestId("chart-signals-menu").click();
    const menu = proPage.getByRole("radiogroup", { name: "Signals to show" });
    await expect(menu.getByRole("radio")).toHaveCount(LIVE_RULES.length + 2); // None, the live rules, All rules
    for (const name of HIDDEN_RULES) await expect(menu.getByRole("radio", { name: new RegExp(`^${name}`) })).toHaveCount(0);
    await proPage.keyboard.press("Escape");

    // Trade logs and Backtest Lab list the live rules only
    await proPage.getByRole("tab", { name: "Trade logs" }).click();
    const logs = proPage.getByTestId("trade-logs").getByRole("radiogroup", { name: "Rule" }).getByRole("radio");
    await expect(logs).toHaveCount(LIVE_RULES.length);
    for (const name of HIDDEN_RULES) await expect(main).not.toContainText(name);
    await proPage.getByRole("tab", { name: "Backtest" }).click();
    await expect(proPage.getByTestId("backtest-lab").getByRole("radiogroup", { name: "Rule" }).getByRole("radio")).toHaveCount(LIVE_RULES.length);
    for (const name of HIDDEN_RULES) await expect(main).not.toContainText(name);
  });

  test("the Markets list and the Signals list name no hidden rule", async ({ proPage }) => {
    await proPage.goto("/app/markets");
    await expect(proPage.locator("main")).not.toContainText(/Apex|Recoil|Springboard/);
    await proPage.goto("/app/signals?scope=all#all");
    await expect(proPage.locator("main")).not.toContainText(/Apex|Recoil|Springboard/);
  });
});
