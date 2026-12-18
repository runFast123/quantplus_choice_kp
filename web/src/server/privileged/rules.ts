import "server-only";

import { unstable_cache } from "next/cache";
import type { SupabaseClient } from "@supabase/supabase-js";
import { RULES } from "@/lib/rules";
import { serviceRole } from "./service-role";
import { isPlatformAdmin } from "./admin";
import { PrivilegedError } from "./guards";

/** Cache tag of the live-rule list read for public pages; the admin's switch clears it (ADR-086). */
export const RULE_SETTINGS_TAG = "rule-settings";

/**
 * The live rules' keys for pages with no signed-in member (the home page's trade field). Cached five minutes and cleared
 * by the switch. Nobody's data: rule keys only. On any failure it answers "none live", never "all": a hidden rule must
 * not appear because the setting could not be read (and that answer is not cached).
 */
export async function getPublicLiveRuleKeys(): Promise<string[]> {
  try {
    return await unstable_cache(
      async () => {
        const { data, error } = await serviceRole().from("rule_settings").select("key").eq("status", "live");
        if (error) throw new Error(error.message);
        const live = new Set((data ?? []).map((r) => r.key as string));
        return RULES.filter((r) => live.has(r.key)).map((r) => r.key as string);
      },
      ["public-live-rules"],
      { revalidate: 300, tags: [RULE_SETTINGS_TAG] },
    )();
  } catch (e) {
    console.error("live rules unreadable for a public page:", (e as Error).message);
    return [];
  }
}

export interface RuleOverviewRow {
  key: string;
  status: "live" | "hidden";
  updatedAt: string | null;
  lastSignalAt: string | null;
  signals90: number;
}

/**
 * The console's Strategies panel: every rule in the setting table with its last signal and how many signals it gave in
 * the last 90 days. Platform admins only (the check is here and the table's policy agrees). Reads signals as the
 * service role so the numbers hold whatever the setting says. Counts and dates only: no symbol leaves this function
 * (getSignalCheckOverview below lists the withheld ones).
 */
export async function getRuleOverview(actorId: string): Promise<RuleOverviewRow[]> {
  if (!(await isPlatformAdmin(actorId))) throw new PrivilegedError("NOT_AUTHORIZED");
  const db = serviceRole();
  const since = new Date(Date.now() - 90 * 86400000).toISOString();
  const { data, error } = await db.from("rule_settings").select("key, status, updated_at");
  if (error) throw new PrivilegedError(error.message);
  const rows = (data ?? []) as { key: string; status: "live" | "hidden"; updated_at: string | null }[];
  return Promise.all(
    rows.map(async (r) => {
      const [last, count] = await Promise.all([
        db.from("trading_signals").select("generated_at").eq("strategy", r.key).order("generated_at", { ascending: false }).limit(1),
        db.from("trading_signals").select("id", { count: "exact", head: true }).eq("strategy", r.key).gte("generated_at", since),
      ]);
      return {
        key: r.key,
        status: r.status,
        updatedAt: r.updated_at,
        lastSignalAt: (last.data?.[0] as { generated_at: string } | undefined)?.generated_at ?? null,
        signals90: count.count ?? 0,
      };
    }),
  );
}

/** The rules the signal check recomputes (pipelines/eod/verify_signals.py GATED); any other rule's signals stay out of sight. */
export const CHECKED_RULE_KEYS = ["ma200_trend", "supertrend_breakout", "secular_trend", "sma_trend"] as const;

export interface RuleCheckCounts {
  /** An independent recompute agreed with the signal and the candles behind it looked right: members see it. */
  ok: number;
  /** The recompute does not have the signal (rule, type, day or price). Withheld. */
  mismatch: number;
  /** The candles behind the signal failed a data check. Withheld. */
  dataSuspect: number;
  /** No verdict yet: withheld until the next check. */
  unchecked: number;
}

export interface WithheldSignal {
  symbol: string;
  strategy: string;
  type: "buy" | "exit";
  at: string;
  status: "mismatch" | "data_suspect";
  note: string | null;
}

