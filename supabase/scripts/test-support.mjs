// ~24 files in supabase/tests add `create trigger … execute function test_support.auto_verify()` so their made-up
// signals count as independently checked (migration 78). The function exists only in the PGlite shim
// (tests/harness/supabase_shim.sql); `apply.mjs test` creates it on a real project for the run and drops it after.
// Keep this SQL in step with the shim (scripts/test-support.test.mjs compares them).
export const TEST_SUPPORT_SQL = `create schema test_support;
create function test_support.auto_verify() returns trigger language plpgsql as $$
begin
  new.verify_status := coalesce(new.verify_status, 'ok');
  new.verified_at   := coalesce(new.verified_at, now());
  return new;
end $$;`;

/** Creates schema test_support when it is missing. Returns true when this call created it, so the caller drops it. */
export async function installTestSupport(client) {
  const { rowCount } = await client.query("select 1 from pg_namespace where nspname = 'test_support'");
  if (rowCount) return false;
  await client.query(TEST_SUPPORT_SQL);
  return true;
}

export const removeTestSupport = (client) => client.query("drop schema if exists test_support cascade");
