import {
  cycleStats, simulateWealth, DEFAULT_SIM_CONFIG,
  type SignalCycle, type SimAction, type SimConfig, type SimEvent, type SimResult,
} from "./wealth-sim";

/**
 * QuantGrowth's reports (ADR-096): the owner's private data files turned into one run's results. Pure and
 * server-side: the files themselves (prices, signals) never reach the browser, only what this builds from them.
 */

/** The list of stocks, the market calendar and the data's own quality figures. */
export interface WealthIndex {
  v: 1;
  /** Opaque name of this delivery of the data: the same snapshot and inputs always give the same result. */
  snapshot: string;
  /** First and last session. */
  first: string;
  asOf: string;
  calendar: string[];
  stocks: WealthStock[];
  coverage: { year: number; rows: number; companies: number }[];
  audit: { sourceRows: number; usableRows: number; addedActions: number; unresolvedChanges: number; actionsToReview: number };
  /** Set once the nightly feed has added days after the owner's kit (ADR-099). `signalsTo`: the last day signals cover. */
  feed?: { kitAsOf: string; signalsTo: string; toCheck: number };
}

export interface WealthStock {
  symbol: string;
  name: string;
  code: number;
  first: string;
  last: string;
  signals: number;
  /** Sessions between first and last with no price. */
  missing: number;
  /** Price-adjustment changes no recorded bonus or split explains. */
  unresolved: number;
  /** Recorded actions that still need a check. */
  toReview: number;
}

/** One stock's file. Opens and closes are unadjusted, one per calendar session from `from`; null = no price that day. */
export interface WealthPack {
  v: 1;
  symbol: string;
  code: number;
  from: number;
  o: (number | null)[];
  c: (number | null)[];
  actions: { date: string; kind: SimAction["kind"]; value: number; added?: boolean }[];
  cycles: SignalCycle[];
  /** Size rank among the companies in the data, at each year's first session. */
  ranks: Record<string, number>;
  issues: { date: string; what: "unresolved" | "review" | "added" | "demerger" | "rights" }[];
}

export interface WealthInputs extends SimConfig {
  symbols: string[];
  start: string;
  end: string;
}

export const MAX_WEALTH_STOCKS = 20;
export const DEFAULT_WEALTH_CONFIG = DEFAULT_SIM_CONFIG;

export type TradeKind = "bought" | "reinvested" | "dividend" | "bonus" | "split" | "waiting" | "skipped";
export const TRADE_LABEL: Record<TradeKind, string> = {
  bought: "Bought on signal",
  reinvested: "Dividend reinvested",
  dividend: "Dividend received",
  bonus: "Bonus shares",
  split: "Share split",
  waiting: "Dividend waiting",
  skipped: "Signal skipped",
};
const TRADE_KIND: Partial<Record<SimEvent["type"], TradeKind>> = {
  SIGNAL_BUY: "bought", DIVIDEND_REINVEST: "reinvested", DIVIDEND: "dividend", BONUS: "bonus", SPLIT: "split", REINVEST_PENDING: "waiting", SIGNAL_SKIPPED: "skipped",
};

/** One line of the stock ledger. Money in rupees, unrounded; null = does not apply or not known. */
export interface TradeRow {
  n: number;
  date: string;
  symbol: string;
  name: string;
  code: number;
  kind: TradeKind;
  signalDate: string | null;
  exDate: string | null;
  exDates: string[];
  sharesBefore: number;
  change: number;
  sharesAfter: number;
  price: number | null;
  value: number | null;
  cost: number | null;
  spent: number | null;
  /** Running totals for this stock after the event. */
  signalSpent: number;
  dividendSpent: number;
  close: number | null;
  holdingValue: number | null;
  dividend: number | null;
  perShare: number | null;
  eligible: number | null;
  factor: number | null;
  ratio: string | null;
  dividendCash: number;
  target: number | null;
  note: string | null;
}

export interface StockRow {
  symbol: string;
  name: string;
  code: number;
  signalSpent: number;
  dividendSpent: number;
  invested: number;
  shares: number;
  mark: number | null;
  markDate: string | null;
  value: number | null;
  dividendsEarned: number;
  dividendCash: number;
  status: "close" | "stale" | "none";
}

export interface WealthPoint {
  date: string;
  paidIn: number;
  stocks: number | null;
  reserve: number;
  wealth: number | null;
}

