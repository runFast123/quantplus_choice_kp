import "server-only";

import { cache } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { RULES, type Rule } from "@/lib/rules";

/**
 * The rules members may see: the catalog (lib/rules.ts RULES, display order) narrowed to the rows of public.rule_settings
 * that are `live` (ADR-086). A rule with no row is hidden. The database already hides a hidden rule's rows from members
 * (RLS); this list is for what RLS cannot do: the menus, the default rule, reads made with the service role, and a
 * platform admin looking at a member page (RLS shows an admin every rule). Once per request per client.
 * A failed read throws: showing every rule because the setting could not be read would undo the switch.
 */
export const getLiveRules = cache(async (db: SupabaseClient): Promise<readonly Rule[]> => {
  const { data, error } = await db.from("rule_settings").select("key").eq("status", "live");
  if (error) throw new Error(`rule_settings: ${error.message}`);
  const live = new Set((data ?? []).map((r) => r.key as string));
  return RULES.filter((r) => live.has(r.key));
});

/** The live rules' keys, for `.in("strategy", keys)` and filters. */
export async function getLiveRuleKeys(db: SupabaseClient): Promise<string[]> {
  return (await getLiveRules(db)).map((r) => r.key);
}
