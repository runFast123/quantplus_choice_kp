import assert from "node:assert/strict";
import { test } from "node:test";
import { reviewDate, STRONG_TREND_TESTED, strongTrendStatus, weatherView } from "./strong-trend";
import { ruleSentence } from "./signal-trade";
import { defaultHorizon } from "./trade-odds";

test("weather: each state explains the backdrop, and names Apex only when it is live", () => {
  const sunny = weatherView({ state: "sunny", apexLive: true });
  assert.match(sunny.sentence, /signals are on/);
  assert.doesNotMatch(sunny.sentence, /200|VIX|Nifty/);
  assert.match(weatherView({ state: "mixed", apexLive: true }).sentence, /wait for a sunny market/);
  const stormy = weatherView({ state: "stormy", apexLive: true });
  assert.match(stormy.sentence, /pause/);
  assert.doesNotMatch(stormy.sentence, /200|VIX|Nifty/);
  assert.doesNotMatch(weatherView({ state: "sunny" }).sentence, /Apex/);
  assert.doesNotMatch(weatherView({ state: "mixed" }).sentence, /Apex/);
  assert.doesNotMatch(weatherView({ state: "stormy" }).sentence, /Apex/);
  assert.equal(weatherView({ state: null }).label, "Unknown");
});

test("status: below the safety stop only when the last close reaches it", () => {
  assert.deepEqual(strongTrendStatus(90, 89.5), { label: "Below safety stop", tone: "loss" });
  assert.deepEqual(strongTrendStatus(90, 90), { label: "Below safety stop", tone: "loss" });
  assert.deepEqual(strongTrendStatus(90, 95), { label: "Open", tone: "neutral" });
  assert.deepEqual(strongTrendStatus(null, 95), { label: "Open", tone: "neutral" });
});

test("review: about 87 calendar days (60 sessions) after the signal", () => {
  assert.equal(reviewDate("2026-01-01T10:25:00Z").toISOString().slice(0, 10), "2026-03-29");
});

test("rule sentences and the odds horizon know Apex", () => {
  assert.match(ruleSentence("strong_trend", "buy"), /^Apex: /);
  assert.match(ruleSentence("strong_trend", "exit", "STOP_HIT"), /safety stop/);
  assert.match(ruleSentence("strong_trend", "exit", "REVIEW_60"), /review date/);
  assert.equal(defaultHorizon("strong_trend"), 20);
});

test("tested record: internally consistent", () => {
  const t = STRONG_TREND_TESTED;
  assert.ok(t.madeMoneyPct > 0 && t.madeMoneyPct < 100);
  assert.ok(t.avgWinPct > 0 && t.avgLossPct < 0);
  assert.ok(t.higher20Pct > t.randomHigher20Pct);
});

test("Structural Momentum: a long-term, entry-only rule with no tested record yet", async () => {
  const { isTrendRule } = await import("./strong-trend");
  const { strategyLabel } = await import("./format");
  const { hasTestedRecord, isLongTermRule, NOT_TESTED_YET, ruleOf } = await import("./rules");
  assert.ok(isTrendRule("sma_trend") && isTrendRule("strong_trend") && isTrendRule("ma200_trend") && !isTrendRule("sma_20_50_cross"));
  assert.equal(strategyLabel.sma_trend, "Structural Momentum");
  assert.equal(strategyLabel.sma_20_50_cross, "Earlier rule 1 (old rule)");
  assert.match(ruleSentence("sma_trend", "buy"), /long-term turn up/);
  assert.match(ruleSentence("sma_trend", "buy"), /no closing signal/);
  assert.match(ruleOf("sma_trend")!.why, /long-term turn up/);
  assert.equal(defaultHorizon("sma_trend"), 20);
  // the old SMA 20/50 record is not shown for the rewritten rule (migration 77, ADR-086)
  assert.ok(isLongTermRule("sma_trend") && isLongTermRule("secular_trend") && !isLongTermRule("ma200_trend"));
  assert.ok(!hasTestedRecord("sma_trend") && !hasTestedRecord("secular_trend") && !hasTestedRecord("ma200_trend") && !hasTestedRecord("supertrend_breakout"));
  assert.ok(hasTestedRecord("strong_trend") && hasTestedRecord("rsi_dip") && hasTestedRecord("kk_dip"));
  assert.match(NOT_TESTED_YET, /Not yet tested/);
});

test("Trend Strength: its own sentence, and the safety level that closes it", async () => {
  const { strategyLabel, signalDisplayName } = await import("./format");
  const { closeReason } = await import("./signal-words");
  assert.equal(strategyLabel.ma200_trend, "Trend Strength");
  assert.equal(signalDisplayName("ma200_trend", "exit"), "Trend Strength bearish");
  assert.match(ruleSentence("ma200_trend", "buy"), /^Trend Strength: /);
  assert.match(ruleSentence("ma200_trend", "exit", "SWING_LOW"), /safety level/);
  assert.equal(closeReason("SWING_LOW"), "Safety level broken");
  assert.equal(closeReason("ST_RED"), "Trend turned down");
  assert.equal(defaultHorizon("ma200_trend"), 20);
});
