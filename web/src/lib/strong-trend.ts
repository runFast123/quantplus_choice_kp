/**
 * Strong trend (migration 33, ADR-035): the plan, the market weather (as a label only) and the tested record, in plain words.
 * The rule itself runs in SQL (private.refresh_strong_trend); this file only explains it.
 */

import { ruleOf } from "./rules";

export type Weather = "sunny" | "mixed" | "stormy";

export interface WeatherView {
  state: Weather | null;
  label: string;
  sentence: string;
}

export interface WeatherInput {
  state: string | null | undefined;
  nifty?: number | null;
  sma50?: number | null;
  sma200?: number | null;
  vix?: number | null;
  apexLive?: boolean;
}

/** Today's market weather (public.market_weather) as a label and one sentence that names the actual reason. */
export function weatherView({ state, apexLive = false }: WeatherInput): WeatherView {
  switch (state) {
    case "sunny":
      return {
        state,
        label: "Sunny",
        sentence: apexLive ? "The market backdrop is healthy. Apex signals are on." : "The market backdrop is healthy.",
      };
    case "mixed":
      return {
        state,
        label: "Mixed",
        sentence: apexLive ? "The market backdrop is unclear. Apex signals wait for a sunny market." : "The market backdrop is unclear.",
      };
    case "stormy":
      return {
        state,
        label: "Stormy",
        sentence: apexLive ? "The market is falling or nervous. Apex signals pause until it clears." : "The market is falling or nervous.",
      };
    default:
      return { state: null, label: "Unknown", sentence: "Not enough market history yet to read the backdrop." };
  }
}

/** 60 trading sessions is about 87 calendar days (weekends and a few holidays). */
export const REVIEW_SESSIONS = 60;
const REVIEW_CALENDAR_DAYS = 87;

/** Rough review day for an open Strong trend buy; the exact day depends on holidays. */
export function reviewDate(signalAt: string): Date {
  const d = new Date(signalAt);
  d.setUTCDate(d.getUTCDate() + REVIEW_CALENDAR_DAYS);
  return d;
}

/** Status of an open Strong trend buy against its safety stop. */
export function strongTrendStatus(stop: number | null, last: number | null): { label: string; tone: "neutral" | "loss" } {
  if (stop != null && last != null && last <= stop) return { label: "Below safety stop", tone: "loss" };
  return { label: "Open", tone: "neutral" };
}

/** The trend rules (lib/rules.ts) share one plan: a safety stop 4 × ATR14 under the close and a review after 60 sessions. */
export const isTrendRule = (s: string | null | undefined) => ruleOf(s)?.kind === "trend";

/**
 * Tested records for the trend rules (ADR-035, ADR-088): Apex (2019–26), and the four rules rewritten to the
 * owner's spec in migration 77 (verified on 2007–Aug 2026 PIT-top-300 NSE prices, surviving 500 equities ex-glitch).
 */

/**
 * The record of the exact rule on past prices: research/strategies/record.py, Jul 2019 – Oct 2026,
 * each year's 300 most traded NSE stocks, entry at the next open, 0.5 % round-trip cost on the plan.
 * Update these numbers only by re-running that script.
 */
export const STRONG_TREND_TESTED = {
  period: "Jul 2019 – Oct 2026",
  trades: 2008,
  madeMoneyPct: 52,
  avgTradePct: 5.7,
  avgWinPct: 21,
  avgLossPct: -11,
  stoppedPct: 34,
  higher20Pct: 56,
  randomHigher20Pct: 51,
  recent: { period: "2024 – Oct 2026", madeMoneyPct: 48, avgTradePct: 3.3 },
} as const;

/**
 * The three records below follow the owner's revised rules (22 Dec 2026, ADR-094), all from records_independent.py.
 * Trend Strength, every fresh signal its own trade (ADR-089; before 21 Dec 2026 it held one trade at a time and showed
 * 1,355 closed / 316 open, 3.4 in 100 positive, -10.02% average). Produced by research/strategies/records_independent.py
 * (the owner's 20-year Accord data, point-in-time top 300, 0.5% round-trip cost); update only by re-running it.
 * Signals overlap (one stock can hold several open trades), so they are not independent samples.
 */
export const TREND_STRENGTH_TESTED = {
  period: "Jan 2007 – Aug 2026",
  signals: 12878,
  closedTrades: 10616,
  openTrades: 2262,
  openPositivePct: 96.9,
  madeMoneyPct: 3.0,
  avgClosedPct: -7.92,
  medianClosedPct: -6.79,
  avgWinPct: 1.4,
  avgLossPct: -8.2,
  medianHoldSessions: 19,
  avgPeakGainPct: 16.5,
  forward: { m1AvgPct: 1.37, m3AvgPct: 4.37, m6AvgPct: 8.01, y1AvgPct: 19.25, y1MedianPct: 8.66 },
  recentClosed: { period: "2024–26", trades: 1666, madeMoneyPct: 3.0, avgClosedPct: -7.05 },
} as const;

export const TREND_ACCELERATION_TESTED = {
  period: "Jan 2007 – Aug 2026",
  trades: 18150,
  madeMoneyPct: 40.0,
  avgTradePct: 1.65,
  medianTradePct: -2.35,
  avgWinPct: 13.1,
  avgLossPct: -6.0,
  medianHoldSessions: 18,
  recent: { period: "2024–26", trades: 3172, madeMoneyPct: 34.0, avgTradePct: -0.47 },
} as const;

