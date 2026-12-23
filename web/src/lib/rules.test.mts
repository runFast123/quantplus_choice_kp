import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { strategyLabel } from "./format";
import { HEALTH_RULES } from "./rule-health";
import { DEFAULT_EXIT_RULES, OLD_RULES, PUBLIC_RULE_KEYS, RULES, isOldRule, isRule, keyOfSlug, ruleOf, ruleTag, slugOf } from "./rules";
import { ruleSentence } from "./signal-trade";
import { isTrendRule } from "./strong-trend";
import { defaultHorizon } from "./trade-odds";

test("seven rules in use, trend rules first (the Signals page lays out any number in whole rows)", () => {
  assert.deepEqual(RULES.map((r) => r.key), ["strong_trend", "sma_trend", "ma200_trend", "secular_trend", "supertrend_breakout", "rsi_dip", "kk_dip"]);
  assert.deepEqual(RULES.map((r) => r.kind), ["trend", "trend", "trend", "trend", "trend", "dip", "dip"]);
});

test("every page reads the same list: names, health, the trend plan, the odds panel and a sentence for each rule", () => {
  for (const r of RULES) {
    assert.equal(strategyLabel[r.key], r.name, r.key);
    assert.ok(ruleSentence(r.key, "buy").length > 20, r.key);
    assert.equal(isTrendRule(r.key), r.kind === "trend", r.key);
    assert.equal(defaultHorizon(r.key), r.kind === "trend" ? 20 : 5, r.key);
  }
  assert.deepEqual([...HEALTH_RULES], RULES.map((r) => r.key));
});

test("old rules are history with their own tags; unknown keys never pass as a rule", () => {
  for (const o of OLD_RULES) {
    assert.ok(isOldRule(o.key) && !isRule(o.key) && !isTrendRule(o.key));
    assert.match(strategyLabel[o.key], /\(old rule\)/);
    assert.equal(ruleTag(o.key), "OLD");
  }
  assert.equal(ruleTag("ma200_trend"), "TST");
  assert.equal(ruleTag("secular_trend"), "MRV");
  assert.equal(ruleTag("supertrend_breakout"), "TAC");
  assert.equal(ruleTag("something_else"), "Signal");
  assert.equal(ruleOf("nope"), undefined);
  assert.ok(!isRule(null) && !isTrendRule(undefined));
});

test("holders hear from the first three trend rules by default, as notification_prefs does (migration 50)", () => {
  assert.deepEqual([...DEFAULT_EXIT_RULES], ["strong_trend", "sma_trend", "ma200_trend"]);
  const sql = readFileSync(new URL("../../../supabase/migrations/20261001000050_holdings_trust.sql", import.meta.url), "utf8");
  assert.ok(sql.includes("default array['strong_trend', 'sma_trend', 'ma200_trend']"), "table default");
  assert.ok(sql.includes("coalesce(p.exit_rules, array['strong_trend', 'sma_trend', 'ma200_trend'])"), "notifier default");
  const now = readFileSync(new URL("../../../supabase/migrations/20261001000062_supertrend_breakout.sql", import.meta.url), "utf8");
  const allowed = now.match(/check \(exit_rules <@ array\[([^\]]+)\]\)/)?.[1] ?? "";
  for (const r of RULES) assert.ok(allowed.includes(`'${r.key}'`), `${r.key} can be chosen (migration 62)`);
  assert.ok(!DEFAULT_EXIT_RULES.includes("secular_trend"), "Momentum Revival is chosen, not on by default");
  assert.ok(!DEFAULT_EXIT_RULES.includes("supertrend_breakout"), "Trend Acceleration is chosen, not on by default");
});

test("links keep working after the rename: new slugs, the old brand names and raw keys, never technique names", () => {
  for (const r of RULES) assert.equal(keyOfSlug(slugOf(r.key)), r.key, r.key);
  assert.equal(keyOfSlug("Trend Strength"), "ma200_trend");
  assert.equal(keyOfSlug("bedrock"), "ma200_trend");
  assert.equal(keyOfSlug("Voyager"), "supertrend_breakout");
  assert.equal(keyOfSlug("phoenix"), "secular_trend");
  assert.equal(keyOfSlug("vanguard"), "sma_trend");
  assert.equal(keyOfSlug("apex"), "strong_trend");
  assert.equal(keyOfSlug("recoil"), "rsi_dip");
  assert.equal(keyOfSlug("springboard"), "kk_dip");
  assert.equal(keyOfSlug("rsi_dip"), "rsi_dip");
  assert.equal(keyOfSlug("rsi-dip"), undefined);
  assert.equal(keyOfSlug("constructor"), undefined);
  assert.equal(keyOfSlug("nope"), undefined);
});

test("the public rule list is four real rules in display order", () => {
  assert.deepEqual(PUBLIC_RULE_KEYS.map((k) => ruleOf(k)?.name), ["Structural Momentum", "Trend Strength", "Momentum Revival", "Trend Acceleration"]);
});
