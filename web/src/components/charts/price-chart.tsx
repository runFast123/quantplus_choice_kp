"use client";

import clsx from "clsx";
import {
  AreaSeries,
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  createChart,
  createSeriesMarkers,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type LogicalRange,
  type MouseEventParams,
  type SeriesType,
  type Time,
  type UTCTimestamp,
} from "lightweight-charts";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { price as fmtPrice, volume as fmtVolume } from "@/lib/format";
import { bollinger, ema, macd, rsi, type Series } from "@/lib/indicators";
import { explainMarker, signalAction, tradeFor, type TradeView } from "@/lib/signal-trade";
import { isRule, ruleTag, type Rule } from "@/lib/rules";
import { BEARISH, BULLISH, PULSE_LEVELS } from "@/lib/signal-words";
import { istDay } from "@/lib/trade-log";
import { groupMarkers, labelGapPx, labelRuns, runText } from "@/lib/chart-marker-groups";
import { deduplicateChartSignals, type RawChartMarker } from "@/lib/trade-plan";
import type { Candle } from "@/lib/types";
import { LineSegmentIcon, PlayCircleIcon, TableIcon, XIcon } from "@phosphor-icons/react";
import { ChartMenu, MenuGroup, Swatch, type SwatchKind } from "./chart-controls";
import { ChartReplay } from "./chart-replay";
import { selectRule, useChartSelection } from "./chart-selection";
import { SignalJourneyCard } from "@/components/market/signal-journey";
import { TradeOdds } from "./trade-odds";

export type ChartMarker = RawChartMarker;
export type ChartStrategyFilter =
  | "kk_breakout"
  | "sma_cross"
  | "rsi_reversal"
  | "strong_trend"
  | "ma200_trend"
  | "secular_trend"
  | "supertrend_breakout"
  | "all"
  | "none";

// KK chip: the old imported KK trades (history) and the KK dip rule that replaced them (migration 35).
const isKk = (s?: string | null) => s === "kk_breakout" || s === "kk_dip";

// The chart's rule choices by rule key (lib/rules.ts) and back: three choices keep an old key because they also show
// the old rule each one replaced.
const FILTER_OF_RULE: Record<string, ChartStrategyFilter> = {
  strong_trend: "strong_trend",
  sma_trend: "sma_cross",
  ma200_trend: "ma200_trend",
  secular_trend: "secular_trend",
  supertrend_breakout: "supertrend_breakout",
  rsi_dip: "rsi_reversal",
  kk_dip: "kk_breakout",
};
const RULE_OF_FILTER: Partial<Record<ChartStrategyFilter, string>> = Object.fromEntries(
  Object.entries(FILTER_OF_RULE).map(([rule, filter]) => [filter, rule]),
);
/** Up arrows open (bullish), down arrows close (bearish); the old rules' short covers point up. */
const pointsUp = (m: ChartMarker) => ["buy", "cover"].includes(signalAction(m));

const RANGES = [
  { key: "1M", days: 30 },
  { key: "3M", days: 92 },
  { key: "6M", days: 183 },
  { key: "1Y", days: 365 },
  { key: "2Y", days: 731 },
  { key: "ALL", days: 9999 },
] as const;

function cssVar(name: string) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

const toTime = (ts: string) => Math.floor(new Date(ts).getTime() / 1000) as UTCTimestamp;

/** One point per candle that has a value, for a line or histogram series. */
const toPoints = (candles: Candle[], values: Series) => {
  const out: { time: UTCTimestamp; value: number }[] = [];
  values.forEach((v, i) => {
    if (v != null) out.push({ time: toTime(candles[i].ts), value: Number(v.toFixed(4)) });
  });
  return out;
};

/** Your own price lines on this stock's chart, kept in this browser only. */
const levelsKey = (symbol: string) => `qp:chart-lines:${symbol}`;
function readLevels(symbol: string): number[] {
  try {
    const v = JSON.parse(localStorage.getItem(levelsKey(symbol)) ?? "[]");
    return Array.isArray(v) ? v.filter((x): x is number => typeof x === "number" && Number.isFinite(x)).slice(0, 12) : [];
  } catch {
    return [];
  }
}
function saveLevels(symbol: string, levels: number[]) {
  try {
    localStorage.setItem(levelsKey(symbol), JSON.stringify(levels));
  } catch {
    // Storage blocked: the lines last until the page closes.
  }
}

function computeSma(candles: Candle[], period: number) {
  const result: { time: UTCTimestamp; value: number }[] = [];
  if (candles.length < period) return result;
  let sum = 0;
  for (let i = 0; i < candles.length; i++) {
    sum += candles[i].close;
    if (i >= period) {
      sum -= candles[i - period].close;
    }
    if (i >= period - 1) {
      result.push({
        time: toTime(candles[i].ts),
        value: Number((sum / period).toFixed(2)),
      });
    }
  }
  return result;
}


/** "14 Oct 25" from an IST day (YYYY-MM-DD). */
const fmtDayShort = (day: string) => {
  const [y, mo, d] = day.split("-").map(Number);
  return `${d} ${["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][mo - 1]} ${String(y).slice(2)}`;
};

const markerKey = (m: ChartMarker) => `${m.ts}|${m.label}`;

/** The visible bar a marker sits on: the last candle at or before it. */
function barFor(visible: Candle[], ts: string): Candle | null {
  const t = toTime(ts);
  for (let i = visible.length - 1; i >= 0; i--) if (toTime(visible[i].ts) <= t) return visible[i];
  return null;
}

/** Logical range that frames a signal, or its whole round trip when there is one. */
function focusRange(visible: Candle[], signal: ChartMarker | null, trade: TradeView | null): LogicalRange | null {
  if (!signal || !visible.length) return null;
  const index = (ts: string) => {
    const day = istDay(ts);
    const exact = visible.findIndex((c) => istDay(c.ts) === day);
    return exact !== -1 ? exact : visible.findIndex((c) => toTime(c.ts) >= toTime(ts));
  };
  const at = index(signal.ts);
  if (at === -1) return null;
  const a = trade ? Math.max(0, index(trade.entry.ts)) : at;
  const b = trade?.exit ? Math.max(a, index(trade.exit.ts)) : at;
  const pad = Math.max(12, Math.round((b - a) * 0.6));
  return { from: Math.max(0, Math.min(a, at) - pad), to: Math.min(visible.length - 1, Math.max(b, at) + pad) } as LogicalRange;
}

const reducedMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Pans/zooms to a logical range over ~260 ms (ease-out), or at once under reduced motion. */
function animateRange(chart: IChartApi, target: LogicalRange): () => void {
  const ts = chart.timeScale();
  const start = ts.getVisibleLogicalRange();
  if (!start || reducedMotion()) {
    ts.setVisibleLogicalRange(target);
    return () => {};
  }
  const t0 = performance.now();
  let raf = 0;
  const step = (now: number) => {
    // A frame's timestamp can be a little earlier than t0 (it is the frame's start): clamp, or the first frame
    // extrapolates past the start and hands the chart an inverted range ("from index after to index").
    const k = Math.min(1, Math.max(0, (now - t0) / 260));
    const e = 1 - Math.pow(1 - k, 3);
    ts.setVisibleLogicalRange({
      from: start.from + (target.from - start.from) * e,
      to: start.to + (target.to - start.to) * e,
    } as LogicalRange);
    if (k < 1) raf = requestAnimationFrame(step);
  };
  raf = requestAnimationFrame(step);
  return () => cancelAnimationFrame(raf);
}

type Overlay = {
  zones: { kind: "reward" | "risk"; left: number; top: number; width: number; height: number }[];
  label: { left: number; top: number } | null;
  rings: { key: string; left: number; top: number; up: boolean }[];
};

/**
 * The QuantsPulse chart: daily NSE candles, clean by default (ADR-082). A rule's bullish and bearish signals show only
 * once a rule is chosen, here or in the Trade logs (chart-selection.ts); clicking a signal's arrow, or "See on chart"
 * in the log, opens its trade on the chart with "What usually happens next?" under it.
 */
