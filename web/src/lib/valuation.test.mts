import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { CHECKS, checkRows, marginSentence, peTooLow, type Valuation } from "./valuation";

const v = (over: Partial<Valuation> = {}): Valuation => ({
  symbol: "X", fiscal_year_end: "2026-03-31", years: 4, last_price: 150, eps: 24, bvps: 160, pulse_value: 293.94,
  margin_pct: 49, pe: 6.3, pb: 0.94, c_size: true, c_finances: true, c_profit: true, c_dividend: true, c_growth: true,
  c_pe: true, c_pb: true, checks_met: 7, checks_total: 7, avg_roe_pct: 14.2, debt_to_equity: 0.06, fcf_positive_years: 4,
  financial: false, strength: "fair", ...over,
});

describe("Pulse Value check", () => {
  test("the margin reads as plain words, below or above", () => {
    assert.equal(marginSentence(49), "Price is 49% below its Pulse Value");
    assert.equal(marginSentence(-32.6), "Price is 33% above its Pulse Value");
    assert.equal(marginSentence(0.4), "Price is about at its Pulse Value");
    assert.equal(marginSentence(null), null);
  });

  test("seven checks; a bank's finances test is not used, not failed", () => {
    assert.equal(CHECKS.length, 7);
    const bank = checkRows(v({ c_finances: null, c_pe: false, financial: true }));
    assert.equal(bank.find((r) => r.key === "c_finances")!.state, "skip");
    assert.equal(bank.find((r) => r.key === "c_pe")!.state, "fail");
    assert.equal(bank.filter((r) => r.state === "pass").length, 5);
  });

  test("no copy names the method's author", () => {
    for (const c of CHECKS) assert.doesNotMatch(c.label + c.info, /graham/i);
  });
});

describe("peTooLow", () => {
  test("a P/E above 0 and under 3: Pulse Value doesn't fit (a one-off year, a company in trouble or bad figures)", () => {
    assert.equal(peTooLow(0.3), true);
    assert.equal(peTooLow("2.9"), true); // PostgREST may send numerics as text
  });
  test("a loss (no P/E or a negative one) and an ordinary P/E are left alone", () => {
    for (const pe of [null, undefined, 0, -4, 3, 6.3, 19.2]) assert.equal(peTooLow(pe), false);
  });
});
