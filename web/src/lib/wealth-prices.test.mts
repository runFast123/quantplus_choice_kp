// Unit tests for the prices behind QuantGrowth's signal chart: npm run test:unit
import assert from "node:assert/strict";
import { test } from "node:test";
import { wealthData } from "./wealth-fixture";
import { wealthPrices, type DayCandle } from "./wealth-prices";

const { index, packs } = wealthData();
const alpha = packs[0]; // 100 until 2020, 200 after; a 1:1 bonus on 3 Jun 2019; signals 31 Mar 2016 and 31 May 2018
const run = (candles: DayCandle[] = [], start = "2016-01-01", end = "2025-12-31") => wealthPrices(index.calendar, alpha, candles, start, end);
const candlesFrom = (from: string, price: (d: string) => number): DayCandle[] => index.calendar.filter((d) => d >= from).map((d) => ({ d, o: price(d), h: price(d) + 5, l: price(d) - 5, c: price(d) }));

test("closing prices before a bonus are divided by it, and nothing outside the plan's dates leaves", () => {
  const { days, candlesFrom: from, entries } = run();
  assert.equal(from, null);
  assert.deepEqual([days[0].d, days.at(-1)!.d], ["2016-01-01", "2025-12-31"]);
  const at = (d: string) => days.find((x) => x.d === d)!.c;
  assert.deepEqual([at("2019-05-31"), at("2019-06-03"), at("2020-01-01")], [50, 100, 200]);
  assert.deepEqual(entries, { "2016-04-01": 50, "2018-06-01": 50 });
  assert.deepEqual(Object.keys(run([], "2017-01-01", "2017-12-31").entries), []);
});

test("candles take over from their first day, and the closes before it meet them", () => {
  // The site's candles carry a demerger the closes don't know: 10 % lower before 2024.
  const { days, candlesFrom: from } = run(candlesFrom("2023-01-02", (d) => (d < "2024-01-01" ? 180 : 200)));
  assert.equal(from, "2023-01-02");
  const before = days.filter((x) => x.d < "2023-01-02");
  assert.equal(before.at(-1)!.c, 180);
  assert.equal(before.every((x) => x.o === undefined), true);
  assert.deepEqual(days.find((x) => x.d === "2023-01-02"), { d: "2023-01-02", c: 180, o: 180, h: 185, l: 175 });
  assert.equal(new Set(days.map((x) => x.d)).size, days.length);
});

test("a split one source has first keeps the candles, on their scale", () => {
  const { days, candlesFrom: from } = run(candlesFrom("2023-01-02", () => 10)); // 200 split 20 for 1, not in the closes yet
  assert.equal(from, "2023-01-02");
  assert.equal(days.filter((x) => x.d < "2023-01-02").at(-1)!.c, 10);
});

test("a one-day step is named, an ordinary day is not", () => {
  assert.deepEqual(run().steps, ["2019-06-03", "2020-01-01"]); // the made-up price doubles on both
  assert.deepEqual(run([], "2021-01-01").steps, []);
});

test("candles of another stock, or too few of them, are not used", () => {
  assert.equal(run(candlesFrom("2023-01-02", (d) => 100 + Number(d.slice(8)) * 5)).candlesFrom, null);
  assert.equal(run(candlesFrom("2025-12-20", () => 200)).candlesFrom, null);
});
