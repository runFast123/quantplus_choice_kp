/**
 * The owner's two strategy records (ADR-065, migration 64), stored as they are and priced at today's closes in the
 * admin console. Pure math, no I/O: server/privileged/owner-strategies.ts loads the rows and today's prices.
 *
 * Monthly Breakout (a signal strategy): buy at a Monday open; stop 20 % below the buy, checked on the month's last
 * close; "success" = the high reaching +20 % first (no sale there). Cycle Analysis (a portfolio): Rs 1 lakh at the next
 * open on every BUY_3 / BUY_1 / "BUY 50+200" signal, never sold, dividends back into the same stock. Neither file states
 * its entry rule, so nothing here makes signals.
 */

export type BreakoutTrade = {
  sym: string;
  name: string;
  buy_date: string;
  buy: number;
  stop: number;
  high: number;
  high_date: string | null;
  max_up: number | null;
  rr: number | null;
  success_date: string | null;
  stop_date: string | null;
  exit_date: string | null;
  /** The file's loss, as a positive number, at the month-end close below the stop. */
  loss_pct: number | null;
  status: "SUCCESSFUL" | "SL_HIT" | "OPEN";
};

export type CycleHolding = {
  code: string;
  sym: string | null;
  name: string;
  first_buy: string;
  last_buy: string;
  buys: number;
  fresh: number;
  invested: number;
  div: number;
  div_reinv: number;
  qty: number;
  avg: number;
  cmp: number;
  quote_date: string;
  value: number;
  cash: number;
  receivable: number;
  total: number;
  pnl: number;
  ret_fresh: number;
  xirr: number | null;
  last_up: number | null;
  issues: string[];
};

export type CycleBuy = {
  code: string;
  sym: string | null;
  date: string;
  signal_date: string;
  signal_type: string;
  price: number;
  qty: number;
  amount: number;
  up: number | null;
};

export type OwnerNotes = {
  review?: string[];
  yardstick?: Record<string, number | string>;
  assumptions?: Record<string, string>;
  strategy?: Record<string, unknown>;
  warnings?: number;
  data_status?: string;
  source?: string;
};

export type OwnerStrategy = {
  key: "monthly_breakout" | "cycle_analysis";
  name: string;
  kind: "signal" | "portfolio";
  valuation_date: string;
  summary: Record<string, number>;
  notes: OwnerNotes;
  item_count: number;
  loaded_at: string;
};

/** Today's prices for one stock, in today's share basis (stored candles are split-adjusted to today). */
export type LivePrice = {
  last: number | null;
  lastDay: string | null;
  /** New shares per old share for splits and bonuses after the file's date: the file's prices divide by it. */
  factor: number;
};

/** What happened to one breakout trade: the file's record, carried on with the stored closes after the file's date. */
export type BreakoutView = {
  t: BreakoutTrade;
  state: "sold" | "held";
  /** The day it was sold at the month-end close below the stop (the file's exit date when the file has it). */
  soldOn: string | null;
  /** True when the stop was reached after the file's date (found here, not in the file). */
  soldSinceFile: boolean;
  /** Per cent: sold → at the month-end close below the stop; held → at today's close. Null when unpriced. */
  result: number | null;
  reached20: boolean;
  reachedOn: string | null;
  reachedSinceFile: boolean;
  /** Today's close and the stop, in today's share basis. */
  now: number | null;
  stopNow: number;
};

/**
 * One trade's outcome. `monthEnds` are the month-end closes after the file's date (completed months only) and `highs`
 * the daily highs after it, both from stored candles in today's basis.
 */
export function breakoutOutcome(
  t: BreakoutTrade,
  live: LivePrice | undefined,
  monthEnds: { day: string; close: number }[] = [],
  highs: { day: string; high: number }[] = [],
): BreakoutView {
  const f = live?.factor ?? 1;
  const buyNow = t.buy / f;
  const stopNow = t.stop / f;
  const fileReached = t.success_date != null;
  if (t.stop_date) {
    return {
      t, state: "sold", soldOn: t.exit_date ?? t.stop_date, soldSinceFile: false,
      result: t.loss_pct == null ? null : -Math.abs(t.loss_pct),
      reached20: fileReached, reachedOn: t.success_date, reachedSinceFile: false,
      now: live?.last ?? null, stopNow,
    };
  }
  const stopped = monthEnds.find((m) => m.close < stopNow);
  const until = stopped?.day ?? "9999-12-31";
  const hit = fileReached ? null : highs.find((h) => h.day <= until && h.high >= 1.2 * buyNow);
  const reached20 = fileReached || hit != null;
  const reachedOn = t.success_date ?? hit?.day ?? null;
  if (stopped) {
    return {
      t, state: "sold", soldOn: stopped.day, soldSinceFile: true, result: (stopped.close / buyNow - 1) * 100,
      reached20, reachedOn, reachedSinceFile: hit != null, now: live?.last ?? null, stopNow,
    };
  }
  const last = live?.last ?? null;
  return {
    t, state: "held", soldOn: null, soldSinceFile: false, result: last == null ? null : (last / buyNow - 1) * 100,
    reached20, reachedOn, reachedSinceFile: hit != null, now: last, stopNow,
  };
}

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export type BreakoutSummary = {
  trades: number;
  /** As the file counts it: the high touched +20 % before the stop. */
  reached20: number;
  priced: number;
  madeMoney: number;
  median: number | null;
  held: number;
  sold: number;
  soldSinceFile: number;
  /** Average and worst result of the sold trades, per cent. */
  soldAvg: number | null;
  soldWorst: number | null;
  /** "Successful" trades that later fell to the stop. */
  reachedThenStopped: number;
};

