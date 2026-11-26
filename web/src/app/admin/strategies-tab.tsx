import type { SupabaseClient } from "@supabase/supabase-js";
import { getOwnerLive, getOwnerRecords } from "@/server/privileged/owner-strategies";
import { StrategiesExplorer } from "./strategies-explorer";

/**
 * Admin → Owner strategies (ADR-065): the owner's two stored records (service role, after the admin check) and today's
 * prices for them (the caller's own sign-in), handed to the browser to switch and filter.
 */
export async function StrategiesTab({
  userId,
  db,
  sp,
}: {
  userId: string;
  db: SupabaseClient;
  sp: Record<string, string | string[] | undefined>;
}) {
  const rec = await getOwnerRecords(userId);
  const live = await getOwnerLive(db, rec);
  return <StrategiesExplorer rec={rec} live={live} initialView={sp.view === "cycle" ? "cycle" : "breakout"} />;
}