export interface CycleRow extends SignalCycle {
  symbol: string;
  name: string;
  code: number;
}

export interface WealthView {
  snapshot: string;
  inputs: WealthInputs;
  /** The first and last session simulated; the last one is the valuation date. */
  from: string;
  to: string;
  summary: {
    paidIn: number;
    instalments: number;
    wealth: number | null;
    profit: number | null;
    /** Fractions a year / of the peak, not percent. */
    xirr: number | null;
    maxDrawdown: number | null;
    stocks: number | null;
    reserve: number;
    cash: number;
    deployable: number;
    signalSpent: number;
    buys: number;
    skipped: number;
    costs: number;
  };
  reserve: { bought: number; sold: number; credited: number; wholeUnits: number; fraction: number; waiting: number; income: number };
  dividends: { earned: number; spent: number; waiting: number; shares: number; purchases: number };
  years: { year: number; instalments: number; paidIn: number }[];
  /** The dated instalments, for the comparison with a fund or index. */
  flows: { date: string; amount: number }[];
  chart: WealthPoint[];
  stocks: StockRow[];
  trades: TradeRow[];
  /** Every signal inside the dates, whether or not there was money for it. */
  signals: {
    all: ReturnType<typeof cycleStats> & { signals: number };
    perStock: (ReturnType<typeof cycleStats> & { symbol: string; name: string; signals: number })[];
    cycles: CycleRow[];
  };
  quality: { symbol: string; name: string; first: string; last: string; missing: number; rankAtStart: number | null; issues: WealthPack["issues"] }[];
  /** The ledger's own controls (each must be true). */
  checks: { label: string; ok: boolean }[];
}

const CHART_POINTS = 420;
const near = (a: number, b: number) => Math.abs(a - b) <= 0.01 + Math.max(Math.abs(a), Math.abs(b)) * 1e-9;
const sum = <T,>(rows: T[], f: (r: T) => number) => rows.reduce((a, r) => a + f(r), 0);

/** a new shares for every b held, from a multiplier (2 → "1 for 1", 1.5 → "1 for 2", 5 → "5 for 1" for a split). */
export function ratioText(kind: "bonus" | "split", factor: number): string {
  const extra = kind === "bonus" ? factor - 1 : factor;
  for (let b = 1; b <= 100; b++) {
    const a = extra * b;
    if (Math.abs(a - Math.round(a)) < 1e-6 && Math.round(a) > 0) return `${Math.round(a)} for ${b}`;
  }
  return `×${Number(factor.toFixed(6))}`;
}

export interface WealthRun {
  result: SimResult;
  view: WealthView;
}

