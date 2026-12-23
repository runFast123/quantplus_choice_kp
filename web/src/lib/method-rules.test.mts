import assert from "node:assert/strict";
import { test } from "node:test";
import { METHOD_RULES, SURVIVORSHIP_NOTE } from "./method-rules";
import { TREND_ACCELERATION_TESTED, TREND_STRENGTH_TESTED } from "./strong-trend";

const by = (name: string) => METHOD_RULES.find((r) => r.name === name)!;

test("the public method lists the four live rules by display name, and not the hidden three", () => {
  assert.deepEqual(METHOD_RULES.map((r) => r.name), ["Structural Momentum", "Trend Strength", "Momentum Revival", "Trend Acceleration"]);
  const all = JSON.stringify(METHOD_RULES) + SURVIVORSHIP_NOTE;
  for (const hidden of ["Apex", "Recoil", "Springboard"]) assert.ok(!all.includes(hidden), hidden);
});

test("every forward average sits next to its median; closed-trade records come from the constants", () => {
  for (const r of METHOD_RULES) {
    if (/average/.test(r.record)) assert.match(r.record, /median/, r.name);
  }
  const ts = TREND_STRENGTH_TESTED;
  assert.ok(by("Trend Strength").record.includes(`${ts.avgClosedPct.toFixed(1).replace("-", "−")}%`));
  assert.ok(by("Trend Strength").record.includes(`${Math.round(ts.madeMoneyPct)} in 100 made money`));
  assert.ok(by("Trend Acceleration").record.includes(`${TREND_ACCELERATION_TESTED.trades.toLocaleString("en-IN")}`));
  // entry-only rules say they have no closed-trade record instead of showing a made-money share
  assert.match(by("Structural Momentum").record, /no closed-trade record/);
  assert.match(by("Momentum Revival").record, /no closed-trade record/);
});

test("the survivorship note says the tested stocks are today's largest", () => {
  assert.match(SURVIVORSHIP_NOTE, /today's largest/);
});

test("no rule's technique or settings in the public copy", () => {
  const text = METHOD_RULES.map((r) => `${r.name} ${r.about} ${r.record}`).join(" ");
  assert.ok(!/RSI|moving average|day average|ATR|VIX|SuperTrend|stop|fitted|\bSMA\b/i.test(text));
});
