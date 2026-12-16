"use client";

import { useSyncExternalStore } from "react";
import type { JourneyView } from "@/components/market/signal-journey";

/**
 * The rule the stock page is looking at, shared by the chart and the Trade logs (ADR-082): choosing a rule in either
 * shows its signals on the chart and its trades in the log, and "See on chart" in the log opens that trade on the
 * chart. Kept per stock in memory only, so every stock page opens with a clean chart.
 */
export interface ChartSelection {
  symbol: string | null;
  /** A rule key from lib/rules.ts, or null for no signals. */
  rule: string | null;
  /** A trade to open on the chart: its rule and the bullish signal's timestamp; `nonce` makes a repeat click count. */
  focus: { strategy: string; ts: string; nonce: number; journey: JourneyView | null } | null;
}

const EMPTY: ChartSelection = { symbol: null, rule: null, focus: null };
let state: ChartSelection = EMPTY;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

/** Show this rule (or none) for this stock. */
export function selectRule(symbol: string, rule: string | null) {
  if (state.symbol === symbol && state.rule === rule) return;
  state = { symbol, rule, focus: state.symbol === symbol ? state.focus : null };
  emit();
}

/** Open one trade on the chart (and its rule with it); its journey, when the log has one, shows under the chart. */
export function focusTrade(symbol: string, strategy: string, ts: string, journey: JourneyView | null = null) {
  state = { symbol, rule: strategy, focus: { strategy, ts, nonce: (state.focus?.nonce ?? 0) + 1, journey } };
  emit();
}

/** This stock's selection; another stock's (or none) reads as empty. */
export function useChartSelection(symbol: string): ChartSelection {
  const s = useSyncExternalStore(
    subscribe,
    () => state,
    () => EMPTY,
  );
  return s.symbol === symbol ? s : EMPTY;
}
