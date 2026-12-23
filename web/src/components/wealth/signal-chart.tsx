"use client";

import { CaretLeftIcon, CaretRightIcon } from "@phosphor-icons/react";
import clsx from "clsx";
import {
  CandlestickSeries,
  ColorType,
  createChart,
  CrosshairMode,
  LineSeries,
  LineStyle,
  type IChartApi,
  type IPrimitivePaneRenderer,
  type ISeriesApi,
  type ISeriesPrimitive,
  type Logical,
  type SeriesType,
  type Time,
} from "lightweight-charts";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Delta } from "@/components/ui/data";
import { Field, Select } from "@/components/ui/field";
import { Panel, TableWrap, td, tdNum, th, thNum, tr } from "@/components/ui/layout";
import { Bone } from "@/components/ui/skeleton";
import { date, qty, rupees } from "@/lib/format";
import { CHART_RANGES, focusWindow, indexAtOrBefore, nearestPoint, planOutcome, rangeWindow, type ChartRange, type PlanOutcome, type Window } from "@/lib/wealth-chart-view";
import type { WealthPrices } from "@/lib/wealth-prices";
import type { CycleRow } from "@/lib/wealth-report";
import { Figure, useResults, whole } from "./shared";

const FAILED = "The chart didn't load. Try again.";
const HEIGHT = "h-[300px] md:h-[420px]";
/** More chosen stocks than this and the chips become a list. */
const CHIPS = 6;

const cssVar = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const count = (n: number) => `${n} bullish ${n === 1 ? "signal" : "signals"}`;

/** Pans and zooms over about a quarter of a second, or at once under reduced motion. */
function moveTo(chart: IChartApi, target: Window, animate: boolean): () => void {
  const ts = chart.timeScale();
  const set = (from: number, to: number) => ts.setVisibleLogicalRange({ from: from as Logical, to: to as Logical });
  const start = ts.getVisibleLogicalRange();
  if (!animate || !start || reducedMotion()) {
    set(target.from, target.to);
    return () => {};
  }
  const t0 = performance.now();
  let raf = 0;
  const step = (now: number) => {
    const k = Math.min(1, Math.max(0, (now - t0) / 260));
    const e = 1 - Math.pow(1 - k, 3);
    set(start.from + (target.from - start.from) * e, start.to + (target.to - start.to) * e);
    if (k < 1) raf = requestAnimationFrame(step);
  };
  raf = requestAnimationFrame(step);
  return () => cancelAnimationFrame(raf);
}

interface Mark {
  signalDate: string;
  /** The day it sits on, and the price it sits under. */
  at: number;
  low: number;
  bought: boolean;
}
interface Shade {
  from: number;
  to: number;
}
interface Drawing {
  marks: Mark[];
  selected: string | null;
  shade: Shade | null;
  /** The lowest price drawn on each day, so an arrow and its name can sit clear of the days around them too. */
  lows: number[];
}

/**
 * The arrows and the selected signal's following period, drawn by the chart itself so they never lag behind it.
 * Bought is a filled arrow; not bought is a hollow one, so the two differ without colour.
 */
