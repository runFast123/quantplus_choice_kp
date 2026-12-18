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
 * No tested records for Bedrock, Phoenix, Voyager or Vanguard: the owner's spec rewrote all four (migration 77,
 * ADR-086), and the records that stood here (200-day trend, Secular trend, SuperTrend breakout, SMA 20/50 trend)
 * described the old definitions. They return, one rule at a time, from a test of the current rule
 * (lib/rules.ts: hasTestedRecord, NOT_TESTED_YET).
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
