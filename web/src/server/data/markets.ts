import "server-only";

import type { Quote } from "@/lib/types";
import { normalizeQuote } from "@/server/market-data";
import type { Session } from "@/server/session";

export const MARKETS_PAGE_SIZE = 100;

export interface MarketsFilters {
  segment: "sme" | "etf" | "index" | "all" | "equity";
  sector: string;
  signal: string;
  rsi: string;
  setup: string;
  value: string;
  /** The column to sort by and the direction (the page's SORTS). */
  order: { col: string; asc: boolean };
  page: number;
}

/** The columns the Markets list shows (market_snapshot also carries value_* and a few the list never reads). */
const COLUMNS =
  "symbol, exchange, name, sector, as_of, last_price, change_pct, volume, high_52w, low_52w, rsi, last_signal, last_signal_strategy, segment, setups";

export interface MarketsData {
  rows: Quote[];
  total: number;
  /** Symbols this user has on their radar. */
  onRadar: Set<string>;
}

/** One page of the Markets list plus the user's radar, read together (RLS applies). */
export async function loadMarkets(s: Session, f: MarketsFilters): Promise<MarketsData> {
  let q = s.supabase.from("market_snapshot").select(COLUMNS, { count: "exact" });
  if (f.segment !== "all") q = q.eq("segment", f.segment);
  if (f.sector) q = q.eq("sector", f.sector);
  if (f.signal === "buy" || f.signal === "exit") q = q.eq("last_signal", f.signal);
  if (f.rsi === "oversold") q = q.lte("rsi", 30);
  if (f.rsi === "overbought") q = q.gte("rsi", 70);
  if (f.setup) q = q.contains("setups", [f.setup]);
  // value_margin_pct and value_checks are null for a P/E under 3 (migration 75): those companies sort last and are not
  // counted as "below Pulse Value", like the value list.
  if (f.value === "below") q = q.gt("value_margin_pct", 0);
  if (f.value === "checks5") q = q.gte("value_checks", 5);
  q = q
    .order(f.order.col, { ascending: f.order.asc, nullsFirst: false })
    .order("symbol")
    .range((f.page - 1) * MARKETS_PAGE_SIZE, f.page * MARKETS_PAGE_SIZE - 1);

  const [{ data, count }, radarRes] = await Promise.all([q, s.supabase.from("watchlist_items").select("symbol")]);
  const rows = ((data ?? []) as unknown as Quote[]).map(normalizeQuote);
  return { rows, total: count ?? rows.length, onRadar: new Set((radarRes.data ?? []).map((r) => r.symbol as string)) };
}
