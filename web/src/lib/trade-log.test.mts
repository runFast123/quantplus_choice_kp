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
    const signals = [sig("strong_trend", "buy", "2026-11-02", { close: 100, stop: 90 })];
    const [row] = buildTradeLog(signals, candles, "strong_trend");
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
    const signals = [sig("strong_trend", "buy", "2026-11-06", { close: 98 })];
    const [row] = buildTradeLog(signals, candles, "strong_trend");
    assert.equal(row.open, true);
    assert.equal(row.entryPrice, null);
    assert.equal(row.resultPct, null);
    assert.equal(row.peakPct, null);
  });

  test("the owner's-spec rules enter at the signal close (S), not the next open", () => {
    // Bedrock: bullish on the 2nd (close 100), closed on the 5th at 96 (under its stop 97): S = 100, E = 96
    const signals = [
      sig("ma200_trend", "buy", "2026-11-02", { close: 100, fill: 100, stop: 97 }),
      sig("ma200_trend", "exit", "2026-11-05", { close: 96, exit_price: 96, entry_fill: 100, pnl_pct: -4, result: "SWING_LOW", bars_held: 3 }),
    ];
    const [row] = buildTradeLog(signals, candles, "ma200_trend");
    assert.equal(row.open, false);
    assert.equal(row.entryDay, "2026-11-02");
    assert.equal(row.entryPrice, 100);
    assert.equal(row.exitPrice, 96);
    assert.equal(row.resultPct, -4);
    assert.equal(row.reason, "Safety level broken");
    assert.equal(row.sessions, 3);
    // the highest and lowest prices count only the sessions after the signal day (the 2nd's own high of 101 does not)
    assert.equal(row.peakPct, 13);
    assert.equal(row.lowPct, -5);
    // an open trade reads the latest close against S
    const [open] = buildTradeLog([sig("supertrend_breakout", "buy", "2026-11-03", { close: 103, fill: 103 })], candles, "supertrend_breakout");
    assert.equal(open.open, true);
    assert.equal(open.entryPrice, 103);
    assert.ok(Math.abs((open.resultPct ?? 0) - ((98 - 103) / 103) * 100) < 1e-9);
    // a signal on the latest session already has its entry: its close
    const [latest] = buildTradeLog([sig("supertrend_breakout", "buy", "2026-11-06", { close: 98, fill: 98 })], candles, "supertrend_breakout");
    assert.equal(latest.entryPrice, 98);
    assert.equal(latest.resultPct, 0);
  });

  test("long-term rules never close: every trade is open and none counts as a closed result", () => {
    const signals = [
      sig("secular_trend", "buy", "2026-11-02", { close: 100, fill: 100 }),
      sig("secular_trend", "buy", "2026-11-04", { close: 111, fill: 111 }),
      sig("secular_trend", "exit", "2026-11-05", { close: 96, exit_price: 96, entry_fill: 111, pnl_pct: -13, result: "STOP_HIT" }), // an old row: ignored
    ];
    const rows = buildTradeLog(signals, candles, "secular_trend");
    assert.equal(rows.length, 2);
    assert.ok(rows.every((r) => r.open && r.exitDay == null && r.reason == null));
    assert.deepEqual(rows.map((r) => r.entryPrice), [111, 100]);
    const s = summarizeTradeLog(rows);
    assert.equal(s.closed, 0);
    assert.equal(s.open, 2);
    assert.equal(s.avgPct, null);
  });

  test("Trend Strength trades overlap: each exit closes the entry it names, and a trade stays open until its own exit", () => {
    const signals = [
      sig("ma200_trend", "buy", "2026-11-02", { close: 100, fill: 100, stop: 97 }),
      sig("ma200_trend", "buy", "2026-11-03", { close: 103, fill: 103, stop: 98 }),
      sig("ma200_trend", "buy", "2026-11-04", { close: 111, fill: 111, stop: 105 }),
      // the SECOND entry closes first, the first one a session later; neither exit pairs with the entry before it
      sig("ma200_trend", "exit", "2026-11-05", { close: 96, exit_price: 96, entry_fill: 103, pnl_pct: -6.8, result: "SWING_LOW", entry_day: "2026-11-03", bars_held: 2 }),
      sig("ma200_trend", "exit", "2026-11-06", { close: 98, exit_price: 98, entry_fill: 100, pnl_pct: -2, result: "SWING_LOW", entry_day: "2026-11-02", bars_held: 4 }),
    ];
    const rows = buildTradeLog(signals, candles, "ma200_trend");
    assert.deepEqual(rows.map((r) => r.signalDay), ["2026-11-04", "2026-11-03", "2026-11-02"]);
    const [third, second, first] = rows;
    assert.equal(third.open, true);
    assert.equal(third.exitDay, null);
    assert.equal(second.open, false);
    assert.equal(second.exitDay, "2026-11-05");
    assert.equal(second.resultPct, -6.8);
    assert.equal(first.open, false);
    assert.equal(first.exitDay, "2026-11-06");
    assert.equal(first.resultPct, -2);
    const sum = summarizeTradeLog(rows);
    assert.equal(sum.closed, 2);
    assert.equal(sum.open, 1);
    assert.equal(sum.worstPct, -6.8);
  });

  test("two exits on one close go to their own entries; an exit naming no known entry closes nothing", () => {
    const secondLater = (day: string) => new Date(Date.parse(at(day)) + 1000).toISOString();
    const x2 = { ...sig("ma200_trend", "exit", "2026-11-05", { close: 96, exit_price: 96, entry_fill: 103, pnl_pct: -6.8, result: "SWING_LOW", entry_day: "2026-11-03" }), generated_at: secondLater("2026-11-05") };
    const signals = [
      sig("ma200_trend", "buy", "2026-11-02", { close: 100, fill: 100, stop: 97 }),
      sig("ma200_trend", "buy", "2026-11-03", { close: 103, fill: 103, stop: 98 }),
      sig("ma200_trend", "exit", "2026-11-05", { close: 96, exit_price: 96, entry_fill: 100, pnl_pct: -4, result: "SWING_LOW", entry_day: "2026-11-02" }),
      x2,
      sig("ma200_trend", "exit", "2026-11-06", { close: 98, exit_price: 98, entry_fill: 50, pnl_pct: 96, result: "SWING_LOW", entry_day: "2026-10-01" }),
    ];
    const rows = buildTradeLog(signals, candles, "ma200_trend");
    assert.deepEqual(rows.map((r) => [r.signalDay, r.exitDay, r.resultPct]), [
      ["2026-11-03", "2026-11-05", -6.8],
      ["2026-11-02", "2026-11-05", -4],
    ]);
    assert.ok(rows.every((r) => !r.open));
  });

  test("a Trend Strength exit stored before the link existed still closes the entry right before it", () => {
    const signals = [
      sig("ma200_trend", "buy", "2026-11-02", { close: 100, fill: 100, stop: 97 }),
      sig("ma200_trend", "exit", "2026-11-05", { close: 96, exit_price: 96, entry_fill: 100, pnl_pct: -4, result: "SWING_LOW" }),
    ];
    const [row] = buildTradeLog(signals, candles, "ma200_trend");
    assert.equal(row.open, false);
    assert.equal(row.resultPct, -4);
  });

  test("a rule whose trades do not overlap still reads an earlier entry without an exit as not open", () => {
    const signals = [
      sig("supertrend_breakout", "buy", "2026-11-02", { close: 100, fill: 100 }),
      sig("supertrend_breakout", "buy", "2026-11-04", { close: 111, fill: 111 }),
    ];
    const rows = buildTradeLog(signals, candles, "supertrend_breakout");
    assert.deepEqual(rows.map((r) => r.open), [true, false]);
  });

  test("the IST day of a UTC timestamp", () => {
    assert.equal(istDay("2026-11-19T18:30:00.000Z"), "2026-11-20");
  });
});

