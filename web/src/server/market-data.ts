import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { readAllPages } from "@/lib/paginate";
import type { HealthRow } from "@/lib/rule-health";
import type { Candle, Holding, Quote, RetiredSymbol } from "@/lib/types";

export async function getQuotes(db: SupabaseClient, symbols?: string[]): Promise<Map<string, Quote>> {
  let q = db.from("market_snapshot").select("*");
  if (symbols) {
    if (!symbols.length) return new Map();
    q = q.in("symbol", symbols);
  }
  const { data } = await q;
  return new Map(((data ?? []) as Quote[]).map((r) => [r.symbol, normalizeQuote(r)]));
}

/** The header tape: NSE indices, then the 30 largest companies. */
export async function getTape(db: SupabaseClient): Promise<Quote[]> {
  const [idx, big] = await Promise.all([
    db.from("market_snapshot").select("*").eq("segment", "index").not("last_price", "is", null).order("symbol"),
    db.from("market_snapshot").select("*").eq("segment", "equity").not("mcap_rank", "is", null).order("mcap_rank").limit(30),
  ]);
  const order = ["NIFTY", "BANKNIFTY", "NIFTYIT", "NIFTYMIDCAP100", "NIFTYSMALLCAP100", "INDIAVIX"];
  const indices = ((idx.data ?? []) as Quote[]).filter((q) => order.includes(q.symbol)).sort((a, b) => order.indexOf(a.symbol) - order.indexOf(b.symbol));
  return [...indices, ...((big.data ?? []) as Quote[])].map(normalizeQuote);
}

/**
 * Market breadth across every listed NSE stock (counted in the database), and
 * leaders / laggards among the 500 largest — SME names hitting their price band
 * would otherwise fill the list every day.
 */
export async function getBreadth(db: SupabaseClient) {
  const base = () => db.from("market_snapshot").select("symbol", { count: "exact", head: true }).eq("segment", "equity");
  const movers = (asc: boolean) =>
    db.from("market_snapshot").select("*").eq("segment", "equity").lte("mcap_rank", 500).not("change_pct", "is", null)
      .order("change_pct", { ascending: asc }).limit(4);
  const [up, down, total, leaders, laggards] = await Promise.all([
    base().gt("change_pct", 0), base().lt("change_pct", 0), base().not("change_pct", "is", null), movers(false), movers(true),
  ]);
  const lead = ((leaders.data ?? []) as Quote[]).map(normalizeQuote);
  return {
    up: up.count ?? 0,
    down: down.count ?? 0,
    total: total.count ?? 0,
    leaders: lead,
    laggards: ((laggards.data ?? []) as Quote[]).map(normalizeQuote),
    asOf: lead[0]?.as_of ?? null,
  };
}

/** Symbols among `symbols` that no longer trade, with the note explaining why. */
export async function getRetired(db: SupabaseClient, symbols: string[]): Promise<Map<string, RetiredSymbol>> {
  if (!symbols.length) return new Map();
  const { data } = await db.from("market_symbols").select("symbol, name, status_note, successors").in("symbol", symbols).eq("is_active", false);
  return new Map(((data ?? []) as RetiredSymbol[]).map((r) => [r.symbol, r]));
}

/** PostgREST returns numeric as string; normalise once at the edge. */
export function normalizeQuote(r: Quote): Quote {
  const n = (v: unknown) => (v == null ? null : Number(v));
  return {
    ...r,
    last_price: n(r.last_price),
    prev_close: n(r.prev_close),
    change: n(r.change),
    change_pct: n(r.change_pct),
    volume: n(r.volume),
    high_52w: n(r.high_52w),
    low_52w: n(r.low_52w),
    rsi: n(r.rsi),
    mcap_rank: n(r.mcap_rank),
    setups: Array.isArray(r.setups) ? r.setups : [],
  };
}

