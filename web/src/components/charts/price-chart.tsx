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
import { toTradingViewSymbol } from "@/lib/market";
import { explainMarker, isWinningExit, signalAction, tradeFor, type TradeView } from "@/lib/signal-trade";
import { isRule, ruleTag, strategyName } from "@/lib/rules";
import { deduplicateChartSignals, type RawChartMarker } from "@/lib/trade-plan";
import type { Candle } from "@/lib/types";
import { LineSegmentIcon, PlayCircleIcon } from "@phosphor-icons/react";
import { ChartReplay } from "./chart-replay";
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


const markerKey = (m: ChartMarker) => `${m.ts}|${m.label}`;

// A winning exit says "target" only for rules that have one (KK's targets); the trend and dip rules close in profit at
// their review or bounce.
const hitTarget = (m: ChartMarker) => (m.resultType ?? "").includes("TARGET");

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
    const day = ts.slice(0, 10);
    const exact = visible.findIndex((c) => c.ts.slice(0, 10) === day);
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
 * Compact Institutional TradingView Chart:
 * Displays verified Indian equity candles, strategy-isolated Buy/Exit signals
 * (every stored rule: Strong trend, 200-day trend, SMA 20/50, RSI and KK dips, and the old SMA / RSI / KK signals as history),
 * SMA 20/50/200 overlays, and an interactive signals timeline ribbon.
 */
