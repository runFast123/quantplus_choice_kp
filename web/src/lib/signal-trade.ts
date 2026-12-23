import { signalDisplayName } from "./format";
import { isLongTermRule, ruleOf } from "./rules";
import { istDay } from "./trade-log";
import type { RawChartMarker } from "./trade-plan";
import type { Signal } from "./types";

/**
 * What a chart signal is as a trade action, and which entry and exit belong together.
 * Shared by the price chart and the Chrome extension so both explain a signal the same way.
 */
export type SignalAction = "buy" | "sell" | "exit" | "cover";

/** KK breakdowns open a short ("sell") that a "cover" closes; both are stored as signal_type "exit". */
export function signalAction(m: RawChartMarker): SignalAction {
  const label = m.label.toLowerCase();
  // Same order of checks the price chart has always used for its arrows.
  if (m.action === "buy" || (!m.action && m.kind === "buy" && !label.includes("cover"))) return "buy";
  if (
    m.action === "sell" ||
    (!m.action && (label.includes("breakdown") || label.includes("sell")) && !label.includes("cover") && !m.resultType)
  ) {
    return "sell";
  }
  if (m.action === "cover" || label.includes("cover")) return "cover";
  return "exit";
}

/** An exit or cover that closed in profit. */
export function isWinningExit(m: RawChartMarker): boolean {
  return (
    (m.realizedR ?? 0) > 0 ||
    (m.pnlPct ?? 0) > 0 ||
    m.resultType === "TARGET_2_HIT" ||
    m.resultType === "TARGET_1_HIT_TIME_EXIT"
  );
}

/** One plain sentence on a signal. It never says how a rule decides: rules are private. */
export function ruleSentence(strategy: string, action: SignalAction): string {
  switch (strategy) {
    case "sma_20_50_cross":
    case "rsi_reversal":
      return action === "buy" ? "An earlier rule (retired) turned bullish." : "An earlier rule (retired) turned bearish.";
    case "kk_breakout":
      if (action === "buy") return "An earlier rule (retired) turned bullish.";
      if (action === "sell") return "An earlier rule (retired) turned bearish (short).";
      return `The earlier rule's ${action === "cover" ? "short" : "long"} trade closed.`;
  }
  const name = ruleOf(strategy)?.name;
  if (!name) return "";
  if (action !== "buy") return `The ${name} trade was closed by its rule.`;
  return `${name}: a bullish signal. ${isLongTermRule(strategy) ? "It has no closing signal." : "It stays open until its closing signal."}`;
}

/** Rule sentence plus the realised result, for a chart marker. */
export function explainMarker(m: RawChartMarker): string {
  const action = signalAction(m);
  const parts = [ruleSentence(m.strategy ?? "", action)];
  if (m.pnlPct != null && (action === "exit" || action === "cover")) {
    parts.push(`Result ${m.pnlPct >= 0 ? "+" : "−"}${Math.abs(m.pnlPct).toFixed(2)}%.`);
  }
  return parts.filter(Boolean).join(" ");
}

export interface TradeView {
  direction: "long" | "short";
  entry: RawChartMarker;
  /** The exit or cover that closed it; null while the trade is still open. */
  exit: RawChartMarker | null;
  entryPrice: number;
  /** On the risk side of entry, or null when the signal carries none. */
  stop: number | null;
  /** 1R: distance from entry to stop. */
  risk: number | null;
  /** Levels on the reward side, nearest first ("Pulse 1", "Pulse 2": ADR-082, never "targets"). */
  targets: { label: string; price: number }[];
}

const time = (m: RawChartMarker) => new Date(m.ts).getTime();

/**
 * The round trip a signal belongs to. An exit that names its entry (`entryDay`: Trend Strength, whose trades overlap,
 * ADR-089) pairs with the entry of that day and no other; an entry pairs with the exit that names its day, and stays
 * open when none does. Every other exit pairs the old way: an entry with the next exit (long) or cover (short) of the
 * same strategy before the next entry, an exit or cover with the entry before it. Never across entries. Null when the
 * entry can't be found or has no price.
 */
