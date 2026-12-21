import { istDay } from "./trade-log";

/**
 * Quantitative Trade Plan & Capital-Constrained Position Sizing Calculations.
 * Conforms to industry-standard asymmetric R-multiples and fixed-fractional sizing
 * with strict cash constraint protection (prevents overleveraged exposure).
 */

export interface TradePlanInput {
  entry: number;
  stop: number;
  lastPrice?: number;
}

export interface TradePlanResult {
  entry: number;
  stop: number;
  riskPerShare: number;
  riskPercent: number;
  t1: number; // 0.75R
  t2: number; // 2.00R
  t3: number; // 3.00R
  isValid: boolean;
}

export interface PositionSizeInput {
  capital: number;
  riskPct: number;
  entry: number;
  stop: number;
}

export interface PositionSizeResult {
  units: number;
  exposure: number;
  exposurePct: number;
  maxLoss: number;
  gainT1: number;
  gainT2: number;
  gainT3: number;
  isCappedByCash: boolean;
  riskBudget: number;
}

export type SentimentZone = "sentiment_peak" | "overbought" | "momentum" | "equilibrium" | "oversold";

export interface SentimentResult {
  zone: SentimentZone;
  label: string;
  sub: string;
  node: number;
  tone: "gain" | "loss" | "neutral";
}

export type TargetStatus =
  | "t3_hit"
  | "t2_hit"
  | "t1_hit"
  | "in_progress"
  | "stop_breached"
  | "invalid";

export interface SignalProgressResult {
  plan: TradePlanResult;
  progressR: number | null;
  targetStatus: TargetStatus;
  statusLabel: string;
  statusTone: "gain" | "loss" | "neutral";
  sentiment: SentimentResult | null;
}

/**
 * Calculates asymmetric trade plan targets based on entry and stop reference.
 * Multiples: T1 = +0.75R, T2 = +2.0R, T3 = +3.0R.
 */
export function calculateTradePlan(input: TradePlanInput): TradePlanResult {
  const entry = Number(input.entry) || 0;
  const stop = Number(input.stop) || 0;

  if (entry <= 0 || stop <= 0 || stop >= entry) {
    return {
      entry,
      stop,
      riskPerShare: 0,
      riskPercent: 0,
      t1: entry,
      t2: entry,
      t3: entry,
      isValid: false,
    };
  }

  const riskPerShare = entry - stop;
  const riskPercent = (riskPerShare / entry) * 100;

  const t1 = Number((entry + 0.75 * riskPerShare).toFixed(2));
  const t2 = Number((entry + 2.0 * riskPerShare).toFixed(2));
  const t3 = Number((entry + 3.0 * riskPerShare).toFixed(2));

  return {
    entry,
    stop,
    riskPerShare,
    riskPercent,
    t1,
    t2,
    t3,
    isValid: true,
  };
}

/**
 * Capital-constrained position sizing.
 * Fixes prototype issue where tight stops resulted in 300%+ capital exposure.
 * Final units = min(floor(riskBudget / riskPerShare), floor(capital / entry)).
 */
export function calculatePositionSize(input: PositionSizeInput): PositionSizeResult {
  const capital = Math.max(0, Number(input.capital) || 0);
  const riskPct = Math.max(0, Number(input.riskPct) || 0);
  const entry = Number(input.entry) || 0;
  const stop = Number(input.stop) || 0;

  const riskBudget = (capital * riskPct) / 100;

  if (capital <= 0 || entry <= 0 || stop <= 0 || stop >= entry || riskBudget <= 0) {
    return {
      units: 0,
      exposure: 0,
      exposurePct: 0,
      maxLoss: 0,
      gainT1: 0,
      gainT2: 0,
      gainT3: 0,
      isCappedByCash: false,
      riskBudget,
    };
  }

  const riskPerShare = entry - stop;
  const rawUnits = Math.floor(riskBudget / riskPerShare);
  const cashMaxUnits = Math.floor(capital / entry);
  const isCappedByCash = rawUnits > cashMaxUnits;
  const units = Math.max(0, Math.min(rawUnits, cashMaxUnits));

  const plan = calculateTradePlan({ entry, stop });
  const exposure = units * entry;
  const exposurePct = capital > 0 ? (exposure / capital) * 100 : 0;
  const maxLoss = units * riskPerShare;
  const gainT1 = units * (plan.t1 - entry);
  const gainT2 = units * (plan.t2 - entry);
  const gainT3 = units * (plan.t3 - entry);

  return {
    units,
    exposure,
    exposurePct,
    maxLoss,
    gainT1,
    gainT2,
    gainT3,
    isCappedByCash,
    riskBudget,
  };
}

