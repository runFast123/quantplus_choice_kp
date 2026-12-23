import { readFileSync } from "node:fs";
import { expect, expectNoHorizontalOverflow, test } from "./helpers/fixtures";
import { seriousViolations } from "./helpers/axe";

/**
 * QuantGrowth (ADR-096) on two made-up companies (src/lib/wealth-fixture.ts), so every figure is known by hand:
 * ₹10,000 a month from 2016 at no reserve income ends at ₹21,03,200 on ₹12,00,000 paid in (lib/wealth-report.test.mts).
 */
const PLAN = { symbols: ["QPALPHA", "QPBETA"], start: "2016-01-01", end: "2025-12-31", monthlySip: 10_000, sipDay: 1, reserveYield: 0, reservePrice: 1000, creditEveryDays: 7, feeBps: 0, reinvestDividends: true };
// Against a deployment the page has the owner's data, not the made-up stocks.
test.skip(Boolean(process.env.E2E_BASE_URL), "needs the made-up data of a local run");

test.describe("QuantGrowth @mobile", () => {
  test("the page answers on load, every tab opens, and nothing scrolls sideways", async ({ proPage, consoleErrors }) => {
    test.slow();
    await proPage.goto("/app/quantgrowth");
    await expect(proPage.getByRole("heading", { level: 1 })).toHaveText("QuantGrowth");
    await expect(proPage.getByTestId("wealth-answer")).toContainText("₹13.20 L over 132 months");
    await expect(proPage.getByTestId("wealth-chart")).toBeVisible();
    await expectNoHorizontalOverflow(proPage);
    expect(await seriousViolations(proPage)).toEqual([]);
    for (const tab of ["Ledger", "Signals", "Money in", "Compare", "Data notes"]) {
      await proPage.getByRole("tab", { name: tab }).click();
      await expectNoHorizontalOverflow(proPage);
    }
    expect(await seriousViolations(proPage)).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test("the words stay research, and give nothing of the method away", async ({ proPage }) => {
    await proPage.goto("/app/quantgrowth");
    await expect(proPage.getByTestId("wealth-answer")).toBeVisible();
    for (const tab of ["Ledger", "Signals", "Data notes"]) {
      await proPage.getByRole("tab", { name: tab }).click();
      const text = await proPage.locator("main").innerText();
      expect(text).not.toMatch(/\bbottom\b|\bbuy signal|recommend|\bRSI\b|moving average/i);
    }
  });
});

test.describe("QuantGrowth: the figures and who gets them", () => {
  test("a run equals the hand calculation; the answer holds results, not the data", async ({ proPage }) => {
    await proPage.goto("/app/quantgrowth");
    const res = await proPage.request.post("/api/wealth", { data: PLAN });
    expect(res.status()).toBe(200);
    const v = await res.json();
    expect(v.summary).toMatchObject({ paidIn: 1_200_000, wealth: 2_103_200, buys: 2, instalments: 120 });
    expect(v.checks.every((c: { ok: boolean }) => c.ok)).toBe(true);
    expect(Object.keys(v)).not.toContain("calendar");
    const csv = await proPage.request.post("/api/wealth", { data: { ...PLAN, file: "stocks" } });
    expect(await csv.text()).toContain("Alpha Test Ltd.,QPALPHA,1,300000,800,300800,6016,200,2025-12-31,1203200");
  });

  test("bad settings are refused in plain words, and a signed-out visitor gets nothing", async ({ proPage, playwright, baseURL }) => {
    await proPage.goto("/app/quantgrowth");
    const post = async (data: object) => { const r = await proPage.request.post("/api/wealth", { data }); return [r.status(), (await r.json()).error]; };
    expect(await post({ ...PLAN, symbols: ["NOPE"] })).toEqual([400, "NOPE isn't in this price history."]);
    expect(await post({ ...PLAN, symbols: [] })).toEqual([400, "Choose at least one stock."]);
    expect(await post({ ...PLAN, start: "2025-12-31", end: "2016-01-01" })).toEqual([400, "The start date is after the end date."]);
    expect(await post({ ...PLAN, symbols: ["../current"] })).toEqual([400, "One of the settings is out of range."]);
    const out = await playwright.request.newContext({ baseURL });
    expect((await out.post("/api/wealth", { data: PLAN })).status()).toBe(401);
    await out.dispose();
  });

  test("changing the plan and running it again updates the answer; the ledger can be downloaded", async ({ proPage }) => {
    await proPage.goto("/app/quantgrowth");
    await expect(proPage.getByTestId("wealth-answer")).toContainText("₹13.20 L", { timeout: 20_000 });
    await proPage.getByRole("textbox", { name: /monthly amount/i }).or(proPage.getByRole("spinbutton", { name: /monthly amount/i })).fill("20000");
    await proPage.getByTestId("wealth-run").click();
    await expect(proPage.getByTestId("wealth-answer")).toContainText("₹26.40 L", { timeout: 20_000 });
    await proPage.getByRole("tab", { name: "Ledger" }).click();
    const [file] = await Promise.all([proPage.waitForEvent("download"), proPage.getByTestId("wealth-ledger").getByRole("button", { name: /download all/i }).click()]);
    expect(readFileSync(await file.path(), "utf8")).toContain("Bought on signal");
  });
});

test.describe("QuantGrowth: signals on the chart @mobile", () => {
  // The page opens on Alpha alone, from 2015: signals on 31 Mar 2016 and 31 May 2018, and no candles.
  test("Next selects a signal and the card tells what followed", async ({ proPage, consoleErrors }) => {
    await proPage.goto("/app/quantgrowth");
    const chart = proPage.getByTestId("wealth-signal-chart");
    await expect(chart.getByTestId("chart-count")).toContainText("2 bullish signals", { timeout: 20_000 });
    await expect(chart.getByRole("img", { name: /with 2 bullish signals/ })).toBeVisible();
    const story = chart.getByTestId("signal-story");
    await expect(story).toContainText("Pick a signal to see what happened next");
    await chart.getByRole("button", { name: "Next signal" }).click();
    await expect(chart).toContainText("1 of 2");
    // ₹100 then; the 1-for-1 bonus in 2019 makes it ₹50 on the chart.
    await expect(story).toContainText("Next day's opening price: ₹50.00");
    await expect(story).toContainText("₹100.00 was paid then");
    await expect(story).toContainText(/Bought [\d,]+ shares for ₹/);
    await chart.getByRole("button", { name: "Next signal" }).click();
    await expect(story).toContainText("So far");
    await expect(story).toContainText("+100.00%");
    await expectNoHorizontalOverflow(proPage);
    expect(await seriousViolations(proPage)).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test("a signal in the list opens on the chart, and the chart has a table", async ({ proPage }) => {
    await proPage.goto("/app/quantgrowth");
    const chart = proPage.getByTestId("wealth-signal-chart");
    await expect(chart.getByTestId("chart-count")).toContainText("2 bullish signals", { timeout: 20_000 });
    await proPage.getByRole("tab", { name: "Signals" }).click();
    await proPage.getByTestId("wealth-signals").getByRole("button", { name: /see on chart/i }).first().click();
    await expect(chart).toContainText("2 of 2");
    await expect(chart).toBeFocused();
    await expect(chart).toBeInViewport();
    await chart.getByRole("button", { name: "Show as table" }).click();
    await expect(chart.getByRole("row")).toHaveCount(3);
    await expectNoHorizontalOverflow(proPage);
    expect(await seriousViolations(proPage)).toEqual([]);
  });

  test("prices are refused to a signed-out visitor and for an unknown stock", async ({ proPage, playwright, baseURL }) => {
    await proPage.goto("/app/quantgrowth");
    const data = { symbol: "QPALPHA", start: "2016-01-01", end: "2025-12-31" };
    expect((await proPage.request.post("/api/wealth/chart", { data: { ...data, symbol: "NOPE" } })).status()).toBe(400);
    const out = await playwright.request.newContext({ baseURL });
    expect((await out.post("/api/wealth/chart", { data })).status()).toBe(401);
    await out.dispose();
  });
});
