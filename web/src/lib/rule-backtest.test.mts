// Unit tests for the Backtest Lab's "Follow a rule" arithmetic: npm run test:unit
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { ruleBacktest } from "./rule-backtest";
import type { TradeLogRow } from "./trade-log";
import type { Candle } from "./types";

const dayOf = (i: number) => `2024-01-${String(i + 1).padStart(2, "0")}`;
const bars = (closes: number[]): Candle[] =>
  closes.map((c, i) => ({ ts: `${dayOf(i)}T00:00:00Z`, open: c, high: c, low: c, close: c, volume: 1 }));

function row(p: Partial<TradeLogRow> & { id: number }): TradeLogRow {
  return {
    strategy: "ma200_trend",
    signalTs: "",
    signalDay: "",
    signalPrice: null,
    entryDay: null,
    entryPrice: null,
    exitDay: null,
    exitPrice: null,
    open: false,
    resultPct: null,
    peakPct: null,
    peakDay: null,
    lowPct: null,
    lowDay: null,
    sessions: null,
    reason: null,
    milestone: null,
    journey: null,
    ...p,
  };
}

const near = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} vs ${b}`);

// Sessions d0..d7 (Jan 1..8).
const closes = [99, 100, 105, 110, 108, 105, 100, 100];
const A = row({ id: 1, entryDay: dayOf(1), entryPrice: 100, exitDay: dayOf(3), exitPrice: 110, resultPct: 10 });
const B = row({ id: 2, entryDay: dayOf(5), entryPrice: 105, exitDay: dayOf(7), exitPrice: 99.75, resultPct: -5 });

describe("ruleBacktest", () => {
  test("two closed trades (+10 %, -5 %) with a 0.5 % cost, rows newest first", () => {
    const r = ruleBacktest([B, A], bars(closes), { amount: 100000, costPct: 0.5 });
    assert.ok(r);
    const { curve, summary: s } = r;
    assert.equal(curve.length, 7); // d1..d7
    assert.equal(s.startDay, dayOf(1));
    assert.equal(s.endDay, dayOf(7));
    near(curve[0].value, 100000);
    near(curve[1].value, 105000); // in the trade at 105/100
    near(curve[2].value, 100000 * 1.1 * 0.995); // closed: 109,450
    near(curve[3].value, 109450); // cash between trades
    near(curve[5].value, (109450 * 100) / 105); // in the second trade
    const final = 100000 * 1.1 * 0.995 * 0.95 * 0.995;
    near(s.finalValue, final);
    near(s.totalPct, (final / 100000 - 1) * 100);
    // Buy and hold: 100,000 x 0.995 x close / 100.
    near(curve[0].hold, 99500);
    near(curve[1].hold, 99500 * 1.05);
    near(s.holdFinal, 99500);
    near(s.holdPct, -0.5);
    assert.equal(s.closed, 2);
    assert.equal(s.open, 0);
    assert.equal(s.won, 1);
    near(s.avgPct!, (9.45 + -5.475) / 2);
    near(s.bestPct!, 9.45);
    near(s.worstPct!, -5.475);
    near(s.investedPct, (6 / 7) * 100); // d1-d3 and d5-d7
    assert.deepEqual(r.trades.map((t) => t.id), [1, 2]);
    near(r.trades[0].valueAfter, 109450);
  });

  test("the biggest fall from a high", () => {
    const r = ruleBacktest([A, B], bars(closes), { amount: 100000, costPct: 0.5 })!;
    // High 109,450 on d3; low on d7 at the second trade's close.
    near(r.summary.maxDrawdownPct, (1 - r.summary.finalValue / 109450) * 100);
    near(r.summary.maxDrawdownPct, 5.475);
  });

  test("zero cost", () => {
    const r = ruleBacktest([A, B], bars(closes), { amount: 100000, costPct: 0 })!;
    near(r.summary.finalValue, 100000 * 1.1 * 0.95);
    near(r.summary.holdFinal, 100000);
    near(r.summary.bestPct!, 10);
    near(r.summary.worstPct!, -5);
  });

  test("an open trade is valued at the latest close with no exit cost", () => {
    const open = row({ id: 3, entryDay: dayOf(4), entryPrice: 108, open: true, resultPct: 3 });
    const r = ruleBacktest([open], bars([100, 100, 100, 100, 108, 110, 115, 120]), { amount: 100000, costPct: 0.5 })!;
    assert.equal(r.summary.open, 1);
    assert.equal(r.summary.closed, 0);
    assert.equal(r.summary.avgPct, null);
    assert.equal(r.summary.startDay, dayOf(4));
    near(r.summary.finalValue, (100000 * 120) / 108);
    assert.equal(r.trades[0].open, true);
    assert.equal(r.trades[0].exitDay, null);
    near(r.trades[0].resultPct, (120 / 108 - 1) * 100);
    near(r.summary.investedPct, 100);
    // Hold from d4: 100,000 x 0.995 x 120 / 108.
    near(r.summary.holdFinal, (99500 * 120) / 108);
  });

  test("no usable trades gives nothing", () => {
    assert.equal(ruleBacktest([], bars(closes), { amount: 100000, costPct: 0.5 }), null);
    const noEntry = row({ id: 4, entryDay: null, entryPrice: null, resultPct: 5 });
    assert.equal(ruleBacktest([noEntry], bars(closes), { amount: 100000, costPct: 0.5 }), null);
    assert.equal(ruleBacktest([A], [], { amount: 100000, costPct: 0.5 }), null);
    assert.equal(ruleBacktest([A], bars(closes), { amount: 0, costPct: 0.5 }), null);
  });

  test("rows without an entry are skipped, the rest still run", () => {
    const noEntry = row({ id: 4, entryDay: null, entryPrice: null, resultPct: 5 });
    const r = ruleBacktest([noEntry, A], bars(closes), { amount: 100000, costPct: 0 })!;
    assert.equal(r.trades.length, 1);
    near(r.summary.finalValue, 110000);
  });
});
