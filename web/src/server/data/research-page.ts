import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { LOW_PE, VALUATION_COLUMNS, type FinancialYear, type Strength, type Valuation } from "@/lib/valuation";
import { normalizeNote, type ResearchNote } from "@/server/news-data";

export const PAGE_SIZE = 50;

const VALUE_SORT: Record<string, { col: string; asc: boolean }> = {
  margin: { col: "margin_pct", asc: false },
  checks: { col: "checks_met", asc: false },
  pe: { col: "pe", asc: true },
};
const SORT: Record<string, { col: string; asc: boolean }> = {
  score: { col: "score", asc: false },
  low: { col: "score", asc: true },
  change: { col: "score_change", asc: false },
  news: { col: "news_count", asc: false },
};

/** The stocks on the user's radar or held (the "My radar & portfolio" scope). */
export async function loadMine(db: SupabaseClient): Promise<string[]> {
  const [w, h] = await Promise.all([db.from("watchlist_items").select("symbol"), db.from("holdings").select("symbol")]);
  return [...new Set([...(w.data ?? []), ...(h.data ?? [])].map((r) => r.symbol as string))];
}

export interface StockFocusData {
  valuation: Valuation | null;
  years: FinancialYear[];
  /** The company's name and its research note's headline figures. */
  note: { name: string; stance: string; score: number; headline: string } | null;
}

/** One company's value check and note (the focus block at the top). */
export async function loadStockFocus(db: SupabaseClient, symbol: string): Promise<StockFocusData> {
  const [valueRes, yearsRes, noteRes] = await Promise.all([
    db.from("market_valuation").select(VALUATION_COLUMNS).eq("symbol", symbol).eq("exchange", "NSE").maybeSingle(),
    db
      .from("company_financials")
      .select("fiscal_year_end, revenue, net_income, eps, book_value_per_share, operating_cf, capex, total_debt")
      .eq("symbol", symbol)
      .eq("exchange", "NSE")
      .order("fiscal_year_end", { ascending: false })
      .limit(6),
    // research_list holds the latest note's headline figures, one row per stock; the block never shows the factors, so
    // the research_latest view (every note's factors) is not read.
    db.from("research_list").select("name, stance, score, headline").eq("symbol", symbol).eq("exchange", "NSE").maybeSingle(),
  ]);
  const n = noteRes.data as { name: string; stance: string; score: number | string; headline: string } | null;
  return {
    valuation: (valueRes.data as Valuation | null) ?? null,
    years: (yearsRes.data ?? []) as FinancialYear[],
    note: n ? { name: n.name, stance: n.stance, score: Number(n.score), headline: n.headline } : null,
  };
}

export type StanceTurn = { symbol: string; name: string; score: number; prev_score: number | null; prev_stance: string };

export interface NotesListData {
  notes: ResearchNote[];
  total: number;
  counts: Record<string, number>;
  up: StanceTurn[];
  down: StanceTurn[];
  /** The notes' own read failed: said as a failure, never shown as "0 notes". */
  loadFailed: boolean;
}

/** The research notes: a page of notes, the stance counts and the stocks whose stance just turned (one parallel round). */
export async function loadNotesList(
  db: SupabaseClient,
  o: { mine: string[] | undefined; q: string; stance: string; sort: string; segment: "sme" | "etf" | "index" | "all" | "equity"; page: number },
): Promise<NotesListData> {
  const { mine, q, stance, segment, page } = o;
  const order = SORT[o.sort] ?? SORT.score;
  const base = (head: boolean, select = "*") => {
    // research_list (migration 56): the list's columns, one row per stock, kept in step with the notes; the
    // research_latest view walks every stock's notes and took 3.2 s cold (the page asks six times at once).
    let qb = db.from("research_list").select(head ? "symbol" : select, { count: "exact", head });
    if (mine) qb = qb.in("symbol", mine);
    if (segment !== "all") qb = qb.eq("segment", segment);
    if (q) qb = qb.or(`symbol.ilike.%${q}%,name.ilike.%${q}%`);
    return qb;
  };
  const countOf = (k: string) => base(true).eq("stance", k);
  // Stocks whose stance changed at the latest note, biggest scores first.
  const turned = (to: "constructive" | "cautious") =>
    base(false, "symbol, name, score, prev_score, stance, prev_stance")
      .eq("stance", to)
      .not("prev_stance", "is", null)
      .neq("prev_stance", to)
      .order("score", { ascending: to === "cautious" })
      .limit(6);
  const empty = mine !== undefined && mine.length === 0;
  // The list's own columns: `*` also read every note's factors (large JSON) for all 2,560 stocks before sorting, which
  // took 0.7–3 s cold as a signed-in user and could pass the 8 s limit under load (the page then showed "0 notes").
  let list = base(false, "symbol, exchange, name, sector, as_of, score, stance, prev_stance, prev_score, headline, news_count, filing_count, segment, mcap_rank, score_change");
  if (stance) list = list.eq("stance", stance);
  const [listRes, c1, c2, c3, upRes, downRes] = empty
    ? [{ data: [], count: 0 }, { count: 0 }, { count: 0 }, { count: 0 }, { data: [] }, { data: [] }]
    : await Promise.all([
        list
          .order(order.col, { ascending: order.asc, nullsFirst: false })
          .order("symbol")
          .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1),
        countOf("constructive"),
        countOf("neutral"),
        countOf("cautious"),
        turned("constructive"),
        turned("cautious"),
      ]);
  const notes = ((listRes.data ?? []) as unknown as Record<string, unknown>[]).map(normalizeNote);
  return {
    notes,
    total: listRes.count ?? notes.length,
    counts: { constructive: c1.count ?? 0, neutral: c2.count ?? 0, cautious: c3.count ?? 0 },
    up: (upRes.data ?? []) as unknown as StanceTurn[],
    down: (downRes.data ?? []) as unknown as StanceTurn[],
    loadFailed: "error" in listRes && !!listRes.error,
  };
}

