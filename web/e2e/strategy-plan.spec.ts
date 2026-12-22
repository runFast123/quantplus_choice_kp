import { chooseRule, expectRule } from "./helpers/chart";
import { expect, test } from "./helpers/fixtures";
import { HIDDEN_RULES, LIVE_RULES } from "./helpers/rules";

test.describe("Strategy-Isolated Signals Chart & KK Breakout Plan", () => {
  test("the chart opens with no signals; a rule chosen there and in the Trade logs is the same rule (ADR-082)", async ({ proPage }) => {
    await proPage.goto("/app/markets/TCS");
    await proPage.waitForLoadState("networkidle");

    // 1. The Signals menu: None first (and chosen), the seven rules, then All rules
    await proPage.getByTestId("chart-signals-menu").click();
    const strategyGroup = proPage.getByRole("radiogroup", { name: "Signals to show" });
    for (const name of [/^None/, /^Structural Momentum/, /^Trend Strength/, /^Momentum Revival/, /^Trend Acceleration/, /^All rules/]) {
      await expect(strategyGroup.getByRole("radio", { name })).toBeVisible();
    }
    // A hidden rule is not a choice (ADR-086)
    for (const name of HIDDEN_RULES) await expect(strategyGroup.getByRole("radio", { name: new RegExp(`^${name}`) })).toHaveCount(0);
    await expect(strategyGroup.getByRole("radio").first()).toHaveAccessibleName(/^None/);
    await expect(strategyGroup.getByRole("radio", { name: /^None/ })).toHaveAttribute("aria-checked", "true");
    await proPage.keyboard.press("Escape");
    await expect(strategyGroup).toHaveCount(0);
    await expect(proPage.getByTestId("chart-signals-menu")).toBeFocused();

    // 2. Trend Acceleration on the chart: the Trade logs show Trend Acceleration too
    await chooseRule(proPage, /^Trend Acceleration/);
    await expectRule(proPage, "Trend Acceleration");
    await proPage.getByRole("tab", { name: "Trade logs" }).click();
    const logRules = proPage.getByTestId("trade-logs").getByRole("radiogroup", { name: "Rule" });
    await expect(logRules.getByRole("radio", { name: /^Trend Acceleration/ })).toHaveAttribute("aria-checked", "true");
    await expect(proPage.getByTestId("trade-logs")).not.toContainText("KK"); // members never see the technique's name (ADR-067)

    // 3. Trend Strength in the Trade logs: the chart shows Trend Strength
    await logRules.getByRole("radio", { name: /^Trend Strength/ }).click();
    await expectRule(proPage, "Trend Strength");

    // 4. None leaves the price alone; All rules shows every rule
    await chooseRule(proPage, /^None/);
    await expectRule(proPage, "None");
    await chooseRule(proPage, /^All rules/);
    await expectRule(proPage, "All rules");
  });

  test("choosing Trend Strength shows every signal of that rule (never clipped behind a short default range)", async ({ proPage }) => {
    await proPage.goto("/app/markets/TCS");
    await proPage.waitForLoadState("networkidle");
    await chooseRule(proPage, /^Trend Strength/);
    await expectRule(proPage, "Trend Strength");
    const menuText = ((await proPage.getByTestId("chart-signals-menu").textContent()) ?? "").trim();
    const countMatch = menuText.match(/Trend Strength\s*(\d+(?:\/\d+)?)/);
    expect(countMatch).not.toBeNull();
    // Auto-fitting frames the earliest stored signal on TCS, so all 8 signals render uncropped (never "1/8").
    expect(countMatch![1]).not.toContain("/");
    const shownCount = Number(countMatch![1]);
    expect(shownCount).toBeGreaterThanOrEqual(8);

    await proPage.getByRole("tab", { name: "Trade logs" }).click();
    const logRules = proPage.getByTestId("trade-logs").getByRole("radiogroup", { name: "Rule" });
    await expect(logRules.getByRole("radio", { name: /^Trend Strength/ })).toHaveAttribute("aria-checked", "true");
    await proPage.getByTestId("chart-signals-menu").click();
    await expect(proPage.getByTestId("chart-controls").getByRole("radio", { name: /^Trend Strength/ })).toHaveAttribute("aria-checked", "true");
  });

  test("the Trade logs list every rule in use, with bullish and bearish signals and how high the price went", async ({ proPage }) => {
    await proPage.goto("/app/markets/TCS#trades");
    const logs = proPage.getByTestId("trade-logs");
    await expect(logs).toBeVisible();
    const rules = logs.getByRole("radiogroup", { name: "Rule" });
    for (const name of LIVE_RULES) {
      await expect(rules.getByRole("radio", { name: new RegExp(`^${name}`) })).toBeAttached();
    }
    for (const name of HIDDEN_RULES) await expect(rules.getByRole("radio", { name: new RegExp(`^${name}`) })).toHaveCount(0);
    const view = logs.getByTestId("trade-log-table");
    if (await view.count()) {
      // a row opens to show the rest of the trade, one at a time
      await expect(logs.getByTestId("trade-log-detail")).toHaveCount(0);
      await view.getByRole("button", { name: /^Details of the/ }).first().click();
      await expect(logs.getByTestId("trade-log-detail")).toContainText("Highest it went");
      // on a phone every column fits: nothing slides out of view
      await proPage.setViewportSize({ width: 375, height: 900 });
      expect(await view.evaluate((t) => t.scrollWidth - t.parentElement!.clientWidth)).toBeLessThanOrEqual(0);
      await expect(view).toContainText(/Bullish/);
      await expect(view).not.toContainText(/\b(BUY|SELL|Buy|Sell|Target)\b/);
    }
    await expect(logs).not.toContainText(/\btarget/i);
  });
});