/** The first signals need 29 months of prices, so they start in May 2008. "Beat Nifty" is the Nifty 50 here. */
export const STRUCTURAL_MOMENTUM_TESTED = {
  period: "May 2008 – Aug 2026",
  signals: 648,
  m1: { n: 647, posPct: 58.9, avgPct: 3.0, medPct: 1.9, beatNiftyPct: 51.3 },
  m3: { n: 642, posPct: 59.5, avgPct: 7.0, medPct: 3.6, beatNiftyPct: 50.6 },
  m6: { n: 633, posPct: 62.7, avgPct: 14.2, medPct: 8.5, beatNiftyPct: 51.3 },
  y1: { n: 628, posPct: 60.7, avgPct: 24.4, medPct: 10.1, beatNiftyPct: 51.8 },
  recent: { period: "2019–26", y1N: 273, y1PosPct: 62.6, y1AvgPct: 28.5, y1MedPct: 13.4, y1BeatNiftyPct: 52.7 },
} as const;

export const MOMENTUM_REVIVAL_TESTED = {
  period: "Jan 2009 – Aug 2026",
  signals: 1351,
  m1: { n: 1338, posPct: 52.9, avgPct: 2.1, medPct: 1.0, beatNiftyPct: 45.2 },
  m3: { n: 1328, posPct: 56.4, avgPct: 6.1, medPct: 2.6 },
  m6: { n: 1309, posPct: 54.2, avgPct: 10.5, medPct: 3.3, beatNiftyPct: 44.0 },
  y1: { n: 1296, posPct: 62.6, avgPct: 32.0, medPct: 16.5, beatNiftyPct: 46.6 },
  recent: { period: "2019–26", y1N: 564, y1PosPct: 73.8, y1AvgPct: 42.4, y1MedPct: 28.4, y1BeatNiftyPct: 52.1 },
} as const;

/** Plain tested-record sentence for each trend rule (honest scope, costs and caveats included). */
export function trendTestedSentence(
  key: "strong_trend" | "sma_trend" | "ma200_trend" | "secular_trend" | "supertrend_breakout",
): string {
  switch (key) {
    case "strong_trend": {
      const t = STRONG_TREND_TESTED;
      return `Tested on past prices (${t.period}, ${t.trades.toLocaleString("en-IN")} trades): ${t.madeMoneyPct} in 100 made money after costs, the average trade +${t.avgTradePct}% (winners about +${t.avgWinPct}%, losers about ${t.avgLossPct}%). ${t.recent.period}: ${t.recent.madeMoneyPct} in 100, +${t.recent.avgTradePct}%.`;
    }
    case "sma_trend": {
      const s = STRUCTURAL_MOMENTUM_TESTED;
      return `Entry-only rule tested on NSE prices (${s.period}, surviving 500 equities, PIT top 300, ${s.signals.toLocaleString("en-IN")} signals): no closing signal; 1 year after a signal (${s.y1.n.toLocaleString("en-IN")} signals), ${Math.round(s.y1.posPct)} in 100 were higher, +${s.y1.avgPct.toFixed(1)}% average (+${s.y1.medPct.toFixed(1)}% median; ${Math.round(s.y1.beatNiftyPct)} in 100 beat the Nifty 50). ${s.recent.period}: ${Math.round(s.recent.y1PosPct)} in 100 higher after 1 year, +${s.recent.y1AvgPct.toFixed(1)}% average.`;
    }
    case "ma200_trend": {
      const m = TREND_STRENGTH_TESTED;
      const n = (x: number) => x.toLocaleString("en-IN");
      const f1 = (x: number) => x.toFixed(1).replace("-", "−");
      return `Tested on NSE prices (${m.period}, surviving 500 equities, PIT top 300, ${n(m.signals)} signals, each its own trade): ${n(m.closedTrades)} closed trades (${Math.round(m.madeMoneyPct)} in 100 positive, ${f1(m.avgClosedPct)}% average after costs) because each trade's safety level does not trail upward, keeping winners open (${n(m.openTrades)} open at Aug 2026, ${Math.round(m.openPositivePct)}% ahead). Across all ${n(m.signals)} signals, 1-year average return was +${m.forward.y1AvgPct.toFixed(1)}% (+${m.forward.y1MedianPct.toFixed(1)}% median). Signals overlap, so they are not independent samples.`;
    }
    case "secular_trend": {
      const v = MOMENTUM_REVIVAL_TESTED;
      return `Entry-only rule tested on NSE prices (${v.period}, surviving 500 equities, PIT top 300, ${v.signals.toLocaleString("en-IN")} signals): no closing signal; 1 year after a signal (${v.y1.n.toLocaleString("en-IN")} signals), ${Math.round(v.y1.posPct)} in 100 were higher, +${v.y1.avgPct.toFixed(1)}% average (+${v.y1.medPct.toFixed(1)}% median; ${Math.round(v.y1.beatNiftyPct)} in 100 beat Nifty 500). ${v.recent.period}: ${Math.round(v.recent.y1PosPct)} in 100 higher after 1 year, +${v.recent.y1AvgPct.toFixed(1)}% average.`;
    }
    case "supertrend_breakout": {
      const a = TREND_ACCELERATION_TESTED;
      const signed = (x: number) => x.toFixed(1).replace("-", "−");
      return `Tested on NSE prices (${a.period}, surviving 500 equities, PIT top 300, ${a.trades.toLocaleString("en-IN")} closed trades): ${Math.round(a.madeMoneyPct)} in 100 made money after costs, +${a.avgTradePct.toFixed(2)}% average trade (${signed(a.medianTradePct)}% median, winners +${a.avgWinPct.toFixed(1)}%, losers ${a.avgLossPct.toFixed(1)}%). ${a.recent.period}: ${Math.round(a.recent.madeMoneyPct)} in 100, ${signed(a.recent.avgTradePct)}%.`;
    }
  }
}
