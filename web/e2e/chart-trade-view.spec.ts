import type { Page } from "@playwright/test";
import { chooseRule } from "./helpers/chart";
import { expect, test } from "./helpers/fixtures";

/**
 * The chart's trade view (ADR-082): a trade opened from the Trade logs ("See on chart") draws its risk and reward,
 * explains the rule in plain words and shows "What usually happens next?". Signals newer than the last visit ring
 * once a rule is chosen. Screenshots land in test-results/ for a visual check.
 */

/**
 * Open the Trade logs and pick the newest closed trade matching `side` ("▲" winner or "▼" stopped trade)
 * for a rule that carries a safety stop (Trend Acceleration has no safety stop).
 */
async function openClosedTrade(page: Page, side: "▲" | "▼") {
  await page.getByRole("tab", { name: "Trade logs" }).click();
  const logs = page.getByTestId("trade-logs");
  const rules = logs.getByRole("radiogroup", { name: "Rule" }).getByRole("radio");
  const n = await rules.count();
  for (let i = 0; i < n; i++) {
    const r = rules.nth(i);
    if (/^Trend Acceleration/.test(((await r.textContent()) ?? "").trim())) continue;
    await r.click();
    await expect(r).toHaveAttribute("aria-checked", "true");
    const row = logs
      .getByTestId("trade-log-table")
      .locator("tbody tr")
      .filter({ hasNotText: "Still open" })
      .filter({ has: page.locator("td:nth-child(3)", { hasText: side }) });
    if (await row.count()) {
      await row.first().getByRole("button", { name: /trade on the chart/ }).click();
      return;
    }
  }
  throw new Error(`No rule with a safety stop has a closed ${side} trade on this stock`);
}

const openWinningTrade = (page: Page) => openClosedTrade(page, "▲");
const openStoppedTrade = (page: Page) => openClosedTrade(page, "▼");

/** The closed "Trade details" bar under the chart holds everything but the signal itself. */
async function openTradeDetails(page: Page) {
  const bar = page.getByTestId("trade-details");
  await expect(bar).toBeVisible();
  await bar.getByText("Trade details").click();
}