describe("summarizeTradeLog", () => {
  test("closed trades only; open ones counted apart", () => {
    const signals = [
      sig("strong_trend", "buy", "2026-11-02", { close: 100 }),
      sig("strong_trend", "exit", "2026-11-04", { entry_fill: 102, exit_price: 111, pnl_pct: 8.82, result: "REVIEW_60" }),
      sig("strong_trend", "buy", "2026-11-05", { close: 96 }),
    ];
    const s = summarizeTradeLog(buildTradeLog(signals, candles, "strong_trend"));
    assert.equal(s.closed, 1);
    assert.equal(s.won, 1);
    assert.equal(s.avgPct, 8.82);
    assert.equal(s.open, 1);
  });
});

describe("signal journey (from the signal day, apart from the rule's entry record)", () => {
  // S 500 on the signal day; the sessions after it reach a high of 725 and a low of 475 and close at 650.
  const jc = [
    candle("2026-11-02", 498, 505, 495, 500),
    candle("2026-11-03", 500, 560, 475, 520),
    candle("2026-11-04", 520, 725, 600, 700),
    candle("2026-11-05", 700, 700, 640, 650),
  ];
  // NIFTY 500 +8 % over the same days.
  const bench = [
    candle("2026-11-02", 1000, 1000, 1000, 1000),
    candle("2026-11-03", 1000, 1000, 1000, 1030),
    candle("2026-11-04", 1000, 1000, 1000, 1060),
    candle("2026-11-05", 1000, 1000, 1000, 1080),
  ];
  const near = (a: number | null | undefined, b: number) => assert.ok(a != null && Math.abs(a - b) < 1e-9, `${a} vs ${b}`);

  test("the spec example: +30 %, peak +45 %, low -5 %, 10.34 % under the peak, +22 points over the index", () => {
    const [row] = buildTradeLog([sig("strong_trend", "buy", "2026-11-02", { close: 500 })], jc, "strong_trend", bench);
    const j = row.journey!;
    assert.equal(j.signalPrice, 500);
    assert.equal(j.nowPrice, 650);
    assert.equal(j.nowDay, "2026-11-05");
    near(j.returnPct, 30);
    assert.equal(j.highPrice, 725);
    assert.equal(j.highDay, "2026-11-04");
    near(j.peakPct, 45);
    assert.equal(j.lowPrice, 475);
    assert.equal(j.lowDay, "2026-11-03");
    near(j.lowPct, -5);
    assert.equal(Number(j.belowPeakPct.toFixed(2)), 10.34);
    assert.equal(j.ageDays, 3);
    near(j.benchmarkPct, 8);
    near(j.relativePts, 22);
  });

  test("the signal day's own range does not count; H and L start at S", () => {
    // The signal day's own high (900) and low (100) are ignored; the next session stays at 500, so H and L stay at S.
    const flat = [candle("2026-11-02", 500, 900, 100, 500), candle("2026-11-03", 500, 500, 500, 500)];
    const j = buildTradeLog([sig("strong_trend", "buy", "2026-11-02", { close: 500 })], flat, "strong_trend")[0].journey!;
    assert.equal(j.highPrice, 500);
    assert.equal(j.lowPrice, 500);
    assert.equal(j.highDay, "2026-11-02");
    assert.equal(j.belowPeakPct, 0);
    assert.equal(j.peakPct, 0);
    assert.equal(j.lowPct, 0);
  });

  test("at the peak the distance under it is 0", () => {
    const up = [candle("2026-11-02", 100, 100, 100, 100), candle("2026-11-03", 100, 120, 100, 120)];
    const j = buildTradeLog([sig("strong_trend", "buy", "2026-11-02", { close: 100 })], up, "strong_trend")[0].journey!;
    near(j.belowPeakPct, 0);
    near(j.returnPct, 20);
  });

  test("once closed it is frozen at the bearish signal day: E is that day's close, later sessions do not count", () => {
    const signals = [
      sig("strong_trend", "buy", "2026-11-02", { close: 500 }),
      sig("strong_trend", "exit", "2026-11-04", { entry_fill: 500, exit_price: 690, pnl_pct: 38, result: "ST_RED" }),
    ];
    const [row] = buildTradeLog(signals, jc, "strong_trend", bench);
    const j = row.journey!;
    assert.equal(row.open, false);
    assert.equal(j.nowDay, "2026-11-04");
    assert.equal(j.nowPrice, 700); // the close on the bearish day, not the exit fill and not the later 650
    near(j.returnPct, 40);
    assert.equal(j.highPrice, 725);
    assert.equal(j.lowPrice, 475);
    assert.equal(j.ageDays, 2);
    near(j.benchmarkPct, 6);
    near(j.relativePts, 34);
    // The rule's own record is untouched by it.
    assert.equal(row.resultPct, 38);
  });

  test("no benchmark closes: the index figures are null", () => {
    const j = buildTradeLog([sig("strong_trend", "buy", "2026-11-02", { close: 500 })], jc, "strong_trend")[0].journey!;
    assert.equal(j.benchmarkPct, null);
    assert.equal(j.relativePts, null);
  });

  test("a signal whose day is not in the candles, or a trade with no stored close, has no journey", () => {
    const none = buildTradeLog([sig("strong_trend", "buy", "2026-10-01", { close: 500 })], jc, "strong_trend")[0];
    assert.equal(none.journey, null);
    const rows = buildTradeLog(
      [sig("rsi_dip", "buy", "2026-11-02", { fill: 100, close: 100 }), sig("rsi_dip", "buy", "2026-11-04", { fill: 103, close: 103 })],
      jc,
      "rsi_dip",
    );
    assert.equal(rows[1].journey, null);
  });

  test("a dip trade's signal day is its setup day", () => {
    const [row] = buildTradeLog([sig("kk_dip", "buy", "2026-11-03", { fill: 510, close: 510, signal_day: "2026-11-02" })], jc, "kk_dip");
    assert.equal(row.journey!.signalPrice, 500);
  });
});

describe("summarizeTradeLog median", () => {
  test("the median of the closed results", () => {
    const signals = [
      sig("strong_trend", "buy", "2026-11-02", { close: 100 }),
      sig("strong_trend", "exit", "2026-11-03", { entry_fill: 100, exit_price: 110, pnl_pct: 10, result: "REVIEW_60" }),
      sig("strong_trend", "buy", "2026-11-04", { close: 100 }),
      sig("strong_trend", "exit", "2026-11-05", { entry_fill: 100, exit_price: 101, pnl_pct: 1, result: "REVIEW_60" }),
      sig("strong_trend", "buy", "2026-11-06", { close: 100 }),
    ];
    const s = summarizeTradeLog(buildTradeLog(signals, candles, "strong_trend"));
    assert.equal(s.closed, 2);
    assert.equal(s.medianPct, 5.5);
    assert.equal(summarizeTradeLog([]).medianPct, null);
  });
});
