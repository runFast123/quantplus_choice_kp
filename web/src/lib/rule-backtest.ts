import { allowsOverlap, istDay, type TradeLogRow } from "./trade-log";
import type { Candle } from "./types";

/**
 * "Follow a rule" on the stock page's Backtest Lab (ADR-085). Pure arithmetic over a rule's recorded trades on one
 * stock (the same rows as Trade logs): it never decides when to enter or exit, so no rule logic reaches the browser.
 *
 * Start with `amount` in cash. Each trade, in date order, puts all the cash in at its entry price and takes it out at
 * its exit day: cash x (1 + result / 100) x (1 - cost / 100). `costPct` is the round trip, charged once at the exit.
 * A trade still open is valued at the latest close, with no exit cost. Buy-and-hold over the same sessions is
 * amount x (1 - cost / 100) x close / close on the first entry day.
 *
 * Trend Strength lets trades overlap (every signal is its own trade, ADR-089), so one stock can hold several at once.
 * Then the money cannot all go into each trade. Simplest honest model: `slices` = the most trades ever open together;
 * the amount is split into that many equal parts, every trade invests one part (so cash is always enough), and the
 * result of each part is not reinvested. Without overlap the all-in, compounding model above is used and `slices` is 1.
 */
export interface RuleBacktestPoint {
  day: string;
  /** Following the rule: cash, or the open trade at that day's close. */
  value: number;
  /** Buying on the first day and holding, after one round-trip cost. */
  hold: number;
}

export interface RuleBacktestTrade {
  id: number;
  entryDay: string;
  /** Null while open. */
  exitDay: string | null;
  open: boolean;
  /** Closed: the result after cost. Open: the move so far at the latest close (no exit cost). Percent. */
  resultPct: number;
  /** The money after this trade (closed), or its value at the latest close (open). With overlapping trades: the whole pot on that day. */
  valueAfter: number;
}

export interface RuleBacktestSummary {
  finalValue: number;
  totalPct: number;
  holdFinal: number;
  holdPct: number;
  startDay: string;
  endDay: string;
  closed: number;
  open: number;
  /** Closed trades that made money after cost. */
  won: number;
  /** Over the closed trades, after cost; null when none has closed. */
  avgPct: number | null;
  bestPct: number | null;
  worstPct: number | null;
  /** The biggest fall from a high, percent (a positive number); the high starts at `amount`. */
  maxDrawdownPct: number;
  /** Share of sessions with money in a trade, percent. */
  investedPct: number;
  /** 1 = all the money goes into each trade in turn; more = the amount is split into this many equal parts (overlapping trades). */
  slices: number;
}

export interface RuleBacktest {
  curve: RuleBacktestPoint[];
  summary: RuleBacktestSummary;
  /** In date order, oldest first. */
  trades: RuleBacktestTrade[];
}

interface Usable {
  row: TradeLogRow;
  entryIdx: number;
  /** Null while open. */
  exitIdx: number | null;
  rawPct: number;
}

