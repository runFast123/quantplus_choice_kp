import { isDipRule } from "./dip-rules";
import { entersAtSignalClose, isLongTermRule } from "./rules";
import { closeReason, milestoneReached } from "./signal-words";
import type { Candle, Signal } from "./types";

/**
 * A rule's trades on one stock, from its stored signals and the stock's daily candles (the stock page's Trade logs,
 * ADR-082): each bullish signal paired with the bearish signal that closed it, the result, how high and how low the
 * price went in between, and how long it lasted. Pure, so the page and the tests agree.
 *
 * Prices: the entry is the price the rule entered at (the closing signal's stored entry fill; for a trade still open,
 * the dip rules' limit fill, the signal close for the four rules of the owner's spec (ADR-086), or the next session's
 * open for the other trend rules, which enter at the next open). Phoenix and Vanguard are entry-only: they never send a
 * closing signal, so every one of their trades is open and none counts as a closed result. The highest
 * and lowest prices are the sessions' highs and lows from the entry session to the closing session, starting at the
 * entry price, so nothing before the entry counts. Before costs; the closed result is the rule's own stored result.
 */
/**
 * One trade seen from its signal (the owner's spec), apart from the rule's entry-based record above: S is the close on
 * the bullish signal day, P the latest close while open (frozen at the bearish signal day's close once closed), H and L
 * the highest high and lowest low of the sessions after the signal day up to P's day (both start at S).
 */
export interface SignalJourney {
  /** S: the close on the bullish signal day. */
  signalPrice: number;
  /** P while open (the latest close); E, the close on the bearish signal day, once closed. */
  nowPrice: number;
  /** YYYY-MM-DD of nowPrice. */
  nowDay: string;
  /** (P / S - 1) x 100. */
  returnPct: number;
  /** H, its day, and (H / S - 1) x 100. */
  highPrice: number;
  highDay: string;
  peakPct: number;
  /** L, its day, and (L / S - 1) x 100. */
  lowPrice: number;
  lowDay: string;
  lowPct: number;
  /** (1 - P / H) x 100: how far under the highest point it stands now; 0 at the peak. */
  belowPeakPct: number;
  /** Calendar days from the signal day to nowDay. */
  ageDays: number;
  /** NIFTY 500's move over the same days, percent; null when its closes are missing. */
  benchmarkPct: number | null;
  /** returnPct minus benchmarkPct, in percentage points. */
  relativePts: number | null;
}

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
  /** The trade from its signal day (SignalJourney); null when the signal day's price is not in the candles. */
  journey: SignalJourney | null;
}

export interface TradeLogSummary {
  closed: number;
  won: number;
  avgPct: number | null;
  /** Median of the closed results: one big trade does not move it. */
  medianPct: number | null;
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

/** The entry day (YYYY-MM-DD) a bearish signal says it closes (payload.entry_day), or null when it names none. */
const entryDayOf = (s: Signal): string | null =>
  typeof s.payload.entry_day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s.payload.entry_day) ? s.payload.entry_day : null;

/** Rules whose trades overlap: every fresh bullish signal is its own trade, whether or not an earlier one is open (ADR-089). */
export const allowsOverlap = (strategy: string) => strategy === "ma200_trend";

const DAY_MS = 86400000;
const calendarDays = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);

/**
 * The trade from its signal day (SignalJourney). `endDay` is the day it is judged on: the latest session while open,
 * the bearish signal's day once closed. Null when there is no session on or after the signal day, or none up to endDay.
 */
function journeyOf(candles: Candle[], days: string[], signalDay: string, endDay: string | null, bench: { days: string[]; closes: number[] } | null): SignalJourney | null {
  const s0 = days.findIndex((d) => d >= signalDay);
  if (s0 < 0 || days[s0] !== signalDay) return null;
  let end = endDay == null ? candles.length - 1 : days.findLastIndex((d) => d <= endDay);
  if (end < s0) return null;
  end = Math.min(end, candles.length - 1);
  const S = candles[s0].close;
  const P = candles[end].close;
  if (!(S > 0) || !(P > 0)) return null;
  let H = S;
  let L = S;
  let highDay = signalDay;
  let lowDay = signalDay;
  for (let k = s0 + 1; k <= end; k++) {
    if (candles[k].high > H) {
      H = candles[k].high;
      highDay = days[k];
    }
    if (candles[k].low < L) {
      L = candles[k].low;
      lowDay = days[k];
    }
  }
  const nowDay = days[end];
  const returnPct = (P / S - 1) * 100;
  // The index's close on a day: its last session on or before it (the index and the stock share the exchange calendar).
  const benchOn = (day: string) => {
    if (!bench) return null;
    let lo = 0;
    let hi = bench.days.length - 1;
    let at = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (bench.days[mid] <= day) {
        at = mid;
        lo = mid + 1;
      } else hi = mid - 1;
    }
    return at >= 0 ? bench.closes[at] : null;
  };
  const b0 = benchOn(signalDay);
  const b1 = benchOn(nowDay);
  const benchmarkPct = b0 != null && b1 != null && b0 > 0 ? (b1 / b0 - 1) * 100 : null;
  return {
    signalPrice: S,
    nowPrice: P,
    nowDay,
    returnPct,
    highPrice: H,
    highDay,
    peakPct: (H / S - 1) * 100,
    lowPrice: L,
    lowDay,
    lowPct: (L / S - 1) * 100,
    belowPeakPct: (1 - P / H) * 100,
    ageDays: calendarDays(signalDay, nowDay),
    benchmarkPct,
    relativePts: benchmarkPct != null ? returnPct - benchmarkPct : null,
  };
}

