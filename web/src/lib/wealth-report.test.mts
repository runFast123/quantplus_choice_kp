// Unit tests for Wealth Creation's reports: npm run test:unit
import assert from "node:assert/strict";
import { test } from "node:test";
import { wealthData } from "../../e2e/helpers/wealth-data";
import { MAX_WEALTH_STOCKS, WEALTH_FILES, levelsDrawdown, parseLevels, ratioText, runWealth, toCsv, tradesCsv, wealthCsv, type WealthInputs } from "./wealth-report";

const { index, packs } = wealthData();
const plan: WealthInputs = { symbols: ["QPALPHA", "QPBETA"], start: "2016-01-01", end: "2025-12-31", monthlySip: 10_000, sipDay: 1, reserveYield: 0, reservePrice: 1000, creditEveryDays: 7, feeBps: 0, reinvestDividends: true };
const { view, result } = runWealth(index, packs, plan);

test("a plan worked out by hand: instalments, signal purchases, a dividend and a bonus", () => {
  // Jan to 1 Apr 2016 = 4 instalments = 40,000 buys 400 at 100. 2 a share on 1 Jun 2017 = 800 buys 8.
  // May 2016 to 1 Jun 2018 = 26 instalments = 260,000 buys 2,600. 3,008 double in the bonus: 6,016 at 200.
  const alpha = view.stocks[0];
  assert.equal(alpha.shares, 6016);
  assert.equal(alpha.value, 1_203_200);
  assert.equal(alpha.signalSpent, 300_000);
  assert.equal(alpha.dividendSpent, 800);
  assert.equal(view.summary.instalments, 120);
  assert.equal(view.summary.paidIn, 1_200_000);
  assert.equal(view.summary.reserve, 900_000);
  assert.equal(view.summary.wealth, 2_103_200);
  assert.equal(view.summary.profit, 903_200);
  assert.equal(view.stocks[1].status, "none");
  assert.deepEqual(view.checks.filter((c) => !c.ok), []);
});

test("the stock ledger carries before, change, after and running totals", () => {
  assert.deepEqual(view.trades.map((t) => [t.date, t.kind, t.sharesBefore, t.change, t.sharesAfter, t.spent, t.dividend, t.ratio, t.signalSpent, t.dividendSpent, t.dividendCash]), [
    ["2016-04-01", "bought", 0, 400, 400, 40_000, null, null, 40_000, 0, 0],
    ["2017-06-01", "dividend", 400, 0, 400, null, 800, null, 40_000, 0, 800],
    ["2017-06-02", "reinvested", 400, 8, 408, 800, null, null, 40_000, 800, 0],
    ["2018-06-01", "bought", 408, 2600, 3008, 260_000, null, null, 300_000, 800, 0],
    ["2019-06-03", "bonus", 3008, 3008, 6016, null, null, "1 for 1", 300_000, 800, 0],
  ]);
  assert.equal(view.trades[0].signalDate, "2016-03-31");
  assert.deepEqual(view.trades[2].exDates, ["2017-06-01"]);
  assert.equal(view.trades[4].exDate, "2019-06-03");
  assert.equal(view.trades[1].holdingValue, 40_000);
});

test("yearly instalments, chart ends and signal figures", () => {
  assert.equal(view.years.length, 10);
  assert.ok(view.years.every((y) => y.instalments === 12 && y.paidIn === 120_000));
  assert.ok(view.chart.length <= 422);
  assert.equal(view.chart.at(-1)!.date, "2025-12-31");
  assert.equal(view.chart.at(-1)!.wealth, 2_103_200);
  assert.equal(view.signals.all.signals, 2);
  assert.equal(view.signals.all.completed, 1); // the last one is still running
  assert.equal(view.signals.perStock[1].signals, 0);
  const late = runWealth(index, packs, { ...plan, start: "2017-01-02" }).view;
  assert.equal(late.signals.all.signals, 1);
});

test("dividends stay in cash when reinvesting is off, also when the ex-date was not a trading day", () => {
  const sunday = packs.map((p) => ({ ...p, actions: p.actions.map((a) => (a.kind === "dividend" ? { ...a, date: "2017-06-04" } : a)) }));
  const off = runWealth(index, sunday, { ...plan, reinvestDividends: false }).view;
  assert.equal(off.dividends.waiting, 800);
  assert.equal(off.dividends.purchases, 0);
  const on = runWealth(index, sunday, plan).view;
  assert.equal(on.dividends.shares, 8);
});

test("inputs that can't be used are refused in plain words", () => {
  assert.throws(() => runWealth(index, packs, { ...plan, symbols: ["NOPE"] }), /isn't in this data/);
  assert.throws(() => runWealth(index, packs, { ...plan, start: "2016-01-02", end: "2016-01-03" }), /no trading day/);
  assert.ok(MAX_WEALTH_STOCKS >= 10);
});

test("every download has its rows, full precision, and no cell a spreadsheet would run", () => {
  const rows = (f: (typeof WEALTH_FILES)[number]) => wealthCsv({ view, result }, f).trimEnd().split("\r\n").length - 1;
  assert.deepEqual(WEALTH_FILES.map(rows), [5, 2, result.days.length, result.events.length, 120, 2, 2]);
  assert.equal(tradesCsv(view.trades.slice(0, 1)).trimEnd().split("\r\n").length, 2);
  assert.equal(toCsv([["a", (x: string) => x], ["b", () => 0.1 + 0.2], ["c", () => null]], ["=1+1", 'say "hi", you']), 'a,b,c\r\n\'=1+1,0.30000000000000004,\r\n"say ""hi"", you",0.30000000000000004,\r\n');
});

test("ratios read as people write them", () => {
  assert.equal(ratioText("bonus", 2), "1 for 1");
  assert.equal(ratioText("bonus", 1.5), "1 for 2");
  assert.equal(ratioText("split", 5), "5 for 1");
});

test("a fund's file: headings, date orders, and mistakes named by line", () => {
  assert.deepEqual(parseLevels('\uFEFFDate,Level\r\n2024-01-01,100.5\r\n02-01-2024,"1,234.5"\r\n'), { ok: true, levels: { "2024-01-01": 100.5, "2024-01-02": 1234.5 } });
  for (const [text, want] of [["2024-01-01,100\n2024-01-01,101", /twice/], ["d,l\n2024-02-31,5", /Line 2/], ["2024-01-01,100,105", /Line 1/], ["2024-01-01,0", /Line 1/], ["date,level", /no dates/]] as const) {
    const r = parseLevels(text);
    assert.ok(!r.ok && want.test(r.error), text);
  }
  assert.equal(levelsDrawdown({ a: 1, "2024-01-01": 100, "2024-01-02": 80, "2024-01-03": 120 }, "2024-01-01", "2024-01-03"), 80 / 100 - 1);
  assert.equal(levelsDrawdown({}, "2024-01-01", "2024-01-03"), null);
});
