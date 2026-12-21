// node --test scripts/test-support.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { TEST_SUPPORT_SQL, installTestSupport, removeTestSupport } from "./test-support.mjs";

const fake = (exists) => {
  const log = [];
  return { log, query: async (sql) => (log.push(sql), { rowCount: sql.startsWith("select") ? (exists ? 1 : 0) : 0 }) };
};

test("creates test_support when it is missing and says so (the run drops it afterwards)", async () => {
  const c = fake(false);
  assert.equal(await installTestSupport(c), true);
  assert.equal(c.log.at(-1), TEST_SUPPORT_SQL);
});

test("leaves an existing test_support alone and does not claim it", async () => {
  const c = fake(true);
  assert.equal(await installTestSupport(c), false);
  assert.equal(c.log.length, 1);
});

test("removal drops the schema with cascade, whatever is attached", async () => {
  const c = fake(true);
  await removeTestSupport(c);
  assert.equal(c.log[0], "drop schema if exists test_support cascade");
});

test("the SQL is the same function the PGlite shim defines", () => {
  const shim = readFileSync(new URL("../tests/harness/supabase_shim.sql", import.meta.url), "utf8");
  const norm = (s) => s.replace(/\s+/g, " ").trim();
  assert.ok(norm(shim).includes(norm(TEST_SUPPORT_SQL)));
});
