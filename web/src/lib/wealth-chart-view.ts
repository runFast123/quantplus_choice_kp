import type { TradeRow } from "./wealth-report";

/** Pure helpers for QuantGrowth's signal chart. Positions on the chart are "logical" indexes into the list of days. */

export const CHART_RANGES = ["1Y", "3Y", "5Y", "All"] as const;
export type ChartRange = (typeof CHART_RANGES)[number];

export interface Window {
  from: number;
  to: number;
}

/** The last day on or before `date`; 0 when every day is later. `dates` are ascending YYYY-MM-DD. */
export function indexAtOrBefore(dates: string[], date: string): number {
  let lo = 0;
  let hi = dates.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (dates[mid] <= date) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** The years counted back from the last day; "All" is every day. */
export function rangeWindow(dates: string[], range: ChartRange): Window {
  const last = dates.length - 1;
  const to = last + 0.5;
  if (range === "All" || last < 1) return { from: -0.5, to };
  const cut = `${Number(dates[last].slice(0, 4)) - Number(range[0])}${dates[last].slice(4)}`;
  const at = indexAtOrBefore(dates, cut);
  return { from: (dates[at] < cut ? at + 1 : at) - 0.5, to };
}

/** A signal and what followed it, with room on both sides. */
export function focusWindow(dates: string[], signalDate: string, endDate: string | null): Window {
  const last = dates.length - 1;
  const a = indexAtOrBefore(dates, signalDate);
  const b = endDate ? Math.max(a, indexAtOrBefore(dates, endDate)) : a;
  const pad = Math.max(20, Math.round((b - a) * 0.25));
  return { from: Math.max(-0.5, a - pad), to: Math.min(last + 0.5, b + pad) };
}

/** The point closest to (x, y), if any is within `max` pixels. */
export function nearestPoint<T extends { x: number; y: number }>(points: T[], x: number, y: number, max = 24): T | null {
  let best: T | null = null;
  let d = max;
  for (const p of points) {
    const here = Math.hypot(p.x - x, p.y - y);
    if (here <= d) {
      best = p;
      d = here;
    }
  }
  return best;
}

export type PlanOutcome =
  | { kind: "bought"; shares: number; spent: number; price: number | null }
  /** money: nothing was waiting. share: too little for one share. price: no opening price that day. */
  | { kind: "skipped"; why: "money" | "share" | "price" }
  /** The plan never reached an entry day for it. */
  | { kind: "none" };

export function planOutcome(trades: TradeRow[], symbol: string, signalDate: string): PlanOutcome {
  const rows = trades.filter((t) => t.symbol === symbol && t.signalDate === signalDate);
  const bought = rows.filter((t) => t.kind === "bought");
  if (bought.length) {
    return { kind: "bought", shares: bought.reduce((a, t) => a + t.change, 0), spent: bought.reduce((a, t) => a + (t.spent ?? 0), 0), price: bought[0].price };
  }
  const skipped = rows.find((t) => t.kind === "skipped");
  if (!skipped) return { kind: "none" };
  if (skipped.note === "No valid opening price") return { kind: "skipped", why: "price" };
  return { kind: "skipped", why: (skipped.target ?? 0) < 1 ? "money" : "share" };
}