/**
 * Puts RSI (14) into a plain-words zone: how hard the price has been pushed lately. Research, not a signal.
 */
export function evaluateSentiment(rsi: number | null | undefined): SentimentResult | null {
  if (rsi == null || Number.isNaN(rsi)) return null;

  if (rsi >= 80) {
    return {
      zone: "sentiment_peak",
      label: "Very stretched",
      sub: "RSI 80 or more: the price rose very fast. After runs like this, a pause or pullback is common.",
      node: 3,
      tone: "loss",
    };
  }
  if (rsi >= 70) {
    return {
      zone: "overbought",
      label: "Stretched up",
      sub: "RSI 70–79: the price has risen a lot recently.",
      node: 2,
      tone: "loss",
    };
  }
  if (rsi >= 60) {
    return {
      zone: "momentum",
      label: "Rising steadily",
      sub: "RSI 60–69: buyers have had the upper hand lately.",
      node: 1,
      tone: "gain",
    };
  }
  if (rsi <= 30) {
    return {
      zone: "oversold",
      label: "Beaten down",
      sub: "RSI 30 or less: the price fell hard recently. Sometimes it bounces, sometimes it keeps falling.",
      node: 0,
      tone: "gain",
    };
  }
  return {
    zone: "equilibrium",
    label: "Calm",
    sub: "RSI 30–60: no strong push up or down right now.",
    node: 0,
    tone: "neutral",
  };
}

/**
 * Evaluates real-time progress of a trade signal against its asymmetric plan targets (0.75R, 2.0R, 3.0R),
 * its stop boundary, and the current RSI sentiment node.
 */
export function evaluateSignalProgress(
  entry: number,
  stop: number,
  lastPrice: number | null | undefined,
  rsi: number | null | undefined,
): SignalProgressResult {
  const plan = calculateTradePlan({
    entry,
    stop,
    lastPrice: lastPrice ?? undefined,
  });
  const sentiment = evaluateSentiment(rsi);

  if (!plan.isValid) {
    return {
      plan,
      progressR: null,
      targetStatus: "invalid",
      statusLabel: "No valid stop",
      statusTone: "neutral",
      sentiment,
    };
  }

  if (lastPrice == null || lastPrice <= 0) {
    return {
      plan,
      progressR: null,
      targetStatus: "in_progress",
      statusLabel: "Waiting for a close",
      statusTone: "neutral",
      sentiment,
    };
  }

  const progressR = Number(
    ((lastPrice - entry) / plan.riskPerShare).toFixed(2),
  );

  if (lastPrice >= plan.t3) {
    return {
      plan,
      progressR,
      targetStatus: "t3_hit",
      statusLabel: "Hit target 3",
      statusTone: "gain",
      sentiment,
    };
  }

  if (lastPrice >= plan.t2) {
    return {
      plan,
      progressR,
      targetStatus: "t2_hit",
      statusLabel: "Hit target 2",
      statusTone: "gain",
      sentiment,
    };
  }

  if (lastPrice >= plan.t1) {
    return {
      plan,
      progressR,
      targetStatus: "t1_hit",
      statusLabel: "Hit target 1",
      statusTone: "gain",
      sentiment,
    };
  }

  if (lastPrice <= plan.stop) {
    return {
      plan,
      progressR,
      targetStatus: "stop_breached",
      statusLabel: "Below stop",
      statusTone: "loss",
      sentiment,
    };
  }

  return {
    plan,
    progressR,
    targetStatus: "in_progress",
    statusLabel: "Open",
    statusTone: "neutral",
    sentiment,
  };
}

export interface QuantumAuditItem {
  symbol: string;
  entryBase: number;
  entryDate?: string | null;
  lastPrice: number;
  rsi: number | null | undefined;
  pnlPct: number;
  sentiment: SentimentResult | null;
  plan: TradePlanResult;
  actionGuidance: string;
  source?: "holding" | "radar";
  exitLogs?: ExitLogEntry[];
}

