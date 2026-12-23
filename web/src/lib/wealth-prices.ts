import type { WealthPack } from "./wealth-report";

/**
 * One stock's prices for QuantGrowth's signal chart (ADR-100): the site's own daily candles where it has them, and the
 * closing prices of QuantGrowth's data before that, on one scale. Pure and server-side; one stock and only the plan's
 * dates leave the server.
 */

/** A day on the chart. o/h/l only on days with a full candle; the earlier days have a close alone. */
export interface ChartDay {
  d: string;
  c: number;
  o?: number;
  h?: number;
  l?: number;
}

export interface WealthPrices {
  symbol: string;
  days: ChartDay[];
  /** The first day drawn as a candle; null when every day is a close. */
  candlesFrom: string | null;
  /** Opening price on each signal's entry day, on the chart's scale. */
  entries: Record<string, number>;
  /** Days the price moved so far in one step that it may be a demerger, not a gain or loss (at most the largest five). */
  steps: string[];
}

export interface DayCandle {
  d: string;
  o: number;
  h: number;
  l: number;
  c: number;
}

/** The two sources must keep one ratio this closely over their newest shared days, or the candles are of something else. */
const SAME = 0.03;
const MIN_SHARED = 20;
/** A one-day fall of 40 % or a rise of 67 %, as a log ratio. */
const STEP = Math.log(1 / 0.6);
const r2 = (n: number) => Math.round(n * 100) / 100;

/** What a price before each session is divided by: every bonus and split still to come, so old prices compare with today's. */
function laterFactors(pack: WealthPack, dates: string[]): number[] {
  const acts = pack.actions.filter((a) => (a.kind === "bonus" || a.kind === "split") && a.value > 0).sort((a, b) => b.date.localeCompare(a.date));
  const out = new Array<number>(dates.length);
  let f = 1;
  let k = 0;
  for (let i = dates.length - 1; i >= 0; i--) {
    while (k < acts.length && acts[k].date > dates[i]) f *= acts[k++].value;
    out[i] = f;
  }
  return out;
}

export function wealthPrices(calendar: string[], pack: WealthPack, candles: DayCandle[], start: string, end: string): WealthPrices {
  const dates = pack.c.map((_, i) => calendar[pack.from + i]);
  const f = laterFactors(pack, dates);
  const close = new Map<string, number>();
  const open = new Map<string, number>();
  dates.forEach((d, i) => {
    const c = pack.c[i];
    const o = pack.o[i];
    if (c && c > 0) close.set(d, c / f[i]);
    if (o && o > 0) open.set(d, o / f[i]);
  });

  // Candles only when they are plainly the same stock on the same scale. A demerger or rights issue moves the candles'
  // earlier prices but not the closes', so the closes are scaled to meet the first candle.
  const shared = candles.filter((x) => close.has(x.d));
  const first = shared[0];
  // The ratio need not be 1: on the day of a split one source has it before the other.
  const newest = shared.slice(-MIN_SHARED).map((x) => x.c / close.get(x.d)!).sort((a, b) => a - b);
  const middle = newest[newest.length >> 1];
  const use = shared.length >= MIN_SHARED && newest.filter((r) => Math.abs(r / middle - 1) <= SAME).length >= MIN_SHARED * 0.8;
  const from = use ? first.d : null;
  const scale = use ? first.c / close.get(first.d)! : 1;

  const days: ChartDay[] = [];
  for (const [d, c] of close) if (d >= start && d <= end && (!from || d < from)) days.push({ d, c: r2(c * scale) });
  const candle = new Map((from ? candles : []).filter((x) => x.d >= from!).map((x) => [x.d, x]));
  for (const x of candle.values()) if (x.d >= start && x.d <= end) days.push({ d: x.d, c: r2(x.c), o: r2(x.o), h: r2(x.h), l: r2(x.l) });

  const entries: Record<string, number> = {};
  for (const s of pack.cycles) {
    if (s.signalDate < start || s.signalDate > end || !s.entryDate || s.entryDate > end) continue;
    const c = candle.get(s.entryDate);
    const o = c ? c.o : open.has(s.entryDate) && (!from || s.entryDate < from) ? open.get(s.entryDate)! * scale : null;
    if (o) entries[s.entryDate] = r2(o);
  }
  const steps = days.slice(1).map((x, i) => ({ d: x.d, r: Math.abs(Math.log(x.c / days[i].c)) })).filter((x) => x.r > STEP)
    .sort((a, b) => b.r - a.r).slice(0, 5).map((x) => x.d).sort();
  return { symbol: pack.symbol, days, candlesFrom: days.find((x) => x.o !== undefined)?.d ?? null, entries, steps };
}
