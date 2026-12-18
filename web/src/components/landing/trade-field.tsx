"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import clsx from "clsx";
import { qty } from "@/lib/format";
import { TRADE_FIELD } from "@/lib/trade-field-data";
import {
  VIEW,
  fewRules,
  fieldBox,
  fieldRows,
  edgeX,
  fieldTotals,
  visibleField,
  isWin,
  prism,
  rangeShort,
  rangeText,
  share,
  trayCells,
  trayEnd,
  viewAt,
  type View,
} from "@/lib/trade-field";
import "./landing.css";

/**
 * "Every closed trade" (ADR-080; the hairline look after 21st.dev "Hairline Terrain"): the rules' closed trades as a
 * 3D field, one tray per rule, wins rising above it and losses hanging below it, in clear view. It turns a little toward the
 * pointer and its columns grow in once as it comes into view (a CSS animation, so no drawing work per frame); with
 * "reduce motion" and under test it is one still, finished drawing, and on touch it does not turn. The numbers are a generated snapshot (supabase/scripts/trade-field.mjs) and open as a table.
 */

const COLS = TRADE_FIELD.edges.length + 1;
const ZERO = TRADE_FIELD.edges.indexOf(0);

const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches || navigator.webdriver;
const pctOf = (v: number, start: number, size: number) => `${(((v - start) / size) * 100).toFixed(2)}%`;

