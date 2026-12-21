// How `apply.mjs test` runs one tests/NN_*.sql file so it behaves as it does in the PGlite harness (tests/harness/run.mjs).
// Everything here happens inside the transaction the test file itself rolls back, so nothing is kept.
//
//  1. Fixture: tests/fixtures/<same name>.json, when it exists, is handed over as the setting `test.fixture`
//     (the harness does the same with set_config).
//  2. Clean slate: a few tests count rows by rule across the whole record tables ("the member reads exactly the 2
//     signals this test made"). The harness database has no real signals; a live project has years of them. For
//     those files the rule-owned rows are emptied first, in the transaction only, rolled back with the test.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** Test files that need the rule-owned record tables empty (they assert whole-table counts per rule). */
export const CLEAN_SLATE_TESTS = /^(43|44)_/;

// Rules the tests name besides those in rule_settings (a replaced rule has no setting row any more).
const EXTRA_RULES = ["ma200_trend", "secular_trend", "supertrend_breakout", "sma_trend", "strong_trend", "sma_20_50_cross"];

// Children before parents. Every table here carries a `strategy` column. (rule_expectations stays: rule_health points at it, and 43 inserts into it with on conflict do nothing.)
export const CLEAN_SLATE_TABLES = [
  "signal_outcomes",
  "signal_watch",
  "signal_checks",
  "signal_check_models",
  "signal_conditions",
  "strategy_trade_summary",
  "strategy_scorecard_summary",
  "trading_signals",
];

const rules = `(select key from public.rule_settings union select unnest(array[${EXTRA_RULES.map((r) => `'${r}'`).join(", ")}]))`;
export const CLEAN_SLATE_SQL = CLEAN_SLATE_TABLES.map((t) => `delete from public.${t} where strategy in ${rules};`).join("\n");

/** The fixture text for a test file, or null when it has none. */
export function fixtureFor(testsDir, file) {
  const p = join(testsDir, "fixtures", file.replace(/\.sql$/, ".json"));
  return existsSync(p) ? readFileSync(p, "utf8") : null;
}

/**
 * Runs one test file. Resolves with the notices it raised; rejects with the database error (after rolling back,
 * with the notices on `error.notices`). `client` is a node-postgres client. The file begins its own transaction:
 * inside ours that is a no-op warning, which is dropped from the notices.
 */
export async function runTestFile(client, testsDir, file) {
  const notices = [];
  const onNotice = (n) => {
    if (!/already a transaction in progress/.test(n.message)) notices.push(n.message);
  };
  client.on("notice", onNotice);
  try {
    await client.query("begin");
    const fixture = fixtureFor(testsDir, file);
    if (fixture !== null) await client.query("select set_config('test.fixture', $1, true)", [fixture]);
    if (CLEAN_SLATE_TESTS.test(file)) await client.query(CLEAN_SLATE_SQL);
    await client.query(readFileSync(join(testsDir, file), "utf8"));
    await client.query("rollback"); // a test that ends without its own rollback must not leave anything behind
    return notices;
  } catch (e) {
    await client.query("rollback").catch(() => {});
    e.notices = notices;
    throw e;
  } finally {
    client.off("notice", onNotice);
  }
}