function signalLayer(chart: IChartApi, series: ISeriesApi<SeriesType>, state: Drawing, font: string) {
  const colors = { gain: cssVar("--gain"), ink: cssVar("--foreground"), muted: cssVar("--muted-foreground"), card: cssVar("--card") };
  let hits: { x: number; y: number; signalDate: string }[] = [];
  let redraw = () => {};
  const x = (i: number) => chart.timeScale().logicalToCoordinate(i as Logical);

  const shade: IPrimitivePaneRenderer = {
    draw: (target) =>
      target.useMediaCoordinateSpace(({ context: c, mediaSize }) => {
        if (!state.shade) return;
        const a = x(state.shade.from);
        const b = x(state.shade.to);
        if (a === null || b === null) return;
        c.save();
        c.globalAlpha = 0.07;
        c.fillStyle = colors.ink;
        c.fillRect(a, 0, Math.max(2, b - a), mediaSize.height);
        c.globalAlpha = 0.45;
        c.strokeStyle = colors.ink;
        c.setLineDash([3, 3]);
        for (const edge of [a, b]) {
          c.beginPath();
          c.moveTo(edge, 0);
          c.lineTo(edge, mediaSize.height);
          c.stroke();
        }
        c.restore();
      }),
  };

  const arrows: IPrimitivePaneRenderer = {
    draw: (target) =>
      target.useMediaCoordinateSpace(({ context: c, mediaSize }) => {
        const seen = state.marks.flatMap((m) => {
          const px = x(m.at);
          const py = series.priceToCoordinate(m.low);
          return px === null || py === null ? [] : [{ ...m, x: px as number, day: py as number }];
        });
        const placed = seen.map((p, i) => {
          const room = Math.min(i > 0 ? p.x - seen[i - 1].x : Infinity, i < seen.length - 1 ? seen[i + 1].x - p.x : Infinity);
          const named = p.signalDate === state.selected || room >= 56;
          // Under the lowest price within the arrow's (or its name's) width.
          const reach = named ? 26 : 8;
          const time = chart.timeScale();
          const from = Math.max(0, Math.floor(time.coordinateToLogical(p.x - reach) ?? p.at));
          const to = Math.min(state.lows.length - 1, Math.ceil(time.coordinateToLogical(p.x + reach) ?? p.at));
          let low = p.low;
          for (let k = from; k <= to; k++) low = Math.min(low, state.lows[k]);
          const under = series.priceToCoordinate(low) ?? p.day;
          return { ...p, named, y: Math.min(under + 15, mediaSize.height - (named ? 26 : 10)) };
        });
        hits = placed.filter((p) => p.x >= 0 && p.x <= mediaSize.width);
        c.save();
        c.font = `11px ${font}`;
        c.textAlign = "center";
        c.textBaseline = "top";
        // The selected one last, so it is on top.
        const order = [...placed.keys()].sort((i, j) => Number(placed[i].signalDate === state.selected) - Number(placed[j].signalDate === state.selected));
        for (const i of order) {
          const p = placed[i];
          const on = p.signalDate === state.selected;
          const s = on ? 8 : 6;
          // A thin line up to the signal's own day when the arrow sits lower than it.
          if (p.y - s - p.day > 9) {
            c.globalAlpha = 0.55;
            c.lineWidth = 1;
            c.strokeStyle = p.bought ? colors.gain : colors.muted;
            c.beginPath();
            c.moveTo(p.x, p.day + 2);
            c.lineTo(p.x, p.y - s - (on ? 6 : 1));
            c.stroke();
            c.globalAlpha = 1;
          }
          c.beginPath();
          c.moveTo(p.x, p.y - s);
          c.lineTo(p.x + s, p.y + s * 0.8);
          c.lineTo(p.x - s, p.y + s * 0.8);
          c.closePath();
          c.fillStyle = p.bought ? colors.gain : colors.card;
          c.fill();
          c.lineWidth = 1.75;
          c.strokeStyle = p.bought ? colors.gain : colors.muted;
          c.stroke();
          if (on) {
            c.beginPath();
            c.arc(p.x, p.y, s + 6, 0, Math.PI * 2);
            c.strokeStyle = colors.ink;
            c.stroke();
          }
          if (p.named) {
            c.fillStyle = on ? colors.ink : p.bought ? colors.gain : colors.muted;
            c.fillText("Bullish", Math.min(Math.max(p.x, 25), mediaSize.width - 25), p.y + s + (on ? 8 : 4));
          }
        }
        c.restore();
      }),
  };

  const views = [
    { zOrder: () => "bottom" as const, renderer: () => shade },
    { zOrder: () => "top" as const, renderer: () => arrows },
  ];
  const primitive: ISeriesPrimitive<Time> = {
    attached: ({ requestUpdate }) => {
      redraw = requestUpdate;
    },
    paneViews: () => views,
  };
  series.attachPrimitive(primitive);
  return { hit: (px: number, py: number) => nearestPoint(hits, px, py)?.signalDate ?? null, redraw: () => redraw() };
}

type Answered = { data: WealthPrices } | { error: string };

