import assert from "node:assert/strict";
import { test } from "node:test";
import { ruleLine, STRONG_TREND_TESTED, strongTrendStatus, weatherView } from "./strong-trend";
import { ruleSentence } from "./signal-trade";
import { defaultHorizon } from "./trade-odds";

test("weather: each state explains the backdrop without naming a rule or a measure", () => {
  for (const state of ["sunny", "mixed", "stormy"] as const) assert.doesNotMatch(weatherView({ state }).sentence, /Apex|200|VIX|Nifty|signal/);
  assert.equal(weatherView({ state: null }).label, "Unknown");
});

test("status: below the safety stop only when the last close reaches it", () => {
  assert.deepEqual(strongTrendStatus(90, 89.5), { label: "Below safety stop", tone: "loss" });
  assert.deepEqual(strongTrendStatus(90, 90), { label: "Below safety stop", tone: "loss" });
  assert.deepEqual(strongTrendStatus(90, 95), { label: "Open", tone: "neutral" });
  assert.deepEqual(strongTrendStatus(null, 95), { label: "Open", tone: "neutral" });
});

test("rule sentences say what a rule is, never how it decides", () => {
  assert.equal(ruleSentence("strong_trend", "buy"), "Apex: a bullish signal. It stays open until its closing signal.");
  assert.equal(ruleSentence("strong_trend", "exit"), "The Apex trade was closed by its rule.");
  assert.equal(ruleLine("sma_trend"), "A long-term signal. It has no closing signal.");
  assert.equal(ruleLine("ma200_trend"), "A trend signal. It stays open until its closing signal. A typical trade in testing lasted 19 trading days.");
  assert.equal(ruleLine("rsi_dip"), "A short-term signal. It stays open until its closing signal.");
  assert.equal(defaultHorizon("strong_trend"), 20);
});

test("tested record: internally consistent", () => {
  const t = STRONG_TREND_TESTED;
  assert.ok(t.madeMoneyPct > 0 && t.madeMoneyPct < 100);
  assert.ok(t.avgWinPct > 0 && t.avgLossPct < 0);
  assert.ok(t.higher20Pct > t.randomHigher20Pct);
});

test("Structural Momentum and the 20y trend rules carry their tested records", async () => {
  const { isTrendRule, trendTestedSentence, TREND_STRENGTH_TESTED, TREND_ACCELERATION_TESTED, STRUCTURAL_MOMENTUM_TESTED, MOMENTUM_REVIVAL_TESTED } = await import("./strong-trend");
  const { strategyLabel } = await import("./format");
  const { hasTestedRecord, isLongTermRule, RULES } = await import("./rules");
  assert.ok(isTrendRule("sma_trend") && isTrendRule("strong_trend") && isTrendRule("ma200_trend") && !isTrendRule("sma_20_50_cross"));
  assert.equal(strategyLabel.sma_trend, "Structural Momentum");
  assert.equal(strategyLabel.sma_20_50_cross, "Earlier rule 1 (old rule)");
  assert.match(ruleSentence("sma_trend", "buy"), /no closing signal/);
  assert.equal(defaultHorizon("sma_trend"), 20);
  assert.ok(isLongTermRule("sma_trend") && isLongTermRule("secular_trend") && !isLongTermRule("ma200_trend"));
  for (const r of RULES) assert.ok(hasTestedRecord(r.key), r.key);
  assert.equal(TREND_STRENGTH_TESTED.closedTrades, 10616);
  assert.equal(TREND_STRENGTH_TESTED.signals, TREND_STRENGTH_TESTED.closedTrades + TREND_STRENGTH_TESTED.openTrades);
  assert.equal(TREND_ACCELERATION_TESTED.trades, 18150);
  assert.equal(STRUCTURAL_MOMENTUM_TESTED.signals, 648);
  assert.equal(MOMENTUM_REVIVAL_TESTED.signals, 1351);
  assert.match(trendTestedSentence("sma_trend"), /\+24\.4% average/);
  assert.match(trendTestedSentence("ma200_trend"), /2,262 open/);
  assert.match(trendTestedSentence("ma200_trend"), /not independent/);
  assert.match(trendTestedSentence("secular_trend"), /\+32\.0% average/);
  assert.match(trendTestedSentence("supertrend_breakout"), /18,150 closed trades/);
});

test("Trend Strength: its own name and sentence", async () => {
  const { strategyLabel, signalDisplayName } = await import("./format");
  assert.equal(strategyLabel.ma200_trend, "Trend Strength");
  assert.equal(signalDisplayName("ma200_trend", "exit"), "Trend Strength bearish");
  assert.match(ruleSentence("ma200_trend", "buy"), /^Trend Strength: /);
  assert.equal(defaultHorizon("ma200_trend"), 20);
});