/** Runs one plan on the files of the chosen stocks. Throws with a plain message when an input can't be used. */
export function runWealth(index: WealthIndex, packs: WealthPack[], inputs: WealthInputs): WealthRun {
  const { symbols, start, end, ...config } = inputs;
  const info = new Map(index.stocks.map((s) => [s.symbol, s]));
  const pack = new Map(packs.map((p) => [p.symbol, p]));
  for (const s of symbols) if (!info.has(s) || !pack.has(s)) throw new Error(`${s} isn't in this data.`);
  if (!index.calendar.some((d) => d >= start && d <= end)) throw new Error("There is no trading day between those dates.");

  const result = simulateWealth({
    calendar: index.calendar,
    bars: Object.fromEntries(symbols.map((s) => {
      const p = pack.get(s)!;
      return [s, p.o.map((rawOpen, i) => ({ date: index.calendar[p.from + i], rawOpen, rawClose: p.c[i] }))];
    })),
    actions: symbols.flatMap((s) => pack.get(s)!.actions.map((a) => ({ code: s, date: a.date, kind: a.kind, ...(a.kind === "dividend" ? { dps: a.value } : { factor: a.value }) }))),
    signals: symbols.flatMap((s) => pack.get(s)!.cycles.map((c) => ({ code: s, date: c.signalDate }))),
    codes: symbols, start, end, config,
  });
  const { days, events, holdings } = result;
  const last = days[days.length - 1];
  const at = new Map(index.calendar.map((d, i) => [d, i]));
  const closeOn = (s: string, date: string) => {
    const p = pack.get(s)!;
    const v = p.c[at.get(date)! - p.from];
    return v && v > 0 ? v : null;
  };

  const spent = new Map(symbols.map((s) => [s, { signal: 0, dividend: 0, cash: 0, shares: 0 }]));
  const trades: TradeRow[] = [];
  for (const e of events) {
    const kind = TRADE_KIND[e.type];
    if (!kind || !e.code) continue;
    const run = spent.get(e.code)!;
    const buy = kind === "bought" || kind === "reinvested";
    const out = buy ? e.amount + e.fee : 0;
    if (kind === "bought") run.signal += out;
    if (kind === "reinvested") run.dividend += out;
    if (e.dividendsAfter !== undefined) run.cash = e.dividendsAfter;
    const before = e.sharesBefore ?? run.shares;
    run.shares = e.sharesAfter ?? run.shares;
    const close = closeOn(e.code, e.date);
    trades.push({
      n: e.n, date: e.date, symbol: e.code, name: info.get(e.code)!.name, code: info.get(e.code)!.code, kind,
      signalDate: e.signalDate ?? null, exDate: e.exDate ?? null, exDates: e.exDates ?? [],
      sharesBefore: before, change: run.shares - before, sharesAfter: run.shares,
      price: buy ? e.price : null, value: buy ? e.amount : null, cost: buy ? e.fee : null, spent: buy ? out : null,
      signalSpent: run.signal, dividendSpent: run.dividend,
      close, holdingValue: run.shares === 0 ? 0 : close === null ? null : run.shares * close,
      dividend: kind === "dividend" ? e.amount : null, perShare: kind === "dividend" ? e.price : null, eligible: kind === "dividend" ? e.quantity : null,
      factor: kind === "bonus" || kind === "split" ? e.price : null, ratio: kind === "bonus" || kind === "split" ? ratioText(kind, e.price) : null,
      dividendCash: run.cash, target: e.target ?? null, note: e.note ?? null,
    });
  }

  const held = new Map(holdings.map((h) => [h.code, h]));
  const stocks = symbols.map((s): StockRow => {
    const h = held.get(s);
    const i = info.get(s)!;
    const signalSpent = h?.signalInvestment ?? 0;
    const dividendSpent = h?.dividendReinvestment ?? 0;
    const shares = h?.shares ?? 0;
    return {
      symbol: s, name: i.name, code: i.code, signalSpent, dividendSpent, invested: signalSpent + dividendSpent, shares,
      mark: shares > 0 ? h!.mark : null, markDate: shares > 0 ? h!.markDate : null, value: h ? h.value : 0,
      dividendsEarned: h?.dividendsEarned ?? 0, dividendCash: h?.dividendsPending ?? 0,
      status: shares <= 0 ? "none" : h!.stale ? "stale" : "close",
    };
  });

  const sips = events.filter((e) => e.type === "MONTHLY_SIP");
  const units = (t: SimEvent["type"]) => sum(events.filter((e) => e.type === t), (e) => e.quantity);
  const lastEvent = events[events.length - 1];
  const heldUnits = lastEvent?.reserveUnitsAfter ?? 0;
  const wholeUnits = Math.floor(heldUnits + 1e-9);
  const waitingUnits = lastEvent?.pendingUnitsAfter ?? 0;
  const credited = units("RESERVE_CREDIT");
  const reinvested = trades.filter((t) => t.kind === "reinvested");
  const byYear = new Map<number, { instalments: number; paidIn: number }>();
  for (const e of sips) {
    const y = Number(e.date.slice(0, 4));
    const row = byYear.get(y) ?? { instalments: 0, paidIn: 0 };
    byYear.set(y, { instalments: row.instalments + 1, paidIn: row.paidIn + e.amount });
  }

  // Enough points to draw; the last session is always one of them. The daily file has every session.
  const step = Math.max(1, Math.ceil(days.length / CHART_POINTS));
  const chart = days.filter((_, i) => i % step === 0 || i === days.length - 1).map((d): WealthPoint => ({ date: d.date, paidIn: d.contributions, stocks: d.equity, reserve: d.reserve + d.cash, wealth: d.wealth }));

  const cycles = symbols.flatMap((s) => pack.get(s)!.cycles.filter((c) => c.signalDate >= start && c.signalDate <= end).map((c): CycleRow => ({ ...c, symbol: s, name: info.get(s)!.name, code: info.get(s)!.code })));
  const stats = (rows: CycleRow[]) => ({ ...cycleStats(rows), signals: rows.length });

  const dividendsEarned = sum(stocks, (s) => s.dividendsEarned);
  const dividendsSpent = sum(stocks, (s) => s.dividendSpent);
  const dividendsWaiting = sum(stocks, (s) => s.dividendCash);
  const startYear = start.slice(0, 4);

  return {
    result,
    view: {
      snapshot: index.snapshot, inputs, from: days[0].date, to: last.date,
      summary: {
        paidIn: result.contributions, instalments: result.instalments, wealth: result.wealth, profit: result.profit, xirr: result.xirr, maxDrawdown: result.maxDrawdown,
        stocks: last.equity, reserve: last.reserve, cash: last.cash, deployable: result.deployable, signalSpent: result.deployedOnSignals, buys: result.executedBuys,
        skipped: trades.filter((t) => t.kind === "skipped").length, costs: sum(events, (e) => e.fee),
      },
      reserve: { bought: units("RESERVE_BUY"), sold: units("RESERVE_SELL"), credited, wholeUnits, fraction: heldUnits - wholeUnits, waiting: waitingUnits, income: (credited + waitingUnits) * config.reservePrice },
      dividends: { earned: dividendsEarned, spent: dividendsSpent, waiting: dividendsWaiting, shares: sum(reinvested, (t) => t.change), purchases: reinvested.length },
      years: [...byYear].map(([year, r]) => ({ year, ...r })),
      flows: sips.map((e) => ({ date: e.date, amount: e.amount })),
      chart, stocks, trades,
      signals: { all: stats(cycles), perStock: symbols.map((s) => ({ symbol: s, name: info.get(s)!.name, ...stats(cycles.filter((c) => c.symbol === s)) })), cycles },
      quality: symbols.map((s) => {
        const p = pack.get(s)!;
        const i = info.get(s)!;
        return { symbol: s, name: i.name, first: i.first, last: i.last, missing: i.missing, rankAtStart: p.ranks[startYear] ?? null, issues: p.issues };
      }),
      checks: [
        { label: "Money paid in equals the monthly instalments added up", ok: near(result.contributions, sum(sips, (e) => e.amount)) },
        { label: "Every share is accounted for, event by event", ok: symbols.every((s) => near(sum(trades.filter((t) => t.symbol === s), (t) => t.change), held.get(s)?.shares ?? 0)) },
        { label: "Stock values add up to the stocks total", ok: last.equity !== null && near(last.equity, sum(stocks, (s) => s.value ?? NaN)) },
        { label: "Dividends received less reinvested equals dividends waiting", ok: near(dividendsEarned - dividendsSpent, dividendsWaiting) },
        { label: "Stocks, reserve, cash and waiting dividends add up to the total", ok: last.wealth !== null && near(last.wealth, last.equity! + last.reserve + last.cash + last.pendingDividends) },
        { label: "Cash was never below zero", ok: events.every((e) => e.cashAfter >= -1e-6) },
      ],
    },
  };
}

