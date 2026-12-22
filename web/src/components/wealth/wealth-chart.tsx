"use client";

import clsx from "clsx";
import { ColorType, createChart, CrosshairMode, LineSeries, LineStyle, type Time } from "lightweight-charts";
import { useEffect, useRef, useState } from "react";
import { TableWrap, td, tdNum, th, thNum, tr } from "@/components/ui/layout";
import { date, rupeesCompact } from "@/lib/format";
import type { WealthPoint } from "@/lib/wealth-report";
import { whole } from "./shared";

const cssVar = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

type Key = "wealth" | "paidIn" | "stocks" | "reserve";
// Four validated hues (light and dark); "Paid in" is also dashed, so the two main lines differ without colour.
const SERIES: { key: Key; label: string; color: string; swatch: string; dashed?: boolean; optional?: boolean }[] = [
  { key: "wealth", label: "Total value", color: "--series-ours", swatch: "border-series-ours" },
  { key: "paidIn", label: "Paid in", color: "--series-usual", swatch: "border-series-usual border-dashed", dashed: true },
  { key: "stocks", label: "Stocks", color: "--sma-200", swatch: "border-sma-200", optional: true },
  { key: "reserve", label: "Reserve", color: "--ema-20", swatch: "border-ema-20", optional: true },
];

export function WealthChart({ points }: { points: WealthPoint[] }) {
  const el = useRef<HTMLDivElement>(null);
  const [extra, setExtra] = useState<Key[]>([]);
  const [table, setTable] = useState(false);
  const [theme, setTheme] = useState(0);
  const [tip, setTip] = useState<{ x: number; right: boolean; point: WealthPoint } | null>(null);
  const shown = SERIES.filter((s) => !s.optional || extra.includes(s.key));
  const shownKeys = shown.map((s) => s.key).join();

  useEffect(() => {
    const obs = new MutationObserver(() => setTheme((t) => t + 1));
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    const box = el.current;
    if (!box || table) return;
    const muted = cssVar("--muted-foreground");
    const ink = cssVar("--foreground");
    const chart = createChart(box, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: "transparent" },
        textColor: muted,
        fontFamily: getComputedStyle(document.body).getPropertyValue("--font-jetbrains") || "monospace",
        fontSize: 11,
        attributionLogo: false,
      },
      grid: { vertLines: { visible: false }, horzLines: { color: cssVar("--border"), style: LineStyle.Dashed } },
      rightPriceScale: { borderVisible: false },
      timeScale: { borderVisible: false, fixLeftEdge: true, fixRightEdge: true, minBarSpacing: 0.01 },
      crosshair: {
        mode: CrosshairMode.Magnet,
        vertLine: { color: muted, width: 1, style: LineStyle.Dotted, labelBackgroundColor: ink },
        horzLine: { visible: false, labelVisible: false },
      },
      // The page keeps scrolling over the chart.
      handleScroll: false,
      handleScale: false,
      localization: { priceFormatter: (v: number) => rupeesCompact(v) },
    });
    const lines = SERIES.filter((x) => shownKeys.split(",").includes(x.key)).map((s) => {
      const line = chart.addSeries(LineSeries, {
        color: cssVar(s.color),
        lineWidth: 2,
        lineStyle: s.dashed ? LineStyle.Dashed : LineStyle.Solid,
        priceLineVisible: false,
        lastValueVisible: true,
      });
      line.setData(points.map((p) => (p[s.key] === null ? { time: p.date as Time } : { time: p.date as Time, value: p[s.key]! })));
      return { line, label: s.label };
    });
    // Keep every date in view when the width changes, with names on the price scale only where there is room.
    const fit = () => {
      for (const { line, label } of lines) line.applyOptions({ title: box.clientWidth >= 620 ? label : "" });
      chart.timeScale().fitContent();
    };
    fit();
    chart.timeScale().subscribeSizeChange(fit);
    const byDate = new Map(points.map((p) => [p.date, p]));
    chart.subscribeCrosshairMove((m) => {
      const point = m.time ? byDate.get(String(m.time)) : undefined;
      setTip(point && m.point ? { x: m.point.x, right: m.point.x > box.clientWidth / 2, point } : null);
    });
    return () => {
      chart.remove();
      setTip(null);
    };
  }, [points, shownKeys, theme, table]);

  // One row a year: the last charted day in it.
  const yearly = [...new Map(points.map((p) => [p.date.slice(0, 4), p])).values()];
  const last = points.at(-1);
  const chip = "flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[12px]";

  return (
    <div data-testid="wealth-chart" className="flex min-w-0 flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5" aria-label="Lines on the chart" role="group">
          {SERIES.map((s) => {
            const on = !s.optional || extra.includes(s.key);
            const swatch = <span aria-hidden className={clsx("w-4 border-t-2", s.swatch, !on && "opacity-40")} />;
            return s.optional ? (
              <button
                key={s.key}
                type="button"
                aria-pressed={on}
                onClick={() => setExtra((x) => (on ? x.filter((k) => k !== s.key) : [...x, s.key]))}
                className={clsx(chip, "hover:border-foreground focus-visible:outline-2 focus-visible:outline-ring", on ? "border-foreground/50 text-foreground" : "border-border text-muted-foreground")}
              >
                {swatch}
                {s.label}
              </button>
            ) : (
              <span key={s.key} className={clsx(chip, "border-transparent text-foreground")}>
                {swatch}
                {s.label}
              </span>
            );
          })}
        </div>
        <button type="button" aria-pressed={table} onClick={() => setTable((t) => !t)} className="rounded text-[12px] text-muted-foreground underline underline-offset-2 hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring">
          {table ? "Show as chart" : "Show as table"}
        </button>
      </div>
      {table ? (
        <TableWrap label="Value by year">
          <table className="w-full">
            <caption className="sr-only">One row a year: the last charted day in it.</caption>
            <thead>
              <tr>
                <th className={th}>Date</th>
                <th className={thNum}>Total value</th>
                <th className={thNum}>Paid in</th>
                <th className={thNum}>Stocks</th>
                <th className={thNum}>Reserve</th>
              </tr>
            </thead>
            <tbody>
              {yearly.map((p) => (
                <tr key={p.date} className={tr}>
                  <td className={clsx(td, "num")}>{date(p.date)}</td>
                  <td className={tdNum}>{whole(p.wealth)}</td>
                  <td className={tdNum}>{whole(p.paidIn)}</td>
                  <td className={tdNum}>{whole(p.stocks)}</td>
                  <td className={tdNum}>{whole(p.reserve)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      ) : (
        <div className="relative">
          <div
            ref={el}
            role="img"
            aria-label={last ? `Total value and money paid in from ${date(points[0].date)} to ${date(last.date)}. At the end: total value ${whole(last.wealth)}, paid in ${whole(last.paidIn)}. A table view is available.` : "Value over time"}
            className="h-[260px] w-full md:h-[320px]"
          />
          {tip ? (
            <div
              aria-hidden
              className="pointer-events-none absolute top-1 z-10 rounded-md border border-border bg-popover px-3 py-2 text-[12px] shadow-pop"
              style={tip.right ? { right: `calc(100% - ${tip.x - 12}px)` } : { left: tip.x + 12 }}
            >
              <p className="num mb-1 text-muted-foreground">{date(tip.point.date)}</p>
              {shown.map((s) => (
                <p key={s.key} className="flex items-center justify-between gap-4">
                  <span className="flex items-center gap-1.5">
                    <span aria-hidden className={clsx("w-3 border-t-2", s.swatch)} />
                    {s.label}
                  </span>
                  <span className="num">{whole(tip.point[s.key])}</span>
                </p>
              ))}
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
