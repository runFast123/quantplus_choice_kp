import "server-only";

import { isoDaysAgo } from "@/lib/format";
import { throwIfFailed } from "@/lib/errors";
import { getLiveRuleKeys } from "@/server/live-rules";
import type { Quote, Signal, WatchlistItem } from "@/lib/types";
import { getBreadth, getQuotes, getSparks, type HoldingCore } from "@/server/market-data";
import { getNews, getResearch, type NewsItem, type ResearchNote } from "@/server/news-data";
import { can, type Session } from "@/server/session";

export interface OverviewData {
  /** Symbols on the radar (distinct, in the order added). */
  radarSymbols: string[];
  /** Radar plus held symbols. */
  tracked: string[];
  holdings: HoldingCore[];
  breadth: Awaited<ReturnType<typeof getBreadth>>;
  pushCount: number;
  quotes: Map<string, Quote>;
  sparks: Map<string, number[]>;
  notes: ResearchNote[];
  signals: Signal[];
  headlines: NewsItem[];
}

/**
 * Everything the Overview reads (RLS applies), in two rounds: the user's radar, holdings, consent and the market's
 * breadth first; then everything keyed on their stocks. `null` when the terms have not been accepted yet (the page
 * sends them to the welcome screen). A failed read throws (the route's error screen), never "none".
 */
export async function loadOverview(s: Session): Promise<OverviewData | null> {
  const db = s.supabase;
  const since = isoDaysAgo(14);
  // One round trip: the consent check runs with the first queries (it only decides a redirect).
  const [consentsRes, itemsRes, holdingsRes, breadth, pushRes] = await Promise.all([
    db.from("user_consents").select("purpose").eq("purpose", "terms").is("withdrawn_at", null).limit(1),
    db.from("watchlist_items").select("symbol, added_at").order("added_at"),
    can(s, "portfolio") ? db.from("holdings").select("symbol, quantity, avg_price") : Promise.resolve({ data: [] as HoldingCore[] }),
    getBreadth(db),
    db.from("push_subscriptions").select("id", { count: "exact", head: true }),
  ]);
  throwIfFailed(consentsRes, itemsRes, holdingsRes, pushRes); // a failed read shows the error screen, never "none"
  if (!consentsRes.data?.length) return null;

  const items = (itemsRes.data ?? []) as Pick<WatchlistItem, "symbol">[];
  const radarSymbols = [...new Set(items.map((i) => i.symbol))];
  const holdings = (holdingsRes.data ?? []) as OverviewData["holdings"];
  const tracked = [...new Set([...radarSymbols, ...holdings.map((h) => h.symbol)])];

  const liveKeys = await getLiveRuleKeys(db);
  const [quotes, sparks, signalsRes, notes, headlines] = await Promise.all([
    getQuotes(db, tracked),
    getSparks(db, radarSymbols, 45),
    tracked.length
      ? db
          .from("trading_signals")
          .select("id, symbol, exchange, strategy, signal_type, payload, generated_at")
          .in("symbol", tracked)
          .in("strategy", liveKeys)
          .gte("generated_at", since)
          .order("generated_at", { ascending: false })
          .limit(12)
      : Promise.resolve({ data: [] as Signal[] }),
    getResearch(db, radarSymbols),
    getNews(db, { symbols: tracked, limit: 6, kind: "news" }),
  ]);
  return { radarSymbols, tracked, holdings, breadth, pushCount: pushRes.count ?? 0, quotes, sparks, notes, signals: (signalsRes.data ?? []) as Signal[], headlines };
}