test.describe("price chart trade view @chart", () => {
  test("the chart opens clean, and no rule's code is offered to copy", async ({ proPage }) => {
    await proPage.goto("/app/markets/TCS");
    await proPage.waitForLoadState("networkidle");
    await expect(proPage.getByTestId("chart-signals-menu")).toContainText("Signals: None");
    await expect(proPage.getByTestId("copy-pine")).toHaveCount(0);
    // No Pine Script anywhere, the Backtest tab included: the rules' logic stays on the server (ADR-085).
    await proPage.getByRole("tab", { name: "Backtest" }).click();
    await expect(proPage.getByText("Backtest Lab")).toBeVisible();
    await expect(proPage.getByText(/Pine/i)).toHaveCount(0);
    await expect(proPage.getByText(/TradingView Pro|TradingView Web|Signals Chart/)).toHaveCount(0);
  });

  test("a trade opened from the Trade logs draws its risk and reward, and explains the rule", async ({ proPage }, info) => {
    await proPage.goto("/app/markets/TCS");
    await proPage.waitForLoadState("networkidle");
    // A trade whose swing-low stop sits below entry draws the risk zone; a closed winner draws the reward zone.
    await openStoppedTrade(proPage);
    await expect(proPage.getByTestId("trade-zone-risk")).toBeVisible();
    await expect(proPage.getByText(/▲ Bullish · stop [0-9.]+% away/)).toBeVisible();
    // On the chart: only the signal's word. The rest waits in one closed bar.
    await expect(proPage.getByTestId("signal-hud")).toHaveText(/^(▲ Bullish|▼ Bearish)( ×\d+|×\d+)?$/);
    await expect(proPage.getByTestId("signal-explainer")).toHaveCount(0);
    await openTradeDetails(proPage);
    await expect(proPage.getByTestId("signal-explainer")).not.toBeEmpty();
    await expect(proPage.getByTestId("chart-signals-menu")).not.toContainText("Signals: None");
    await proPage.waitForTimeout(500);
    const risk = await proPage.getByTestId("trade-zone-risk").boundingBox();
    expect(risk!.height).toBeGreaterThan(0);

    await openWinningTrade(proPage);
    await expect(proPage.getByTestId("trade-zone-reward")).toBeVisible();
    await proPage.waitForTimeout(500);
    const reward = await proPage.getByTestId("trade-zone-reward").boundingBox();
    expect(reward!.height).toBeGreaterThan(0);

    await proPage.locator("main").screenshot({ path: info.outputPath("trade-view.png") });

    // Back to no signals: the trade view goes with them.
    await chooseRule(proPage, /^None/);
    await expect(proPage.getByTestId("trade-zone-reward")).toHaveCount(0);
    await expect(proPage.getByTestId("trade-zone-risk")).toHaveCount(0);
  });

  for (const width of [1440, 375]) {
    test(`hovering across the chart and its signals never moves the plot at ${width}px (no jitter)`, async ({ proPage }) => {
      test.slow();
      await proPage.setViewportSize({ width, height: 900 });
      await proPage.goto("/app/markets/ICICIBANK");
      await proPage.waitForLoadState("networkidle");
      await chooseRule(proPage, /^Trend Acceleration/);
      const chart = proPage.getByTestId("price-chart");
      await expect(chart).toBeVisible();
      await chart.scrollIntoViewIfNeeded();
      // the chart's place on the page (not the viewport), so a scroll is not mistaken for a jump
      const pageBox = () => chart.evaluate((n) => { const r = n.getBoundingClientRect(); return { top: r.top + window.scrollY, height: r.height }; });
      const start = (await chart.boundingBox())!;
      const base = await pageBox();
      let sawSignal = false;
      const STEPS = 160;
      // sweep the pointer across the plot at a few heights, as a member reading the chart would
      for (const yf of [0.3, 0.45, 0.6]) {
        for (let i = 1; i < STEPS; i++) { // finer than a candle, so a signal is never skipped
          await proPage.mouse.move(start.x + (start.width * i) / STEPS, start.y + start.height * yf);
          if (await proPage.getByTestId("signal-hud").count()) sawSignal = true;
          const now = await pageBox();
          expect(Math.abs(now.top - base.top), `the chart moved by ${now.top - base.top}px`).toBeLessThan(0.5);
          expect(Math.abs(now.height - base.height)).toBeLessThan(0.5);
        }
      }
      expect(sawSignal, "the sweep passed over at least one signal").toBe(true);
    });
  }

  test("a trade opened from the Trade logs shows its journey since the signal (ADR-084)", async ({ proPage }, info) => {
    await proPage.goto("/app/markets/TCS");
    await proPage.waitForLoadState("networkidle");
    await openWinningTrade(proPage);

    await openTradeDetails(proPage);
    const card = proPage.getByTestId("signal-journey");
    await expect(card).toBeVisible();
    await expect(card).toContainText("Closed"); // a closed trade: its figures stop at the bearish close
    for (const label of ["Signal price", "Bearish close", "Highest since", "Lowest since", "Days since signal", "Below peak", "vs Nifty 500"]) {
      await expect(card).toContainText(label);
    }
    await expect(card.getByRole("img", { name: /signal at ₹[\d,.]+, closed at ₹[\d,.]+, highest ₹[\d,.]+ on .+, lowest ₹/ })).toBeVisible();
    await expect(card).toContainText("Peak upside is not realised profit.");
    await expect(card).not.toContainText(/\b(buy|sell|target)\b/i);
    await card.screenshot({ path: info.outputPath("journey.png") });
  });

  test("what usually happens next: a verdict, 100 dots and the signal's past, in milestones", async ({ proPage }, info) => {
    await proPage.goto("/app/markets/TCS");
    await proPage.waitForLoadState("networkidle");
    await openStoppedTrade(proPage);

    await expect(proPage.getByTestId("trade-odds")).toHaveCount(0); // not worked out until asked for
    await openTradeDetails(proPage);
    const odds = proPage.getByTestId("trade-odds");
    await expect(odds).toBeVisible();
    await expect(odds.getByTestId("odds-verdict")).toHaveText(/About even|toward|Too early to tell|coin flip|break-even|Undecided/);
    await expect(odds).not.toContainText(/target/i); // milestones, never targets (ADR-082)
    const dots = odds.getByRole("img", { name: /^Out of 100 replays: \d+ reached / });
    await expect(dots).toBeVisible();
    // Each rule opens on its own horizon (dips 5 days, trend rules 20, others 10).
    const look = odds.getByRole("radiogroup", { name: "Look ahead" });
    const days = Number(((await look.getByRole("radio", { checked: true }).textContent()) ?? "").match(/\d+/)?.[0]);
    await expect(odds.getByText(new RegExp(`still open after ${days} days`))).toBeVisible();
    await expect(odds.getByTestId("odds-history")).toContainText(/Past signals on TCS|no track record yet/);
    await expect(odds).toContainText("A simulation, not a prediction");

    // The method is there for whoever wants it, folded away by default.
    await expect(odds.getByText(/replayed 10,000 times/)).toBeHidden();
    await odds.getByText("How is this worked out?").click();
    await expect(odds.getByText(/replayed 10,000 times/)).toBeVisible();
    await odds.screenshot({ path: info.outputPath("odds.png") });

    // Another horizon re-runs the replays.
    const before = await dots.getAttribute("aria-label");
    const other = days === 5 ? 10 : 5;
    await look.getByRole("radio", { name: `${other} days` }).click();
    await expect(look.getByRole("radio", { name: `${other} days` })).toHaveAttribute("aria-checked", "true");
    await expect(odds.getByText(new RegExp(`still open after ${other} days`))).toBeVisible();
    expect(await odds.getByRole("img", { name: /^Out of 100 replays/ }).getAttribute("aria-label")).not.toBe(before);
  });

  test("signals since the last visit ring once a rule is chosen", async ({ proPage }) => {
    await proPage.goto("/app/markets/TCS");
    await proPage.waitForLoadState("networkidle");
    // Pretend the last visit was long ago, then come back.
    await proPage.evaluate(() => localStorage.setItem("qp:chart-seen:TCS", "2000-01-01T00:00:00Z"));
    await proPage.reload();
    await proPage.waitForLoadState("networkidle");
    await expect(proPage.getByTestId("new-signal-ring")).toHaveCount(0); // clean until a rule is chosen
    await chooseRule(proPage, /^All rules/);
    await expect(proPage.getByTestId("new-signal-ring").first()).toBeAttached();

    // The visit is remembered: next time nothing is new.
    await proPage.reload();
    await proPage.waitForLoadState("networkidle");
    await chooseRule(proPage, /^All rules/);
    await proPage.waitForTimeout(300);
    await expect(proPage.getByTestId("new-signal-ring")).toHaveCount(0);
  });
});