/** Null when there is nothing to follow: no usable trade, no candles or no amount. */
export function ruleBacktest(
  rows: TradeLogRow[],
  candles: Candle[],
  { amount, costPct }: { amount: number; costPct: number },
): RuleBacktest | null {
  if (!(amount > 0) || candles.length === 0) return null;
  const cost = Math.min(Math.max(costPct, 0), 99) / 100;
  const days = candles.map((c) => istDay(c.ts));
  const last = candles.length - 1;
  const firstOnOrAfter = (day: string) => days.findIndex((d) => d >= day);

  const usable: Usable[] = [];
  for (const row of rows) {
    if (!row.entryDay || !(row.entryPrice != null && row.entryPrice > 0)) continue;
    const entryIdx = firstOnOrAfter(row.entryDay);
    if (entryIdx < 0) continue;
    if (row.open || !row.exitDay) {
      usable.push({ row, entryIdx, exitIdx: null, rawPct: (candles[last].close / row.entryPrice - 1) * 100 });
      continue;
    }
    const found = firstOnOrAfter(row.exitDay);
    const exitIdx = Math.max(found < 0 ? last : found, entryIdx);
    const rawPct =
      row.resultPct ?? (row.exitPrice != null && row.exitPrice > 0 ? (row.exitPrice / row.entryPrice - 1) * 100 : null);
    if (rawPct == null) continue;
    usable.push({ row, entryIdx, exitIdx, rawPct });
  }
  usable.sort((a, b) => a.entryIdx - b.entryIdx || a.row.id - b.row.id);
  const overlapRule = rows.some((r) => allowsOverlap(r.strategy));
  if (overlapRule && usable.length > 0) {
    const slices = mostOpenTogether(usable);
    if (slices > 1) return followSlices(usable, candles, days, { amount, cost, slices });
  }
  // The rule is in one trade at a time; skip any that would overlap the one before.
  const trades: Usable[] = [];
  for (const u of usable) {
    const prev = trades[trades.length - 1];
    if (prev && (prev.exitIdx == null || u.entryIdx < prev.exitIdx)) continue;
    trades.push(u);
  }
  if (trades.length === 0) return null;

  const start = trades[0].entryIdx;
  const holdBase = candles[start].close > 0 ? candles[start].close : 1;
  const curve: RuleBacktestPoint[] = [];
  const inTrade: boolean[] = [];
  const out: RuleBacktestTrade[] = [];
  let cash = amount;
  let t = 0;
  let cashAtEntry = amount;
  let current: Usable | null = null;
  let closedCount = 0;
  let openCount = 0;
  let won = 0;
  const nets: number[] = [];

  for (let i = start; i <= last; i++) {
    inTrade.push(false);
    // Enter the next trade on its entry day (after the previous one has been closed below).
    if (!current && t < trades.length && trades[t].entryIdx === i) {
      current = trades[t];
      cashAtEntry = cash;
      t++;
    }
    let value = cash;
    if (current) {
      inTrade[inTrade.length - 1] = true;
      const u = current;
      if (u.exitIdx === i) {
        const net = (1 + u.rawPct / 100) * (1 - cost) - 1;
        cash = cashAtEntry * (1 + net);
        value = cash;
        closedCount++;
        if (net > 0) won++;
        nets.push(net * 100);
        out.push({ id: u.row.id, entryDay: days[u.entryIdx], exitDay: days[i], open: false, resultPct: net * 100, valueAfter: cash });
        current = null;
        // A trade entering on this same day starts from the cash just freed.
        if (t < trades.length && trades[t].entryIdx === i) {
          current = trades[t];
          cashAtEntry = cash;
          t++;
        }
      } else {
        value = cashAtEntry * (candles[i].close / (u.row.entryPrice as number));
      }
    }
    curve.push({ day: days[i], value, hold: amount * (1 - cost) * (candles[i].close / holdBase) });
  }
  if (current) {
    openCount++;
    const u: Usable = current;
    out.push({
      id: u.row.id,
      entryDay: days[u.entryIdx],
      exitDay: null,
      open: true,
      resultPct: u.rawPct,
      valueAfter: curve[curve.length - 1].value,
    });
  }

  let peak = amount;
  let maxDd = 0;
  for (const p of curve) {
    if (p.value > peak) peak = p.value;
    maxDd = Math.max(maxDd, (1 - p.value / peak) * 100);
  }
  const end = curve[curve.length - 1];
  return {
    curve,
    trades: out,
    summary: {
      finalValue: end.value,
      totalPct: (end.value / amount - 1) * 100,
      holdFinal: end.hold,
      holdPct: (end.hold / amount - 1) * 100,
      startDay: curve[0].day,
      endDay: end.day,
      closed: closedCount,
      open: openCount,
      won,
      avgPct: nets.length ? nets.reduce((a, b) => a + b, 0) / nets.length : null,
      bestPct: nets.length ? Math.max(...nets) : null,
      worstPct: nets.length ? Math.min(...nets) : null,
      maxDrawdownPct: maxDd,
      investedPct: (inTrade.filter(Boolean).length / curve.length) * 100,
      slices: 1,
    },
  };
}

