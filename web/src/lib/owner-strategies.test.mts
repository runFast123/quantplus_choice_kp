// Unit tests for the owner's strategy records priced today: npm run test:unit
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  breakoutOutcome,
  breakoutSummary,
  holdingToday,
  monthEndCloses,
  portfolioXirr,
  splitFactors,
  xirr,
  type BreakoutTrade,
  type CycleBuy,
  type CycleHolding,
} from "./owner-strategies";

const trade = (over: Partial<BreakoutTrade> = {}): BreakoutTrade => ({
  sym: "AAA", name: "Aaa", buy_date: "2026-03-02", buy: 100, stop: 80, high: 110, high_date: "2026-04-01", max_up: 10,
  rr: 0.5, success_date: null, stop_date: null, exit_date: null, loss_pct: null, status: "OPEN", ...over,
});

describe("breakoutOutcome", () => {
  test("a trade the file stopped keeps the file's loss, as a negative number", () => {
    const v = breakoutOutcome(trade({ stop_date: "2026-05-29", exit_date: "2026-06-01", loss_pct: 25.5, status: "SL_HIT" }), undefined);
    assert.equal(v.state, "sold");
    assert.equal(v.result, -25.5);
    assert.equal(v.soldOn, "2026-06-01");
    assert.equal(v.soldSinceFile, false);
  });

  test("a held trade is priced at today's close", () => {
    const v = breakoutOutcome(trade(), { last: 130, lastDay: "2026-11-25", factor: 1 });
    assert.equal(v.state, "held");
    assert.ok(Math.abs((v.result ?? 0) - 30) < 1e-9);
  });

  test("a month-end close below the stop after the file's date sells it there", () => {
    const v = breakoutOutcome(trade(), { last: 90, lastDay: "2026-11-25", factor: 1 }, [
      { day: "2026-08-31", close: 85 },
      { day: "2026-09-30", close: 78 },
    ]);
    assert.equal(v.state, "sold");
    assert.equal(v.soldOn, "2026-09-30");
    assert.equal(v.soldSinceFile, true);
    assert.ok(Math.abs((v.result ?? 0) + 22) < 1e-9);
  });

  test("+20 % reached after the file counts only before the stop", () => {
    const before = breakoutOutcome(trade(), { last: 125, lastDay: "2026-11-25", factor: 1 }, [], [{ day: "2026-09-10", high: 121 }]);
    assert.equal(before.reached20, true);
    assert.equal(before.reachedOn, "2026-09-10");
    assert.equal(before.reachedSinceFile, true);
    const after = breakoutOutcome(trade(), undefined, [{ day: "2026-08-31", close: 70 }], [{ day: "2026-09-10", high: 121 }]);
    assert.equal(after.reached20, false);
  });

  test("a split after the file's date rescales the buy and the stop", () => {
    // 1:2 split: the file's Rs 100 buy is Rs 50 in today's shares; Rs 60 today is +20 %.
    const v = breakoutOutcome(trade(), { last: 60, lastDay: "2026-11-25", factor: 2 }, [{ day: "2026-10-30", close: 45 }]);
    assert.equal(v.state, "held");
    assert.equal(v.stopNow, 40);
    assert.ok(Math.abs((v.result ?? 0) - 20) < 1e-9);
  });
});

test("breakoutSummary counts as the file does and as the money does", () => {
  const views = [
    breakoutOutcome(trade({ success_date: "2026-04-01", status: "SUCCESSFUL" }), { last: 140, lastDay: "x", factor: 1 }),
    breakoutOutcome(trade({ success_date: "2026-04-01", stop_date: "2026-06-30", loss_pct: 30, status: "SUCCESSFUL" }), undefined),
    breakoutOutcome(trade({ stop_date: "2026-05-29", loss_pct: 22, status: "SL_HIT" }), undefined),
    breakoutOutcome(trade(), { last: 101, lastDay: "x", factor: 1 }),
  ];
  const s = breakoutSummary(views);
  assert.equal(s.trades, 4);
  assert.equal(s.reached20, 2);
  assert.equal(s.madeMoney, 2);
  assert.equal(s.sold, 2);
  assert.equal(s.reachedThenStopped, 1);
  assert.equal(s.soldAvg, -26);
  assert.equal(s.soldWorst, -30);
  assert.equal(s.median, (-22 + 1) / 2);
});

