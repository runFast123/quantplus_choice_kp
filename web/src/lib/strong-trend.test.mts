import assert from "node:assert/strict";
import { test } from "node:test";
import { reviewDate, STRONG_TREND_TESTED, strongTrendStatus, weatherView } from "./strong-trend";
import { ruleSentence } from "./signal-trade";
import { defaultHorizon } from "./trade-odds";

test("weather: each state says whether Apex is on, without defining the weather", () => {
  const sunny = weatherView({ state: "sunny" });
  assert.match(sunny.sentence, /signals are on/);
  assert.doesNotMatch(sunny.sentence, /200|VIX|Nifty/);
  assert.match(weatherView({ state: "mixed" }).sentence, /wait for a sunny market/);
  const stormy = weatherView({ state: "stormy" });
  assert.match(stormy.sentence, /pause/);
  assert.doesNotMatch(stormy.sentence, /200|VIX|Nifty/);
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

test("Vanguard: same plan as Apex, a leader's cross, better than the old cross", async () => {
  const { isTrendRule, SMA_TREND_TESTED } = await import("./strong-trend");
  const { strategyLabel } = await import("./format");
  assert.ok(isTrendRule("sma_trend") && isTrendRule("strong_trend") && isTrendRule("ma200_trend") && !isTrendRule("sma_20_50_cross"));
  assert.equal(strategyLabel.sma_trend, "Vanguard");
  assert.equal(strategyLabel.sma_20_50_cross, "Earlier rule 1 (old rule)");
  assert.match(ruleSentence("sma_trend", "buy"), /market leader/);
  assert.match(ruleSentence("sma_trend", "exit", "REVIEW_60"), /review date/);
  assert.equal(defaultHorizon("sma_trend"), 20);
  assert.ok(SMA_TREND_TESTED.madeMoneyPct > SMA_TREND_TESTED.before.madeMoneyPct);
  assert.ok(SMA_TREND_TESTED.recent.madeMoneyPct > SMA_TREND_TESTED.before.recentMadeMoneyPct);
});

test("Bedrock: same plan as the trend rules, its own sentence, and tested against random days", async () => {
  const { MA200_TREND_TESTED: t } = await import("./strong-trend");
  const { strategyLabel, signalDisplayName } = await import("./format");
  assert.equal(strategyLabel.ma200_trend, "Bedrock");
  assert.equal(signalDisplayName("ma200_trend", "exit"), "Bedrock bearish");
  assert.match(ruleSentence("ma200_trend", "buy"), /^Bedrock: /);
  assert.match(ruleSentence("ma200_trend", "exit", "STOP_HIT"), /safety stop/);
  assert.equal(defaultHorizon("ma200_trend"), 20);
  assert.ok(t.trades > 1000 && t.madeMoneyPct > 0 && t.madeMoneyPct < 100 && t.avgWinPct > 0 && t.avgLossPct < 0);
  // the record says how it compares with buying on a random day: it must have done better in the years it was not chosen on
  assert.ok(t.recent.madeMoneyPct > t.random.recentMadeMoneyPct && t.recent.avgTradePct > t.random.recentAvgTradePct);
});
