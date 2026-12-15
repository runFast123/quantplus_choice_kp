import { isDipRule } from "./dip-rules";
import { closeReason, milestoneReached } from "./signal-words";
import type { Candle, Signal } from "./types";

/**
 * A rule's trades on one stock, from its stored signals and the stock's daily candles (the stock page's Trade logs,
 * ADR-082): each bullish signal paired with the bearish signal that closed it, the result, how high and how low the
 * price went in between, and how long it lasted. Pure, so the page and the tests agree.
 *
 * Prices: the entry is the price the rule entered at (the closing signal's stored entry fill; for a trade still open,
 * the dip rules' limit fill or the next session's open for the trend rules, which enter at the next open). The highest
 * and lowest prices are the sessions' highs and lows from the entry session to the closing session, starting at the
 * entry price, so nothing before the entry counts. Before costs; the closed result is the rule's own stored result.
 */
export interface TradeLogRow {
  /** The bullish signal's id: the row's key, and how the chart finds it. */
  id: number;
  strategy: string;
  /** The bullish signal's stored timestamp (how the chart finds its arrow). */
  signalTs: string;
  /** The day the bullish signal was seen (IST date, YYYY-MM-DD): the close it came from. */
  signalDay: string;
  /** The price on the bullish signal (its close). */
  signalPrice: number | null;
  entryDay: string | null;
  entryPrice: number | null;
  exitDay: string | null;
  exitPrice: number | null;
  /** Still open: no bearish signal yet. */
  open: boolean;
  /** Closed: the rule's stored result. Open: the latest close against the entry. Percent, before costs. */
  resultPct: number | null;
  peakPct: number | null;
  peakDay: string | null;
  lowPct: number | null;
  lowDay: string | null;
  /** Trading sessions from the entry to the close (or to the latest session while open). */
  sessions: number | null;
  /** Why it closed, in a few words; null while open. */
  reason: string | null;
  /** The rule's highest milestone the peak reached (signal-words.ts), or null under the first one. */
  milestone: string | null;
}

export interface TradeLogSummary {
  closed: number;
  won: number;
  avgPct: number | null;
  bestPct: number | null;
  worstPct: number | null;
  /** Average of the highest rise after the entry, over closed trades. */
  avgPeakPct: number | null;
  open: number;
}

const IST = 5.5 * 3600 * 1000;
/** The IST calendar day of a timestamp (candles and signals are stamped at IST midnight, stored in UTC). */
export const istDay = (ts: string) => new Date(new Date(ts).getTime() + IST).toISOString().slice(0, 10);

const num = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
};
const signedNum = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};
const pctOf = (to: number, from: number) => ((to - from) / from) * 100;

/** Every trade one rule took on this stock, newest first. */
export function buildTradeLog(signals: Signal[], candles: Candle[], strategy: string): TradeLogRow[] {
  const days = candles.map((c) => istDay(c.ts));
  const indexOn = (day: string) => days.indexOf(day);
  /** The first session on or after `day`. */
  const indexFrom = (day: string) => days.findIndex((d) => d >= day);
  const mine = signals
    .filter((s) => s.strategy === strategy)
    .sort((a, b) => a.generated_at.localeCompare(b.generated_at) || a.id - b.id);

  const pairs: { buy: Signal; exit: Signal | null }[] = [];
  for (const s of mine) {
    if (s.signal_type === "buy") pairs.push({ buy: s, exit: null });
    else {
      const last = pairs[pairs.length - 1];
      if (last && !last.exit) last.exit = s;
    }
  }

  const rows = pairs.map(({ buy, exit }, i): TradeLogRow => {
    // A signal is stamped with the session it acts on: a trend rule's signal close, a dip rule's fill session (its
    // setup close is the day before, kept in payload.signal_day).
    const session = istDay(buy.generated_at);
    const setupDay = typeof buy.payload.signal_day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(buy.payload.signal_day) ? buy.payload.signal_day : null;
    const signalDay = setupDay ?? session;
    const dip = isDipRule(strategy);
    // A later bullish signal with no bearish one between: this trade's close was never stored, so it is not "open".
    const open = !exit && i === pairs.length - 1;
    const sessionIdx = indexOn(session);
    // Dip rules enter during their stamped session (a limit fill); the others at the next session's open.
    const entryIdx = dip ? (sessionIdx >= 0 ? sessionIdx : indexFrom(session)) : sessionIdx >= 0 ? sessionIdx + 1 : indexFrom(session);
    const entryCandle = entryIdx >= 0 && entryIdx < candles.length ? candles[entryIdx] : null;
    const entryPrice =
      num(exit?.payload.entry_fill) ?? (dip ? num(buy.payload.fill) : null) ?? (entryCandle ? entryCandle.open : null);
    const exitDay = exit ? istDay(exit.generated_at) : null;
    const exitPrice = exit ? (num(exit.payload.exit_price) ?? num(exit.payload.close)) : null;

    let peakPct: number | null = null;
    let lowPct: number | null = null;
    let peakDay: string | null = null;
    let lowDay: string | null = null;
    let sessions: number | null = null;
    if (entryPrice != null && entryCandle) {
      const endIdx = exitDay ? indexFrom(exitDay) : candles.length - 1;
      const last = endIdx >= 0 ? Math.min(endIdx, candles.length - 1) : candles.length - 1;
      let hi = entryPrice;
      let lo = entryPrice;
      for (let k = entryIdx; k <= last; k++) {
        if (candles[k].high > hi) {
          hi = candles[k].high;
          peakDay = days[k];
        }
        if (candles[k].low < lo) {
          lo = candles[k].low;
          lowDay = days[k];
        }
      }
      peakPct = pctOf(hi, entryPrice);
      lowPct = pctOf(lo, entryPrice);
      sessions = last >= entryIdx ? last - entryIdx + 1 : null;
    }
    const held = num(exit?.payload.bars_held);
    if (held != null) sessions = held;

    const lastClose = candles.length ? candles[candles.length - 1].close : null;
    const resultPct = exit
      ? (signedNum(exit.payload.pnl_pct) ?? (exitPrice != null && entryPrice != null ? pctOf(exitPrice, entryPrice) : null))
      : open && entryPrice != null && entryCandle && lastClose != null
        ? pctOf(lastClose, entryPrice)
        : null;

    return {
      id: buy.id,
      strategy,
      signalTs: buy.generated_at,
      signalDay,
      signalPrice: num(buy.payload.signal_close) ?? num(buy.payload.close),
      entryDay: entryCandle ? days[entryIdx] : null,
      entryPrice: entryCandle || exit ? entryPrice : null,
      exitDay,
      exitPrice,
      open,
      resultPct,
      peakPct,
      peakDay,
      lowPct,
      lowDay,
      sessions,
      reason: exit ? closeReason(exit.payload.result as string | null) : null,
      milestone: milestoneReached(strategy, peakPct)?.name ?? null,
    };
  });
  return rows.reverse();
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/** The closed trades in a few numbers; open trades are counted apart, never mixed into the results. */
export function summarizeTradeLog(rows: TradeLogRow[]): TradeLogSummary {
  const closed = rows.filter((r) => !r.open && r.resultPct != null);
  const results = closed.map((r) => r.resultPct as number);
  const peaks = closed.map((r) => r.peakPct).filter((p): p is number => p != null);
  return {
    closed: closed.length,
    won: results.filter((x) => x > 0).length,
    avgPct: mean(results),
    bestPct: results.length ? Math.max(...results) : null,
    worstPct: results.length ? Math.min(...results) : null,
    avgPeakPct: mean(peaks),
    open: rows.filter((r) => r.open).length,
  };
}
