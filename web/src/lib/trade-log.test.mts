// Unit tests for the signal words and the stock page's Trade logs: npm run test:unit
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { RULE_KEYS } from "./rules";
import { BEARISH, BULLISH, MILESTONES, closeReason, milestoneNames, milestoneReached, signalWord } from "./signal-words";
import { buildTradeLog, istDay, summarizeTradeLog } from "./trade-log";
import type { Candle, Signal } from "./types";

// Candles and signals are stamped at IST midnight, stored in UTC (18:30 the day before).
const at = (day: string) => new Date(`${day}T00:00:00+05:30`).toISOString();
const candle = (day: string, open: number, high: number, low: number, close: number): Candle => ({ ts: at(day), open, high, low, close, volume: 1 });
let nextId = 1;
const sig = (strategy: string, type: "buy" | "exit", day: string, payload: Signal["payload"]): Signal => ({
  id: nextId++,
  symbol: "QPTEST",
  exchange: "NSE",
  strategy,
  signal_type: type,
  payload,
  generated_at: at(day),
});

const candles = [
  candle("2026-11-02", 100, 101, 99, 100),
  candle("2026-11-03", 102, 104, 101, 103), // entry at this open for a trend rule signalled on the 2nd
  candle("2026-11-04", 103, 112, 102, 111),
  candle("2026-11-05", 111, 113, 95, 96),
  candle("2026-11-06", 96, 99, 94, 98),
];

describe("signal words", () => {
  test("opening signals are bullish, everything that closes one is bearish", () => {
    assert.equal(signalWord("buy"), BULLISH);
    assert.equal(signalWord("exit"), BEARISH);
    assert.equal(signalWord("cover"), BEARISH);
  });

  test("every rule in use names its three milestones, all different", () => {
    for (const k of RULE_KEYS) {
      assert.equal(MILESTONES[k].length, 3, k);
      assert.equal(new Set(MILESTONES[k]).size, 3, k);
    }
    assert.deepEqual(milestoneNames("kk_breakout"), ["Pulse 1", "Pulse 2", "Pulse 3"]);
  });

  test("the highest milestone reached, none under the first step", () => {
    assert.equal(milestoneReached("strong_trend", 4.99), null);
    assert.deepEqual(milestoneReached("strong_trend", 5), { name: "Ridge", step: 5 });
    assert.deepEqual(milestoneReached("strong_trend", 12), { name: "Crest", step: 10 });
    assert.deepEqual(milestoneReached("kk_dip", 25), { name: "Vault", step: 20 });
    assert.equal(milestoneReached("kk_dip", null), null);
  });

  test("close reasons never say target", () => {
    assert.equal(closeReason("STOP_HIT"), "Safety stop");
    assert.equal(closeReason("ST_RED"), "Trend turned down");
    assert.ok(!/target/i.test(closeReason("TARGET_2_HIT") ?? ""));
    assert.equal(closeReason(null), null);
  });
});

describe("buildTradeLog", () => {
  test("a closed trend trade: stored result, entry fill, extremes from the entry session to the close", () => {
    const signals = [
      sig("strong_trend", "buy", "2026-11-02", { close: 100, stop: 90 }),
      sig("strong_trend", "exit", "2026-11-05", { entry_fill: 102, exit_price: 96, pnl_pct: -5.88, result: "STOP_HIT", bars_held: 3 }),
    ];
    const [row] = buildTradeLog(signals, candles, "strong_trend");
    assert.equal(row.open, false);
    assert.equal(row.signalDay, "2026-11-02");
    assert.equal(row.entryDay, "2026-11-03");
    assert.equal(row.entryPrice, 102);
    assert.equal(row.exitDay, "2026-11-05");
    assert.equal(row.exitPrice, 96);
    assert.equal(row.resultPct, -5.88);
    assert.equal(row.sessions, 3);
    assert.equal(row.reason, "Safety stop");
    // Highest high 113 and lowest low 95, both on the 5th; the 6th (after the close) does not count.
    assert.ok(Math.abs((row.peakPct ?? 0) - ((113 - 102) / 102) * 100) < 1e-9);
    assert.equal(row.peakDay, "2026-11-05");
    assert.ok(Math.abs((row.lowPct ?? 0) - ((95 - 102) / 102) * 100) < 1e-9);
    assert.equal(row.milestone, "Crest"); // +10.8% passes the 5% and 10% steps
  });

  test("an open trend trade enters at the next open and reads the latest close", () => {
    const signals = [sig("ma200_trend", "buy", "2026-11-02", { close: 100, stop: 90 })];
    const [row] = buildTradeLog(signals, candles, "ma200_trend");
    assert.equal(row.open, true);
    assert.equal(row.entryPrice, 102);
    assert.equal(row.exitDay, null);
    assert.ok(Math.abs((row.resultPct ?? 0) - ((98 - 102) / 102) * 100) < 1e-9);
    assert.equal(row.sessions, 4);
    assert.equal(row.reason, null);
  });

  test("a dip trade enters at its fill in its own session and shows the setup day", () => {
    const signals = [sig("kk_dip", "buy", "2026-11-03", { fill: 101.5, close: 101.5, signal_close: 104, signal_day: "2026-11-02" })];
    const [row] = buildTradeLog(signals, candles, "kk_dip");
    assert.equal(row.signalDay, "2026-11-02");
    assert.equal(row.signalPrice, 104);
    assert.equal(row.entryDay, "2026-11-03");
    assert.equal(row.entryPrice, 101.5);
  });

  test("newest first, other rules ignored, and a bullish signal with no stored close is not open", () => {
    const signals = [
      sig("rsi_dip", "buy", "2026-11-02", { fill: 100, close: 100 }),
      sig("rsi_dip", "buy", "2026-11-04", { fill: 103, close: 103 }),
      sig("kk_dip", "buy", "2026-11-04", { fill: 103, close: 103 }),
    ];
    const rows = buildTradeLog(signals, candles, "rsi_dip");
    assert.equal(rows.length, 2);
    assert.equal(rows[0].signalDay, "2026-11-04");
    assert.equal(rows[0].open, true);
    assert.equal(rows[1].open, false);
    assert.equal(rows[1].resultPct, null);
  });

  test("a signal on the latest session waits for its entry", () => {
    const signals = [sig("supertrend_breakout", "buy", "2026-11-06", { close: 98 })];
    const [row] = buildTradeLog(signals, candles, "supertrend_breakout");
    assert.equal(row.open, true);
    assert.equal(row.entryPrice, null);
    assert.equal(row.resultPct, null);
    assert.equal(row.peakPct, null);
  });

  test("the IST day of a UTC timestamp", () => {
    assert.equal(istDay("2026-11-19T18:30:00.000Z"), "2026-11-20");
  });
});

describe("summarizeTradeLog", () => {
  test("closed trades only; open ones counted apart", () => {
    const signals = [
      sig("sma_trend", "buy", "2026-11-02", { close: 100 }),
      sig("sma_trend", "exit", "2026-11-04", { entry_fill: 102, exit_price: 111, pnl_pct: 8.82, result: "REVIEW_60" }),
      sig("sma_trend", "buy", "2026-11-05", { close: 96 }),
    ];
    const s = summarizeTradeLog(buildTradeLog(signals, candles, "sma_trend"));
    assert.equal(s.closed, 1);
    assert.equal(s.won, 1);
    assert.equal(s.avgPct, 8.82);
    assert.equal(s.open, 1);
  });
});