/** Daily closes for sparklines, oldest → newest. Queried in chunks so no request passes the 1,000-row cap. */
export async function getSparks(db: SupabaseClient, symbols: string[], days = 45): Promise<Map<string, number[]>> {
  if (!symbols.length) return new Map();
  const since = new Date(Date.now() - days * 86400000).toISOString();
  const per = Math.max(1, Math.floor(1000 / days));
  const chunks = Array.from({ length: Math.ceil(symbols.length / per) }, (_, i) => symbols.slice(i * per, (i + 1) * per));
  const parts = await Promise.all(
    chunks.map((chunk) =>
      db
        .from("market_candles")
        .select("symbol, ts, close")
        .eq("interval", "1d")
        .in("symbol", chunk)
        .gte("ts", since)
        .order("ts", { ascending: true })
        .limit(chunk.length * days),
    ),
  );
  const out = new Map<string, number[]>();
  for (const r of parts.flatMap((p) => p.data ?? [])) {
    const arr = out.get(r.symbol) ?? [];
    arr.push(Number(r.close));
    out.set(r.symbol, arr);
  }
  return out;
}

/**
 * Rule health (migration 40): each rule's latest daily check and the share of its recent trades that made money over
 * the last year of checks, oldest → newest. Empty when the table isn't there yet.
 */
export async function getRuleHealth(db: SupabaseClient): Promise<{ latest: Map<string, HealthRow>; history: Map<string, number[]> }> {
  const since = new Date(Date.now() - 365 * 86400000).toISOString().slice(0, 10);
  // A year of daily rows for seven rules is more than PostgREST's 1,000-row page (1,130 on 18 Nov 2026), so read every
  // page; newest first, so `latest` is right even if a later page fails (then the sparkline is just shorter).
  const PAGE = 1000;
  const data: HealthRow[] = []; // numbers may arrive as strings (numeric columns); converted below
  for (let from = 0; ; from += PAGE) {
    const { data: rows, error } = await db
      .from("rule_health")
      .select("strategy, day, trades, made, made_pct, expected_pct, low_pct, high_pct, avg_pct, status, causes, first_exit, last_exit")
      .gte("day", since)
      .order("day", { ascending: false })
      .order("strategy")
      .range(from, from + PAGE - 1);
    if (error || !rows) break;
    data.push(...(rows as HealthRow[]));
    if (rows.length < PAGE) break;
  }
  const latest = new Map<string, HealthRow>();
  const history = new Map<string, number[]>();
  for (const r of data ?? []) {
    const row = toHealthRow(r);
    if (!latest.has(row.strategy)) latest.set(row.strategy, row);
    if (row.made_pct != null) history.set(row.strategy, [row.made_pct, ...(history.get(row.strategy) ?? [])]);
  }
  return { latest, history };
}

const toHealthRow = (r: HealthRow): HealthRow => ({
  ...r,
  trades: Number(r.trades),
  made: Number(r.made),
  made_pct: r.made_pct == null ? null : Number(r.made_pct),
  expected_pct: Number(r.expected_pct),
  low_pct: Number(r.low_pct),
  high_pct: Number(r.high_pct),
  avg_pct: r.avg_pct == null ? null : Number(r.avg_pct),
});

/**
 * Only each rule's latest health check (no year of history): one small read for pages that show the status chip, not
 * the sparkline (the admin console). The checks run every session, so the last 30 days hold every rule's latest.
 */
export async function getLatestRuleHealth(db: SupabaseClient): Promise<Map<string, HealthRow>> {
  const since = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
  const { data } = await db
    .from("rule_health")
    .select("strategy, day, trades, made, made_pct, expected_pct, low_pct, high_pct, avg_pct, status, causes, first_exit, last_exit")
    .gte("day", since)
    .order("day", { ascending: false })
    .order("strategy")
    .limit(1000);
  const latest = new Map<string, HealthRow>();
  for (const r of (data ?? []) as HealthRow[]) if (!latest.has(r.strategy)) latest.set(r.strategy, toHealthRow(r));
  return latest;
}

const CANDLE_PAGE_SIZE = 1000;

