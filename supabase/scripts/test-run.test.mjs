// node --test scripts/test-run.test.mjs
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { CLEAN_SLATE_SQL, CLEAN_SLATE_TABLES, CLEAN_SLATE_TESTS, fixtureFor, runTestFile } from "./test-run.mjs";

const testsDir = fileURLToPath(new URL("../tests", import.meta.url));

/** A fake node-postgres client: records every query; `failOn` makes the query containing it throw. */
const fake = ({ failOn, notices = [] } = {}) => {
  const log = [];
  const listeners = new Set();
  return {
    log,
    on: (_, f) => listeners.add(f),
    off: (_, f) => listeners.delete(f),
    listeners,
    query: async (sql, params) => {
      log.push(params ? [sql, params] : sql);
      if (sql.startsWith("select set_config")) return { rowCount: 1 };
      if (failOn && sql.includes(failOn)) throw Object.assign(new Error("boom"), { code: "P0001" });
      if (!["begin", "rollback"].includes(sql) && !sql.startsWith("delete")) {
        listeners.forEach((f) => notices.forEach((m) => f({ message: m })));
      }
      return { rowCount: 0 };
    },
  };
};

test("a test with a fixture file gets it as the transaction-local setting test.fixture", async () => {
  const c = fake();
  await runTestFile(c, testsDir, "42_pdf_rules.sql");
  assert.equal(c.log[0], "begin");
  const [sql, params] = c.log[1];
  assert.match(sql, /set_config\('test\.fixture', \$1, true\)/); // true = local to the transaction
  assert.equal(params[0], readFileSync(`${testsDir}/fixtures/42_pdf_rules.json`, "utf8"));
  assert.equal(c.log.at(-1), "rollback");
});

test("a test without a fixture sets nothing", async () => {
  const c = fake();
  await runTestFile(c, testsDir, "36_live_rules_only.sql");
  assert.equal(fixtureFor(testsDir, "36_live_rules_only.sql"), null);
  assert.ok(!c.log.some((q) => String(q).includes("test.fixture")));
});

test("every fixture file belongs to a test file (no orphan the runner would never hand over)", () => {
  const sqls = new Set(readdirSync(testsDir).filter((f) => f.endsWith(".sql")).map((f) => f.replace(/\.sql$/, "")));
  for (const f of readdirSync(`${testsDir}/fixtures`).filter((f) => f.endsWith(".json"))) assert.ok(sqls.has(f.replace(/\.json$/, "")), f);
});

test("the whole-table-count tests start from empty rule records; the others are left as they are", async () => {
  for (const f of ["43_rule_settings.sql", "44_signal_gate.sql"]) {
    const c = fake();
    await runTestFile(c, testsDir, f);
    assert.equal(c.log[1], CLEAN_SLATE_SQL, f);
  }
  assert.ok(!CLEAN_SLATE_TESTS.test("42_pdf_rules.sql") && !CLEAN_SLATE_TESTS.test("36_live_rules_only.sql"));
  const c = fake();
  await runTestFile(c, testsDir, "36_live_rules_only.sql");
  assert.ok(!c.log.includes(CLEAN_SLATE_SQL));
});

test("the clean slate only touches rule-owned record tables, children before parents, scoped by strategy", () => {
  const stmts = CLEAN_SLATE_SQL.split("\n");
  assert.equal(stmts.length, CLEAN_SLATE_TABLES.length);
  for (const s of stmts) assert.match(s, /^delete from public\.\w+ where strategy in \(/);
  assert.ok(CLEAN_SLATE_TABLES.indexOf("signal_outcomes") < CLEAN_SLATE_TABLES.indexOf("trading_signals"));
  assert.ok(!/truncate|drop /i.test(CLEAN_SLATE_SQL));
});

test("the test's own begin warning is hidden; its real notices come back", async () => {
  const c = fake({ notices: ["there is already a transaction in progress", "PASS [x]"] });
  const notices = await runTestFile(c, testsDir, "36_live_rules_only.sql");
  assert.deepEqual([...new Set(notices)], ["PASS [x]"]);
});

test("a failing file is rolled back, keeps its notices on the error, and detaches its listener", async () => {
  const c = fake({ failOn: "create ", notices: ["PASS [a]"] });
  await assert.rejects(runTestFile(c, testsDir, "36_live_rules_only.sql"), (e) => e.message === "boom");
  assert.equal(c.log.at(-1), "rollback");
  assert.equal(c.listeners.size, 0);
});

test("test files exist where the runner looks", () => assert.ok(existsSync(`${testsDir}/43_rule_settings.sql`)));