/**
 * Every trade one rule took on this stock, newest first. `benchmark` is NIFTY 500's daily candles (ascending); with it
 * each row's journey carries the index's move over the same days.
 */
export function buildTradeLog(signals: Signal[], candles: Candle[], strategy: string, benchmark?: Candle[]): TradeLogRow[] {
  const days = candles.map((c) => istDay(c.ts));
  const bench = benchmark?.length ? { days: benchmark.map((c) => istDay(c.ts)), closes: benchmark.map((c) => c.close) } : null;
  const indexOn = (day: string) => days.indexOf(day);
  /** The first session on or after `day`. */
  const indexFrom = (day: string) => days.findIndex((d) => d >= day);
  const closeEntry = entersAtSignalClose(strategy);
  const longTerm = isLongTermRule(strategy);
  const mine = signals
    .filter((s) => s.strategy === strategy && !(longTerm && s.signal_type !== "buy"))
    .sort((a, b) => a.generated_at.localeCompare(b.generated_at) || a.id - b.id);

  // Each bearish signal closes its own bullish one. Trend Strength's exits name the day of the entry they close
  // (payload.entry_day, ADR-089), so overlapping trades never pair across entries; an exit that names none (every other
  // rule, and Trend Strength rows stored before the link) closes the bullish signal right before it.
  const pairs: { buy: Signal; exit: Signal | null }[] = [];
  const byDay = new Map<string, { buy: Signal; exit: Signal | null }>();
  for (const s of mine) {
    if (s.signal_type === "buy") {
      const pair = { buy: s, exit: null };
      pairs.push(pair);
      byDay.set(istDay(s.generated_at), pair);
      continue;
    }
    const named = entryDayOf(s);
    const target = named ? byDay.get(named) : pairs[pairs.length - 1];
    if (target && !target.exit && Date.parse(target.buy.generated_at) < Date.parse(s.generated_at)) target.exit = s;
  }
  const overlapping = allowsOverlap(strategy);

  const rows = pairs.map(({ buy, exit }, i): TradeLogRow => {
    // A signal is stamped with the session it acts on: a trend rule's signal close, a dip rule's fill session (its
    // setup close is the day before, kept in payload.signal_day).
    const session = istDay(buy.generated_at);
    const setupDay = typeof buy.payload.signal_day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(buy.payload.signal_day) ? buy.payload.signal_day : null;
    const signalDay = setupDay ?? session;
    const dip = isDipRule(strategy);
    // Trades that overlap (Trend Strength) are open until their own exit comes. For the others, a later bullish signal
    // with no bearish one between means this trade's close was never stored, so it is not "open".
    const open = !exit && (longTerm || overlapping || i === pairs.length - 1);
    const sessionIdx = indexOn(session);
    // Dip rules enter during their stamped session (a limit fill) and the owner's-spec rules at that session's close;
    // the others at the next session's open.
    const entryIdx =
      dip || closeEntry ? (sessionIdx >= 0 ? sessionIdx : indexFrom(session)) : sessionIdx >= 0 ? sessionIdx + 1 : indexFrom(session);
    const entryCandle = entryIdx >= 0 && entryIdx < candles.length ? candles[entryIdx] : null;
    const entryPrice =
      num(exit?.payload.entry_fill) ??
      (dip || closeEntry ? num(buy.payload.fill) : null) ??
      (closeEntry ? num(buy.payload.close) : null) ??
      (entryCandle ? (closeEntry ? entryCandle.close : entryCandle.open) : null);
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
      // Entered at the signal close: only the sessions after it count for the highest and lowest prices.
      for (let k = closeEntry ? entryIdx + 1 : entryIdx; k <= last; k++) {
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
      sessions = closeEntry ? (last >= entryIdx ? last - entryIdx : null) : last >= entryIdx ? last - entryIdx + 1 : null;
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
      // Open: judged on the latest close. Closed: frozen at the bearish signal day's close. A trade whose close was
      // never stored (a later bullish signal came first) has no journey.
      journey: exit || open ? journeyOf(candles, days, signalDay, exit ? exitDay : null, bench) : null,
    };
  });
  return rows.reverse();
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** The closed trades in a few numbers; open trades are counted apart, never mixed into the results. */
export function summarizeTradeLog(rows: TradeLogRow[]): TradeLogSummary {
  const closed = rows.filter((r) => !r.open && r.resultPct != null);
  const results = closed.map((r) => r.resultPct as number);
  const peaks = closed.map((r) => r.peakPct).filter((p): p is number => p != null);
  return {
    closed: closed.length,
    won: results.filter((x) => x > 0).length,
    avgPct: mean(results),
    medianPct: median(results),
    bestPct: results.length ? Math.max(...results) : null,
    worstPct: results.length ? Math.min(...results) : null,
    avgPeakPct: mean(peaks),
    open: rows.filter((r) => r.open).length,
  };
}