export interface SignalCheckOverview {
  /** How many days back the counts and the list go. */
  days: number;
  rules: Record<string, RuleCheckCounts>;
  /** Newest first, at most WITHHELD_SHOWN. */
  withheld: WithheldSignal[];
  withheldTotal: number;
}

export const SIGNAL_CHECK_DAYS = 30;
const WITHHELD_SHOWN = 25;

/**
 * The console's signal check (ADR-087): for each checked rule, how many signals of the last 30 days are confirmed,
 * disagree with the recompute, rest on suspect candles, or have no verdict yet, and a short list of the withheld ones
 * for review. Platform admins only; reads as the service role because the member policy hides exactly these rows.
 * Symbols appear here, as in the console's signal list (public market data); nobody's holdings or watchlists do.
 */
export async function getSignalCheckOverview(actorId: string): Promise<SignalCheckOverview> {
  if (!(await isPlatformAdmin(actorId))) throw new PrivilegedError("NOT_AUTHORIZED");
  const db = serviceRole();
  const since = new Date(Date.now() - SIGNAL_CHECK_DAYS * 86400000).toISOString();
  const count = async (key: string, status: "ok" | "mismatch" | "data_suspect" | null) => {
    let q = db.from("trading_signals").select("id", { count: "exact", head: true }).eq("strategy", key).gte("generated_at", since);
    q = status === null ? q.is("verify_status", null) : q.eq("verify_status", status);
    const { count: n, error } = await q;
    if (error) throw new PrivilegedError(error.message);
    return n ?? 0;
  };
  const [perRule, list] = await Promise.all([
    Promise.all(
      CHECKED_RULE_KEYS.map(async (key) => {
        const [ok, mismatch, dataSuspect, unchecked] = await Promise.all([count(key, "ok"), count(key, "mismatch"), count(key, "data_suspect"), count(key, null)]);
        return [key, { ok, mismatch, dataSuspect, unchecked }] as const;
      }),
    ),
    db
      .from("trading_signals")
      .select("symbol, strategy, signal_type, generated_at, verify_status, verify_note", { count: "exact" })
      .in("strategy", [...CHECKED_RULE_KEYS])
      .in("verify_status", ["mismatch", "data_suspect"])
      .gte("generated_at", since)
      .order("generated_at", { ascending: false })
      .limit(WITHHELD_SHOWN),
  ]);
  if (list.error) throw new PrivilegedError(list.error.message);
  return {
    days: SIGNAL_CHECK_DAYS,
    rules: Object.fromEntries(perRule),
    withheld: ((list.data ?? []) as { symbol: string; strategy: string; signal_type: "buy" | "exit"; generated_at: string; verify_status: "mismatch" | "data_suspect"; verify_note: string | null }[]).map(
      (r) => ({ symbol: r.symbol, strategy: r.strategy, type: r.signal_type, at: r.generated_at, status: r.verify_status, note: r.verify_note }),
    ),
    withheldTotal: list.count ?? 0,
  };
}

/**
 * Switch a rule Live or Hidden. The database function does the check again (platform admin from the caller's own token)
 * and writes the audit row; afterwards the stored copies made from signals (each quote's last signal, each research
 * note's Signals line) are read again with the service role. A refresh that fails leaves the switch in place: the
 * evening runs catch the copies up, and the caller is told.
 */
export async function setRuleStatus(
  actorId: string,
  db: SupabaseClient,
  key: string,
  status: "live" | "hidden",
): Promise<{ refreshed: boolean }> {
  if (!(await isPlatformAdmin(actorId))) throw new PrivilegedError("NOT_AUTHORIZED");
  const { error } = await db.rpc("set_rule_status", { p_key: key, p_status: status });
  if (error) throw new PrivilegedError(error.message);
  try {
    const { error: e2 } = await serviceRole().rpc("svc_refresh_rule_visibility");
    if (e2) throw new Error(e2.message);
    return { refreshed: true };
  } catch (e) {
    console.error("rule visibility refresh failed:", (e as Error).message);
    return { refreshed: false };
  }
}