export type ValueRow = Pick<Valuation, "symbol" | "last_price" | "pulse_value" | "margin_pct" | "pe" | "checks_met" | "checks_total"> & { strength: Strength };

export interface ValueListData {
  rows: ValueRow[];
  total: number;
  failed: boolean;
  /** Companies left out for a P/E under LOW_PE (Pulse Value doesn't fit them). */
  leftOut: number;
  names: Map<string, string>;
}

/** Every company's value check, one page, widest margin first by default. */
export async function loadValueList(
  db: SupabaseClient,
  o: { mine: Promise<string[]> | undefined; q: string; show: string; strength: "strong" | "fair" | "weak" | undefined; sort: string; page: number },
): Promise<ValueListData> {
  const { q, show, strength, page } = o;
  const sort = VALUE_SORT[o.sort] ? o.sort : "margin";
  const order = VALUE_SORT[sort];
  // The left-out count depends on nothing else, so it starts now and runs beside the name search.
  const outP = db.from("market_valuation").select("symbol", { count: "exact", head: true }).eq("exchange", "NSE").gt("pe", 0).lt("pe", LOW_PE);

  // A search by name goes through the notes list (one row per stock, with names); the value view has symbols only. It
  // runs beside the user's own stocks, which it does not depend on.
  const [mine, found] = await Promise.all([
    o.mine,
    q
      ? db
          .from("research_list")
          .select("symbol")
          .or(`symbol.ilike.%${q}%,name.ilike.%${q}%`)
          .limit(200)
          .then((r) => (r.data ?? []).map((x) => x.symbol as string))
      : undefined,
  ]);
  const none = (mine !== undefined && mine.length === 0) || (found !== undefined && found.length === 0);

  let list = db
    .from("market_valuation")
    .select("symbol, last_price, pulse_value, margin_pct, pe, checks_met, checks_total, strength", { count: "exact" })
    .eq("exchange", "NSE");
  if (mine) list = list.in("symbol", mine);
  if (found) list = list.in("symbol", found);
  if (show === "below") list = list.gt("margin_pct", 0);
  if (show === "checks5") list = list.gte("checks_met", 5);
  if (strength) list = list.eq("strength", strength);
  if (sort === "pe") list = list.gt("pe", 0);
  // A P/E under 3 (a one-off year, a company in trouble or bad figures) would lead the list; Pulse Value doesn't fit them.
  list = list.or(`pe.is.null,pe.lte.0,pe.gte.${LOW_PE}`);
  list = list.order(order.col, { ascending: order.asc, nullsFirst: false });
  if (sort === "checks") list = list.order("margin_pct", { ascending: false, nullsFirst: false });

  const [res, outRes] = await Promise.all([
    none ? Promise.resolve({ data: [] as ValueRow[], count: 0, error: null as unknown }) : list.order("symbol").range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1),
    outP,
  ]);
  const rows = (res.data ?? []) as ValueRow[];
  const names = new Map<string, string>();
  if (rows.length) {
    const n = await db.from("research_list").select("symbol, name").in("symbol", rows.map((r) => r.symbol));
    for (const x of n.data ?? []) names.set(x.symbol as string, x.name as string);
  }
  return { rows, total: res.count ?? rows.length, failed: Boolean(res.error), leftOut: none ? 0 : (outRes.count ?? 0), names };
}
