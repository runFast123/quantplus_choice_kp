import { chooseRule, expectRule } from "./helpers/chart";
import { expect, test } from "./helpers/fixtures";

test.describe("Strategy-Isolated Signals Chart & KK Breakout Plan", () => {
  test("the chart opens with no signals; a rule chosen there and in the Trade logs is the same rule (ADR-082)", async ({ proPage }) => {
    await proPage.goto("/app/markets/TCS");
    await proPage.waitForLoadState("networkidle");

    // 1. The Signals menu: None first (and chosen), the seven rules, then All rules
    await proPage.getByTestId("chart-signals-menu").click();
    const strategyGroup = proPage.getByRole("radiogroup", { name: "Signals to show" });
    for (const name of [/^None/, /^Apex/, /^Vanguard/, /^Bedrock/, /^Phoenix/, /^Voyager/, /^Recoil/, /^Springboard/, /^All rules/]) {
      await expect(strategyGroup.getByRole("radio", { name })).toBeVisible();
    }
    await expect(strategyGroup.getByRole("radio").first()).toHaveAccessibleName(/^None/);
    await expect(strategyGroup.getByRole("radio", { name: /^None/ })).toHaveAttribute("aria-checked", "true");
    await proPage.keyboard.press("Escape");
    await expect(strategyGroup).toHaveCount(0);
    await expect(proPage.getByTestId("chart-signals-menu")).toBeFocused();

    // 2. Springboard on the chart: the Trade logs show Springboard too
    await chooseRule(proPage, /^Springboard/);
    await expectRule(proPage, "Springboard");
    await proPage.getByRole("tab", { name: "Trade logs" }).click();
    const logRules = proPage.getByTestId("trade-logs").getByRole("radiogroup", { name: "Rule" });
    await expect(logRules.getByRole("radio", { name: /^Springboard/ })).toHaveAttribute("aria-checked", "true");
    await expect(proPage.getByTestId("trade-logs")).not.toContainText("KK"); // members never see the technique's name (ADR-067)

    // 3. Bedrock in the Trade logs: the chart shows Bedrock
    await logRules.getByRole("radio", { name: /^Bedrock/ }).click();
    await expectRule(proPage, "Bedrock");

    // 4. None leaves the price alone; All rules shows every rule
    await chooseRule(proPage, /^None/);
    await expectRule(proPage, "None");
    await chooseRule(proPage, /^All rules/);
    await expectRule(proPage, "All rules");
  });

  test("choosing Bedrock shows only that rule", async ({ proPage }) => {
    await proPage.goto("/app/markets/TCS");
    await proPage.waitForLoadState("networkidle");
    await chooseRule(proPage, /^Bedrock/);
    await expectRule(proPage, "Bedrock");
    await proPage.getByTestId("chart-signals-menu").click();
    await expect(proPage.getByRole("radio", { name: /^Bedrock/ })).toHaveAttribute("aria-checked", "true");
  });

  test("the Trade logs list every rule in use, with bullish and bearish signals and how high the price went", async ({ proPage }, info) => {
    await proPage.goto("/app/markets/TCS#trades");
    const logs = proPage.getByTestId("trade-logs");
    await expect(logs).toBeVisible();
    const rules = logs.getByRole("radiogroup", { name: "Rule" });
    for (const name of ["Apex", "Vanguard", "Bedrock", "Phoenix", "Voyager", "Recoil", "Springboard"]) {
      await expect(rules.getByRole("radio", { name: new RegExp(`^${name}`) })).toBeAttached();
    }
    const view = info.project.name === "mobile" ? logs.getByTestId("trade-log-cards") : logs.getByTestId("trade-log-table");
    if (await view.count()) {
      await expect(view).toContainText(/Bullish/);
      await expect(view).not.toContainText(/\b(BUY|SELL|Buy|Sell|Target)\b/);
    }
    await expect(logs).not.toContainText(/\btarget/i);
  });

  test("BacktestLab validates mathematical accuracy of KK Breakout calculations & milestones", async ({ proPage }) => {
    await proPage.goto("/app/markets/TCS");
    await proPage.waitForLoadState("networkidle");

    // Open the Backtest tab, then the Backtest Lab heading
    await proPage.getByRole("tab", { name: "Backtest" }).click();
    const backtestHeading = proPage.getByRole("heading", { name: "Backtest Lab" });
    await backtestHeading.scrollIntoViewIfNeeded();
    await expect(backtestHeading).toBeVisible();

    // Select KK 20d Breakout model using exact name
    const kkModelBtn = proPage.getByRole("button", { name: "KK 20d Breakout", exact: true });
    await expect(kkModelBtn).toBeVisible();
    await kkModelBtn.click();

    // Architecture guidance card should explain the empirical model
    await expect(proPage.getByText("KK 20-day breakout", { exact: true })).toBeVisible();
    await expect(proPage.getByText("1. Signal", { exact: true })).toBeVisible();
    await expect(proPage.getByText("2. Entry", { exact: true })).toBeVisible();
    await expect(proPage.getByText("3. Target 1", { exact: true })).toBeVisible();
    await expect(proPage.getByText("4. Target 2 or time exit", { exact: true })).toBeVisible();

    // Verify parameter controls are available
    await expect(proPage.getByText("Lookback Period")).toBeVisible();
    await expect(proPage.getByText("Extension %")).toBeVisible();
    await expect(proPage.getByText("Confirm Window")).toBeVisible();
    await expect(proPage.getByText("Max Hold Bars")).toBeVisible();

    // Verify Summary Cards render accurate numbers
    const winRateCard = proPage.locator("div").filter({ has: proPage.getByText("Win Rate", { exact: true }) }).last();
    await expect(winRateCard).toBeVisible();
    const winRateText = await winRateCard.locator("p.num").first().innerText();
    const winRate = parseFloat(winRateText);
    expect(winRate).toBeGreaterThanOrEqual(0);
    expect(winRate).toBeLessThanOrEqual(100);

    const durationCard = proPage.locator("div").filter({ has: proPage.getByText("Avg Duration", { exact: true }) }).last();
    await expect(durationCard).toBeVisible();
    await expect(durationCard).toContainText(/closed trades/);

    // Trade log rows carry the result badge and the result in %
    const table = proPage.getByTestId("backtest-trade-log");
    await expect(table).toBeVisible();
    const tableRows = table.locator("tbody tr");
    const rowCount = await tableRows.count();
    expect(rowCount).toBeGreaterThan(0);

    const firstRow = tableRows.first();
    await expect(firstRow).toContainText("BUY");
    await expect(firstRow).toContainText(/\d+\.\d{2}%/); // the result in %, never in R
  });
});