/**
 * Conducts a quantitative audit of a holding or watched stock against its entry base,
 * asymmetric targets, and real-time sentiment exhaustion node.
 */
export function auditStockSentiment(params: {
  symbol: string;
  entryBase: number;
  entryDate?: string | null;
  lastPrice: number;
  rsi?: number | null;
  stop?: number | null;
  source?: "holding" | "radar";
  exitLogs?: ExitLogEntry[];
}): QuantumAuditItem {
  const entry = params.entryBase > 0 ? params.entryBase : params.lastPrice;
  const stop =
    params.stop && params.stop < entry
      ? params.stop
      : Number((entry * 0.95).toFixed(2));

  const plan = calculateTradePlan({
    entry,
    stop,
    lastPrice: params.lastPrice,
  });

  const sentiment = evaluateSentiment(params.rsi);
  const pnlPct =
    entry > 0
      ? Number((((params.lastPrice - entry) / entry) * 100).toFixed(2))
      : 0;

  // What the zone means, in plain words. Describes the past; never tells anyone what to do.
  const actionGuidance = sentiment?.sub ?? "No RSI yet: it needs about three weeks of prices.";

  return {
    symbol: params.symbol,
    entryBase: entry,
    entryDate: params.entryDate,
    lastPrice: params.lastPrice,
    rsi: params.rsi,
    pnlPct,
    sentiment,
    plan,
    actionGuidance,
    source: params.source,
    exitLogs: params.exitLogs,
  };
}

export interface RawChartMarker {
  ts: string;
  kind: "buy" | "exit";
  label: string;
  price?: number | null;
  strategy?: string;
  stop?: number | null;
  target1?: number | null;
  target2?: number | null;
  realizedR?: number | null;
  pnlPct?: number | null;
  resultType?: string | null;
  barsHeld?: number | null;
  action?: "buy" | "sell" | "exit" | "cover";
  direction?: "buy" | "sell" | "long" | "short";
  /**
   * An exit that names the entry it closes: the IST day (YYYY-MM-DD) of that bullish signal. Trend Strength trades
   * overlap (ADR-089), so its exit pairs with the entry of this day, not the one before it. Absent on every other signal.
   */
  entryDay?: string | null;
}

/**
 * Deduplicates and clusters signal markers for financial chart display.
 * Resolves marker overlapping by:
 * 1. Merging same-day signals into a single consolidated marker (e.g. "MA + RSI").
 * 2. In "clean" mode, suppressing repeated signals of the same direction within 5 calendar days,
 *    preventing ugly visual collisions and highlighting regime transitions.
 */
