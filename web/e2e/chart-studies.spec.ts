import { expect, expectNoHorizontalOverflow, test } from "./helpers/fixtures";

/**
 * The Signals Chart's extra studies: EMA 20 and Bollinger Bands on the price, MACD and RSI in panels below it, and
 * your own price lines (kept in this browser). Set SHOT_DIR to save screenshots of the chart.
 */
test.describe("chart studies @chart @mobile", () => {
  test("MACD and RSI open panels; a drawn line stays after a reload and can be cleared", async ({ proPage }, info) => {
    await proPage.goto("/app/markets/TCS");
    await proPage.waitForLoadState("networkidle");
    const chart = proPage.getByTestId("price-chart");
    await expect(chart).toHaveAttribute("data-panes", "1");

    // Indicators: a menu of checkboxes that stays open while you tick; each one shown joins the key under the bar.
    await proPage.getByTestId("chart-studies-menu").click();
    for (const id of ["study-ema", "study-bands", "study-macd", "study-rsi"]) {
      const b = proPage.getByTestId(id);
      await b.check();
      await expect(b).toBeChecked();
    }
    await expect(proPage.getByTestId("chart-studies-menu")).toContainText(/Indicators\s*7/);
    await proPage.keyboard.press("Escape");
    await expect(proPage.getByTestId("study-ema")).toHaveCount(0);
    await expect(chart).toHaveAttribute("data-panes", "3");
    const key = proPage.getByTestId("chart-key");
    await expect(key.getByRole("button", { name: "Hide MACD" })).toBeVisible();
    // The key is the off switch: hiding RSI there closes its panel.
    await key.getByRole("button", { name: "Hide RSI 14" }).click();
    await expect(chart).toHaveAttribute("data-panes", "2");
    await proPage.getByTestId("chart-studies-menu").click();
    await proPage.getByTestId("study-rsi").check();
    await proPage.keyboard.press("Escape");
    await expect(chart).toHaveAttribute("data-panes", "3");
    await expect(chart).toHaveAttribute("aria-label", /with MACD, with RSI/);
    await expectNoHorizontalOverflow(proPage);
    if (process.env.SHOT_DIR) {
      await chart.screenshot({ path: `${process.env.SHOT_DIR}/studies-${info.project.name}.png` });
      await proPage.evaluate(() => document.documentElement.classList.add("dark"));
      await proPage.waitForTimeout(300);
      await chart.screenshot({ path: `${process.env.SHOT_DIR}/studies-${info.project.name}-dark.png` });
      await proPage.evaluate(() => document.documentElement.classList.remove("dark"));
    }

    // Draw a line: arm it, click the price panel's upper part.
    await proPage.evaluate(() => localStorage.removeItem("qp:chart-lines:TCS"));
    await proPage.getByTestId("draw-line").click();
    await expect(proPage.getByTestId("draw-line")).toHaveText("Click a price");
    await chart.scrollIntoViewIfNeeded();
    const box = (await chart.boundingBox())!;
    const [x, y] = [box.x + box.width * 0.4, box.y + 60];
    if (info.project.use.hasTouch) await proPage.touchscreen.tap(x, y);
    else await proPage.mouse.click(x, y);
    await expect(proPage.getByTestId("clear-lines")).toContainText("Your lines (1)");
    await expect(proPage.getByTestId("draw-line")).toHaveText("Line");
    await expect(chart).toHaveAttribute("aria-label", /your lines at ₹/);

    await proPage.reload();
    await expect(proPage.getByTestId("clear-lines")).toContainText("Your lines (1)");
    await proPage.getByTestId("clear-lines").click();
    await expect(proPage.getByTestId("clear-lines")).toHaveCount(0);
  });
});

/**
 * TradingView's Charting Library (ADR-071) is licensed and kept out of git, so this stands a small fake in for it: a
 * widget that asks our datafeed what the real one would (symbol, daily bars, marks) and writes the answers down.
 */
const FAKE_LIBRARY = `window.TradingView = { widget: function (o) {
  var el = o.container, d = o.datafeed, now = Math.floor(Date.now() / 1000);
  d.onReady(function () { d.resolveSymbol(o.symbol, function (info) {
    d.getBars(info, "1D", { from: now - 86400 * 4000, to: now + 86400 }, function (bars) {
      d.getMarks(info, now - 86400 * 4000, now + 86400, function (marks) {
        el.setAttribute("data-symbol", info.full_name);
        el.setAttribute("data-bars", String(bars.length));
        el.setAttribute("data-marks", String(marks.length));
        el.textContent = marks.map(function (m) { return m.label + " " + m.text; }).join("\\n");
      });
    });
  }); });
  this.remove = function () {};
} };`;

test.describe("TradingView library chart @chart", () => {
  test("hidden until installed; then fed our bars and the rules' signals under brand names", async ({ proPage }) => {
    await proPage.goto("/app/markets/TCS");
    await proPage.waitForLoadState("networkidle");
    await expect(proPage.getByRole("button", { name: "Signals Chart" })).toBeVisible();
    await expect(proPage.getByTestId("tv-library-toggle")).toHaveCount(0); // not installed here

    await proPage.route("**/charting_library/charting_library.standalone.js", (r) =>
      r.fulfill({ status: 200, contentType: "application/javascript", body: FAKE_LIBRARY }),
    );
    await proPage.reload();
    await proPage.getByTestId("tv-library-toggle").click();
    const chart = proPage.getByTestId("tv-library-chart");
    await expect(chart).toHaveAttribute("data-symbol", "NSE:TCS");
    expect(Number(await chart.getAttribute("data-bars"))).toBeGreaterThan(200);
    expect(Number(await chart.getAttribute("data-marks"))).toBeGreaterThan(0);
    await expect(chart).toContainText(/^[BE] /);
    await expect(chart).not.toContainText(/supertrend|rsi|sma|secular|200-day|kk/i); // brand names only (ADR-067)
  });
});
