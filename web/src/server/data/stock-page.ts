import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { CandleCheck } from "@/lib/price-checks";
import type { HealthRow } from "@/lib/rule-health";
import { RULES, type Rule } from "@/lib/rules";
import type { Candle, Quote, RetiredSymbol, Signal } from "@/lib/types";
import { getCandles, getCloses, getLatestRuleHealth, getRetired } from "@/server/market-data";
import { getLiveRules } from "@/server/live-rules";
import { getNews, getResearch, type NewsItem, type ResearchNote } from "@/server/news-data";
import { can, type Session } from "@/server/session";

/** NIFTY 500, the index a stock's journey is measured against (Yahoo ^CRSLDX, loaded by pipelines/eod). */
export const BENCHMARK_SYMBOL = "NIFTY500";

export interface StockPageData {
  /** The raw snapshot row (the page runs it through normalizeQuote). */
  quote: Quote;
  candles: Candle[];
  /** NIFTY 500 daily closes over the same window as `candles` (open = high = low = close); empty when missing. */
  benchmark: Candle[];
  /** The stock's signals from live rules only (ADR-086). */
  signals: Signal[];
  /** The rules members may see, in display order: every rule menu on the page. */
  rules: readonly Rule[];
  /** The stock's row ids on this user's radar (at most one). */
  radar: { id: string }[];
  /** Total shares held and their average cost (0 when none, or the plan has no portfolio). */
  held: number;
  avgCost: number;
  watches: { strategy: string; signal_day: string; limit_price: number | string | null; stop: number | string | null }[];
  note: ResearchNote | undefined;
  news: NewsItem[];
  /** Why the AI block is closed, or undefined when it is open. */
  aiReason: string | undefined;
  /** "strategy|symbol|day" keys of this stock's tagged signals (signal-checks.ts). */
  checks: { strategy: string; signal_day: string }[];
  health: Map<string, HealthRow>;
  /** Days whose price looked wrong and the rules set aside (ADR-053), newest first. */
  priceChecks: CandleCheck[];
  /** The user's "stay in" message preference; only read when the plan has the Stay-in Plan. */
  stayInMessages: boolean;
}

export type StockPageResult = { kind: "ok"; data: StockPageData } | { kind: "retired"; retired: RetiredSymbol } | { kind: "missing" };

/**
 * Everything the stock page reads, in one parallel round (RLS applies: the caller's JWT). A symbol with no snapshot is
 * either retired (its note is read after) or unknown.
 */
export async function loadStockPage(s: Session, symbol: string): Promise<StockPageResult> {
  const db: SupabaseClient = s.supabase;
  const portfolio = can(s, "portfolio");
  const byok = can(s, "ai_byok");
  const stayIn = can(s, "stay_in");

  const [rules, quoteRes, candles, benchmark, signalsRes, radarRes, holdingsRes, watchRes, research, news, aiKeysRes, aiConsentRes, checkRes, health, priceChecksRes, prefsRes] =
    await Promise.all([
      getLiveRules(db),
      db.from("market_snapshot").select("*").eq("symbol", symbol).eq("exchange", "NSE").maybeSingle(),
      getCandles(db, symbol),
      getCloses(db, BENCHMARK_SYMBOL),
      db
        .from("trading_signals")
        .select("id, symbol, exchange, strategy, signal_type, payload, generated_at")
        .eq("symbol", symbol)
        .in("strategy", RULES.map((r) => r.key))
        .order("generated_at", { ascending: false })
        .limit(500),
      db.from("watchlist_items").select("id").eq("symbol", symbol).limit(1),
      portfolio ? db.from("holdings").select("quantity, avg_price").eq("symbol", symbol) : Promise.resolve({ data: [] as { quantity: number | string; avg_price: number | string }[] }),
      db.from("signal_watch").select("strategy, signal_day, limit_price, stop").eq("symbol", symbol),
      getResearch(db, [symbol]),
      getNews(db, { symbols: [symbol], limit: 12 }),
      // The AI block only reads these two when the plan has AI keys at all (the reason names the first thing missing).
      byok ? db.from("ai_provider_keys").select("id").eq("status", "active").neq("provider", "other").limit(1) : Promise.resolve({ data: [] }),
      byok ? db.from("user_consents").select("id").eq("purpose", "ai_processing").is("withdrawn_at", null).limit(1) : Promise.resolve({ data: [] }),
      db.from("signal_checks").select("strategy, signal_day").eq("symbol", symbol).eq("tagged", true).limit(200),
      getLatestRuleHealth(db), // each rule's latest check only: the chips show no history
      // The 3 newest suspect/bad days of this stock (ADR-053).
      db
        .from("candle_checks_review")
        .select("symbol, exchange, day, prev_close, open, high, low, close, bad_open, bad_high, bad_low, status")
        .eq("symbol", symbol)
        .eq("exchange", "NSE")
        .in("status", ["suspect", "bad"])
        .order("day", { ascending: false })
        .limit(3),
      // Was a second, sequential read after the candles and signals; it needs neither, so it joins this round.
      stayIn ? db.from("notification_prefs").select("stay_in").maybeSingle() : Promise.resolve({ data: null }),
    ]);

  if (!quoteRes.data) {
    const retired = (await getRetired(db, [symbol])).get(symbol);
    return retired ? { kind: "retired", retired } : { kind: "missing" };
  }

  // RLS hides a hidden rule from members; this also holds for a platform admin looking at the member page (ADR-086).
  const liveKeys = new Set(rules.map((r) => r.key as string));
  const isLive = (x: { strategy: string }) => liveKeys.has(x.strategy);

  const holdings = holdingsRes.data ?? [];
  const held = holdings.reduce((a, h) => a + Number(h.quantity), 0);
  const avgCost = held ? holdings.reduce((a, h) => a + Number(h.quantity) * Number(h.avg_price), 0) / held : 0;

  const aiReason = !byok
    ? "AI reads with your own key are part of Pro."
    : !aiConsentRes.data?.length
      ? "Allow AI processing in Settings → Privacy, then add a key in"
      : !aiKeysRes.data?.length
        ? "Add an Anthropic, OpenAI or Gemini key in"
        : undefined;

  return {
    kind: "ok",
    data: {
      quote: quoteRes.data as Quote,
      candles,
      benchmark,
      signals: ((signalsRes.data ?? []) as Signal[]).filter(isLive),
      rules,
      radar: (radarRes.data ?? []) as { id: string }[],
      held,
      avgCost,
      watches: ((watchRes.data ?? []) as StockPageData["watches"]).filter(isLive),
      note: research[0],
      news,
      aiReason,
      checks: ((checkRes.data ?? []) as StockPageData["checks"]).filter(isLive),
      health,
      priceChecks: (priceChecksRes.data ?? []) as CandleCheck[],
      stayInMessages: Boolean((prefsRes.data as { stay_in?: boolean } | null)?.stay_in),
    },
  };
}