/** One stock's prices, kept for each run so switching back is instant. */
function usePrices(symbol: string, start: string, end: string) {
  const [answers, setAnswers] = useState<Record<string, Answered>>({});
  const key = `${symbol}|${start}|${end}`;
  const answer = answers[key] as Answered | undefined;
  const have = answer !== undefined;

  useEffect(() => {
    if (have) return;
    const mine = new AbortController();
    const keep = (a: Answered) => {
      if (!mine.signal.aborted) setAnswers((all) => ({ ...all, [key]: a }));
    };
    void (async () => {
      try {
        const res = await fetch("/api/wealth/chart", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ symbol, start, end }), signal: mine.signal });
        const said = (await res.json().catch(() => null)) as (WealthPrices & { error?: string }) | null;
        keep(res.ok && said?.days ? { data: said } : { error: said?.error ?? FAILED });
      } catch {
        keep({ error: FAILED });
      }
    })();
    return () => mine.abort();
  }, [key, have, symbol, start, end]);

  const retry = () => setAnswers((all) => Object.fromEntries(Object.entries(all).filter(([k]) => k !== key)));
  return { data: answer && "data" in answer ? answer.data : null, error: answer && "error" in answer ? answer.error : null, retry };
}

interface Tip {
  x: number;
  right: boolean;
  day: WealthPrices["days"][number];
  signal: boolean;
}

