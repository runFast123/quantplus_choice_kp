import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { barsBetween, dayStartMs, makeDatafeed, signalMarks } from "./tv-datafeed";

const c = (ts: string, close: number) => ({ ts, open: close, high: close + 1, low: close - 1, close, volume: 1000 });
const candles = [c("2026-12-01T00:00:00+05:30", 100), c("2026-12-02T00:00:00+05:30", 102), c("2026-12-03T00:00:00+05:30", 101)];
const s = (d: string) => Date.UTC(2026, 11, Number(d)) / 1000;

describe("TradingView library datafeed", () => {
  test("a candle's day is its date in India, at 00:00 UTC", () => {
    assert.equal(dayStartMs("2026-12-02T18:30:00Z"), Date.UTC(2026, 11, 3)); // IST midnight of 3 Dec
    assert.equal(dayStartMs("2026-12-03T00:00:00Z"), Date.UTC(2026, 11, 3));
  });

  test("bars in the window, and noData once nothing is older", () => {
    const mid = barsBetween(candles, s("2"), s("4"));
    assert.deepEqual(mid.bars.map((b) => b.close), [102, 101]);
    assert.equal(mid.noData, false);
    assert.deepEqual(barsBetween(candles, s("20") - 86400 * 40, s("1")), { bars: [], noData: true });
  });

  test("signals become B/E marks with the brand name and the result", () => {
    const marks = signalMarks(
      [
        { ts: "2026-12-01T00:00:00+05:30", kind: "buy", label: "Apex buy", price: 100, strategy: "strong_trend" },
        { ts: "2026-12-03T00:00:00+05:30", kind: "exit", label: "Apex exit", price: 101, pnlPct: -1.25, strategy: "strong_trend" },
      ],
      s("1"),
      s("4"),
    );
    assert.equal(marks.length, 2);
    assert.deepEqual([marks[0].label, marks[0].color, marks[0].time], ["B", "green", s("1")]);
    assert.equal(marks[0].text, "Apex buy at ₹100.00");
    assert.deepEqual([marks[1].label, marks[1].color], ["E", "red"]);
    assert.equal(marks[1].text, "Apex exit at ₹101.00 −1.25%");
    assert.equal(signalMarks([{ ts: "2026-12-01T00:00:00+05:30", kind: "buy", label: "x" }], s("2"), s("4")).length, 0);
  });

  test("the feed answers the library's calls from the page's data", async () => {
    const feed = makeDatafeed({ symbol: "TCS", exchange: "NSE", candles, markers: [] });
    const info = await new Promise<Record<string, unknown>>((r) => feed.resolveSymbol("TCS", r as never));
    assert.equal(info.full_name, "NSE:TCS");
    assert.equal(info.has_intraday, false);
    let got: number[] = [];
    feed.getBars(info, "1D", { from: s("1"), to: s("4") }, (bars) => (got = bars.map((b) => b.close)));
    assert.deepEqual(got, [100, 102, 101]);
  });
});
