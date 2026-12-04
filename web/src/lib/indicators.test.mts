import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { bollinger, ema, macd, rsi } from "./indicators";

const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} vs ${b}`);

describe("chart indicators", () => {
  test("EMA starts at the simple average, then weights the newest close", () => {
    const e = ema([1, 2, 3, 4, 5], 3);
    assert.deepEqual(e.slice(0, 2), [null, null]);
    close(e[2]!, 2); // (1 + 2 + 3) / 3
    close(e[3]!, 3); // 4 × 0.5 + 2 × 0.5
    close(e[4]!, 4);
  });

  test("Bollinger Bands: a flat price has bands on the average", () => {
    const b = bollinger(Array(25).fill(100), 20, 2);
    assert.equal(b.mid[18], null);
    close(b.mid[19]!, 100);
    close(b.upper[24]!, 100);
    close(b.lower[24]!, 100);
    const w = bollinger([1, 2, 3, 4, 5], 5, 2); // σ of 1..5 = √2
    close(w.upper[4]!, 3 + 2 * Math.SQRT2);
  });

  test("MACD: rising prices put the line above zero; the histogram is line − signal", () => {
    const up = Array.from({ length: 60 }, (_, i) => 100 + i);
    const m = macd(up);
    assert.equal(m.line[24], null);
    assert.ok(m.line[59]! > 0);
    close(m.hist[59]!, m.line[59]! - m.signal[59]!);
  });

  test("RSI: only gains is 100, only losses is 0, between otherwise", () => {
    const up = Array.from({ length: 20 }, (_, i) => i);
    assert.equal(rsi(up)[19], 100);
    const down = up.map((x) => 20 - x);
    assert.equal(rsi(down)[19], 0);
    const mixed = [44, 44.3, 44.1, 43.6, 44.3, 44.8, 45.1, 45.4, 45.8, 46, 45.9, 46.2, 45.6, 46.3, 46.3, 46];
    const r = rsi(mixed)[15]!;
    assert.ok(r > 50 && r < 80, String(r));
    assert.equal(rsi([1, 2, 3])[2], null);
  });
});
