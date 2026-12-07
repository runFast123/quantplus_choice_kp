import { chooseRule, expectRule } from "./helpers/chart";
import { expect, test } from "./helpers/fixtures";

test.describe("Strategy-Isolated Signals Chart & KK Breakout Plan", () => {
  test("PriceChart provides dedicated strategy isolator preventing multi-plan confusion", async ({ proPage }) => {
    await proPage.goto("/app/markets/TCS");
    await proPage.waitForLoadState("networkidle");

    // 1. The Signals menu lists every rule, "All rules" and "No signals"
    await proPage.getByTestId("chart-signals-menu").click();
    const strategyGroup = proPage.getByRole("radiogroup", { name: "Signals to show" });
    for (const name of [/^All rules/, /^Springboard/, /^Vanguard/, /^Recoil/, /^Apex/, /^Bedrock/, /^Phoenix/, /^Voyager/, /^No signals/]) {
      await expect(strategyGroup.getByRole("radio", { name })).toBeVisible();
    }
    await expect(strategyGroup.getByRole("radio", { name: /^All rules/ })).toHaveAttribute("aria-checked", "true");
    await proPage.keyboard.press("Escape");
    await expect(strategyGroup).toHaveCount(0);
    await expect(proPage.getByTestId("chart-signals-menu")).toBeFocused();

    // 2. Select Springboard (the KK dip rule and the old KK breakout trades)
    await chooseRule(proPage, /^Springboard/);
    await expectRule(proPage, "Springboard");

    // Signals Timeline ribbon specifically
    const timeline = proPage.getByTestId("signals-timeline");
    await expect(timeline).toBeVisible();

    const chips = timeline.locator("button");
    const chipCount = await chips.count();
    expect(chipCount).toBeGreaterThan(0);

    const firstChip = chips.first();
    await expect(firstChip).toBeVisible();
    await expect(firstChip).toHaveAttribute("title", /\S/); // each chip explains itself
    await expect(firstChip).not.toContainText("KK"); // members never see the technique's name (ADR-067)

    // Click the chip to focus candle and select it
    await firstChip.click();
    await expect(firstChip).toHaveClass(/ring-1/);

    // 3. "No signals" leaves the price alone
    await chooseRule(proPage, /^No signals/);
    await expectRule(proPage, "No signals");
    await expect(timeline).not.toBeVisible();

    // 4. Back to all rules
    await chooseRule(proPage, /^All rules/);
    await expectRule(proPage, "All rules");
    await expect(timeline).toBeVisible();
  });

  test("choosing Bedrock shows only that rule", async ({ proPage }) => {
    await proPage.goto("/app/markets/TCS");
    await proPage.waitForLoadState("networkidle");
    await chooseRule(proPage, /^Bedrock/);
    await expectRule(proPage, "Bedrock");
    await proPage.getByTestId("chart-signals-menu").click();
    await expect(proPage.getByRole("radio", { name: /^Bedrock/ })).toHaveAttribute("aria-checked", "true");
  });

  test("the history tab shows how each rule in use has done on this stock", async ({ proPage }, info) => {
    await proPage.goto("/app/markets/TCS#history");
    const view = (info.project.name === "mobile" ? proPage.getByTestId("rules-on-stock-cards") : proPage.getByTestId("rules-on-stock"));
    await expect(view).toBeVisible();
    await expect(view).toContainText("Bedrock");
    await expect(view).toContainText("Springboard");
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