function Canvas({
  data,
  marks,
  lows,
  selected,
  shade,
  target,
  candles,
  label,
  onPick,
}: {
  data: WealthPrices;
  marks: Mark[];
  lows: number[];
  selected: string | null;
  shade: Shade | null;
  target: Window;
  candles: boolean;
  label: string;
  onPick: (signalDate: string) => void;
}) {
  const el = useRef<HTMLDivElement>(null);
  const [theme, setTheme] = useState(0);
  const [tip, setTip] = useState<Tip | null>(null);
  const live = useRef<{ chart: IChartApi; layer: ReturnType<typeof signalLayer> } | null>(null);
  const drawing = useRef<Drawing>({ marks, selected, shade, lows });
  const want = useRef(target);
  const applied = useRef("");
  const pick = useRef(onPick);
  useEffect(() => {
    pick.current = onPick;
  }, [onPick]);

  useEffect(() => {
    const obs = new MutationObserver(() => setTheme((t) => t + 1));
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    const box = el.current;
    if (!box) return;
    const muted = cssVar("--muted-foreground");
    const ink = cssVar("--foreground");
    const gain = cssVar("--gain");
    const loss = cssVar("--loss");
    const font = getComputedStyle(document.body).getPropertyValue("--font-jetbrains") || "monospace";
    const chart = createChart(box, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: "transparent" }, textColor: muted, fontFamily: font, fontSize: 11, attributionLogo: false },
      grid: { vertLines: { visible: false }, horzLines: { color: cssVar("--border"), style: LineStyle.Dashed } },
      rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.08, bottom: 0.18 } },
      timeScale: { borderVisible: false, fixLeftEdge: true, fixRightEdge: true, minBarSpacing: 0.01 },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: muted, width: 1, style: LineStyle.Dotted, labelBackgroundColor: ink },
        horzLine: { color: muted, width: 1, style: LineStyle.Dotted, labelBackgroundColor: ink },
      },
      // Drag sideways and pinch move the chart; the wheel and an up-or-down swipe still scroll the page.
      handleScroll: { mouseWheel: false, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false },
      handleScale: { mouseWheel: false, pinch: true, axisPressedMouseMove: false, axisDoubleClickReset: false },
      localization: { priceFormatter: (v: number) => (v < 0 ? "" : rupees(v, { decimals: v < 100 })) },
    });
    // Without candles (none stored, or "Line" chosen) every day is on the line.
    const found = data.days.findIndex((d) => d.o !== undefined);
    const firstCandle = candles && found >= 0 ? found : data.days.length;
    let line: ISeriesApi<SeriesType> | null = null;
    let sticks: ISeriesApi<SeriesType> | null = null;
    if (firstCandle > 0) {
      // Runs up to the first candle's day, so the two read as one history.
      line = chart.addSeries(LineSeries, { color: ink, lineWidth: 2, priceLineVisible: false, lastValueVisible: firstCandle === data.days.length });
      line.setData(data.days.slice(0, firstCandle + 1).map((d) => ({ time: d.d as Time, value: d.c })));
    }
    if (firstCandle < data.days.length) {
      sticks = chart.addSeries(CandlestickSeries, { upColor: gain, downColor: loss, borderUpColor: gain, borderDownColor: loss, wickUpColor: gain, wickDownColor: loss, priceLineVisible: false });
      sticks.setData(data.days.slice(firstCandle).map((d) => ({ time: d.d as Time, open: d.o ?? d.c, high: d.h ?? d.c, low: d.l ?? d.c, close: d.c })));
    }
    const layer = signalLayer(chart, (sticks ?? line)!, drawing.current, font);
    live.current = { chart, layer };
    applied.current = "";

    chart.subscribeCrosshairMove((m) => {
      const i = m.logical === undefined ? -1 : Math.round(m.logical);
      const day = data.days[i];
      setTip(day && m.point ? { x: m.point.x, right: m.point.x > box.clientWidth / 2, day, signal: drawing.current.marks.some((k) => k.at === i) } : null);
      box.style.cursor = m.point && layer.hit(m.point.x, m.point.y) ? "pointer" : "";
    });
    chart.subscribeClick((m) => {
      const hit = m.point ? layer.hit(m.point.x, m.point.y) : null;
      if (hit) pick.current(hit);
    });
    // Keep the same days in view when the width changes.
    chart.timeScale().subscribeSizeChange(() => moveTo(chart, want.current, false));
    return () => {
      live.current = null;
      chart.remove();
      setTip(null);
    };
  }, [data, candles, theme]);

  // The selection and the days in view change without rebuilding the chart.
  useEffect(() => {
    Object.assign(drawing.current, { marks, selected, shade, lows });
    live.current?.layer.redraw();
  }, [marks, lows, selected, shade, data, candles, theme]);

  const { from, to } = target;
  useEffect(() => {
    want.current = { from, to };
    const now = live.current;
    if (!now) return;
    const signature = `${from}|${to}`;
    const changed = applied.current !== "" && applied.current !== signature;
    applied.current = signature;
    return moveTo(now.chart, { from, to }, changed);
  }, [from, to, data, candles, theme]);

  return (
    <div className="relative">
      <div ref={el} role="img" aria-label={label} className={clsx("w-full", HEIGHT)} />
      {tip ? (
        <div
          aria-hidden
          className="pointer-events-none absolute top-1 z-10 rounded-md border border-border bg-popover px-3 py-2 text-[12px] shadow-pop"
          style={tip.right ? { right: `calc(100% - ${tip.x - 12}px)` } : { left: tip.x + 12 }}
        >
          <p className="num text-muted-foreground">{date(tip.day.d)}</p>
          {candles && tip.day.o !== undefined ? (
            <dl className="num grid grid-cols-[auto_auto] gap-x-3">
              {([["Open", tip.day.o], ["High", tip.day.h], ["Low", tip.day.l], ["Close", tip.day.c]] as const).map(([name, v]) => (
                <div key={name} className="contents">
                  <dt className="text-muted-foreground">{name}</dt>
                  <dd className="text-right">{rupees(v)}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="num">Close {rupees(tip.day.c)}</p>
          )}
          {tip.signal ? <p className="mt-1 font-medium">▲ Bullish signal</p> : null}
        </div>
      ) : null}
    </div>
  );
}

function planText(plan: PlanOutcome): ReactNode {
  if (plan.kind === "bought") {
    return (
      <>
        Bought <span className="num">{qty(plan.shares)}</span> {plan.shares === 1 ? "share" : "shares"} for <span className="num">{whole(plan.spent)}</span>
      </>
    );
  }
  if (plan.kind === "none") return "Nothing bought: there was no next day inside your dates.";
  if (plan.why === "share") return "Nothing bought: the money waiting wasn't enough for one share.";
  if (plan.why === "price") return "Nothing bought: there was no opening price that day.";
  return "Nothing bought: no money was waiting.";
}

function Story({ cycle, plan, price }: { cycle: CycleRow; plan: PlanOutcome; price: number | undefined }) {
  const open = cycle.status === "open";
  const paid = plan.kind === "bought" ? plan.price : null;
  const rescaled = paid !== null && price !== undefined && Math.abs(paid / price - 1) > 0.01;
  const followed = cycle.status === "complete" || open;
  return (
    <div className="flex flex-col gap-3">
      <p className="text-[14px] leading-6 text-foreground">
        Bullish signal on <span className="num">{date(cycle.signalDate)}</span>.
        {price !== undefined ? (
          <>
            {" "}Next day&apos;s opening price: <span className="num">{rupees(price)}</span>.
          </>
        ) : null}
        {cycle.status === "no_entry" ? " There was no opening price on the next day, so it can't be followed." : null}
        {cycle.status === "unmeasurable" ? " What followed it can't be measured." : null}
      </p>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-4 md:grid-cols-4">
        {followed ? (
          <>
            <Figure label="Highest rise" sub={cycle.peakDate ? `${date(cycle.peakDate)} · ${cycle.daysToPeak ?? 0} trading days` : undefined}>
              <Delta value={cycle.peakUpsidePct} />
            </Figure>
            <Figure label="Deepest fall">
              <Delta value={cycle.downsidePct} />
            </Figure>
            <Figure label={open ? "So far" : "Result at the next signal"} sub={cycle.endDate ? `on ${date(cycle.endDate)}` : undefined}>
              <Delta value={cycle.closeReturnPct} />
            </Figure>
          </>
        ) : null}
        <div className="flex min-w-0 flex-col gap-1">
          <dt className="eyebrow">Your plan</dt>
          <dd className="text-[13px] leading-5 text-foreground">{planText(plan)}</dd>
        </div>
      </dl>
      {rescaled ? (
        <p className="text-[12px] text-muted-foreground">
          <span className="num">{rupees(paid)}</span> was paid then; the chart counts later splits and bonus shares.
        </p>
      ) : null}
    </div>
  );
}

function Arrow({ bought }: { bought: boolean }) {
  return (
    <svg aria-hidden width="12" height="11" viewBox="0 0 12 11" className="shrink-0">
      <path d="M6 1 11 10H1Z" strokeWidth="1.75" strokeLinejoin="round" className={bought ? "fill-gain stroke-gain" : "fill-card stroke-muted-foreground"} />
    </svg>
  );
}

const segment = "h-full flex-1 rounded-[5px] px-2.5 text-[12px] focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-40 sm:flex-none";
const segmentClass = (on: boolean) => clsx(segment, on ? "bg-primary font-medium text-primary-foreground" : "text-muted-foreground hover:text-foreground");
const group = "flex h-8 items-center rounded-md border border-border bg-card p-0.5";

/** Where on the price history each bullish signal came, and what the plan did with it. */
export function SignalChart() {
  const { view, meta, pick, choose } = useResults();
  const stocks = view.inputs.symbols.flatMap((s) => view.signals.perStock.filter((p) => p.symbol === s));
  const most = stocks.reduce((best, s) => (s.signals > best.signals ? s : best), stocks[0]);
  const stock = stocks.find((s) => s.symbol === pick?.symbol) ?? most;
  const symbol = stock.symbol;
  const seq = pick?.seq ?? 0;
  const jump = pick?.jump ?? 0;

  const { data, error, retry } = usePrices(symbol, view.from, view.to);
  const [range, setRange] = useState<{ key: ChartRange; seq: number }>({ key: "All", seq: -1 });
  const [asLine, setAsLine] = useState(false);
  // The table stays until the member asks for the chart again, here or from the list of signals.
  const [tableAt, setTableAt] = useState<number | null>(null);
  const table = tableAt === jump;

  const cycles = view.signals.cycles.filter((c) => c.symbol === symbol).sort((x, y) => x.signalDate.localeCompare(y.signalDate));
  const at = pick?.symbol === symbol ? cycles.findIndex((c) => c.signalDate === pick.signalDate) : -1;
  const cycle = at >= 0 ? cycles[at] : null;
  const select = (signalDate: string) => choose(symbol, signalDate);

  const dates = data?.days.map((d) => d.d) ?? [];
  const hasCandles = data ? data.candlesFrom !== null : false;
  const candles = hasCandles && !asLine;
  const lows = data?.days.map((d) => (candles && d.l !== undefined ? d.l : d.c)) ?? [];
  const marks = cycles.flatMap((c): Mark[] => {
    if (!data || !dates.length || c.signalDate < dates[0]) return [];
    const i = indexAtOrBefore(dates, c.signalDate);
    return [{ signalDate: c.signalDate, at: i, low: lows[i], bought: planOutcome(view.trades, symbol, c.signalDate).kind === "bought" }];
  });
  const shade = cycle?.entryDate && cycle.endDate && dates.length ? { from: indexAtOrBefore(dates, cycle.entryDate), to: indexAtOrBefore(dates, cycle.endDate) } : null;
  const focused = cycle !== null && range.seq !== seq;
  const target = focused ? focusWindow(dates, cycle.signalDate, cycle.endDate) : rangeWindow(dates, range.key);
  const price = cycle?.entryDate ? data?.entries[cycle.entryDate] : undefined;
  const closesBefore = data?.candlesFrom && data.days[0].d < data.candlesFrom ? data.candlesFrom : null;
  const signalsEnded = view.to > meta.signalsTo;

  return (
    <div id="signal-chart" data-testid="wealth-signal-chart" role="region" aria-label="Signals on the chart" tabIndex={-1} className="min-w-0 scroll-mt-28 rounded-lg focus-visible:outline-2 focus-visible:outline-ring">
      <Panel title="Signals on the chart">
        <div className="flex min-w-0 flex-col gap-3">
          <p className="max-w-2xl text-[13px] leading-5 text-muted-foreground">
            Each ▲ is a day the stock had a bullish signal. The plan buys at the next day&apos;s opening price if there is money waiting.
          </p>

          {stocks.length > CHIPS ? (
            <Field label="Stock" htmlFor="chart-stock" className="max-w-xs">
              <Select id="chart-stock" value={symbol} onChange={(e) => choose(e.target.value, null)}>
                {stocks.map((s) => (
                  <option key={s.symbol} value={s.symbol}>{`${s.name} (${count(s.signals)})`}</option>
                ))}
              </Select>
            </Field>
          ) : stocks.length > 1 ? (
            <div role="group" aria-label="Stock on the chart" className="flex min-w-0 flex-wrap gap-1.5">
              {stocks.map((s) => (
                <button
                  key={s.symbol}
                  type="button"
                  aria-pressed={s.symbol === symbol}
                  onClick={() => choose(s.symbol, null)}
                  className={clsx(
                    "flex max-w-full items-center gap-2 rounded-full border px-3 py-1.5 text-[12.5px] focus-visible:outline-2 focus-visible:outline-ring",
                    s.symbol === symbol ? "border-primary bg-primary text-primary-foreground" : "border-border text-foreground hover:border-foreground",
                  )}
                >
                  <span className="num sm:hidden">{s.symbol}</span>
                  <span className="hidden truncate sm:inline">{s.name}</span>
                  <span className="num">
                    {s.signals}
                    <span className="sr-only"> bullish signals</span>
                  </span>
                </button>
              ))}
            </div>
          ) : null}

          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <p className="mr-auto min-w-0 text-[13px] font-medium text-foreground" data-testid="chart-count">
              {stock.name}: <span className="num">{count(cycles.length)}</span>
            </p>
            {!table && hasCandles ? (
              <div role="group" aria-label="Chart style" className={group}>
                {([false, true] as const).map((line) => (
                  <button key={String(line)} type="button" aria-pressed={asLine === line} onClick={() => setAsLine(line)} className={segmentClass(asLine === line)}>
                    {line ? "Line" : "Candles"}
                  </button>
                ))}
              </div>
            ) : null}
            {!table ? (
              <div role="group" aria-label="Chart range" className={group}>
                {CHART_RANGES.map((r) => {
                  const on = !focused && range.key === r;
                  return (
                    <button key={r} type="button" aria-pressed={on} disabled={!data} onClick={() => setRange({ key: r, seq })} className={clsx("num", segmentClass(on))}>
                      {r}
                    </button>
                  );
                })}
              </div>
            ) : null}
            <Button type="button" variant="secondary" size="sm" onClick={() => setTableAt(table ? null : jump)}>
              {table ? "Show as chart" : "Show as table"}
            </Button>
          </div>

          {cycles.length === 0 ? <p className="text-[13px] text-foreground">{stock.name} had no bullish signal between your dates.</p> : null}

          {table ? (
            <TableWrap label={`Bullish signals of ${stock.name}`}>
              <table className="w-full">
                <thead>
                  <tr>
                    <th className={th}>Signal date</th>
                    <th className={thNum}>Next day&apos;s price</th>
                    <th className={thNum}>Highest rise</th>
                    <th className={thNum}>Deepest fall</th>
                    <th className={thNum}>Result</th>
                    <th className={th}>Plan bought</th>
                  </tr>
                </thead>
                <tbody>
                  {cycles.map((c) => (
                    <tr key={c.signalDate} className={tr}>
                      <td className={clsx(td, "num")}>{date(c.signalDate)}</td>
                      <td className={tdNum}>{c.entryDate && data?.entries[c.entryDate] ? rupees(data.entries[c.entryDate]) : "—"}</td>
                      <td className={tdNum}><Delta value={c.peakUpsidePct} /></td>
                      <td className={tdNum}><Delta value={c.downsidePct} /></td>
                      <td className={tdNum}>
                        <Delta value={c.closeReturnPct} />
                        {c.status === "open" ? <span className="ml-1 text-muted-foreground">so far</span> : null}
                      </td>
                      <td className={td}>{planText(planOutcome(view.trades, symbol, c.signalDate))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          ) : error ? (
            <div role="alert" className={clsx("flex flex-col items-center justify-center gap-3 text-center", HEIGHT)}>
              <p className="text-[13px] text-foreground">{error}</p>
              <Button type="button" variant="secondary" size="sm" onClick={retry}>Try again</Button>
            </div>
          ) : !data ? (
            <div aria-busy="true" role="status" aria-label="Loading the chart">
              <Bone className={clsx("w-full bg-foreground/[0.04]", HEIGHT)} />
            </div>
          ) : data.days.length === 0 ? (
            <p className={clsx("grid place-items-center text-center text-[13px] text-muted-foreground", HEIGHT)}>There are no prices for {stock.name} between your dates.</p>
          ) : (
            <Canvas
              key={symbol}
              data={data}
              marks={marks}
              lows={lows}
              selected={cycle?.signalDate ?? null}
              shade={shade}
              target={target}
              candles={candles}
              label={`${stock.name}: prices from ${date(dates[0])} to ${date(dates[dates.length - 1])} with ${count(cycles.length)}. Use Previous and Next signal, or Show as table.`}
              onPick={select}
            />
          )}

          {!table && cycles.length ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <ul aria-label="What the arrows mean" className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-muted-foreground">
                  <li className="flex items-center gap-1.5"><Arrow bought />Bullish signal, bought</li>
                  <li className="flex items-center gap-1.5"><Arrow bought={false} />Bullish signal, not bought</li>
                </ul>
                <div className="flex items-center gap-2">
                  <Button type="button" variant="secondary" size="sm" aria-label="Previous signal" disabled={at === 0} onClick={() => select(cycles[at < 0 ? cycles.length - 1 : at - 1].signalDate)}>
                    <CaretLeftIcon size={14} aria-hidden />
                    Previous
                  </Button>
                  <span className="num text-[12px] text-muted-foreground">
                    {at < 0 ? "–" : at + 1} of {cycles.length}
                  </span>
                  <Button type="button" variant="secondary" size="sm" aria-label="Next signal" disabled={at === cycles.length - 1} onClick={() => select(cycles[at + 1].signalDate)}>
                    Next
                    <CaretRightIcon size={14} aria-hidden />
                  </Button>
                </div>
              </div>
              <div data-testid="signal-story" aria-live="polite" className="rounded-md border border-border p-3 md:p-4">
                {cycle ? (
                  <Story cycle={cycle} plan={planOutcome(view.trades, symbol, cycle.signalDate)} price={price} />
                ) : (
                  <p className="text-[13px] text-muted-foreground">Click a ▲, or press Next, to see what happened after that signal.</p>
                )}
              </div>
            </>
          ) : null}

          {!table && data?.steps.length ? (
            <p className="text-[12px] text-muted-foreground">
              The price moved very sharply in one day on {data.steps.map((d) => date(d)).join(", ")}. That can be a company splitting off a business, not a real gain or loss.
            </p>
          ) : null}
          {closesBefore || signalsEnded ? (
            <p className="text-[12px] text-muted-foreground">
              {closesBefore ? `Candles from ${date(closesBefore)}. Before that, closing prices only. ` : null}
              {signalsEnded ? `Signals end on ${date(meta.signalsTo)}; prices continue after it.` : null}
            </p>
          ) : null}
        </div>
      </Panel>
    </div>
  );
}