test("monthEndCloses keeps the last session of each finished month", () => {
  const days = [
    { day: "2026-08-28", close: 1 },
    { day: "2026-08-31", close: 2 },
    { day: "2026-09-30", close: 3 },
    { day: "2026-10-01", close: 4 },
    { day: "2026-11-25", close: 5 },
  ];
  assert.deepEqual(monthEndCloses(days, "2026-11-26").map((d) => d.day), ["2026-08-31", "2026-09-30", "2026-10-01"]);
  assert.deepEqual(monthEndCloses(days, "2026-12-01").map((d) => d.day), ["2026-08-31", "2026-09-30", "2026-10-01", "2026-11-25"]);
});

test("splitFactors multiplies the actions after a day", () => {
  const f = splitFactors(
    [
      { symbol: "A", ex_date: "2026-08-01", factor: 2 },
      { symbol: "A", ex_date: "2026-09-01", factor: 2 },
      { symbol: "A", ex_date: "2026-10-01", factor: 5 },
      { symbol: "B", ex_date: "2026-09-15", factor: 1.5 },
    ],
    "2026-08-24",
  );
  assert.equal(f.get("A"), 10);
  assert.equal(f.get("B"), 1.5);
});

describe("xirr", () => {
  test("doubling in one year is 100 %", () => {
    const r = xirr([{ day: "2025-01-01", amount: -100 }, { day: "2026-01-01", amount: 200 }]);
    assert.ok(r != null && Math.abs(r - 100) < 1e-4);
  });
  test("10 % a year over two flows", () => {
    // 100 in on day 0 and 100 one year later; worth 100*1.1^2 + 100*1.1 two years in.
    const r = xirr([
      { day: "2024-01-01", amount: -100 },
      { day: "2024-12-31", amount: -100 },
      { day: "2025-12-31", amount: 100 * 1.1 ** (730 / 365) + 100 * 1.1 },
    ]);
    assert.ok(r != null && Math.abs(r - 10) < 1e-3);
  });
  test("no answer without money in and out", () => {
    assert.equal(xirr([{ day: "2025-01-01", amount: -100 }]), null);
    assert.equal(xirr([{ day: "2025-01-01", amount: 100 }, { day: "2026-01-01", amount: 100 }]), null);
  });
  test("portfolioXirr uses every Rs 1 lakh put in", () => {
    const buys = [{ date: "2025-01-01", amount: 100000 }] as CycleBuy[];
    const r = portfolioXirr(buys, 150000, "2026-01-01");
    assert.ok(r != null && Math.abs(r - 50) < 1e-4);
  });
});

test("holdingToday prices at today's close, keeps cash, and flags a big move", () => {
  const h = { qty: 100, cmp: 200, value: 20000, cash: 50, receivable: 150, issues: [] } as unknown as CycleHolding;
  const v = holdingToday(h, { last: 250, lastDay: "2026-11-25", factor: 1 });
  assert.equal(v.valueNow, 25000);
  assert.equal(v.totalNow, 25200);
  assert.equal(v.bigMove, false);
  assert.equal(holdingToday(h, { last: 90, lastDay: "x", factor: 1 }).bigMove, true);
  // After a 1:2 split the shares double and Rs 100 is the same price as Rs 200 before.
  const s = holdingToday(h, { last: 100, lastDay: "x", factor: 2 });
  assert.equal(s.qtyNow, 200);
  assert.equal(s.bigMove, false);
  const none = holdingToday(h, undefined);
  assert.equal(none.priced, false);
  assert.equal(none.valueNow, 20000);
});