// ------------------------------------------------------------------ downloads

export const WEALTH_FILES = ["trades", "stocks", "daily", "transactions", "sip", "dividends", "signals"] as const;
export type WealthFile = (typeof WEALTH_FILES)[number];
export const WEALTH_FILE_LABEL: Record<WealthFile, string> = {
  trades: "Stock ledger", stocks: "Stocks and value", daily: "Day-by-day value", transactions: "Every transaction", sip: "Monthly instalments", dividends: "Dividends", signals: "Signals and what followed",
};

type Cell = string | number | null | undefined;
/** Numbers keep their full precision; a text cell that a spreadsheet could run as a formula gets a leading quote. */
function cell(v: Cell): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : "";
  const s = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export function toCsv<T>(columns: [string, (row: T) => Cell][], rows: T[]): string {
  return [columns.map(([h]) => cell(h)).join(","), ...rows.map((r) => columns.map(([, f]) => cell(f(r))).join(","))].join("\r\n") + "\r\n";
}

const TRADE_COLUMNS: [string, (t: TradeRow) => Cell][] = [
  ["Event no.", (t) => t.n], ["Date", (t) => t.date], ["Signal date", (t) => t.signalDate], ["Ex-date", (t) => t.exDate], ["Dividend dates reinvested", (t) => t.exDates.join("; ")],
  ["Stock", (t) => t.name], ["Symbol", (t) => t.symbol], ["Company code", (t) => t.code], ["Event", (t) => TRADE_LABEL[t.kind]],
  ["Shares before", (t) => t.sharesBefore], ["Shares change", (t) => t.change], ["Shares after", (t) => t.sharesAfter],
  ["Price paid (₹)", (t) => t.price], ["Purchase value (₹)", (t) => t.value], ["Costs (₹)", (t) => t.cost], ["Cash spent (₹)", (t) => t.spent],
  ["Total spent on signals (₹)", (t) => t.signalSpent], ["Total dividends reinvested (₹)", (t) => t.dividendSpent], ["Total invested (₹)", (t) => t.signalSpent + t.dividendSpent],
  ["Closing price that day (₹)", (t) => t.close], ["Holding value that day (₹)", (t) => t.holdingValue],
  ["Dividend received (₹)", (t) => t.dividend], ["Dividend per share (₹)", (t) => t.perShare], ["Shares entitled", (t) => t.eligible],
  ["Share multiplier", (t) => t.factor], ["Ratio", (t) => t.ratio], ["Dividend cash waiting (₹)", (t) => t.dividendCash], ["Amount set aside (₹)", (t) => t.target], ["Note", (t) => t.note],
];
/** Also used in the browser for the rows a member has filtered to. */
export const tradesCsv = (rows: TradeRow[]) => toCsv(TRADE_COLUMNS, rows);

