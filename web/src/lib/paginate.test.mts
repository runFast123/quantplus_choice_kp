import assert from "node:assert/strict";
import { test } from "node:test";
import { readAllPages } from "./paginate";

const source = (n: number, failAt?: number) => async (from: number, to: number) => {
  if (failAt !== undefined && from === failAt) return { data: null, error: { message: "timeout" } };
  return { data: Array.from({ length: Math.max(0, Math.min(to + 1, n) - from) }, (_, i) => from + i), error: null };
};

test("reads every page, including a last partial one and an exact multiple", async () => {
  assert.equal((await readAllPages(source(2500), 1000)).length, 2500);
  assert.equal((await readAllPages(source(2000), 1000)).length, 2000);
  assert.equal((await readAllPages(source(0), 1000)).length, 0);
});

test("an error on a later page throws instead of returning a truncated series", async () => {
  await assert.rejects(() => readAllPages(source(2500, 1000), 1000, "market_candles"), /market_candles: page at 1000 failed: timeout/);
  await assert.rejects(() => readAllPages(source(2500, 0), 1000), /failed: timeout/);
});