export function PriceChart({
  candles,
  markers,
  symbol,
  exchange = "NSE",
}: {
  candles: Candle[];
  markers: ChartMarker[];
  symbol: string;
  exchange?: string;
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
  const [showSma20, setShowSma20] = useState(true);
  const [showSma50, setShowSma50] = useState(true);
  const [showSma200, setShowSma200] = useState(false);
  const [showVolume, setShowVolume] = useState(true);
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

  // Strategy Mode Filter (Isolates strategies to eliminate multi-plan signal confusion)
  const [strategyFilter, setStrategyFilter] = useState<ChartStrategyFilter>("all");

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
  const chooseRule = (k: ChartStrategyFilter) => {
    setStrategyFilter(k);
    setSelectedSignal(null);
    const list = markersFor(k);
    if (!list.length || !candles.length) return;
    const last = new Date(candles[candles.length - 1].ts).getTime();
    const newest = Math.max(...list.map((m) => new Date(m.ts).getTime()));
    if (newest >= last - RANGES.find((r) => r.key === range)!.days * 86400000) return;
    const fit = RANGES.find((r) => newest >= last - r.days * 86400000);
    if (fit) setRange(fit.key);
  };

  const rawBuyCount = useMemo(
    () => rawStrategyMarkers.filter((m) => m.kind === "buy").length,
    [rawStrategyMarkers],
  );
  const rawExitCount = useMemo(
    () => rawStrategyMarkers.filter((m) => m.kind === "exit").length,
    [rawStrategyMarkers],
  );

  // Filtered and deduplicated markers
  const activeMarkers = useMemo(() => {
    let list = rawStrategyMarkers;
    if (signalFilter === "buy") list = rawStrategyMarkers.filter((m) => m.kind === "buy");
    if (signalFilter === "exit") list = rawStrategyMarkers.filter((m) => m.kind === "exit");
    return deduplicateChartSignals(list, signalDensity);
  }, [rawStrategyMarkers, signalFilter, signalDensity]);

  // Trade view: the round trip the selected signal belongs to (paired within its own strategy).
  const trade = useMemo(
    () => (selectedSignal ? tradeFor(selectedSignal, allPlanMarkers) : null),
    [selectedSignal, allPlanMarkers],
  );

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

    // Clean Strategy-Filtered Buy/Exit Signal Markers directly on candles
    const first = new Date(visible[0].ts).getTime();
    createSeriesMarkers(
      mainSeries,
      activeMarkers
        .filter((m) => new Date(m.ts).getTime() >= first)
        .map((m) => {
          const bar = barFor(visible, m.ts) ?? visible[0];
          const action = signalAction(m);
          const isBuyEntry = action === "buy";
          const isSellEntry = action === "sell";
          const isCover = action === "cover";
          const isWinExit = isWinningExit(m);

          let textLabel: string | undefined = undefined;
          if (showLabels) {
            if (isBuyEntry) {
              textLabel = isRule(m.strategy) ? `${ruleTag(m.strategy)} BUY` : "BUY";
            } else if (isSellEntry) {
              textLabel = "SELL";
            } else if (isCover) {
              if (m.resultType === "TARGET_2_HIT") textLabel = "Target 2";
              else if (
                m.resultType === "TARGET_1_HIT_TIME_EXIT" ||
                m.resultType === "T1_HIT_THEN_TIME_EXIT"
              )
                textLabel = "Target 1";
              else if (m.resultType === "SL_HIT") textLabel = "SL Cover";
              else textLabel = "COVER";
            } else {
              if (m.resultType === "TARGET_2_HIT") textLabel = "Target 2";
              else if (
                m.resultType === "TARGET_1_HIT_TIME_EXIT" ||
                m.resultType === "T1_HIT_THEN_TIME_EXIT"
              )
                textLabel = "Target 1";
              else if (m.resultType === "SL_HIT") textLabel = "Stop";
              else if (m.resultType === "STOP_HIT") textLabel = "Stop";
              else if (m.resultType === "REVIEW_60") textLabel = "Review";
              else if (m.resultType === "BOUNCE") textLabel = "Bounce";
              else if (m.resultType === "TIME_10") textLabel = "10 days";
              else textLabel = "EXIT";
            }
          }

          // Positioning and arrows:
          // BUY entry -> belowBar, arrowUp, gain
          // SELL entry -> aboveBar, arrowDown, loss
          // Short cover -> belowBar, arrowUp, win ? gain : loss
          // Long exit -> aboveBar, arrowDown, win ? gain : loss
          const position =
            isBuyEntry || isCover ? ("belowBar" as const) : ("aboveBar" as const);
          const shape =
            isBuyEntry || isCover ? ("arrowUp" as const) : ("arrowDown" as const);
          const color = isBuyEntry
            ? gain
            : isSellEntry
              ? loss
              : isWinExit
                ? gain
                : loss;

          return {
            time: toTime(bar.ts),
            position,
            shape,
            color,
            text: textLabel,
            size: 1.3,
          };
        })
        .sort((a, b) => (a.time as number) - (b.time as number)),
    );

    seriesRef.current = mainSeries;
    chart.timeScale().subscribeVisibleLogicalRangeChange(bump);
    const resize = new ResizeObserver(bump);
    resize.observe(el.current);

    // A rebuild (range, style, overlays) keeps the selected trade in frame.
    if (focusRef.current) chart.timeScale().setVisibleLogicalRange(focusRef.current);
    else chart.timeScale().fitContent();

    const byTime = new Map(visible.map((c) => [toTime(c.ts) as Time, c]));
    const onMove = (p: MouseEventParams) => setHover(p.time ? (byTime.get(p.time) ?? null) : null);
    chart.subscribeCrosshairMove(onMove);

    // Placing a price line: a click on the price panel while "Line" is on.
    const onClick = (p: MouseEventParams) => {
      if (!drawingRef.current || !p.point || (p.paneIndex ?? 0) !== 0) return;
      const at = mainSeries.coordinateToPrice(p.point.y);
      if (at != null && at > 0) addLevel(Number(at.toFixed(2)));
    };
    chart.subscribeClick(onClick);

    return () => {
      chart.unsubscribeClick(onClick);
      chart.unsubscribeCrosshairMove(onMove);
      chart.timeScale().unsubscribeVisibleLogicalRangeChange(bump);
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
      for (const t of trade.targets) add(t.price, cssVar("--gain"), t.label, LineStyle.Dashed);
      // Rules without a fixed target (the trend and dip rules): show where the trade closed and how it did.
      if (!trade.targets.length && trade.exit?.price) {
        const pct = ((trade.exit.price - trade.entryPrice) / trade.entryPrice) * 100 * (trade.direction === "long" ? 1 : -1);
        add(trade.exit.price, cssVar(pct >= 0 ? "--gain" : "--loss"), `Exit ${pct >= 0 ? "+" : "−"}${Math.abs(pct).toFixed(1)}%`, LineStyle.Dotted);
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
        const up = ["buy", "cover"].includes(signalAction(m));
        const yBar = y(up ? bar.low : bar.high);
        const xBar = ts.timeToCoordinate(toTime(bar.ts));
        if (yBar == null || xBar == null) continue;
        placed.push({ key: markerKey(m), left: xBar, top: yBar + (up ? 16 : -16), up });
      }
      setOverlay({ zones, label, rings: placed });
    });
    return () => cancelAnimationFrame(id);
  }, [trade, rings, visible, layoutTick]);

  const selectedCandle = useMemo(() => {
    if (!selectedSignal) return null;
    const day = selectedSignal.ts.slice(0, 10);
    return candles.find((c) => c.ts.slice(0, 10) === day) ?? null;
  }, [selectedSignal, candles]);

  const shown = hover ?? selectedCandle ?? visible[visible.length - 1];
  const fullIdx = shown ? candles.findIndex((c) => c.ts === shown.ts) : -1;
  const prev = fullIdx > 0 ? candles[fullIdx - 1] : undefined;
  const chg = shown && prev && prev.close ? ((shown.close - prev.close) / prev.close) * 100 : null;

  // Active signal for hovered or selected candle from activeMarkers
  const activeSignal = useMemo(() => {
    if (selectedSignal) return selectedSignal;
    if (!shown) return null;
    const candleDay = new Date(shown.ts).toISOString().slice(0, 10);
    return activeMarkers.find((m) => m.ts.slice(0, 10) === candleDay) ?? null;
  }, [shown, selectedSignal, activeMarkers]);

  const tvSymbol = toTradingViewSymbol(symbol, exchange);

  // Recent chronological signals for compact ribbon
  const recentSignals = useMemo(() => {
    const first = new Date(visible[0]?.ts ?? 0).getTime();
    return [...activeMarkers]
      .filter((m) => new Date(m.ts).getTime() >= first)
      .reverse()
      .slice(0, 10);
  }, [activeMarkers, visible]);

  return (
    <div className="flex flex-col gap-2">
      {/* Row 1: Primary Toolbar (Symbol, Chart Style, Indicators, Range & External Link) */}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 border-b border-border/60 pb-2">
        {/* Left: Symbol & Quick Indicators */}
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="font-medium text-foreground flex items-center gap-1 mr-1">
            <span className="h-2 w-2 rounded-full bg-gain" />
            <span className="num font-semibold text-[12px]">{symbol}</span>
            <span className="text-[10px] text-muted-foreground uppercase">({exchange})</span>
          </span>

          {/* Chart Style */}
          <div className="flex rounded border border-border p-0.5 bg-muted/20">
            <button
              type="button"
              onClick={() => setChartType("candles")}
              className={clsx(
                "rounded px-1.5 py-0.5 text-[10.5px] font-medium transition-colors",
                chartType === "candles" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              Candles
            </button>
            <button
              type="button"
              onClick={() => setChartType("area")}
              className={clsx(
                "rounded px-1.5 py-0.5 text-[10.5px] font-medium transition-colors",
                chartType === "area" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              Area
            </button>
          </div>

          <div className="h-3 w-px bg-border mx-0.5" />

          {/* Indicator Pills */}
          <button
            type="button"
            onClick={() => setShowSma20((v) => !v)}
            aria-pressed={showSma20}
            className={clsx(
              "num inline-flex items-center gap-1.5 rounded border px-2 py-0.5 text-[10.5px] transition-colors",
              showSma20 ? "border-foreground/30 bg-muted/40 text-foreground font-semibold" : "border-border text-muted-foreground hover:text-foreground",
            )}
          >
            <span className="h-1.5 w-1.5 rounded-full bg-sma-20" />
            SMA 20
          </button>

          <button
            type="button"
            onClick={() => setShowSma50((v) => !v)}
            aria-pressed={showSma50}
            className={clsx(
              "num inline-flex items-center gap-1.5 rounded border px-2 py-0.5 text-[10.5px] transition-colors",
              showSma50 ? "border-foreground/30 bg-muted/40 text-foreground font-semibold" : "border-border text-muted-foreground hover:text-foreground",
            )}
          >
            <span className="h-1.5 w-1.5 rounded-full bg-sma-50" />
            SMA 50
          </button>

          <button
            type="button"
            onClick={() => setShowSma200((v) => !v)}
            aria-pressed={showSma200}
            title="The 200-day average"
            className={clsx(
              "num inline-flex items-center gap-1.5 rounded border px-2 py-0.5 text-[10.5px] transition-colors",
              showSma200 ? "border-foreground/30 bg-muted/40 text-foreground font-semibold" : "border-border text-muted-foreground hover:text-foreground",
            )}
          >
            <span className="h-1.5 w-1.5 rounded-full bg-sma-200" />
            SMA 200
          </button>

          <button
            type="button"
            onClick={() => setShowVolume((v) => !v)}
            aria-pressed={showVolume}
            className={clsx(
              "num inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10.5px] transition-colors",
              showVolume ? "border-primary/40 bg-primary/10 text-primary font-medium" : "border-border text-muted-foreground hover:text-foreground",
            )}
          >
            Vol
          </button>

          <button
            type="button"
            onClick={() => setShowEma20((v) => !v)}
            aria-pressed={showEma20}
            data-testid="study-ema"
            title="20-day average that leans on the latest days, so it turns sooner than SMA 20"
            className={clsx(
              "num inline-flex items-center gap-1.5 rounded border px-2 py-0.5 text-[10.5px] transition-colors",
              showEma20 ? "border-foreground/30 bg-muted/40 text-foreground font-semibold" : "border-border text-muted-foreground hover:text-foreground",
            )}
          >
            <span className="h-1.5 w-1.5 rounded-full bg-ema-20" />
            EMA 20
          </button>

          <button
            type="button"
            onClick={() => setShowBands((v) => !v)}
            aria-pressed={showBands}
            data-testid="study-bands"
            title="Bollinger Bands: the 20-day average with a band two typical moves above and below. Wide bands, a jumpy stock"
            className={clsx(
              "num inline-flex items-center gap-1.5 rounded border px-2 py-0.5 text-[10.5px] transition-colors",
              showBands ? "border-foreground/30 bg-muted/40 text-foreground font-semibold" : "border-border text-muted-foreground hover:text-foreground",
            )}
          >
            <span className="h-1.5 w-1.5 rounded-full bg-bands" />
            Bands
          </button>

          <button
            type="button"
            onClick={() => setShowMacd((v) => !v)}
            aria-pressed={showMacd}
            data-testid="study-macd"
            title="MACD (12, 26, 9) in a panel below: above zero, the short-term trend is up; bars show it speeding up or slowing"
            className={clsx(
              "num inline-flex items-center gap-1.5 rounded border px-2 py-0.5 text-[10.5px] transition-colors",
              showMacd ? "border-foreground/30 bg-muted/40 text-foreground font-semibold" : "border-border text-muted-foreground hover:text-foreground",
            )}
          >
            <span className="h-1.5 w-1.5 rounded-full bg-sma-50" />
            MACD
          </button>

          <button
            type="button"
            onClick={() => setShowRsi((v) => !v)}
            aria-pressed={showRsi}
            data-testid="study-rsi"
            title="RSI 14 in a panel below, 0 to 100: over 70 rose fast, under 30 fell fast"
            className={clsx(
              "num inline-flex items-center gap-1.5 rounded border px-2 py-0.5 text-[10.5px] transition-colors",
              showRsi ? "border-foreground/30 bg-muted/40 text-foreground font-semibold" : "border-border text-muted-foreground hover:text-foreground",
            )}
          >
            <span className="h-1.5 w-1.5 rounded-full bg-sma-200" />
            RSI
          </button>

          <div className="h-3 w-px bg-border mx-0.5" />

          <button
            type="button"
            onClick={() => setDrawing((v) => !v)}
            aria-pressed={drawing}
            data-testid="draw-line"
            title="Draw a price line: turn this on, then click the chart at the price you want. Saved in this browser"
            className={clsx(
              "num inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10.5px] font-medium transition-colors",
              drawing ? "border-primary bg-primary text-primary-foreground" : "border-border text-muted-foreground hover:text-foreground",
            )}
          >
            <LineSegmentIcon size={12} aria-hidden />
            {drawing ? "Click a price" : "Line"}
          </button>
          {levels.length ? (
            <button
              type="button"
              onClick={clearLevels}
              data-testid="clear-lines"
              title="Remove your price lines from this stock's chart"
              className="num inline-flex items-center gap-1 rounded border border-border px-1.5 py-0.5 text-[10.5px] text-muted-foreground transition-colors hover:text-foreground"
            >
              Clear lines ({levels.length})
            </button>
          ) : null}
        </div>

        {/* Right: Replay, Range, Table & External Link */}
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <button
            type="button"
            onClick={() => {
              setSelectedSignal(null);
              setReplaying((v) => !v);
            }}
            aria-pressed={replaying}
            data-testid="replay-toggle"
            title="Play this stock's past forward one trading day at a time, see the rules' signals as they happened, and practise trades"
            className={clsx(
              "num inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10.5px] font-medium transition-colors",
              replaying ? "border-primary bg-primary text-primary-foreground" : "border-border text-foreground hover:bg-foreground/[0.04]",
            )}
          >
            <PlayCircleIcon size={13} weight={replaying ? "fill" : "regular"} aria-hidden />
            Replay
          </button>
          {/* Range Selector */}
          <div role="tablist" aria-label="Chart range" className={clsx("flex rounded border border-border p-0.5 bg-muted/20", replaying && "hidden")}>
            {RANGES.map((r) => (
              <button
                key={r.key}
                role="tab"
                type="button"
                aria-selected={range === r.key}
                onClick={() => setRange(r.key)}
                className={clsx(
                  "num h-5 rounded px-1.5 text-[10.5px] transition-colors",
                  range === r.key ? "bg-primary text-primary-foreground font-medium" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {r.key}
              </button>
            ))}
          </div>

          <button
            type="button"
            aria-expanded={showDataTable}
            onClick={() => setShowDataTable((v) => !v)}
            className={clsx(
              "num inline-flex items-center gap-0.5 rounded border px-1.5 py-0.5 text-[10.5px] transition-colors",
              replaying && "hidden",
              showDataTable
                ? "border-primary bg-primary text-primary-foreground font-medium"
                : "border-border text-muted-foreground hover:text-foreground",
            )}
            title="Toggle accessible daily OHLCV data table"
          >
            <span>Table</span>
          </button>

          <a
            href={`https://in.tradingview.com/chart/?symbol=${encodeURIComponent(tvSymbol)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="num inline-flex items-center gap-0.5 rounded border border-border px-1.5 py-0.5 text-[10.5px] text-muted-foreground hover:text-foreground transition-colors"
            title={`Open ${tvSymbol} on official TradingView website`}
          >
            <span>TV Web</span>
            <span aria-hidden="true">↗</span>
          </a>
        </div>
      </div>

      {/* Row 2: Strategy Plan Isolator Bar (Prevents multi-strategy signal confusion!) */}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 rounded-md border border-border/60 bg-muted/15 px-2.5 py-1.5 text-[11px]">
        {/* Left: Strategy Selector */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-muted-foreground font-medium text-[10.5px] mr-0.5">Plan / Strategy:</span>
          <div role="radiogroup" aria-label="Strategy Signal Filter" className="flex flex-wrap rounded border border-border p-0.5 bg-background">
            <button
              type="button"
              role="radio"
              aria-checked={strategyFilter === "kk_breakout"}
              onClick={() => chooseRule("kk_breakout")}
              className={clsx(
                "rounded px-2 py-0.5 text-[10.5px] font-semibold transition-colors flex items-center gap-1",
                strategyFilter === "kk_breakout"
                  ? "bg-primary text-primary-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
              title="Springboard signals, with the old classic breakout signals"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-gain" />
              <span>Springboard</span>
              <span className="num text-[9.5px]">({kkCount})</span>
            </button>

            <button
              type="button"
              role="radio"
              aria-checked={strategyFilter === "sma_cross"}
              onClick={() => chooseRule("sma_cross")}
              className={clsx(
                "rounded px-2 py-0.5 text-[10.5px] font-medium transition-colors flex items-center gap-1",
                strategyFilter === "sma_cross"
                  ? "bg-primary text-primary-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
              title="Vanguard signals, with the old classic crossover signals"
            >
              <span>Vanguard</span>
              <span className="num text-[9.5px]">({smaCount})</span>
            </button>

            <button
              type="button"
              role="radio"
              aria-checked={strategyFilter === "rsi_reversal"}
              onClick={() => chooseRule("rsi_reversal")}
              className={clsx(
                "rounded px-2 py-0.5 text-[10.5px] font-medium transition-colors flex items-center gap-1",
                strategyFilter === "rsi_reversal"
                  ? "bg-primary text-primary-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
              title="Recoil signals, with the old classic bounce signals"
            >
              <span>Recoil</span>
              <span className="num text-[9.5px]">({rsiCount})</span>
            </button>

            <button
              type="button"
              role="radio"
              aria-checked={strategyFilter === "strong_trend"}
              onClick={() => chooseRule("strong_trend")}
              className={clsx(
                "rounded px-2 py-0.5 text-[10.5px] font-medium transition-colors flex items-center gap-1",
                strategyFilter === "strong_trend"
                  ? "bg-primary text-primary-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
              title="Only Apex signals"
            >
              <span>Apex</span>
              <span className="num text-[9.5px]">({strongCount})</span>
            </button>

            <button
              type="button"
              role="radio"
              aria-checked={strategyFilter === "ma200_trend"}
              onClick={() => chooseRule("ma200_trend")}
              className={clsx(
                "rounded px-2 py-0.5 text-[10.5px] font-medium transition-colors flex items-center gap-1",
                strategyFilter === "ma200_trend"
                  ? "bg-primary text-primary-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
              title="Only Bedrock signals"
            >
              <span>Bedrock</span>
              <span className="num text-[9.5px]">({ma200Count})</span>
            </button>

            <button
              type="button"
              role="radio"
              aria-checked={strategyFilter === "secular_trend"}
              onClick={() => chooseRule("secular_trend")}
              className={clsx(
                "rounded px-2 py-0.5 text-[10.5px] font-medium transition-colors flex items-center gap-1",
                strategyFilter === "secular_trend"
                  ? "bg-primary text-primary-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
              title="Only Phoenix signals"
            >
              <span>Phoenix</span>
              <span className="num text-[9.5px]">({secularCount})</span>
            </button>

            <button
              type="button"
              role="radio"
              aria-checked={strategyFilter === "supertrend_breakout"}
              onClick={() => chooseRule("supertrend_breakout")}
              className={clsx(
                "rounded px-2 py-0.5 text-[10.5px] font-medium transition-colors flex items-center gap-1",
                strategyFilter === "supertrend_breakout"
                  ? "bg-primary text-primary-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
              title="Only Voyager signals"
            >
              <span>Voyager</span>
              <span className="num text-[9.5px]">({superCount})</span>
            </button>

            <button
              type="button"
              role="radio"
              aria-checked={strategyFilter === "all"}
              onClick={() => chooseRule("all")}
              className={clsx(
                "rounded px-2 py-0.5 text-[10.5px] font-medium transition-colors",
                strategyFilter === "all"
                  ? "bg-primary text-primary-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
              title="Display signals across all active quantitative strategies with strategy badges"
            >
              All Plans ({totalCount})
            </button>

            <button
              type="button"
              role="radio"
              aria-checked={strategyFilter === "none"}
              onClick={() => chooseRule("none")}
              className={clsx(
                "rounded px-2 py-0.5 text-[10.5px] font-medium transition-colors",
                strategyFilter === "none"
                  ? "bg-primary text-primary-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
              title="Hide all signal markers to view pure price action"
            >
              Clean (Off)
            </button>
          </div>
        </div>

        {/* Right: Direction Filter & Display density */}
        {strategyFilter !== "none" && (
          <div className="flex flex-wrap items-center gap-1.5">
            {/* Direction Filter */}
            <div className="flex rounded border border-border p-0.5 bg-background">
              <button
                type="button"
                onClick={() => setSignalFilter("all")}
                className={clsx(
                  "rounded px-1.5 py-0.5 font-medium transition-colors text-[10.5px]",
                  signalFilter === "all" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
                )}
              >
                All ({rawStrategyMarkers.length})
              </button>
              <button
                type="button"
                onClick={() => setSignalFilter("buy")}
                className={clsx(
                  "rounded px-1.5 py-0.5 font-medium transition-colors text-[10.5px]",
                  signalFilter === "buy" ? "bg-gain text-primary-foreground" : "text-gain hover:text-foreground",
                )}
              >
                ▲ Buy ({rawBuyCount})
              </button>
              <button
                type="button"
                onClick={() => setSignalFilter("exit")}
                className={clsx(
                  "rounded px-1.5 py-0.5 font-medium transition-colors text-[10.5px]",
                  signalFilter === "exit" ? "bg-loss text-primary-foreground" : "text-loss hover:text-foreground",
                )}
              >
                ▼ Exit ({rawExitCount})
              </button>
            </div>

            {/* Density Pill */}
            <button
              type="button"
              onClick={() => setSignalDensity((d) => (d === "clean" ? "all" : "clean"))}
              className={clsx(
                "rounded border px-1.5 py-0.5 text-[10.5px] font-medium transition-colors",
                signalDensity === "clean" ? "border-primary/40 bg-primary/10 text-primary" : "border-border text-muted-foreground hover:text-foreground",
              )}
              title="Clean Mode clusters same-day signals to prevent clutter"
            >
              {signalDensity === "clean" ? "Clean" : "Raw"}
            </button>

            {/* Labels Toggle */}
            <button
              type="button"
              onClick={() => setShowLabels((v) => !v)}
              aria-pressed={showLabels}
              className={clsx(
                "rounded border px-1.5 py-0.5 text-[10.5px] font-medium transition-colors",
                showLabels ? "border-primary bg-primary/10 text-primary font-semibold" : "border-border text-muted-foreground hover:text-foreground",
              )}
              title="Toggle text labels on chart markers"
            >
              {showLabels ? "Labels ON" : "Labels OFF"}
            </button>
          </div>
        )}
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

        {activeSignal ? (() => {
          const action = signalAction(activeSignal);
          const isBuyEntry = action === "buy";
          const isSellEntry = action === "sell";
          const isCover = action === "cover";
          const isWin = isWinningExit(activeSignal);

          const badgeTitle = isBuyEntry
            ? "▲ BUY"
            : isSellEntry
              ? "▼ SELL"
              : isCover && isWin
                ? "★ COVER +R"
                : isCover
                  ? "▲ COVER"
                  : isWin
                    ? hitTarget(activeSignal) ? "★ TARGET HIT" : "★ EXIT +"
                    : "▼ EXIT";

          const isGainTone = isBuyEntry || isWin;

          return (
            <div
              className={clsx(
                "num inline-flex flex-wrap items-center gap-1.5 rounded-md px-2.5 py-0.5 text-[11px] font-medium border shadow-xs transition-all",
                isGainTone
                  ? "border-gain/40 bg-gain/10 text-gain"
                  : "border-loss/40 bg-loss/10 text-loss",
              )}
            >
              <span className="font-bold">{badgeTitle}</span>
              <span className="font-semibold text-foreground">· {activeSignal.label}</span>
              {activeSignal.price ? <span>@ ₹{fmtPrice(activeSignal.price)}</span> : null}
              {activeSignal.stop ? <span className="text-muted-foreground">(Stop: ₹{fmtPrice(activeSignal.stop)})</span> : null}
              {activeSignal.target1 ? <span className="text-gain font-semibold">(Target 1: ₹{fmtPrice(activeSignal.target1)})</span> : null}
              {activeSignal.target2 ? <span className="text-gain font-semibold">(Target 2: ₹{fmtPrice(activeSignal.target2)})</span> : null}
              {activeSignal.pnlPct != null ? (
                <span className={clsx("font-bold", activeSignal.pnlPct >= 0 ? "text-gain" : "text-loss")}>
                  ({activeSignal.pnlPct >= 0 ? "+" : ""}{activeSignal.pnlPct.toFixed(2)}%)
                </span>
              ) : null}
              {activeSignal.barsHeld != null ? (
                <span className="text-muted-foreground text-[10.5px]">[{activeSignal.barsHeld}d held]</span>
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
      </div>

      {/* What the hovered or selected signal means, in plain words */}
      {activeSignal && explainMarker(activeSignal) ? (
        <p data-testid="signal-explainer" className="-mt-1 text-[12px] text-muted-foreground">
          {explainMarker(activeSignal)}
          {!selectedSignal ? <span className="ml-1">Click it in the timeline below to see the trade on the chart.</span> : null}
        </p>
      ) : null}

      {/* Interactive Chart Canvas, with the trade view and new-signal rings drawn over it */}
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
                {trade.direction === "long" ? "▲ Long" : "▼ Short"} · stop {((trade.risk / trade.entryPrice) * 100).toFixed(1)}% away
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
      {trade ? (
        <p className="sr-only" aria-live="polite">
          Trade view: {trade.direction} entry ₹{fmtPrice(trade.entryPrice)}
          {trade.stop != null ? `, stop ₹${fmtPrice(trade.stop)}` : ""}
          {trade.targets.map((t) => `, ${t.label} ₹${fmtPrice(t.price)}`).join("")}
          {trade.exit ? `, closed ${new Date(trade.exit.ts).toLocaleDateString("en-IN")}` : ", still open"}.
        </p>
      ) : null}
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
                      {new Date(c.ts).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}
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

      {/* Streamlined Compact Signals Ribbon with Strategy Isolation Badges */}
      {strategyFilter !== "none" && recentSignals.length > 0 && (
        <div data-testid="signals-timeline" className="flex flex-col gap-1 rounded-md border border-border/50 bg-muted/10 px-2.5 py-1.5">
          <div className="flex items-center justify-between text-[10.5px]">
            <span className="font-medium text-foreground flex items-center gap-1.5">
              <span>Signals Timeline</span>
              <span className="num text-muted-foreground font-normal">
                ({recentSignals.length} {strategyFilter === "all" ? "across all plans" : strategyFilter === "kk_breakout" ? "Springboard" : strategyFilter === "sma_cross" ? "Vanguard" : strategyFilter === "rsi_reversal" ? "Recoil" : strategyName(strategyFilter)} in {range})
              </span>
            </span>
            <span className="text-[10px] text-muted-foreground">Click chip to focus candle</span>
          </div>

          {/* Compact Pill Strip with Strategy Tags */}
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            {recentSignals.map((sig, idx) => {
              const isSelected = selectedSignal?.ts === sig.ts && selectedSignal?.label === sig.label;
              const action = signalAction(sig);
              const isBuyEntry = action === "buy";
              const isSellEntry = action === "sell";
              const isCover = action === "cover";
              const isWin = isWinningExit(sig);
              const isNew = newKeys.has(markerKey(sig));

              const chipBadge = isBuyEntry
                ? "▲ BUY"
                : isSellEntry
                  ? "▼ SELL"
                  : isCover && isWin
                    ? "★ COVER"
                    : isCover
                      ? "▲ COVER"
                      : isWin
                        ? hitTarget(sig) ? "★ TARGET" : "★ EXIT +"
                        : "▼ EXIT";

              const isGainTone = isBuyEntry || isWin;

              return (
                <button
                  key={`${sig.ts}-${sig.kind}-${sig.label}-${idx}`}
                  type="button"
                  onClick={() => setSelectedSignal(isSelected ? null : sig)}
                  className={clsx(
                    "num inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10.5px] transition-all cursor-pointer bg-card",
                    isGainTone
                      ? "border-gain/40 text-gain hover:border-gain hover:bg-gain/10"
                      : "border-loss/40 text-loss hover:border-loss hover:bg-loss/10",
                    isSelected && "ring-1 ring-primary shadow-xs font-semibold",
                  )}
                  aria-pressed={isSelected}
                  title={`${sig.label} on ${new Date(sig.ts).toLocaleDateString("en-IN")}. ${explainMarker(sig)}`}
                >
                  {isNew ? (
                    <span className="rounded bg-foreground px-1 text-[9px] font-bold uppercase tracking-wide text-background">New</span>
                  ) : null}
                  <span className="font-bold">{chipBadge}</span>
                  <span className="rounded bg-muted/50 px-1 py-0.2 text-[9px] font-semibold text-foreground">
                    {ruleTag(sig.strategy)}
                  </span>
                  <span className="text-muted-foreground font-normal">
                    {new Date(sig.ts).toLocaleDateString("en-IN", { day: "2-digit", month: "short" })}
                  </span>
                  {sig.price ? <span className="font-medium text-foreground">₹{fmtPrice(sig.price)}</span> : null}
                  {sig.pnlPct != null ? (
                    <span className={clsx("font-bold text-[9.5px]", sig.pnlPct >= 0 ? "text-gain" : "text-loss")}>
                      {sig.pnlPct >= 0 ? "+" : ""}{sig.pnlPct.toFixed(2)}%
                    </span>
                  ) : null}
                  <span className="hidden text-[10px] text-muted-foreground sm:inline">({sig.label})</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
      </>
      )}
    </div>
  );
}