export function breakoutSummary(views: BreakoutView[]): BreakoutSummary {
  const results = views.map((v) => v.result).filter((r): r is number => r != null);
  const sold = views.filter((v) => v.state === "sold");
  const soldR = sold.map((v) => v.result).filter((r): r is number => r != null);
  return {
    trades: views.length,
    reached20: views.filter((v) => v.reached20).length,
    priced: results.length,
    madeMoney: results.filter((r) => r > 0).length,
    median: median(results),
    held: views.length - sold.length,
    sold: sold.length,
    soldSinceFile: sold.filter((v) => v.soldSinceFile).length,
    soldAvg: soldR.length ? soldR.reduce((a, b) => a + b, 0) / soldR.length : null,
    soldWorst: soldR.length ? Math.min(...soldR) : null,
    reachedThenStopped: sold.filter((v) => v.reached20).length,
  };
}

/** One holding in today's prices. Falls back to the file's price when today's is missing (`priced` false). */
export type HoldingView = {
  h: CycleHolding;
  qtyNow: number;
  priceNow: number | null;
  priced: boolean;
  valueNow: number;
  totalNow: number;
  /** Today's price is under half or over twice the file's (in today's basis): a split or bonus may be missing. */
  bigMove: boolean;
};

export function holdingToday(h: CycleHolding, live: LivePrice | undefined): HoldingView {
  const f = live?.factor ?? 1;
  const qtyNow = h.qty * f;
  const priceNow = live?.last ?? null;
  const priced = priceNow != null;
  const valueNow = priced ? qtyNow * priceNow : h.value;
  const ratio = priced && h.cmp > 0 ? priceNow / (h.cmp / f) : 1;
  return { h, qtyNow, priceNow, priced, valueNow, totalNow: valueNow + h.cash + h.receivable, bigMove: ratio < 0.5 || ratio > 2 };
}

const DAY = 86400000;

/** XIRR, per cent a year: the rate that makes the cash flows' value zero (bisection; null when there is no root). */
export function xirr(flows: { day: string; amount: number }[]): number | null {
  if (flows.length < 2 || !flows.some((f) => f.amount > 0) || !flows.some((f) => f.amount < 0)) return null;
  const t0 = Date.parse(flows[0].day);
  const ys = flows.map((f) => (Date.parse(f.day) - t0) / DAY / 365);
  const npv = (r: number) => flows.reduce((a, f, i) => a + f.amount / Math.pow(1 + r, ys[i]), 0);
  let lo = -0.99;
  let hi = 10;
  let flo = npv(lo);
  if (flo * npv(hi) > 0) return null;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    const fm = npv(mid);
    if (Math.abs(fm) < 1e-6) return mid * 100;
    if (flo * fm < 0) hi = mid;
    else {
      lo = mid;
      flo = fm;
    }
  }
  return ((lo + hi) / 2) * 100;
}

/** The portfolio's XIRR from every Rs 1 lakh put in to a value on a day (the file's own method). */
export function portfolioXirr(buys: Pick<CycleBuy, "date" | "amount">[], value: number, day: string): number | null {
  const flows = [...buys].sort((a, b) => a.date.localeCompare(b.date)).map((b) => ({ day: b.date, amount: -b.amount }));
  return xirr([...flows, { day, amount: value }]);
}

/** Month-end closes from daily closes: the last session of each month that has ended (a later session exists, or the
 * month is over by `today`). */
export function monthEndCloses(days: { day: string; close: number }[], today: string): { day: string; close: number }[] {
  const out: { day: string; close: number }[] = [];
  const s = [...days].sort((a, b) => a.day.localeCompare(b.day));
  for (let i = 0; i < s.length; i++) {
    const m = s[i].day.slice(0, 7);
    const next = s[i + 1]?.day.slice(0, 7);
    if (next ? next !== m : today.slice(0, 7) !== m) out.push(s[i]);
  }
  return out;
}

/** Splits and bonuses after a day, as one factor per symbol (new shares per old share). */
export function splitFactors(actions: { symbol: string; ex_date: string; factor: number }[], after: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const a of actions) if (a.ex_date > after) out.set(a.symbol, (out.get(a.symbol) ?? 1) * a.factor);
  return out;
}

/** The stored records, made small enough for the browser: the portfolio's 6,013 buys become cash flows by day and
 * counts by signal type. */
export type OwnerRecords = {
  breakout: { meta: OwnerStrategy; trades: BreakoutTrade[] } | null;
  cycle: {
    meta: OwnerStrategy;
    holdings: CycleHolding[];
    /** Money put in per day (every buy is Rs 1 lakh), for the XIRR. */
    flows: { date: string; amount: number }[];
    /** Buys per signal type, overall and per vendor code. */
    types: Record<string, number>;
    typesByCode: Record<string, Record<string, number>>;
  } | null;
};

/** Today's prices next to the records: closes, splits since the file, and the stored closes the breakout needs. */
export type OwnerLive = {
  /** The newest stored session. */
  asOf: string | null;
  prices: Record<string, LivePrice>;
  /** Month-end closes after the breakout file's date, per symbol (finished months only). */
  monthEnds: Record<string, { day: string; close: number }[]>;
  /** Daily highs after the file's date, for trades that had not reached +20 % by then. */
  highs: Record<string, { day: string; high: number }[]>;
};