export function TradeField({ liveKeys }: { liveKeys: readonly string[] }) {
  // Only the rules switched on (ADR-086): the snapshot holds every rule, a hidden one is left out here.
  const field = useMemo(() => visibleField(TRADE_FIELD, liveKeys), [liveKeys]);
  const backToFront = useMemo(() => fieldRows(field), [field]);
  const frontToBack = useMemo(() => [...backToFront].reverse(), [backToFront]);
  const box = useMemo(() => fieldBox(frontToBack), [frontToBack]);
  const few = fewRules(field);
  const totals = fieldTotals(field);

  const [grow, setGrow] = useState<"done" | "armed" | "go">("done");
  const [view, setView] = useState<View>(VIEW);
  const [hot, setHot] = useState<{ row: number; col: number } | null>(null);
  const figure = useRef<HTMLDivElement>(null);
  const target = useRef<View>(VIEW);
  const current = useRef<View>(VIEW);
  const turning = useRef(0);

  // Grow the columns once, as the field comes into view. Drawn finished first (the prerender and anyone who arrives
  // already scrolled to it); flattened only while it is still off screen. The growing itself is CSS (landing.css,
  // `tf-rise`): each column scales up from its front edge on the tray, back trays first, with no React work per frame.
  useEffect(() => {
    const el = figure.current;
    if (!el || still()) return;
    let phase: "idle" | "armed" | "done" = "idle";
    const io = new IntersectionObserver(
      ([e]) => {
        if (phase === "idle") {
          phase = e.isIntersecting ? "done" : "armed";
          if (phase === "armed") setGrow("armed");
          else io.disconnect();
          return;
        }
        if (phase === "armed" && e.intersectionRatio >= 0.3) {
          phase = "done";
          io.disconnect();
          setGrow("go");
        }
      },
      { threshold: [0, 0.3] },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => () => cancelAnimationFrame(turning.current), []);

  const turnTo = (v: View) => {
    target.current = v;
    if (turning.current) return;
    const step = () => {
      const c = current.current;
      const t = target.current;
      const next = { dx: c.dx + (t.dx - c.dx) * 0.14, dy: c.dy + (t.dy - c.dy) * 0.14 };
      const done = Math.abs(t.dx - next.dx) < 0.05 && Math.abs(t.dy - next.dy) < 0.05;
      current.current = done ? t : next;
      setView(current.current);
      turning.current = done ? 0 : requestAnimationFrame(step);
    };
    turning.current = requestAnimationFrame(step);
  };

  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "touch" || still()) return;
    const r = e.currentTarget.getBoundingClientRect();
    turnTo(viewAt((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height));
  };

  // The geometry changes only when the view turns, not on hover.
  const columns = useMemo(
    () => frontToBack.map((row, r) => row.counts.map((_, c) => ({ r, c, row, win: c > ZERO, pct: share(row, c), shape: prism(c, r, share(row, c), c > ZERO, 1, view) }))),
    [frontToBack, view],
  );

  const hotCol = hot ? columns[hot.row][hot.col] : null;
  const prismEl = (p: (typeof columns)[number][number]) => (
    <g
      key={`${p.r}-${p.c}`}
      className={clsx("tf-col", p.win ? "tf-win" : "tf-loss", hot?.row === p.r && hot.col === p.c && "tf-hot")}
      style={{ transformOrigin: `0px ${p.shape.base.toFixed(1)}px` }}
      onPointerEnter={() => setHot({ row: p.r, col: p.c })}
    >
      {/* A column at 0 % is only its cap; the cap (top face) is the hover target for every column. */}
      {p.pct > 0 && <path className="tf-face tf-side" d={p.shape.side} />}
      {p.pct > 0 && <path className="tf-face tf-front" d={p.shape.front} />}
      <path className="tf-face tf-top" d={p.shape.top} />
    </g>
  );

  return (
    <div data-testid="trade-field">
      <div className="mx-auto max-w-[720px] text-center">
        <h3 className="display text-[24px] leading-[1.15] md:text-[30px]">Every closed trade, losses included.</h3>
        <p className="mt-3 text-[15px] leading-7 text-muted-foreground">
          The rules in use have closed <span className="num text-foreground">{qty(totals.total)}</span> trades on NSE prices
          since {totals.since}: <span className="num text-foreground">{qty(totals.wins)}</span> made money and{" "}
          <span className="num text-foreground">{qty(totals.rest)}</span> did not. Each column is the share of one rule&rsquo;s
          trades that ended in that range, before costs.
        </p>
        <p className="mt-4 flex flex-wrap items-center justify-center gap-x-6 gap-y-1 text-[13px] text-muted-foreground">
          <span>
            <span className="text-gain" aria-hidden>
              ▲
            </span>{" "}
            Made money: rises above the tray
          </span>
          <span>
            <span className="text-loss" aria-hidden>
              ▼
            </span>{" "}
            Lost money: hangs below it
          </span>
        </p>
      </div>

      <div
        ref={figure}
        className="tf-stage relative mx-auto mt-8 max-w-[880px]"
        data-grow={grow === "done" ? undefined : grow}
        onPointerMove={onMove}
        onPointerLeave={() => {
          setHot(null);
          turnTo(VIEW);
        }}
      >
        <svg
          viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`}
          className="block h-auto w-full overflow-visible"
          role="img"
          aria-label={`${qty(totals.total)} closed trades by rule and result: ${qty(totals.wins)} made money, ${qty(totals.rest)} did not. The table below has every number.`}
        >
          {/* Back trays first; on each tray the losses below it, the tray (see-through), then the wins on it. */}
          {[...columns].reverse().map((cols, back) => (
            <g key={cols[0].row.key} style={{ "--d": `${back * 90}ms` } as CSSProperties}>
              {cols.filter((p) => !p.win).map(prismEl)}
              <path className="tf-floor" d={trayCells(cols[0].r, COLS, view)} />
              {cols.filter((p) => p.win).map(prismEl)}
            </g>
          ))}
        </svg>

        {/* The rules' names at the end of each row, and the scale under the front row, in HTML so they stay readable on a phone. */}
        {frontToBack.map((row, r) => {
          const [x, y] = trayEnd(r, COLS, view);
          return (
            <span
              key={row.key}
              aria-hidden
              className="pointer-events-none absolute -translate-y-1/2 whitespace-nowrap text-[10px] font-medium text-muted-foreground max-sm:max-w-[82px] max-sm:whitespace-normal max-sm:leading-[1.05] sm:text-[12.5px]"
              style={{ left: pctOf(x + 10, box.x, box.w), top: pctOf(y, box.y, box.h) }}
            >
              {row.name}
            </span>
          );
        })}
        {TRADE_FIELD.edges.map((edge, i) => (
          <span
            key={edge}
            aria-hidden
            className={clsx(
              "num pointer-events-none absolute -translate-x-1/2 text-[10.5px] text-muted-foreground sm:text-[11.5px]",
              edge !== 0 && edge !== -20 && edge !== 50 && "max-sm:hidden",
            )}
            style={{ left: pctOf(edgeX(i) * 40, box.x, box.w), top: pctOf(box.floorBottom + 10, box.y, box.h) }}
          >
            {edge > 0 ? `+${edge}` : edge < 0 ? `−${Math.abs(edge)}` : "0"}%
          </span>
        ))}

        {hotCol && (
          <div
            aria-hidden
            className="pointer-events-none absolute z-10 w-max max-w-[260px] -translate-x-1/2 -translate-y-[calc(100%+10px)] rounded-md border border-border bg-card px-3 py-2 text-left text-[12.5px] leading-5 shadow-sm"
            style={{ left: pctOf(hotCol.shape.tip[0], box.x, box.w), top: pctOf(hotCol.shape.tip[1], box.y, box.h) }}
          >
            <span className="block font-semibold">{hotCol.row.name}</span>
            <span className="text-muted-foreground">
              <span className="num text-foreground">{qty(hotCol.row.counts[hotCol.c])}</span> of{" "}
              <span className="num">{qty(hotCol.row.n)}</span> trades (<span className="num">{share(hotCol.row, hotCol.c)}%</span>){" "}
              <span className="whitespace-nowrap">{rangeText(hotCol.c)}</span>
            </span>
          </div>
        )}
      </div>

      <div className="mx-auto mt-6 max-w-[880px]">
        <p className="text-center text-[12.5px] text-muted-foreground">
          Trays, front to back: {frontToBack.map((r) => r.name).join(", ")}.{" "}
          {few.map((f) => `${f.name} has closed ${f.n} ${f.n === 1 ? "trade" : "trades"} so far, too few to draw. `)}
          Numbers as of {totals.asOf}.
        </p>
        <details className="mt-4 rounded-lg border border-border bg-card">
          <summary className="cursor-pointer px-4 py-3 text-[13.5px] font-medium">See every number as a table</summary>
          <div className="overflow-x-auto px-4 pb-4">
            <table className="w-full min-w-[760px] text-[12.5px]">
              <caption className="sr-only">Share of each rule&rsquo;s closed trades in each range of result, before costs</caption>
              <thead>
                <tr className="text-left text-muted-foreground">
                  <th scope="col" className="py-2 pr-3 font-medium">
                    Rule
                  </th>
                  <th scope="col" className="py-2 pr-3 text-right font-medium">
                    Trades
                  </th>
                  {Array.from({ length: COLS }, (_, c) => (
                    <th key={c} scope="col" className="py-2 pl-2 text-right font-medium">
                      {rangeShort(c)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {frontToBack.map((row) => (
                  <tr key={row.key} className="border-t border-border">
                    <th scope="row" className="py-2 pr-3 text-left font-medium">
                      {row.name}
                    </th>
                    <td className="num py-2 pr-3 text-right">{qty(row.n)}</td>
                    {row.counts.map((_, c) => (
                      <td key={c} className={clsx("num py-2 pl-2 text-right", isWin(c) ? "text-gain" : "text-loss")}>
                        {isWin(c) ? "▲" : "▼"} {share(row, c)}%
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </div>
    </div>
  );
}
