// Unit tests for QuantGrowth's signal chart helpers: npm run test:unit
import assert from "node:assert/strict";
import { test } from "node:test";
import { focusWindow, indexAtOrBefore, nearestPoint, planOutcome, rangeWindow } from "./wealth-chart-view";
import { wealthData } from "./wealth-fixture";
import { runWealth } from "./wealth-report";

const { index, packs } = wealthData();
const { view } = runWealth(index, packs, { symbols: ["QPALPHA"], start: "2016-01-01", end: "2025-12-31", monthlySip: 10_000, sipDay: 1, reserveYield: 0, reservePrice: 1000, creditEveryDays: 7, feeBps: 0, reinvestDividends: true });
const dates = index.calendar;

test("a date lands on its own day, or the one before", () => {
  const days = ["2020-01-01", "2020-01-02", "2020-01-06"];
  assert.equal(indexAtOrBefore(days, "2020-01-02"), 1);
  assert.equal(indexAtOrBefore(days, "2020-01-04"), 1);
  assert.equal(indexAtOrBefore(days, "2019-01-01"), 0);
  assert.equal(indexAtOrBefore(days, "2021-01-01"), 2);
});

test("ranges count back from the last day", () => {
  assert.deepEqual(rangeWindow(dates, "All"), { from: -0.5, to: dates.length - 0.5 });
  assert.equal(dates[rangeWindow(dates, "1Y").from + 0.5], "2024-12-31");
  assert.ok(dates[rangeWindow(dates, "5Y").from + 0.5] >= "2020-12-31");
});

test("a signal's window holds it and its following period, inside the chart", () => {
  const w = focusWindow(dates, "2016-03-31", "2018-05-31");
  assert.ok(w.from < dates.indexOf("2016-03-31") && w.to > dates.indexOf("2018-05-31"));
  const end = focusWindow(dates, "2018-05-31", "2030-01-01");
  assert.equal(end.to, dates.length - 0.5);
});

test("only a point within reach is picked", () => {
  const points = [{ x: 10, y: 10 }, { x: 40, y: 10 }];
  assert.equal(nearestPoint(points, 30, 12), points[1]);
  assert.equal(nearestPoint(points, 100, 100), null);
});

test("what the plan did with each signal", () => {
  assert.deepEqual(planOutcome(view.trades, "QPALPHA", "2016-03-31"), { kind: "bought", shares: 400, spent: 40_000, price: 100 });
  assert.deepEqual(planOutcome(view.trades, "QPALPHA", "2017-01-01"), { kind: "none" });
  const skipped = { ...view.trades[0], kind: "skipped" as const, target: 0, note: "Not enough for one share" };
  assert.deepEqual(planOutcome([skipped], "QPALPHA", "2016-03-31"), { kind: "skipped", why: "money" });
  assert.deepEqual(planOutcome([{ ...skipped, target: 50 }], "QPALPHA", "2016-03-31"), { kind: "skipped", why: "share" });
});