const EVENT_LABEL: Record<SimEvent["type"], string> = {
  MONTHLY_SIP: "Monthly instalment", RESERVE_BUY: "Moved into reserve", RESERVE_SELL: "Taken from reserve", RESERVE_ACCRUAL: "Reserve income building up", RESERVE_CREDIT: "Reserve income added",
  SIGNAL_BUY: TRADE_LABEL.bought, SIGNAL_SKIPPED: TRADE_LABEL.skipped, DIVIDEND: TRADE_LABEL.dividend, DIVIDEND_REINVEST: TRADE_LABEL.reinvested, REINVEST_PENDING: TRADE_LABEL.waiting,
  BONUS: TRADE_LABEL.bonus, SPLIT: TRADE_LABEL.split,
};
const EVENT_COLUMNS: [string, (e: SimEvent) => Cell][] = [
  ["Event no.", (e) => e.n], ["Date", (e) => e.date], ["Event", (e) => EVENT_LABEL[e.type]], ["Symbol", (e) => e.code], ["Quantity", (e) => e.quantity], ["Price or multiplier", (e) => e.price],
  ["Amount (₹)", (e) => e.amount], ["Costs (₹)", (e) => e.fee], ["Signal date", (e) => e.signalDate], ["Ex-date", (e) => e.exDate], ["Shares before", (e) => e.sharesBefore], ["Shares after", (e) => e.sharesAfter],
  ["Free cash after (₹)", (e) => e.cashAfter], ["Reserve units after", (e) => e.reserveUnitsAfter], ["Reserve units building up", (e) => e.pendingUnitsAfter], ["Dividend cash waiting (₹)", (e) => e.dividendsAfter], ["Note", (e) => e.note],
];