export function tradeFor(selected: RawChartMarker, markers: RawChartMarker[]): TradeView | null {
  const action = signalAction(selected);
  const same = markers
    .filter((m) => (m.strategy ?? "") === (selected.strategy ?? ""))
    .sort((a, b) => time(a) - time(b));
  // Exits that name no entry pair by position; those that do pair only by name.
  const unlinked = (m: RawChartMarker) => !m.entryDay;

  let entry: RawChartMarker | null;
  let exit: RawChartMarker | null;
  if (action === "buy" || action === "sell") {
    entry = selected;
    const closing = action === "buy" ? "exit" : "cover";
    const day = istDay(selected.ts);
    const nextOpen = same.find((m) => time(m) > time(selected) && signalAction(m) === action);
    exit =
      same.find((m) => time(m) > time(selected) && signalAction(m) === closing && m.entryDay === day) ??
      same.find(
        (m) =>
          time(m) > time(selected) && (!nextOpen || time(m) < time(nextOpen)) && signalAction(m) === closing && unlinked(m),
      ) ??
      null;
  } else if (selected.entryDay) {
    exit = selected;
    const opening = action === "exit" ? "buy" : "sell";
    entry = same.find((m) => time(m) < time(selected) && signalAction(m) === opening && istDay(m.ts) === selected.entryDay) ?? null;
  } else {
    exit = selected;
    const opening = action === "exit" ? "buy" : "sell";
    const prevClose = [...same].reverse().find((m) => time(m) < time(selected) && signalAction(m) === action && unlinked(m));
    entry =
      [...same]
        .reverse()
        .find(
          (m) =>
            time(m) < time(selected) && (!prevClose || time(m) > time(prevClose)) && signalAction(m) === opening,
        ) ?? null;
  }
  if (!entry?.price) return null;

  const direction = signalAction(entry) === "buy" ? "long" : "short";
  const entryPrice = entry.price;
  const sideOk = (p: number | null | undefined, riskSide: boolean) =>
    p != null && p > 0 && (direction === "long" ? (riskSide ? p < entryPrice : p > entryPrice) : riskSide ? p > entryPrice : p < entryPrice);

  const stop = sideOk(entry.stop, true) ? (entry.stop as number) : null;
  const risk = stop != null ? Math.abs(entryPrice - stop) : null;
  const raw = [entry.target1, entry.target2].filter((p): p is number => sideOk(p, false));
  const targets = [...new Set(raw)]
    .sort((a, b) => Math.abs(a - entryPrice) - Math.abs(b - entryPrice))
    .map((p, i, all) => ({ label: all.length > 1 ? `Pulse ${i + 1}` : "Pulse 1", price: p }));

  return { direction, entry, exit, entryPrice, stop, risk, targets };
}

/**
 * A stored signal (trading_signals row) as a chart marker. Only the fields a member relies on are read from its
 * payload: prices, the safety level, the result and how the trade is linked. Its name comes from the rule, never the row.
 */
export function markerFromSignal(sg: Signal): RawChartMarker {
  return {
    ts: sg.generated_at,
    kind: sg.signal_type,
    label: signalDisplayName(sg.strategy, sg.signal_type),
    strategy: sg.strategy,
    price: Number(sg.payload.close ?? sg.payload.fill ?? 0) || null,
    stop: Number(sg.payload.stop ?? 0) || null,
    target1: null,
    target2: null,
    realizedR: null,
    pnlPct: sg.payload.pnl_pct != null ? Number(sg.payload.pnl_pct) : null,
    resultType: (sg.payload.result as string) || null,
    action:
      (typeof sg.payload.action === "string"
        ? (sg.payload.action as "buy" | "sell" | "exit" | "cover")
        : undefined) ||
      (sg.payload.direction === "sell" && sg.signal_type === "exit" ? "sell" : sg.signal_type),
    direction:
      (typeof sg.payload.direction === "string"
        ? (sg.payload.direction as "buy" | "sell")
        : undefined) || (sg.strategy === "kk_breakout" ? "buy" : undefined),
    barsHeld: Number(sg.payload.bars_held ?? 0) || null,
    entryDay:
      sg.signal_type === "exit" && typeof sg.payload.entry_day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(sg.payload.entry_day)
        ? sg.payload.entry_day
        : null,
  };
}