export function PriceChart({
  candles,
  markers,
  symbol,
  rules,
}: {
  candles: Candle[];
  markers: ChartMarker[];
  symbol: string;
  exchange?: string;
  /** The rules the menu offers: the live ones (ADR-086). */
  rules: readonly Rule[];
}) {
  const el = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<SeriesType> | null>(null);
  const linesRef = useRef<{ series: ISeriesApi<SeriesType> | null; trade: TradeView | null; lines: IPriceLine[] }>({
    series: null,
    trade: null,
    lines: [],
  });
  const focusRef = useRef<LogicalRange | null>(null);

  // Overlays (trade zones, new-signal rings) follow pans, zooms and resizes; one update per frame.
  const [layoutTick, setLayoutTick] = useState(0);
  const bumpRaf = useRef(0);
  const bump = useCallback(() => {
    if (bumpRaf.current) return;
    bumpRaf.current = requestAnimationFrame(() => {
      bumpRaf.current = 0;
      setLayoutTick((t) => t + 1);
    });
  }, []);
  const [overlay, setOverlay] = useState<Overlay | null>(null);

  const [range, setRange] = useState<(typeof RANGES)[number]["key"]>("1Y");
  const [theme, setTheme] = useState(0);
  const [hover, setHover] = useState<Candle | null>(null);

  // Technical Indicators & Display State
  const [chartType, setChartType] = useState<"candles" | "area">("candles");
  // A clean candle chart until the member turns something on.
  const [showSma20, setShowSma20] = useState(false);
  const [showSma50, setShowSma50] = useState(false);
  const [showSma200, setShowSma200] = useState(false);
  const [showVolume, setShowVolume] = useState(false);
  const [showEma20, setShowEma20] = useState(false);
  const [showBands, setShowBands] = useState(false);
  const [showMacd, setShowMacd] = useState(false);
  const [showRsi, setShowRsi] = useState(false);
  const panesBelow = (showMacd ? 1 : 0) + (showRsi ? 1 : 0);

  // Your own price lines: "Line" arms the chart, the next click on the price places one at that price.
  const [levels, setLevels] = useState<number[]>([]);
  const [drawing, setDrawing] = useState(false);
  const drawingRef = useRef(false);
  useEffect(() => {
    drawingRef.current = drawing;
  }, [drawing]);
  useEffect(() => {
    const id = requestAnimationFrame(() => setLevels(readLevels(symbol)));
    return () => cancelAnimationFrame(id);
  }, [symbol]);
  const addLevel = useCallback(
    (p: number) => {
      setDrawing(false);
      setLevels((prev) => {
        const next = [...prev, p].slice(-12);
        saveLevels(symbol, next);
        return next;
      });
    },
    [symbol],
  );
  const clearLevels = () => {
    setLevels([]);
    saveLevels(symbol, []);
  };
  const levelLinesRef = useRef<{ series: ISeriesApi<SeriesType> | null; levels: number[]; lines: IPriceLine[] }>({
    series: null,
    levels: [],
    lines: [],
  });

  // Chart replay (ADR-048): the stock's past played forward a day at a time, in place of this chart.
  const [replaying, setReplaying] = useState(false);
  const exitReplay = useCallback(() => setReplaying(false), []);

  // 1. Isolate each strategy's markers: every rule's signals are stored (the old client-side KK rule is retired).
  const effectiveKkMarkers = useMemo(() => markers.filter((m) => isKk(m.strategy)), [markers]);

  // SMA 20/50: the SMA 20/50 trend rule and the old 20/50 cross it replaced.
  const smaMarkers = useMemo(
    () => markers.filter((m) => m.strategy === "sma_trend" || m.strategy === "sma_20_50_cross"),
    [markers],
  );

  const strongMarkers = useMemo(() => markers.filter((m) => m.strategy === "strong_trend"), [markers]);

  const ma200Markers = useMemo(() => markers.filter((m) => m.strategy === "ma200_trend"), [markers]);

  const secularMarkers = useMemo(() => markers.filter((m) => m.strategy === "secular_trend"), [markers]);

  const superMarkers = useMemo(() => markers.filter((m) => m.strategy === "supertrend_breakout"), [markers]);

  const rsiMarkers = useMemo(
    () =>
      markers.filter(
        (m) => m.strategy?.includes("rsi") || m.label.toLowerCase().includes("rsi"),
      ),
    [markers],
  );

  const allPlanMarkers = markers;

  // Strategy Counts for UI Badges (sum of individual plans = All Plans count)
  const kkCount = effectiveKkMarkers.length;
  const smaCount = smaMarkers.length;
  const rsiCount = rsiMarkers.length;
  const strongCount = strongMarkers.length;
  const ma200Count = ma200Markers.length;
  const secularCount = secularMarkers.length;
  const superCount = superMarkers.length;
  const totalCount = allPlanMarkers.length;

  // Whose signals: none until a rule is chosen (ADR-082).
  const [strategyFilter, setStrategyFilter] = useState<ChartStrategyFilter>("none");

  // Signals Controls
  const [signalFilter, setSignalFilter] = useState<"all" | "buy" | "exit">("all");
  const [signalDensity, setSignalDensity] = useState<"clean" | "all">("clean");
  const [showLabels, setShowLabels] = useState(true);
  const [selectedSignal, setSelectedSignal] = useState<ChartMarker | null>(null);
  const [showDataTable, setShowDataTable] = useState(false);

  const visible = useMemo(() => {
    const days = RANGES.find((r) => r.key === range)!.days;
    if (!candles.length) return candles;
    const cutoff = new Date(candles[candles.length - 1].ts).getTime() - days * 86400000;
    return candles.filter((c) => new Date(c.ts).getTime() >= cutoff);
  }, [candles, range]);

  // Compute SMAs over the full historical candle series
  const fullSma20 = useMemo(() => computeSma(candles, 20), [candles]);
  const fullSma50 = useMemo(() => computeSma(candles, 50), [candles]);
  const fullSma200 = useMemo(() => computeSma(candles, 200), [candles]);

  // The extra studies, also over the full history so their first visible values are already settled.
  const studies = useMemo(() => {
    const closes = candles.map((c) => c.close);
    const b = bollinger(closes, 20, 2);
    const m = macd(closes);
    return {
      ema20: toPoints(candles, ema(closes, 20)),
      upper: toPoints(candles, b.upper),
      mid: toPoints(candles, b.mid),
      lower: toPoints(candles, b.lower),
      macd: toPoints(candles, m.line),
      signal: toPoints(candles, m.signal),
      hist: toPoints(candles, m.hist),
      rsi: toPoints(candles, rsi(closes, 14)),
    };
  }, [candles]);

  // Strategy-isolated markers (always matches the count of the selected plan)
  const rawStrategyMarkers = useMemo(() => {
    switch (strategyFilter) {
      case "none":
        return [];
      case "kk_breakout":
        return effectiveKkMarkers;
      case "sma_cross":
        return smaMarkers;
      case "rsi_reversal":
        return rsiMarkers;
      case "strong_trend":
        return strongMarkers;
      case "ma200_trend":
        return ma200Markers;
      case "secular_trend":
        return secularMarkers;
      case "supertrend_breakout":
        return superMarkers;
      case "all":
      default:
        return allPlanMarkers;
    }
  }, [strategyFilter, effectiveKkMarkers, smaMarkers, rsiMarkers, strongMarkers, ma200Markers, secularMarkers, superMarkers, allPlanMarkers]);

  // Choosing a rule shows its indicators and, when its latest signal is older than the range on screen, the shortest
  // range that holds it (SUZLON's last 200-day trend trade was 16 months back: 1Y showed only the average's line).
  const markersFor = (k: ChartStrategyFilter) =>
    k === "kk_breakout" ? effectiveKkMarkers
      : k === "sma_cross" ? smaMarkers
        : k === "rsi_reversal" ? rsiMarkers
          : k === "strong_trend" ? strongMarkers
            : k === "ma200_trend" ? ma200Markers
              : k === "secular_trend" ? secularMarkers
              : k === "supertrend_breakout" ? superMarkers
              : k === "all" ? allPlanMarkers
                : [];
  /** The shortest range (from the one on screen up) that shows a signal from `ts`. */
  const fitRangeTo = (ts: number) => {
    if (!candles.length) return;
    const last = new Date(candles[candles.length - 1].ts).getTime();
    if (ts >= last - RANGES.find((r) => r.key === range)!.days * 86400000) return;
    const fit = RANGES.find((r) => ts >= last - r.days * 86400000);
    if (fit) setRange(fit.key);
  };
  // `share`: tell the Trade logs (a choice made here); false when the choice came from them.
  const chooseRule = (k: ChartStrategyFilter, share = true) => {
    setStrategyFilter(k);
    setSelectedSignal(null);
    if (share) selectRule(symbol, RULE_OF_FILTER[k] ?? null);
    const list = markersFor(k);
    if (!list.length || !candles.length) return;
    const firstCandleTs = new Date(candles[0].ts).getTime();
    const inWindow = list.map((m) => new Date(m.ts).getTime()).filter((t) => t >= firstCandleTs);
    if (!inWindow.length) return;
    fitRangeTo(Math.min(...inWindow));
  };

  // A rule chosen in the Trade logs, or a trade opened from them with "See on chart" (adjusted while rendering, as
  // React suggests for state that follows an outside value).
  const selection = useChartSelection(symbol);
  const [seenRule, setSeenRule] = useState<string | null>(null);
  if (selection.rule !== seenRule) {
    setSeenRule(selection.rule);
    if (selection.rule !== (RULE_OF_FILTER[strategyFilter] ?? null)) chooseRule(selection.rule ? (FILTER_OF_RULE[selection.rule] ?? "none") : "none", false);
  }
  const [seenFocus, setSeenFocus] = useState(0);
  if (selection.focus && selection.focus.nonce !== seenFocus) {
    const f = selection.focus;
    setSeenFocus(f.nonce);
    const day = istDay(f.ts);
    const hit = markers.find((m) => m.strategy === f.strategy && signalAction(m) === "buy" && istDay(m.ts) === day);
    if (hit) {
      setStrategyFilter(FILTER_OF_RULE[f.strategy] ?? "all");
      setSignalFilter("all");
      setSelectedSignal(hit);
      fitRangeTo(new Date(hit.ts).getTime());
    }
  }
  useEffect(() => {
    if (!seenFocus) return;
    document.getElementById("chart")?.scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", block: "start" });
  }, [seenFocus]);

  const rawBuyCount = useMemo(
    () => rawStrategyMarkers.filter((m) => m.kind === "buy").length,
    [rawStrategyMarkers],
  );
  const rawExitCount = useMemo(
    () => rawStrategyMarkers.filter((m) => m.kind === "exit").length,
    [rawStrategyMarkers],
  );

  // Filtered and deduplicated markers (proximity merge only applies when viewing all rules together)
  const activeMarkers = useMemo(() => {
    let list = rawStrategyMarkers;
    if (signalFilter === "buy") list = rawStrategyMarkers.filter((m) => m.kind === "buy");
    if (signalFilter === "exit") list = rawStrategyMarkers.filter((m) => m.kind === "exit");
    const mode = strategyFilter === "all" && signalDensity === "clean" ? "clean" : "all";
    return deduplicateChartSignals(list, mode);
  }, [rawStrategyMarkers, signalFilter, signalDensity, strategyFilter]);

  const visibleMarkerCount = useMemo(() => {
    if (strategyFilter === "none" || !visible.length) return 0;
    const firstDay = istDay(visible[0].ts);
    return activeMarkers.filter((m) => istDay(m.ts) >= firstDay).length;
  }, [strategyFilter, visible, activeMarkers]);

  // Trade view: the round trip the selected signal belongs to (paired within its own strategy).
  const trade = useMemo(
    () => (selectedSignal ? tradeFor(selectedSignal, allPlanMarkers) : null),
    [selectedSignal, allPlanMarkers],
  );

  // The journey of the trade opened from the Trade logs, while that trade is the one showing.
  const journeyView =
    trade && selection.focus?.journey && selection.focus.strategy === trade.entry.strategy && istDay(selection.focus.ts) === istDay(trade.entry.ts)
      ? selection.focus.journey
      : null;

  // Signals newer than the last time this symbol's chart was opened in this browser.
  const [newKeys, setNewKeys] = useState<Set<string>>(() => new Set());
  const [ringsDone, setRingsDone] = useState(false);
  const seen = useRef<{ symbol: string; previous: string | null } | null>(null);
  useEffect(() => {
    if (!allPlanMarkers.length) return;
    // Read the previous visit once per symbol (effects may run twice in development).
    if (seen.current?.symbol !== symbol) {
      const storageKey = `qp:chart-seen:${symbol}`;
      const newest = allPlanMarkers.reduce((max, m) => (m.ts > max ? m.ts : max), "");
      let previous: string | null = null;
      try {
        previous = localStorage.getItem(storageKey);
        localStorage.setItem(storageKey, newest);
      } catch {
        // Storage blocked: nothing is "new", and that's fine.
      }
      seen.current = { symbol, previous };
    }
    const previous = seen.current.previous;
    const fresh = previous ? allPlanMarkers.filter((m) => m.ts > previous).map(markerKey) : [];
    const id = requestAnimationFrame(() => {
      setNewKeys(new Set(fresh));
      setRingsDone(false);
    });
    const done = setTimeout(() => setRingsDone(true), 1400);
    return () => {
      cancelAnimationFrame(id);
      clearTimeout(done);
    };
  }, [symbol, allPlanMarkers]);

  // The chart opens clean (ADR-082), so the rings play again whenever a rule is chosen: its signals since the last visit.
  useEffect(() => {
    if (strategyFilter === "none" || !newKeys.size) return;
    const id = requestAnimationFrame(() => setRingsDone(false));
    const done = setTimeout(() => setRingsDone(true), 1400);
    return () => {
      cancelAnimationFrame(id);
      clearTimeout(done);
    };
  }, [strategyFilter, newKeys]);

  // Re-render when theme flips
  useEffect(() => {
    const obs = new MutationObserver(() => setTheme((t) => t + 1));
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    if (!el.current || visible.length === 0) return;
    const ink = cssVar("--foreground");
    const muted = cssVar("--muted-foreground");
    const border = cssVar("--border");
    const gain = cssVar("--gain");
    const loss = cssVar("--loss");
    const sma20Color = cssVar("--sma-20") || "#D97706";
    const sma50Color = cssVar("--sma-50") || "#0284C7";
    const sma200Color = cssVar("--sma-200") || "#7C3AED";
    const ema20Color = cssVar("--ema-20") || "#BE185D";
    const bandsColor = cssVar("--bands") || "#0D9488";
    const firstTime = toTime(visible[0].ts);
    const lastTime = toTime(visible[visible.length - 1].ts);

    const chart = createChart(el.current, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: "transparent" },
        textColor: muted,
        fontFamily: getComputedStyle(document.body).getPropertyValue("--font-mono") || "monospace",
        fontSize: 11,
        attributionLogo: false,
      },
      grid: { vertLines: { visible: false }, horzLines: { color: border, style: 2 } },
      rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.08, bottom: 0.22 } },
      timeScale: { borderVisible: false, rightOffset: 4, fixLeftEdge: true, fixRightEdge: true },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: muted, width: 1, style: 3, labelBackgroundColor: ink },
        horzLine: { color: muted, width: 1, style: 3, labelBackgroundColor: ink },
      },
      handleScale: { axisPressedMouseMove: false },
    });
    chartRef.current = chart;

    let mainSeries;
    if (chartType === "area") {
      mainSeries = chart.addSeries(AreaSeries, {
        topColor: gain + "40",
        bottomColor: gain + "05",
        lineColor: gain,
        lineWidth: 2,
        priceLineColor: ink,
        priceLineStyle: 2,
      });
      mainSeries.setData(visible.map((c) => ({ time: toTime(c.ts), value: c.close })));
    } else {
      mainSeries = chart.addSeries(CandlestickSeries, {
        upColor: gain,
        downColor: loss,
        borderUpColor: gain,
        borderDownColor: loss,
        wickUpColor: gain,
        wickDownColor: loss,
        priceLineColor: ink,
        priceLineStyle: 2,
      });
      mainSeries.setData(visible.map((c) => ({ time: toTime(c.ts), open: c.open, high: c.high, low: c.low, close: c.close })));
    }

    // Technical Overlays (computed over full history, sliced to visible range)
    if (showSma20) {
      const sma20 = chart.addSeries(LineSeries, {
        color: sma20Color,
        lineWidth: 2,
        title: "SMA 20",
        priceLineVisible: false,
        lastValueVisible: false,
      });
      sma20.setData(fullSma20.filter((p) => p.time >= firstTime && p.time <= lastTime));
    }

    if (showSma50) {
      const sma50 = chart.addSeries(LineSeries, {
        color: sma50Color,
        lineWidth: 2,
        title: "SMA 50",
        priceLineVisible: false,
        lastValueVisible: false,
      });
      sma50.setData(fullSma50.filter((p) => p.time >= firstTime && p.time <= lastTime));
    }

    if (showSma200) {
      const sma200 = chart.addSeries(LineSeries, {
        color: sma200Color,
        lineWidth: 2,
        title: "SMA 200",
        priceLineVisible: false,
        lastValueVisible: false,
      });
      sma200.setData(fullSma200.filter((p) => p.time >= firstTime && p.time <= lastTime));
    }

    // Volume histogram
    if (showVolume) {
      const vol = chart.addSeries(HistogramSeries, {
        priceScaleId: "vol",
        priceFormat: { type: "volume" },
        lastValueVisible: false,
        priceLineVisible: false,
      });
      chart.priceScale("vol").applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
      vol.setData(
        visible.map((c, i) => ({
          time: toTime(c.ts),
          value: c.volume,
          color: (i === 0 || c.close >= visible[i - 1].close ? gain : loss) + "40",
        })),
      );
    }

    const inView = <T extends { time: UTCTimestamp }>(pts: T[]) => pts.filter((p) => p.time >= firstTime && p.time <= lastTime);
    const line = (color: string, title: string, pane = 0, style: LineStyle = LineStyle.Solid, width: 1 | 2 = 2) =>
      chart.addSeries(
        LineSeries,
        { color, lineWidth: width, lineStyle: style, title, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: pane === 0 },
        pane,
      );

    if (showEma20) line(ema20Color, "EMA 20").setData(inView(studies.ema20));
    if (showBands) {
      line(bandsColor, "Bands", 0, LineStyle.Dashed, 1).setData(inView(studies.upper));
      line(bandsColor, "", 0, LineStyle.Dotted, 1).setData(inView(studies.mid));
      line(bandsColor, "", 0, LineStyle.Dashed, 1).setData(inView(studies.lower));
    }

    // MACD and RSI sit in their own panels under the price, in that order.
    let pane = 1;
    if (showMacd) {
      const hist = chart.addSeries(HistogramSeries, { priceLineVisible: false, lastValueVisible: false, title: "" }, pane);
      hist.setData(inView(studies.hist).map((p) => ({ ...p, color: (p.value >= 0 ? gain : loss) + "80" })));
      line(sma50Color, "MACD", pane).setData(inView(studies.macd));
      line(sma20Color, "Signal", pane, LineStyle.Solid, 1).setData(inView(studies.signal));
      pane++;
    }
    if (showRsi) {
      const r = line(sma200Color, "RSI 14", pane);
      r.setData(inView(studies.rsi));
      for (const level of [70, 30]) r.createPriceLine({ price: level, color: muted, lineStyle: LineStyle.Dashed, lineWidth: 1, axisLabelVisible: true, title: "" });
      chart.priceScale("right", pane).applyOptions({ autoScale: false, scaleMargins: { top: 0.08, bottom: 0.08 } });
      r.applyOptions({ autoscaleInfoProvider: () => ({ priceRange: { minValue: 0, maxValue: 100 } }) });
    }
    // The price keeps three shares of the height, each panel below one.
    const panes = chart.panes();
    panes.forEach((p, i) => p.setStretchFactor(i === 0 ? 3 : 1));

    // Signal arrows: one per bar and side ("Bearish ×7"), and in a dense stretch one text for the whole run, which
    // falls apart into its own labels as you zoom in (src/lib/chart-marker-groups.ts). Nothing is hidden: every
    // arrow stays; only the text is shared.
    const firstDay = istDay(visible[0].ts);
    const barIndex = new Map<number, number>(visible.map((c, i) => [toTime(c.ts) as number, i]));
    const shownMarkers = activeMarkers.filter((m) => istDay(m.ts) >= firstDay);
    const groups = groupMarkers(
      shownMarkers,
      (m) => barIndex.get(toTime((barFor(visible, m.ts) ?? visible[0]).ts)) ?? null,
      pointsUp,
    );
    const markersApi = createSeriesMarkers(mainSeries, []);
    let drawn = "";
    const drawMarkers = () => {
      const ts = chart.timeScale();
      const spacing = ts.options().barSpacing;
      const runs = showLabels ? labelRuns(groups, spacing, labelGapPx(ts.width())) : [];
      const carries = new Map(runs.map((r) => [r.anchor, r]));
      const signature = `${runs.map((r) => `${r.anchor.bar}${r.up ? "u" : "d"}${r.count}`).join()}|${showLabels}`;
      if (signature === drawn) return;
      drawn = signature;
      markersApi.setMarkers(
        groups.map((g) => {
          const up = g.up;
          const run = carries.get(g);
          const word = up ? BULLISH : BEARISH;
          // One signal keeps its rule's tag in "All rules"; a run or a pile-up says how many.
          const text = !run
            ? undefined
            : run.count === 1 && isRule(g.markers[0].strategy) && strategyFilter === "all"
              ? `${ruleTag(g.markers[0].strategy)} ${word}`
              : runText(run, word);
          return {
            time: toTime(visible[g.bar].ts),
            // Bullish below the bar pointing up, bearish above it pointing down (ADR-082: never buy, sell or target).
            position: up ? ("belowBar" as const) : ("aboveBar" as const),
            shape: up ? ("arrowUp" as const) : ("arrowDown" as const),
            color: up ? gain : loss,
            text,
            size: 1.3,
          };
        }),
      );
    };
    drawMarkers();
    chart.timeScale().subscribeVisibleLogicalRangeChange(drawMarkers);

    seriesRef.current = mainSeries;
    chart.timeScale().subscribeVisibleLogicalRangeChange(bump);
    const resize = new ResizeObserver(() => {
      bump();
      drawMarkers();
    });
    resize.observe(el.current);

    // A rebuild (range, style, overlays) keeps the selected trade in frame.
    if (focusRef.current) chart.timeScale().setVisibleLogicalRange(focusRef.current);
    else chart.timeScale().fitContent();

    const byTime = new Map(visible.map((c) => [toTime(c.ts) as Time, c]));
    const onMove = (p: MouseEventParams) => setHover(p.time ? (byTime.get(p.time) ?? null) : null);
    chart.subscribeCrosshairMove(onMove);

    // A click on the price panel: places a price line while "Line" is on; otherwise a click on a day with a signal
    // opens that signal's trade (again to close it).
    const onClick = (p: MouseEventParams) => {
      if ((p.paneIndex ?? 0) !== 0) return;
      if (!drawingRef.current) {
        if (p.time == null) return;
        // Several signals on one bar (a pile-up of exits): each click opens the next one's trade, then closes.
        const hits = activeMarkers.filter((m) => toTime((barFor(visible, m.ts) ?? visible[0]).ts) === p.time);
        if (!hits.length) return;
        setSelectedSignal((prev) => {
          const at = prev ? hits.findIndex((m) => markerKey(m) === markerKey(prev)) : -1;
          if (at < 0) return hits[0];
          return hits[at + 1] ?? null;
        });
        return;
      }
      if (!p.point) return;
      const at = mainSeries.coordinateToPrice(p.point.y);
      if (at != null && at > 0) addLevel(Number(at.toFixed(2)));
    };
    chart.subscribeClick(onClick);

    return () => {
      chart.unsubscribeClick(onClick);
      chart.unsubscribeCrosshairMove(onMove);
      chart.timeScale().unsubscribeVisibleLogicalRangeChange(bump);
      chart.timeScale().unsubscribeVisibleLogicalRangeChange(drawMarkers);
      resize.disconnect();
      chart.remove();
      chartRef.current = null;
      seriesRef.current = null;
    };
  }, [
    visible,
    activeMarkers,
    theme,
    chartType,
    showSma20,
    showSma50,
    showSma200,
    showVolume,
    showEma20,
    showBands,
    showMacd,
    showRsi,
    studies,
    addLevel,
    showLabels,
    strategyFilter,
    fullSma20,
    fullSma50,
    fullSma200,
    bump,
    // Leaving the replay mounts the chart's element again: build it again.
    replaying,
  ]);

  // Smoothly pan to the selected signal's round trip (or back to the whole range when cleared).
  useEffect(() => {
    const chart = chartRef.current;
    const range = focusRange(visible, selectedSignal, trade);
    focusRef.current = range;
    if (!chart || !visible.length) return;
    return animateRange(chart, range ?? ({ from: 0, to: visible.length - 1 + 4 } as LogicalRange));
  }, [selectedSignal, trade, visible]);

  // Trade view lines on the price axis: entry, stop (−1R) and targets. Rebuilt with the series.
  useEffect(() => {
    const series = seriesRef.current;
    const current = linesRef.current;
    if (!series || (current.series === series && current.trade === trade)) return;
    if (current.series === series) for (const line of current.lines) series.removePriceLine(line);
    const lines: IPriceLine[] = [];
    if (trade) {
      const add = (price: number, color: string, title: string, lineStyle: LineStyle) =>
        lines.push(series.createPriceLine({ price, color, title, lineStyle, lineWidth: 1, axisLabelVisible: true }));
      add(trade.entryPrice, cssVar("--foreground"), "Entry", LineStyle.Solid);
      if (trade.stop != null) add(trade.stop, cssVar("--loss"), "Stop", LineStyle.Dashed);
      trade.targets.forEach((t, i) => add(t.price, cssVar("--gain"), PULSE_LEVELS[i] ?? t.label, LineStyle.Dashed));
      // The rules in use have no fixed levels: show where the trade closed and how it did.
      if (!trade.targets.length && trade.exit?.price) {
        const pct = ((trade.exit.price - trade.entryPrice) / trade.entryPrice) * 100 * (trade.direction === "long" ? 1 : -1);
        add(trade.exit.price, cssVar(pct >= 0 ? "--gain" : "--loss"), `Closed ${pct >= 0 ? "+" : "−"}${Math.abs(pct).toFixed(1)}%`, LineStyle.Dotted);
      }
    }
    linesRef.current = { series, trade, lines };
  }, [trade, layoutTick]);

  // Your price lines on the price axis, rebuilt with the series like the trade lines.
  useEffect(() => {
    const series = seriesRef.current;
    const current = levelLinesRef.current;
    if (!series || (current.series === series && current.levels === levels)) return;
    if (current.series === series) for (const l of current.lines) series.removePriceLine(l);
    const color = cssVar("--muted-foreground");
    const lines = levels.map((price) =>
      series.createPriceLine({ price, color, lineStyle: LineStyle.LargeDashed, lineWidth: 1, axisLabelVisible: true, title: "Your line" }),
    );
    levelLinesRef.current = { series, levels, lines };
  }, [levels, layoutTick]);

  // Where the trade zones and new-signal rings sit, measured from the chart after it lays out.
  const rings = useMemo(
    () => (ringsDone ? [] : activeMarkers.filter((m) => newKeys.has(markerKey(m)))),
    [ringsDone, activeMarkers, newKeys],
  );
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      const chart = chartRef.current;
      const series = seriesRef.current;
      if (!chart || !series || !visible.length) return setOverlay(null);
      const ts = chart.timeScale();
      const paneWidth = ts.width();
      const x = (c: Candle | null, fallback: number) => {
        const v = c ? ts.timeToCoordinate(toTime(c.ts)) : null;
        return v == null ? fallback : Math.min(paneWidth, Math.max(0, v));
      };
      const y = (p: number) => series.priceToCoordinate(p);

      const zones: Overlay["zones"] = [];
      let label: Overlay["label"] = null;
      if (trade) {
        const startsBefore = toTime(trade.entry.ts) < toTime(visible[0].ts);
        const left = x(startsBefore ? null : barFor(visible, trade.entry.ts), 0);
        const right = x(trade.exit ? barFor(visible, trade.exit.ts) : visible[visible.length - 1], paneWidth);
        const width = Math.max(2, right - left);
        const yEntry = y(trade.entryPrice);
        const band = (kind: "reward" | "risk", p: number | undefined | null) => {
          const yp = p != null ? y(p) : null;
          if (yEntry == null || yp == null) return;
          zones.push({ kind, left, width, top: Math.min(yEntry, yp), height: Math.abs(yEntry - yp) });
        };
        band("risk", trade.stop);
        const far = trade.targets[trade.targets.length - 1]?.price;
        // No fixed target: a closed winner's zone runs to where it was sold.
        const won = trade.exit?.price != null && (trade.direction === "long" ? trade.exit.price > trade.entryPrice : trade.exit.price < trade.entryPrice);
        band("reward", far ?? (won ? trade.exit!.price : null));
        if (yEntry != null) label = { left: left + 4, top: Math.max(0, Math.min(...zones.map((z) => z.top), yEntry) - 22) };
      }

      const placed: Overlay["rings"] = [];
      for (const m of rings) {
        const bar = barFor(visible, m.ts);
        if (!bar) continue;
        const up = pointsUp(m);
        const yBar = y(up ? bar.low : bar.high);
        const xBar = ts.timeToCoordinate(toTime(bar.ts));
        if (yBar == null || xBar == null) continue;
        // A pile-up on one bar gets one ring.
        if (placed.some((r) => r.left === xBar && r.up === up)) continue;
        placed.push({ key: markerKey(m), left: xBar, top: yBar + (up ? 16 : -16), up });
      }
      setOverlay({ zones, label, rings: placed });
    });
    return () => cancelAnimationFrame(id);
  }, [trade, rings, visible, layoutTick]);

  const selectedCandle = useMemo(() => {
    if (!selectedSignal) return null;
    const day = istDay(selectedSignal.ts);
    return candles.find((c) => istDay(c.ts) === day) ?? null;
  }, [selectedSignal, candles]);

  const shown = hover ?? selectedCandle ?? visible[visible.length - 1];
  const fullIdx = shown ? candles.findIndex((c) => c.ts === shown.ts) : -1;
  const prev = fullIdx > 0 ? candles[fullIdx - 1] : undefined;
  const chg = shown && prev && prev.close ? ((shown.close - prev.close) / prev.close) * 100 : null;

  // Active signal for hovered or selected candle from activeMarkers
  const activeSignal = useMemo(() => {
    if (selectedSignal) return selectedSignal;
    if (!shown) return null;
    const candleDay = istDay(shown.ts);
    return activeMarkers.find((m) => istDay(m.ts) === candleDay) ?? null;
  }, [shown, selectedSignal, activeMarkers]);

  // Signals of the same side on the same day as the one shown: a pile-up reads as one line ("7 bearish signals").
  const sameDaySignals = useMemo(() => {
    if (!activeSignal) return [];
    const day = istDay(activeSignal.ts);
    const up = pointsUp(activeSignal);
    return activeMarkers.filter((m) => istDay(m.ts) === day && pointsUp(m) === up);
  }, [activeSignal, activeMarkers]);

  // The control bar's lists (ADR-072): the rules members can show (none at first, ADR-082), and every indicator with
  // how it is drawn.
  const countOf: Record<string, number> = {
    kk_breakout: kkCount,
    sma_cross: smaCount,
    rsi_reversal: rsiCount,
    strong_trend: strongCount,
    ma200_trend: ma200Count,
    secular_trend: secularCount,
    supertrend_breakout: superCount,
  };
  const ruleChoices: { key: ChartStrategyFilter; label: string; count: number | null }[] = [
    { key: "none", label: "None", count: null },
    ...rules.map((r) => ({ key: FILTER_OF_RULE[r.key], label: r.name, count: countOf[FILTER_OF_RULE[r.key]] ?? 0 })),
    { key: "all", label: "All rules", count: totalCount },
  ];
  const ruleNow = ruleChoices.find((r) => r.key === strategyFilter) ?? ruleChoices[0];
  const studyRows: {
    key: string;
    label: string;
    hint: string;
    on: boolean;
    set: (v: boolean) => void;
    color: string;
    kind: SwatchKind;
    below?: boolean;
  }[] = [
    { key: "sma20", label: "SMA 20", hint: "Average of the last 20 closes", on: showSma20, set: setShowSma20, color: "var(--sma-20)", kind: "line" },
    { key: "sma50", label: "SMA 50", hint: "Average of the last 50 closes", on: showSma50, set: setShowSma50, color: "var(--sma-50)", kind: "line" },
    { key: "sma200", label: "SMA 200", hint: "The 200-day average: the long trend", on: showSma200, set: setShowSma200, color: "var(--sma-200)", kind: "line" },
    { key: "ema", label: "EMA 20", hint: "A 20-day average that turns sooner", on: showEma20, set: setShowEma20, color: "var(--ema-20)", kind: "line" },
    { key: "bands", label: "Bands", hint: "Bollinger Bands: the usual range around the 20-day average", on: showBands, set: setShowBands, color: "var(--bands)", kind: "dash" },
    { key: "volume", label: "Volume", hint: "Shares traded each day", on: showVolume, set: setShowVolume, color: "var(--muted-foreground)", kind: "bars" },
    { key: "macd", label: "MACD", hint: "Above zero the short-term trend is up; bars show its pace", on: showMacd, set: setShowMacd, color: "var(--sma-50)", kind: "wave", below: true },
    { key: "rsi", label: "RSI 14", hint: "0 to 100: over 70 rose fast, under 30 fell fast", on: showRsi, set: setShowRsi, color: "var(--sma-200)", kind: "wave", below: true },
  ];
  const shownStudies = studyRows.filter((st) => st.on);

  return (
    <div className="flex flex-col gap-2">
      {/* Control bar (ADR-072): whose signals, what is drawn, which dates; the key under it is the legend and the off switch. */}
      <div data-testid="chart-controls" className="flex flex-col gap-2 border-b border-border/60 pb-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <ChartMenu
            testId="chart-signals-menu"
            title="Choose whose signals the chart shows"
            label={
              <span>
                Signals: <span className="font-semibold">{ruleNow.label}</span>
              </span>
            }
            count={
              strategyFilter === "none"
                ? null
                : visibleMarkerCount < rawStrategyMarkers.length
                  ? `${visibleMarkerCount}/${rawStrategyMarkers.length}`
                  : rawStrategyMarkers.length
            }
          >
            {(close) => (
              <>
                <div role="radiogroup" aria-label="Signals to show" className="flex flex-col">
                  {ruleChoices.map((r) => (
                    <button
                      key={r.key}
                      type="button"
                      role="radio"
                      aria-checked={strategyFilter === r.key}
                      onClick={() => {
                        chooseRule(r.key);
                        close();
                      }}
                      className={clsx(
                        "flex h-9 items-center justify-between gap-3 rounded-md px-2 text-left text-[13px] transition-colors duration-150",
                        strategyFilter === r.key ? "bg-primary text-primary-foreground" : "hover:bg-foreground/[0.05]",
                        r.key === "all" && "mt-1",
                      )}
                    >
                      <span className={clsx(strategyFilter === r.key && "font-semibold")}>{r.label}</span>
                      {r.count != null ? (
                        <span className={clsx("num text-[12px]", strategyFilter === r.key ? "text-primary-foreground/80" : "text-muted-foreground")}>{r.count}</span>
                      ) : (
                        <span className={clsx("text-[12px]", strategyFilter === r.key ? "text-primary-foreground/80" : "text-muted-foreground")}>price only</span>
                      )}
                    </button>
                  ))}
                </div>
                {strategyFilter !== "none" ? (
                  <div className="mt-1 flex flex-col gap-2 border-t border-border px-1 pt-2.5">
                    <div role="group" aria-label="Show" className="flex h-8 items-center rounded-md border border-border bg-card p-0.5 w-full">
                      {(
                        [
                          ["all", `All ${rawStrategyMarkers.length}`],
                          ["buy", `▲ ${BULLISH} ${rawBuyCount}`],
                          ["exit", `▼ ${BEARISH} ${rawExitCount}`],
                        ] as const
                      ).map(([k, text]) => (
                        <button
                          key={k}
                          type="button"
                          aria-pressed={signalFilter === k}
                          onClick={() => setSignalFilter(k)}
                          className={clsx(
                            "h-full rounded-[5px] px-2 text-[12px] transition-colors duration-150 flex-1",
                            signalFilter === k ? "bg-primary text-primary-foreground font-medium" : k === "buy" ? "text-gain" : k === "exit" ? "text-loss" : "text-muted-foreground",
                          )}
                        >
                          {text}
                        </button>
                      ))}
                    </div>
                    <label className="flex items-center gap-2.5 px-1 text-[13px]">
                      <input type="checkbox" checked={signalDensity === "clean"} onChange={(e) => setSignalDensity(e.target.checked ? "clean" : "all")} className="size-4 accent-[var(--primary)]" />
                      Merge signals close together
                    </label>
                    <label className="flex items-center gap-2.5 px-1 text-[13px]">
                      <input type="checkbox" checked={showLabels} onChange={(e) => setShowLabels(e.target.checked)} className="size-4 accent-[var(--primary)]" />
                      Names on the chart
                    </label>
                  </div>
                ) : null}
              </>
            )}
          </ChartMenu>

          <ChartMenu testId="chart-studies-menu" title="Averages, bands, MACD and RSI" label="Indicators" count={shownStudies.length}>
            {() => (
              <>
                <MenuGroup title="Chart style">
                  <div role="group" aria-label="Chart style" className="flex h-8 items-center rounded-md border border-border bg-card p-0.5 mx-1 mb-1">
                    {(["candles", "area"] as const).map((k) => (
                      <button
                        key={k}
                        type="button"
                        aria-pressed={chartType === k}
                        onClick={() => setChartType(k)}
                        className={clsx("h-full rounded-[5px] px-2 text-[12px] transition-colors duration-150 flex-1", chartType === k ? "bg-primary text-primary-foreground font-medium" : "text-muted-foreground hover:text-foreground")}
                      >
                        {k === "candles" ? "Candles" : "Line"}
                      </button>
                    ))}
                  </div>
                </MenuGroup>
                {([false, true] as const).map((below) => (
                  <MenuGroup key={String(below)} title={below ? "In a panel below the price" : "On the price"}>
                    {studyRows
                      .filter((st) => !!st.below === below)
                      .map((st) => (
                        <label key={st.key} className="flex cursor-pointer items-start gap-2.5 rounded-md px-2 py-1.5 transition-colors duration-150 hover:bg-foreground/[0.05]">
                          <input
                            type="checkbox"
                            data-testid={`study-${st.key}`}
                            checked={st.on}
                            onChange={(e) => st.set(e.target.checked)}
                            className="mt-0.5 size-4 shrink-0 accent-[var(--primary)]"
                          />
                          <span className="mt-[5px]">
                            <Swatch color={st.color} kind={st.kind} />
                          </span>
                          <span className="flex min-w-0 flex-col">
                            <span className="text-[13px] font-medium">{st.label}</span>
                            <span className="text-[11.5px] leading-snug text-muted-foreground">{st.hint}</span>
                          </span>
                        </label>
                      ))}
                  </MenuGroup>
                ))}
              </>
            )}
          </ChartMenu>

          <span className="hidden h-5 w-px bg-border sm:block" aria-hidden />

          <button
            type="button"
            onClick={() => setDrawing((v) => !v)}
            aria-pressed={drawing}
            data-testid="draw-line"
            title="Draw a price line: turn this on, then click the chart at the price you want. Saved in this browser"
            className={clsx("inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-[12.5px] transition-colors duration-150", drawing ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-foreground hover:bg-foreground/[0.04]", replaying && "hidden")}
          >
            <LineSegmentIcon size={14} aria-hidden />
            {drawing ? "Click a price" : "Line"}
          </button>
          <button
            type="button"
            onClick={() => {
              setSelectedSignal(null);
              setReplaying((v) => !v);
            }}
            aria-pressed={replaying}
            data-testid="replay-toggle"
            title="Play this stock's past forward one trading day at a time, see the rules' signals as they happened, and practise trades"
            className={clsx("inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-[12.5px] transition-colors duration-150", replaying ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-foreground hover:bg-foreground/[0.04]")}
          >
            <PlayCircleIcon size={14} weight={replaying ? "fill" : "regular"} aria-hidden />
            Replay
          </button>
          <button
            type="button"
            aria-expanded={showDataTable}
            onClick={() => setShowDataTable((v) => !v)}
            title="The daily prices as a table"
            className={clsx("inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-[12.5px] transition-colors duration-150", showDataTable ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-foreground hover:bg-foreground/[0.04]", replaying && "hidden")}
          >
            <TableIcon size={14} aria-hidden />
            Table
          </button>

          <div role="tablist" aria-label="Chart range" className={clsx("flex h-8 items-center rounded-md border border-border bg-card p-0.5 w-full sm:ml-auto sm:w-auto", replaying && "hidden")}>
            {RANGES.map((r) => (
              <button
                key={r.key}
                role="tab"
                type="button"
                aria-selected={range === r.key}
                onClick={() => setRange(r.key)}
                className={clsx(
                  "num h-full rounded-[5px] px-2 text-[12px] transition-colors duration-150 flex-1 sm:flex-none",
                  range === r.key ? "bg-primary text-primary-foreground font-medium" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {r.key === "ALL" ? "All" : r.key}
              </button>
            ))}
          </div>
        </div>

        {shownStudies.length || levels.length ? (
          <ul aria-label="Drawn on the chart" data-testid="chart-key" className="flex flex-wrap items-center gap-x-1 gap-y-0.5 text-[12px] text-muted-foreground">
            {shownStudies.map((st) => (
              <li key={st.key}>
                <button
                  type="button"
                  onClick={() => st.set(false)}
                  aria-label={`Hide ${st.label}`}
                  title={`${st.hint}. Click to hide`}
                  className="group inline-flex h-7 items-center gap-1.5 rounded-md px-1.5 transition-colors duration-150 hover:bg-foreground/[0.05] hover:text-foreground"
                >
                  <Swatch color={st.color} kind={st.kind} />
                  {st.label}
                  <XIcon size={10} aria-hidden className="opacity-40 group-hover:opacity-100" />
                </button>
              </li>
            ))}
            {levels.length ? (
              <li>
                <button
                  type="button"
                  onClick={clearLevels}
                  data-testid="clear-lines"
                  aria-label={`Clear your lines (${levels.length})`}
                  title="Remove your price lines from this stock's chart"
                  className="group inline-flex h-7 items-center gap-1.5 rounded-md px-1.5 transition-colors duration-150 hover:bg-foreground/[0.05] hover:text-foreground"
                >
                  <Swatch color="var(--muted-foreground)" kind="level" />
                  Your lines ({levels.length})
                  <XIcon size={10} aria-hidden className="opacity-40 group-hover:opacity-100" />
                </button>
              </li>
            ) : null}
          </ul>
        ) : null}
      </div>

      {replaying ? (
        <ChartReplay
          symbol={symbol}
          candles={candles}
          markers={activeMarkers}
          chartType={chartType}
          showSma20={showSma20}
          showSma50={showSma50}
          showSma200={showSma200}
          showVolume={showVolume}
          onExit={exitReplay}
        />
      ) : (
      <>
      {/* Floating Crosshair OHLC + Active Signal HUD (Unified Compact Row) */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px] min-h-[26px]">
        <dl className="num flex flex-wrap gap-x-3.5 gap-y-0.5 text-[11.5px]">
          {shown ? (
            <>
              <div className="flex gap-1 text-muted-foreground">
                <dt className="sr-only">Date</dt>
                <dd className="font-medium text-foreground">{new Date(shown.ts).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" })}</dd>
              </div>
              {(["open", "high", "low", "close"] as const).map((k) => (
                <div key={k} className="flex gap-1">
                  <dt className="uppercase text-muted-foreground">{k[0]}</dt>
                  <dd>{fmtPrice(shown[k])}</dd>
                </div>
              ))}
              <div className="flex gap-1">
                <dt className="text-muted-foreground">Vol</dt>
                <dd>{fmtVolume(shown.volume)}</dd>
              </div>
              {chg != null ? (
                <div className={chg >= 0 ? "text-gain font-medium" : "text-loss font-medium"}>
                  <dt className="sr-only">Change</dt>
                  <dd>
                    {chg >= 0 ? "▲ +" : "▼ −"}
                    {Math.abs(chg).toFixed(2)}%
                  </dd>
                </div>
              ) : null}
            </>
          ) : null}
        </dl>

      </div>


      {/* Interactive Chart Canvas, with the trade view and new-signal rings drawn over it */}
      <div className="relative flex flex-col">
        {/* The hovered or selected signal: over the top of the chart, or under it on a phone, where it would hide the
            candles. Never above it: a line that comes and goes there makes the plot jump on every hover. */}
        {activeSignal ? (
          <div data-testid="signal-hud" className="order-last mt-2 flex flex-col items-start gap-1 sm:pointer-events-none sm:absolute sm:left-2 sm:right-16 sm:top-2 sm:z-10 sm:order-none sm:mt-0">
            {activeSignal ? (() => {
              const isGainTone = pointsUp(activeSignal);
              const badgeTitle = isGainTone ? `▲ ${BULLISH}` : `▼ ${BEARISH}`;

              return (
                <div
                  className={clsx(
                    "num pointer-events-auto inline-flex max-w-full flex-wrap items-center gap-1.5 rounded-md border bg-card px-2.5 py-0.5 text-[11px] font-medium shadow-xs",
                    isGainTone
                      ? "border-gain/40 text-gain"
                      : "border-loss/40 text-loss",
                  )}
                >
                  <span className="font-bold">{badgeTitle}</span>
                  <span className="font-semibold text-foreground">· {activeSignal.label}</span>
                  {activeSignal.price ? <span>@ ₹{fmtPrice(activeSignal.price)}</span> : null}
                  {activeSignal.stop ? <span className="text-muted-foreground">(Stop: ₹{fmtPrice(activeSignal.stop)})</span> : null}
                  {activeSignal.target1 ? <span className="text-gain font-semibold">({PULSE_LEVELS[0]}: ₹{fmtPrice(activeSignal.target1)})</span> : null}
                  {activeSignal.target2 ? <span className="text-gain font-semibold">({PULSE_LEVELS[1]}: ₹{fmtPrice(activeSignal.target2)})</span> : null}
                  {activeSignal.pnlPct != null ? (
                    <span className={clsx("font-bold", activeSignal.pnlPct >= 0 ? "text-gain" : "text-loss")}>
                      ({activeSignal.pnlPct >= 0 ? "+" : ""}{activeSignal.pnlPct.toFixed(2)}%)
                    </span>
                  ) : null}
                  {activeSignal.barsHeld != null ? (
                    <span className="text-muted-foreground text-[10.5px]">· {activeSignal.barsHeld} sessions</span>
                  ) : null}
                  {selectedSignal ? (
                    <button
                      type="button"
                      onClick={() => setSelectedSignal(null)}
                      className="ml-1 text-[9.5px] uppercase font-bold underline opacity-80 hover:opacity-100 cursor-pointer"
                    >
                      Clear
                    </button>
                  ) : null}
                </div>
              );
            })() : null}
          {/* A pile-up on one day: how many signals, and which trades the exits close */}
          {activeSignal && sameDaySignals.length > 1 ? (() => {
            const opened = sameDaySignals.filter((m) => m.entryDay);
            return (
              <p data-testid="signal-group" className="max-w-full rounded border border-border/60 bg-card px-2 py-1 text-[12px] leading-5 text-muted-foreground shadow-xs">
                <span className="num font-semibold text-foreground">
                  {sameDaySignals.length} {pointsUp(activeSignal) ? "bullish" : "bearish"} signals
                </span>{" "}
                on this day
                {opened.length
                  ? `, closing trades opened ${opened
                      .slice(0, 8)
                      .map((m) => `${fmtDayShort(m.entryDay!)}${m.pnlPct != null ? ` (${m.pnlPct >= 0 ? "+" : "−"}${Math.abs(m.pnlPct).toFixed(1)}%)` : ""}`)
                      .join(", ")}${opened.length > 8 ? ` and ${opened.length - 8} more` : ""}`
                  : ""}
                {". "}Click the arrow again to step through them.
              </p>
            );
          })() : null}

          {/* What the hovered or selected signal means, in plain words */}
          {activeSignal && explainMarker(activeSignal) ? (
            <p data-testid="signal-explainer" className="max-w-full rounded border border-border/60 bg-card px-2 py-1 text-[12px] leading-5 text-muted-foreground shadow-xs">
              {explainMarker(activeSignal)}
              {!selectedSignal ? <span className="ml-1">Click its arrow to see how the trade played out.</span> : null}
            </p>
          ) : null}
          </div>
        ) : null}
        <div className="relative">
          <div
            ref={el}
            data-testid="price-chart"
            data-panes={1 + panesBelow}
            className={clsx(
              "w-full rounded border border-border/40 bg-background/50",
              panesBelow === 0 && "h-[420px] md:h-[480px] lg:h-[520px]",
              panesBelow === 1 && "h-[540px] md:h-[600px] lg:h-[640px]",
              panesBelow === 2 && "h-[660px] md:h-[720px] lg:h-[760px]",
              drawing && "cursor-crosshair",
            )}
            role="img"
            aria-label={`${symbol} daily price chart, ${range}${showMacd ? ", with MACD" : ""}${showRsi ? ", with RSI" : ""}${levels.length ? `, your lines at ${levels.map((l) => `₹${fmtPrice(l)}`).join(", ")}` : ""}`}
          />
          {overlay ? (
            <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
              {trade
                ? overlay.zones.map((z) => (
                    <div
                      key={`${markerKey(trade.entry)}-${z.kind}`}
                      data-testid={`trade-zone-${z.kind}`}
                      className={clsx(
                        "animate-fade-quick absolute border-y",
                        z.kind === "reward" ? "bg-gain-soft border-gain/40" : "bg-loss-soft border-loss/40",
                      )}
                      style={{ left: z.left, top: z.top, width: z.width, height: z.height }}
                    />
                  ))
                : null}
              {trade && overlay.label && trade.risk ? (
                <span
                  key={`${markerKey(trade.entry)}-label`}
                  className="animate-fade-quick num absolute rounded bg-card/95 px-1.5 py-0.5 text-[11px] font-medium text-foreground shadow-xs ring-1 ring-border"
                  style={{ left: overlay.label.left, top: overlay.label.top }}
                >
                  {trade.direction === "long" ? `▲ ${BULLISH}` : `▼ ${BEARISH}`} · stop {((trade.risk / trade.entryPrice) * 100).toFixed(1)}% away
                  {trade.exit ? null : " · open"}
                </span>
              ) : null}
              {overlay.rings.map((r) => (
                <span
                  key={r.key}
                  data-testid="new-signal-ring"
                  className={clsx("signal-ring", r.up ? "text-gain" : "text-loss")}
                  style={{ left: r.left, top: r.top }}
                />
              ))}
            </div>
          ) : null}
        </div>
      </div>
      {trade ? (
        <p className="sr-only" aria-live="polite">
          Trade view: {trade.direction} entry ₹{fmtPrice(trade.entryPrice)}
          {trade.stop != null ? `, stop ₹${fmtPrice(trade.stop)}` : ""}
          {trade.targets.map((t, i) => `, ${PULSE_LEVELS[i] ?? t.label} ₹${fmtPrice(t.price)}`).join("")}
          {trade.exit ? `, closed ${new Date(trade.exit.ts).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })}` : ", still open"}.
        </p>
      ) : null}
      {trade && journeyView ? <SignalJourneyCard key={`journey-${markerKey(trade.entry)}`} symbol={symbol} view={journeyView} candles={candles} /> : null}
      {trade ? <TradeOdds key={markerKey(trade.entry)} symbol={symbol} candles={candles} trade={trade} markers={allPlanMarkers} /> : null}

      {/* Accessible Daily OHLCV Table View (MASTER.md §Charts & WCAG 2.1 AA) */}
      {showDataTable && visible.length > 0 && (
        <div className="rounded-md border border-border bg-card p-3 animate-fade-in">
          <div className="mb-2 flex items-center justify-between text-[11.5px]">
            <span className="eyebrow">Daily OHLCV Data ({symbol} · Latest 20 sessions in {range})</span>
            <button
              type="button"
              onClick={() => setShowDataTable(false)}
              className="text-[11px] text-muted-foreground underline underline-offset-2 hover:text-foreground"
            >
              Hide table
            </button>
          </div>
          <div className="max-h-56 overflow-y-auto overflow-x-auto [scrollbar-width:thin]">
            <table className="w-full min-w-[520px] text-[12px]">
              <thead>
                <tr className="border-b border-border text-muted-foreground">
                  <th className="py-1.5 text-left font-medium">Date</th>
                  <th className="py-1.5 text-right font-medium">Open</th>
                  <th className="py-1.5 text-right font-medium">High</th>
                  <th className="py-1.5 text-right font-medium">Low</th>
                  <th className="py-1.5 text-right font-medium">Close</th>
                  <th className="py-1.5 text-right font-medium">Volume</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60 num">
                {visible.slice(-20).reverse().map((c) => (
                  <tr key={c.ts} className="hover:bg-foreground/[0.03]">
                    <td className="py-1.5 text-muted-foreground">
                      {new Date(c.ts).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" })}
                    </td>
                    <td className="py-1.5 text-right">₹{fmtPrice(c.open)}</td>
                    <td className="py-1.5 text-right">₹{fmtPrice(c.high)}</td>
                    <td className="py-1.5 text-right">₹{fmtPrice(c.low)}</td>
                    <td className={clsx("py-1.5 text-right font-medium", c.close >= c.open ? "text-gain" : "text-loss")}>
                      ₹{fmtPrice(c.close)}
                    </td>
                    <td className="py-1.5 text-right text-muted-foreground">{fmtVolume(c.volume)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      </>
      )}
    </div>
  );
}