/** One download, complete (the page itself shows fewer chart points). */
export function wealthCsv(run: WealthRun, file: WealthFile): string {
  const { result, view } = run;
  switch (file) {
    case "trades": return tradesCsv(view.trades);
    case "transactions": return toCsv(EVENT_COLUMNS, result.events);
    case "sip": return toCsv(EVENT_COLUMNS, result.events.filter((e) => e.type === "MONTHLY_SIP"));
    case "dividends": return toCsv(EVENT_COLUMNS, result.events.filter((e) => ["DIVIDEND", "DIVIDEND_REINVEST", "REINVEST_PENDING"].includes(e.type)));
    case "daily":
      return toCsv([
        ["Date", (d) => d.date], ["Paid in so far (₹)", (d) => d.contributions], ["Paid in that day (₹)", (d) => d.flow], ["Stocks (₹)", (d) => d.equity], ["Reserve (₹)", (d) => d.reserve], ["Free cash (₹)", (d) => d.cash],
        ["Dividend cash waiting (₹)", (d) => d.pendingDividends], ["Total (₹)", (d) => d.wealth], ["Stocks valued at an older price", (d) => d.stale.length],
      ], result.days);
    case "stocks":
      return toCsv<StockRow>([
        ["Stock", (s) => s.name], ["Symbol", (s) => s.symbol], ["Company code", (s) => s.code], ["Spent on signals (₹)", (s) => s.signalSpent], ["Dividends reinvested (₹)", (s) => s.dividendSpent], ["Total invested (₹)", (s) => s.invested],
        ["Shares", (s) => s.shares], ["Price (₹)", (s) => s.mark], ["Price date", (s) => s.markDate], ["Value (₹)", (s) => s.value], ["Dividends received (₹)", (s) => s.dividendsEarned], ["Dividend cash waiting (₹)", (s) => s.dividendCash],
        ["Price status", (s) => (s.status === "close" ? "Closing price" : s.status === "stale" ? "Older price" : "No shares held")],
      ], view.stocks);
    case "signals":
      return toCsv<CycleRow>([
        ["Stock", (c) => c.name], ["Symbol", (c) => c.symbol], ["Company code", (c) => c.code], ["Signal date", (c) => c.signalDate], ["Entry date", (c) => c.entryDate], ["Entry price, adjusted (₹)", (c) => c.entry],
        ["Status", (c) => CYCLE_LABEL[c.status]], ["Highest price, adjusted (₹)", (c) => c.peak], ["Highest on", (c) => c.peakDate], ["Highest rise (%)", (c) => c.peakUpsidePct], ["Trading days to the highest", (c) => c.daysToPeak],
        ["Deepest fall (%)", (c) => c.downsidePct], ["Result at the end (%)", (c) => c.closeReturnPct], ["Followed until", (c) => c.endDate],
      ], view.signals.cycles);
  }
}
export const CYCLE_LABEL: Record<SignalCycle["status"], string> = { complete: "Complete", open: "Still running", no_entry: "No opening price", unmeasurable: "Can't be measured" };

// ------------------------------------------------------------------ comparison with a fund or index (in the browser)

/** Reads a "date,level" file. Dates YYYY-MM-DD or DD-MM-YYYY; each date once; levels above zero. */
export function parseLevels(text: string): { ok: true; levels: Record<string, number> } | { ok: false; error: string } {
  const levels: Record<string, number> = {};
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter((l) => l.trim());
  for (const [i, line] of lines.entries()) {
    // The level may have thousands commas only inside quotes: "100,105" bare would be two columns, not one number.
    const m = /^"?([\d/-]+)"?\s*[,;\t]\s*(?:"([\d,]+(?:\.\d+)?)"|(\d+(?:\.\d+)?))\s*$/.exec(line);
    const d = m && (/^(\d{4})-(\d{2})-(\d{2})$/.exec(m[1]) ?? /^(\d{2})[-/](\d{2})[-/](\d{4})$/.exec(m[1]));
    const date = d ? (d[1].length === 4 ? `${d[1]}-${d[2]}-${d[3]}` : `${d[3]}-${d[2]}-${d[1]}`) : null;
    const level = m ? Number((m[2] ?? m[3]).replace(/,/g, "")) : NaN;
    if (!date || new Date(`${date}T00:00:00Z`).toJSON()?.slice(0, 10) !== date || !(level > 0)) {
      if (i === 0 && !/^"?\d/.test(line)) continue; // a heading
      return { ok: false, error: `Line ${i + 1} should be a date and one level above zero, like 2024-01-31,1234.50.` };
    }
    if (levels[date] !== undefined) return { ok: false, error: `${date} appears twice.` };
    levels[date] = level;
  }
  return Object.keys(levels).length ? { ok: true, levels } : { ok: false, error: "The file has no dates and levels." };
}

/** The deepest fall of the levels themselves between two dates: fresh money doesn't change a fund's own fall. */
export function levelsDrawdown(levels: Record<string, number>, from: string, to: string): number | null {
  const dates = Object.keys(levels).filter((d) => d >= from && d <= to).sort();
  if (dates.length < 2) return null;
  let peak = 0;
  let worst = 0;
  for (const d of dates) {
    peak = Math.max(peak, levels[d]);
    worst = Math.min(worst, levels[d] / peak - 1);
  }
  return worst;
}