/** The most trades open on the same session (a trade holds [entry, exit); an open one never frees). */
export function mostOpenTogether(trades: { entryIdx: number; exitIdx: number | null }[]): number {
  const events: [number, number][] = [];
  for (const t of trades) {
    events.push([t.entryIdx, 1]);
    if (t.exitIdx != null) events.push([t.exitIdx, -1]);
  }
  // At the same session, exits free their part before the next entries take one.
  events.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let now = 0;
  let most = 0;
  for (const [, d] of events) {
    now += d;
    if (now > most) most = now;
  }
  return most;
}

/** Overlapping trades: every trade invests one equal part (amount / slices); results are not reinvested. */
function followSlices(
  usable: Usable[],
  candles: Candle[],
  days: string[],
  { amount, cost, slices }: { amount: number; cost: number; slices: number },
): RuleBacktest {
  const part = amount / slices;
  const last = candles.length - 1;
  const start = usable[0].entryIdx;
  const holdBase = candles[start].close > 0 ? candles[start].close : 1;
  const net = (u: Usable) => (1 + u.rawPct / 100) * (1 - cost) - 1;
  const curve: RuleBacktestPoint[] = [];
  const valueOnExit = new Map<number, number>();
  let realised = 0;
  let invested = 0;
  let closedCount = 0;
  let won = 0;
  const nets: number[] = [];

  for (let i = start; i <= last; i++) {
    let open = 0;
    let marked = 0;
    for (const u of usable) {
      if (u.entryIdx > i) break; // sorted by entry
      if (u.exitIdx === i) {
        realised += part * net(u);
        closedCount++;
        if (net(u) > 0) won++;
        nets.push(net(u) * 100);
      } else if (u.exitIdx == null || u.exitIdx > i) {
        open++;
        marked += part * (candles[i].close / (u.row.entryPrice as number) - 1);
      }
    }
    if (open > 0) invested++;
    const value = amount + realised + marked;
    curve.push({ day: days[i], value, hold: amount * (1 - cost) * (candles[i].close / holdBase) });
    for (const u of usable) if (u.exitIdx === i) valueOnExit.set(u.row.id, value);
  }

  let openCount = 0;
  const out: RuleBacktestTrade[] = usable.map((u) => {
    if (u.exitIdx == null) {
      openCount++;
      return { id: u.row.id, entryDay: days[u.entryIdx], exitDay: null, open: true, resultPct: u.rawPct, valueAfter: curve[curve.length - 1].value };
    }
    return { id: u.row.id, entryDay: days[u.entryIdx], exitDay: days[u.exitIdx], open: false, resultPct: net(u) * 100, valueAfter: valueOnExit.get(u.row.id) ?? 0 };
  });

  let peak = amount;
  let maxDd = 0;
  for (const p of curve) {
    if (p.value > peak) peak = p.value;
    maxDd = Math.max(maxDd, (1 - p.value / peak) * 100);
  }
  const end = curve[curve.length - 1];
  return {
    curve,
    trades: out,
    summary: {
      finalValue: end.value,
      totalPct: (end.value / amount - 1) * 100,
      holdFinal: end.hold,
      holdPct: (end.hold / amount - 1) * 100,
      startDay: curve[0].day,
      endDay: end.day,
      closed: closedCount,
      open: openCount,
      won,
      avgPct: nets.length ? nets.reduce((a, b) => a + b, 0) / nets.length : null,
      bestPct: nets.length ? Math.max(...nets) : null,
      worstPct: nets.length ? Math.min(...nets) : null,
      maxDrawdownPct: maxDd,
      investedPct: (invested / curve.length) * 100,
      slices,
    },
  };
}