export function deduplicateChartSignals(
  markers: RawChartMarker[],
  mode: "clean" | "all" = "clean",
): RawChartMarker[] {
  if (!markers.length) return [];

  // Sort ascending by timestamp
  const sorted = [...markers].sort((a, b) => new Date(a.ts).getTime() - new Date(b.ts).getTime());

  // 1. Group multiple signals on the same IST session day
  const byDay = new Map<string, RawChartMarker[]>();
  for (const m of sorted) {
    const day = istDay(m.ts);
    if (!byDay.has(day)) byDay.set(day, []);
    byDay.get(day)!.push(m);
  }

  // Combine same-direction signals on the same day while keeping opposite directions distinct
  const dailyConsolidated: RawChartMarker[] = [];
  const mergeKind = (group: RawChartMarker[]): RawChartMarker => {
    const uniqueLabels = Array.from(new Set(group.map((m) => m.label)));
    return group.length === 1 && uniqueLabels.length === 1 ? group[0] : { ...group[0], label: uniqueLabels.join(" + ") };
  };
  for (const [, dayMarkers] of byDay.entries()) {
    if (dayMarkers.length === 1) {
      dailyConsolidated.push(dayMarkers[0]);
      continue;
    }
    const buys = dayMarkers.filter((m) => m.kind === "buy");
    const exits = dayMarkers.filter((m) => m.kind === "exit");
    const buyMarker = buys.length ? mergeKind(buys) : null;
    // Exits that name different entries are different trades (two stops broken by one close): never merged into one.
    const byEntry = new Map<string, RawChartMarker[]>();
    for (const m of exits) {
      const key = m.entryDay ?? "";
      byEntry.set(key, [...(byEntry.get(key) ?? []), m]);
    }
    const exitMarkers = [...byEntry.values()].map(mergeKind);
    if (buyMarker && exitMarkers.length) {
      // Preserve chronological tie-breaker while showing both sides on the candle
      if (new Date(buyMarker.ts).getTime() <= new Date(exitMarkers[0].ts).getTime()) {
        dailyConsolidated.push(buyMarker, ...exitMarkers);
      } else {
        dailyConsolidated.push(...exitMarkers, buyMarker);
      }
    } else if (buyMarker) {
      dailyConsolidated.push(buyMarker);
    } else {
      dailyConsolidated.push(...exitMarkers);
    }
  }

  if (mode === "all") return dailyConsolidated;

  // 2. Proximity filtering (Clean Mode):
  // Suppress repeated signals of the same kind that occur within 5 calendar days
  const clean: RawChartMarker[] = [];
  let lastBuyTs = 0;
  let lastExitTs = 0;
  const MIN_SPACING_MS = 5 * 86400000;

  for (const m of dailyConsolidated) {
    const t = new Date(m.ts).getTime();
    if (m.kind === "buy") {
      if (clean.length === 0 || t - lastBuyTs >= MIN_SPACING_MS || clean[clean.length - 1].kind === "exit") {
        clean.push(m);
        lastBuyTs = t;
      }
    } else {
      if (clean.length === 0 || t - lastExitTs >= MIN_SPACING_MS || clean[clean.length - 1].kind === "buy") {
        clean.push(m);
        lastExitTs = t;
      }
    }
  }

  return clean;
}

/**
 * Names how stretched the price was at an RSI reading, in plain words
 * conforming to user sentiment specifications (PDF §6 & QuantAnalysis protocol):
 * - RSI >= 80: "Very stretched"
 * - RSI >= 70: "Stretched up"
 * - RSI < 70: "Not stretched"
 */
export function getAlphaLevel(rsi: number): string {
  if (rsi >= 80) return "Very stretched";
  if (rsi >= 70) return "Stretched up";
  return "Not stretched";
}

export interface ExitLogEntry {
  exitLabel: string;
  nodeIndex: number;
  date: string;
  price: number;
  rsi: number;
  alphaLabel: string;
  pnlPct: number;
}

/**
 * Computes sequential sentiment exit qualification logs (Quantum Audit scan).
 * Conforms to PDF §6.1 / QuantAnalysis:
 * - Starts from buyDate & buyPrice.
 * - Iterates chronologically through subsequent events.
 * - Event qualifies if: eventDate > buyDate AND eventPrice > (lastRefPrice * 1.015) AND eventRsi >= 60.
 * - Successive exits must be at least 1.5% above previous reference price.
 * - Returns structured exit logs with P&L delta and Alpha Level tags.
 */
export function computeExitNodeHistory(
  buyDate: string | Date,
  buyPrice: number,
  events: Array<{ date: string; price: number; rsi: number }>,
): ExitLogEntry[] {
  if (!buyPrice || buyPrice <= 0 || !events || !events.length) return [];
  const buyTime = new Date(buyDate).getTime();
  const sorted = [...events].sort(
    (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime(),
  );

  const exitLogs: ExitLogEntry[] = [];
  let lastRefPrice = buyPrice;

  for (const event of sorted) {
    const eventTime = new Date(event.date).getTime();
    const eventPrice = Number(event.price);
    const eventRsi = Number(event.rsi);

    if (
      eventTime > buyTime &&
      eventPrice > lastRefPrice * 1.015 &&
      eventRsi >= 60
    ) {
      exitLogs.push({
        exitLabel: `Exit ${exitLogs.length + 1}`,
        nodeIndex: exitLogs.length + 1,
        date: event.date,
        price: eventPrice,
        rsi: eventRsi,
        alphaLabel: getAlphaLevel(eventRsi),
        pnlPct: Number((((eventPrice - buyPrice) / buyPrice) * 100).toFixed(2)),
      });
      lastRefPrice = eventPrice;
    }
  }

  return exitLogs;
}



