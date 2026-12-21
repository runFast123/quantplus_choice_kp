import { signalDisplayName } from "./format";
import { isRule } from "./rules";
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

// How a KK trade ended, from payload.result.
export const KK_RESULTS: Record<string, string> = {
  TARGET_2_HIT: "Pulse 2 was reached.",
  TARGET_1_HIT_TIME_EXIT: "Pulse 1 was reached, then the time limit closed the rest.",
  SL_HIT_AFTER_TARGET_1: "Pulse 1 was reached, then the stop closed the rest.",
  SL_HIT: "The stop was hit.",
  TIME_EXIT: "Neither a Pulse level nor the stop was hit in time.",
};

// How a Strong trend trade ended, from payload.result (migration 33).
export const STRONG_TREND_RESULTS: Record<string, string> = {
  STOP_HIT: "The price fell to the safety stop.",
  REVIEW_60: "The planned review date came: time to review.",
  ST_RED: "The trend turned down: the trade closed.",
  SWING_LOW: "The price closed under its safety level: the trade closed.",
};

// How a dip trade ended (RSI dip / KK dip, migration 35).
export const DIP_RESULTS: Record<string, string> = {
  BOUNCE: "It bounced: the trade closed.",
  TIME_10: "No bounce came in time: the trade closed.",
  STOP_HIT: "The price fell to the safety stop.",
};

/** One plain sentence on what the rule saw — the Signals page's strategy rules, per action. */
export function ruleSentence(strategy: string, action: SignalAction, resultType?: string | null): string {
  switch (strategy) {
    case "sma_20_50_cross":
      return action === "buy" ? "An earlier rule (retired) turned bullish." : "An earlier rule (retired) turned bearish.";
    case "rsi_reversal":
      return action === "buy" ? "An earlier rule (retired) turned bullish." : "An earlier rule (retired) turned bearish.";
    case "kk_breakout": {
      // the retired rule's method stays private: members read only that an earlier rule fired
      if (action === "buy") return "An earlier rule (retired) turned bullish.";
      if (action === "sell") return "An earlier rule (retired) turned bearish (short).";
      const result = KK_RESULTS[resultType ?? ""];
      return `The earlier rule's ${action === "cover" ? "short" : "long"} trade closed. ${result ?? ""}`.trim();
    }
    case "rsi_dip":
      return action === "buy"
        ? "Recoil: a sharp, short pullback in a rising stock."
        : `The Recoil trade closed. ${DIP_RESULTS[resultType ?? ""] ?? ""}`.trim();
    case "kk_dip":
      return action === "buy"
        ? "Springboard: a deeper pullback in a rising stock."
        : `The Springboard trade closed. ${DIP_RESULTS[resultType ?? ""] ?? ""}`.trim();
    case "sma_trend":
      return action === "buy"
        ? "Structural Momentum: a long-term turn up in the stock's momentum. It has no closing signal."
        : `The Structural Momentum trade closed. ${STRONG_TREND_RESULTS[resultType ?? ""] ?? ""}`.trim();
    case "ma200_trend":
      return action === "buy"
        ? "Trend Strength: a long, steady uptrend was confirmed."
        : `The Trend Strength trade closed. ${STRONG_TREND_RESULTS[resultType ?? ""] ?? ""}`.trim();
    case "secular_trend":
      return action === "buy"
        ? "Momentum Revival: a deep, long slump started to turn up. It has no closing signal."
        : `The Momentum Revival trade closed. ${STRONG_TREND_RESULTS[resultType ?? ""] ?? ""}`.trim();
    case "supertrend_breakout":
      return action === "buy"
        ? "Trend Acceleration: a fresh trend started in a rising market. It closes when the trend turns down."
        : `The Trend Acceleration trade closed. ${STRONG_TREND_RESULTS[resultType ?? ""] ?? ""}`.trim();
    case "strong_trend":
      return action === "buy"
        ? "Apex: strength broke out to new ground while the market was healthy."
        : `The Apex trade closed. ${STRONG_TREND_RESULTS[resultType ?? ""] ?? ""}`.trim();
    default:
      return "";
  }
}

/** Rule sentence plus the realised result, for a chart marker. */
export function explainMarker(m: RawChartMarker): string {
  const action = signalAction(m);
  const parts = [ruleSentence(m.strategy ?? "", action, m.resultType)];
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
 * A stored label without the plan's R maths: older KK rows say "KK T1 (+0.75R) + Time Exit" or "KK Stop Loss (-1.0R)";
 * members see "Classic Pulse 1 + Time Exit" and "Classic Stop Loss" (ADR-082: Pulse levels, never "targets").
 */
export function plainLabel(label: string): string {
  return label
    .replace(/^KK (20d )?/, "Classic ")
    .replace(/\s*\([+\-−]?\d+(?:\.\d+)?R\)/g, "")
    .replace(/(^|\s)(?:T|Target )([123])(?=\s|$)/g, "$1Pulse $2")
    .replace(/(^|\s)SL Hit(?=\s|$)/g, "$1Stop")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/** A stored signal (trading_signals row) as a chart marker: price, stop, targets and result from its payload. */
export function markerFromSignal(sg: Signal): RawChartMarker {
  return {
    ts: sg.generated_at,
    kind: sg.signal_type,
    label: isRule(sg.strategy)
      ? signalDisplayName(sg.strategy, sg.signal_type)
      : plainLabel((sg.payload?.label as string) || signalDisplayName(sg.strategy, sg.signal_type)),
    strategy: sg.strategy,
    price: Number(sg.payload.close ?? sg.payload.trigger_price ?? sg.payload.entry ?? 0) || null,
    stop: Number(sg.payload.stop ?? 0) || null,
    target1: Number(sg.payload.target1 ?? sg.payload.target ?? 0) || null,
    target2: Number(sg.payload.target2 ?? 0) || null,
    realizedR: sg.payload.realized_r != null ? Number(sg.payload.realized_r) : null,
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