async function fetchCandlePages<Row, Out>(
  db: SupabaseClient,
  select: string,
  symbol: string,
  exchange: string,
  days: number,
  mapRow: (row: Row) => Out,
): Promise<Out[]> {
  const since = new Date(Date.now() - days * 86400000).toISOString();
  // An error on any page throws (lib/paginate.ts): a failed later page must not look like the end of the data.
  const rows = await readAllPages<Row>(
    (from, to) =>
      db
        .from("market_candles")
        .select(select)
        .eq("symbol", symbol)
        .eq("exchange", exchange)
        .eq("interval", "1d")
        .gte("ts", since)
        .order("ts", { ascending: true })
        .range(from, to) as unknown as PromiseLike<{ data: Row[] | null; error: { message: string } | null }>,
    CANDLE_PAGE_SIZE,
    `market_candles ${symbol}`,
  );
  return rows.map(mapRow);
}

/**
 * Daily candles, oldest → newest. The default covers everything stored (paginating past PostgREST's 1,000-row cap),
 * so the chart's ALL range holds every past signal even as history grows past 1,000 sessions.
 */
export async function getCandles(db: SupabaseClient, symbol: string, exchange = "NSE", days = 1300): Promise<Candle[]> {
  return fetchCandlePages<
    { ts: string; open: number | string; high: number | string; low: number | string; close: number | string; volume: number | string },
    Candle
  >(db, "ts, open, high, low, close, volume", symbol, exchange, days, (c) => ({
    ts: c.ts,
    open: Number(c.open),
    high: Number(c.high),
    low: Number(c.low),
    close: Number(c.close),
    volume: Number(c.volume),
  }));
}

/**
 * Daily closes only (an index to measure a stock against), as candles with open = high = low = close and no volume, so
 * they pair with `buildTradeLog`'s benchmark. Same window and pagination as `getCandles`; an unreadable index gives [].
 */
export async function getCloses(db: SupabaseClient, symbol: string, exchange = "NSE", days = 1300): Promise<Candle[]> {
  try {
    return await fetchCandlePages<{ ts: string; close: number | string }, Candle>(db, "ts, close", symbol, exchange, days, (c) => {
      const close = Number(c.close);
      return { ts: c.ts, open: close, high: close, low: close, close, volume: 0 };
    });
  } catch (e) {
    // The whole benchmark or none of it: never a series cut short by a failed page.
    console.error("benchmark closes unreadable:", (e as Error).message);
    return [];
  }
}

/** The part of a holding the money maths reads (pages that only total a portfolio select just these). */
export type HoldingCore = Pick<Holding, "symbol" | "quantity" | "avg_price">;

export interface Position<H extends HoldingCore = Holding> {
  holding: H;
  quote: Quote | undefined;
  invested: number;
  value: number;
  dayPnl: number;
  totalPnl: number;
  totalPct: number;
}

export function positions<H extends HoldingCore = Holding>(holdings: H[], quotes: Map<string, Quote>): Position<H>[] {
  return holdings.map((h) => {
    const quantity = Number(h.quantity);
    const avg = Number(h.avg_price);
    const q = quotes.get(h.symbol);
    const last = q?.last_price ?? avg;
    const invested = quantity * avg;
    const value = quantity * last;
    return {
      holding: { ...h, quantity, avg_price: avg },
      quote: q,
      invested,
      value,
      dayPnl: quantity * (q?.change ?? 0),
      totalPnl: value - invested,
      totalPct: invested ? ((value - invested) / invested) * 100 : 0,
    };
  });
}

export function summarize(ps: Position<HoldingCore>[]) {
  const invested = ps.reduce((s, p) => s + p.invested, 0);
  const value = ps.reduce((s, p) => s + p.value, 0);
  const dayPnl = ps.reduce((s, p) => s + p.dayPnl, 0);
  const prevValue = value - dayPnl;
  return {
    invested,
    value,
    dayPnl,
    dayPct: prevValue ? (dayPnl / prevValue) * 100 : 0,
    totalPnl: value - invested,
    totalPct: invested ? ((value - invested) / invested) * 100 : 0,
  };
}
