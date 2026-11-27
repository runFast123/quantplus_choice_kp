import { signalDisplayName } from "./format";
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
  TARGET_2_HIT: "Target 2 was reached.",
  TARGET_1_HIT_TIME_EXIT: "Target 1 was reached, then the 5-session time limit closed the rest.",
  SL_HIT_AFTER_TARGET_1: "Target 1 was reached, then the stop closed the rest.",
  SL_HIT: "The stop was hit.",
  TIME_EXIT: "Neither target nor stop was hit within 5 sessions.",
};

// How a Strong trend trade ended, from payload.result (migration 33).
export const STRONG_TREND_RESULTS: Record<string, string> = {
  STOP_HIT: "The price fell to the safety stop.",
  REVIEW_60: "60 trading sessions passed: time to review.",
  ST_RED: "SuperTrend turned down: sold at the next open.",
};

// How a dip trade ended (RSI dip / KK dip, migration 35).
export const DIP_RESULTS: Record<string, string> = {
  BOUNCE: "It closed above its 5-day average: sold on the bounce.",
  TIME_10: "No bounce within 10 sessions: sold at the close.",
  STOP_HIT: "The price fell to the safety stop.",
};

/** One plain sentence on what the rule saw — the Signals page's strategy rules, per action. */
export function ruleSentence(strategy: string, action: SignalAction, resultType?: string | null): string {
  switch (strategy) {
    case "sma_20_50_cross":
      return action === "buy"
        ? "The 20-day average closed above the 50-day average."
        : "The 20-day average closed back below the 50-day average.";
    case "rsi_reversal":
      return action === "buy"
        ? "14-day RSI climbed back above 30 after being oversold."
        : "14-day RSI fell back below 70 after being overbought.";
    case "kk_breakout": {
      // simulateKkStrategy: a ≥1% push past the 20-day extreme, confirmed when price crosses that bar's other end.
      if (action === "buy") return "Price dipped at least 1% below its 20-day low, then traded back above that day's high within 5 sessions.";
      if (action === "sell") return "Price rose at least 1% above its 20-day high, then traded back below that day's low within 5 sessions (short).";
      const result = KK_RESULTS[resultType ?? ""];
      return `The KK ${action === "cover" ? "short" : "long"} trade closed. ${result ?? ""}`.trim();
    }
    case "rsi_dip":
      return action === "buy"
        ? "A sharp two-day drop (2-day RSI under 10) in a stock above its 200-day average; bought the next day only on a further dip of one normal day's move."
        : `The RSI dip trade closed. ${DIP_RESULTS[resultType ?? ""] ?? ""}`.trim();
    case "kk_dip":
      return action === "buy"
        ? "The price pushed at least 1% under its 20-day low in a stock above its 200-day average; bought the next day only on a further dip of one normal day's move."
        : `The KK dip trade closed. ${DIP_RESULTS[resultType ?? ""] ?? ""}`.trim();
    case "sma_trend":
      return action === "buy"
        ? "The 20-day average closed above the 50-day average in a market leader (6-month return in the top 30% of the 500 largest companies)."
        : `The SMA 20/50 trend trade closed. ${STRONG_TREND_RESULTS[resultType ?? ""] ?? ""}`.trim();
    case "ma200_trend":
      return action === "buy"
        ? "Closed above its 200-day average while that average's regression line was flat or rising, and the last 100 days' prices leaned up in a fairly straight line."
        : `The 200-day trend trade closed. ${STRONG_TREND_RESULTS[resultType ?? ""] ?? ""}`.trim();
    case "secular_trend":
      return action === "buy"
        ? "Secular trend (Pring's Special K, read against a −150 line) crossed above its signal line while flat or rising and still below −150: a deep, long slump starting to turn up."
        : `The Secular trend trade closed. ${STRONG_TREND_RESULTS[resultType ?? ""] ?? ""}`.trim();
    case "supertrend_breakout":
      return action === "buy"
        ? "SuperTrend (10 days, 3×) turned up while the 195-day average was rising (its 25-day regression line sloping up), and a later close went above that day's high: bought at the next open. No safety stop."
        : `The SuperTrend breakout trade closed. ${STRONG_TREND_RESULTS[resultType ?? ""] ?? ""}`.trim();
    case "strong_trend":
      return action === "buy"
        ? "Closed at a new 52-week high on at least twice its usual volume, above its 50-day average, while the market was rising and calm."
        : `The Strong trend trade closed. ${STRONG_TREND_RESULTS[resultType ?? ""] ?? ""}`.trim();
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
  /** Targets on the reward side, nearest first, labelled in R when the risk is known. */
  targets: { label: string; price: number }[];
}

const time = (m: RawChartMarker) => new Date(m.ts).getTime();

/**
 * The round trip a signal belongs to: an entry is paired with the next exit (long) or cover
 * (short) of the same strategy; an exit or cover with the entry before it. Null when the entry
 * can't be found or has no price.
 */
export function tradeFor(selected: RawChartMarker, markers: RawChartMarker[]): TradeView | null {
  const action = signalAction(selected);
  const same = markers
    .filter((m) => (m.strategy ?? "") === (selected.strategy ?? ""))
    .sort((a, b) => time(a) - time(b));

  let entry: RawChartMarker | null;
  let exit: RawChartMarker | null;
  if (action === "buy" || action === "sell") {
    entry = selected;
    const closing = action === "buy" ? "exit" : "cover";
    exit = same.find((m) => time(m) > time(selected) && signalAction(m) === closing) ?? null;
  } else {
    exit = selected;
    const opening = action === "exit" ? "buy" : "sell";
    entry = [...same].reverse().find((m) => time(m) < time(selected) && signalAction(m) === opening) ?? null;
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
    .map((p, i, all) => ({ label: all.length > 1 ? `Target ${i + 1}` : "Target", price: p }));

  return { direction, entry, exit, entryPrice, stop, risk, targets };
}

/**
 * A stored label without the plan's R maths: older KK rows say "KK T1 (+0.75R) + Time Exit" or "KK Stop Loss (-1.0R)";
 * members see "KK Target 1 + Time Exit" and "KK Stop Loss".
 */
export function plainLabel(label: string): string {
  return label
    .replace(/\s*\([+\-−]?\d+(?:\.\d+)?R\)/g, "")
    .replace(/(^|\s)T([123])(?=\s|$)/g, "$1Target $2")
    .replace(/(^|\s)SL Hit(?=\s|$)/g, "$1Stop")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/** A stored signal (trading_signals row) as a chart marker: price, stop, targets and result from its payload. */
export function markerFromSignal(sg: Signal): RawChartMarker {
  return {
    ts: sg.generated_at,
    kind: sg.signal_type,
    label: plainLabel((sg.payload?.label as string) || signalDisplayName(sg.strategy, sg.signal_type)),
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
  };
}
