import "server-only";

import type { HealthRow } from "@/lib/rule-health";
import { daysAgoIST, isCheckRule, signalDayOf, type RecordRow } from "@/lib/signal-checks";
import type { Signal } from "@/lib/types";
import { getRuleHealth } from "@/server/market-data";
import type { Session } from "@/server/session";

export type ScoreRow = {
  strategy: string;
  side: "long" | "short";
  graded_20: number;
  up_20_pct: number | null;
  beat_index_20_pct: number | null;
  vs_index_20_pts: number | null;
  stop_hit_20_pct: number | null;
  first_day: string | null;
};

export type TradeRow = { strategy: string; side: "long" | "short"; trades: number; made_money_pct: number | null; avg_result_pct: number | null };

/** What the signal list needs of a stock's quote. */
export interface SignalQuote {
  last_price: number | null;
  rsi: number | null;
}

export interface SignalsPageData {
  signals: Signal[];
  quotes: Map<string, SignalQuote>;
  /** "strategy|symbol|day" keys (signal-checks.ts checkKey) of the tagged signals. */
  tagged: { strategy: string; symbol: string; signal_day: string }[];
  health: { latest: Map<string, HealthRow>; history: Map<string, number[]> };
  weather: { day: string; state: string; vix: number | string | null; nifty: number | string | null; nifty_sma50: number | string | null; nifty_sma200: number | string | null } | null;
  scores: ScoreRow[];
  /** Next session's dip-buy levels, already narrowed to the scope and rule. */
  watches: { symbol: string; strategy: string; signal_day: string; limit_price: number | string | null; stop: number | string | null }[];
  trades: TradeRow[];
  record: RecordRow[];
  /** The record's read failed (the page says so rather than showing zeros). */
  recordFailed: boolean;
  model: { valid_from: string; n_train: string | null; trained_through: string | null; shown: string | null } | null;
}

/**
 * Everything the Signals page reads (RLS applies). Two independent chains run together so the summary tables never
 * hold up the list: [the user's stocks, only for "My stocks"] -> the newest signals -> [their quotes and check tags],
 * alongside weather, rule health, the track record and the dip-buy levels.
 * `strategies` narrows the list to those rules (null: every rule).
 */
export async function loadSignalsPage(s: Session, opts: { scope: "mine" | "all"; strategies: string[] | null; strategy: string }): Promise<SignalsPageData> {
  const db = s.supabase;
  const { scope, strategies, strategy } = opts;

  // The stocks on the radar or held: only "My stocks" (the signal list and the dip-buy levels) needs them.
  const mineP: Promise<string[]> =
    scope === "mine"
      ? Promise.all([db.from("watchlist_items").select("symbol"), db.from("holdings").select("symbol")]).then(([radarRes, holdRes]) => [
          ...new Set([...(radarRes.data ?? []), ...(holdRes.data ?? [])].map((r) => r.symbol as string)),
        ])
      : Promise.resolve([]);

  const signalsP = (async () => {
    let q = db
      .from("trading_signals")
      .select("id, symbol, exchange, strategy, signal_type, payload, generated_at")
      .order("generated_at", { ascending: false })
      .limit(200);
    if (scope === "mine") {
      const mine = await mineP;
      q = q.in("symbol", mine.length ? mine : ["__none__"]);
    }
    if (strategies) q = q.in("strategy", strategies);
    const { data } = await q;
    const rows = (data ?? []) as Signal[];
    // The signal checks' tags for these signals and for the next session's dip-buy levels (newer than any of them).
    const days = rows.filter((x) => isCheckRule(x.strategy)).map(signalDayOf).sort();
    const since = days[0] ?? daysAgoIST(14);
    const symbols = [...new Set(rows.map((x) => x.symbol))];
    const [quoteRes, tagRes] = await Promise.all([
      symbols.length ? db.from("market_snapshot").select("symbol, last_price, rsi").in("symbol", symbols) : Promise.resolve({ data: [] as { symbol: string; last_price: number | string | null; rsi: number | string | null }[] }),
      db.from("signal_checks").select("strategy, symbol, signal_day").eq("tagged", true).gte("signal_day", since).limit(1000),
    ]);
    const n = (v: unknown) => (v == null ? null : Number(v));
    const quotes = new Map<string, SignalQuote>((quoteRes.data ?? []).map((r) => [r.symbol, { last_price: n(r.last_price), rsi: n(r.rsi) }]));
    return { rows, quotes, tagged: (tagRes.data ?? []) as SignalsPageData["tagged"] };
  })();

  const [mine, list, health, weatherRes, scoreRes, watchRes, tradeRes, recordRes, modelRes] = await Promise.all([
    mineP,
    signalsP,
    getRuleHealth(db),
    db
      .from("market_weather")
      .select("day, state, vix, nifty, nifty_sma50, nifty_sma200")
      .order("day", { ascending: false })
      .limit(1)
      .maybeSingle(),
    db
      .from("strategy_scorecard_summary")
      .select("strategy, side, graded_20, up_20_pct, beat_index_20_pct, vs_index_20_pts, stop_hit_20_pct, first_day")
      .eq("period", "all"),
    db.from("signal_watch").select("symbol, strategy, signal_day, limit_price, stop").order("symbol"),
    db.from("strategy_trade_summary").select("strategy, side, trades, made_money_pct, avg_result_pct"),
    db.from("signal_check_record").select("strategy, month, label, signals, trades, made_money"),
    db
      .from("signal_check_models")
      .select("valid_from, n_train:model->>n_train, trained_through:model->>trained_through, shown:model->>shown")
      .eq("strategy", "rsi_dip")
      .order("valid_from", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  const mineSet = new Set(mine);
  return {
    signals: list.rows,
    quotes: list.quotes,
    tagged: list.tagged,
    health,
    weather: weatherRes.data as SignalsPageData["weather"],
    scores: (scoreRes.data ?? []) as ScoreRow[],
    watches: ((watchRes.data ?? []) as SignalsPageData["watches"]).filter((w) => (scope === "all" || mineSet.has(w.symbol)) && (!strategy || w.strategy === strategy)),
    trades: (tradeRes.data ?? []) as TradeRow[],
    record: (recordRes.data ?? []) as RecordRow[],
    recordFailed: Boolean(recordRes.error),
    model: modelRes.data as SignalsPageData["model"],
  };
}
