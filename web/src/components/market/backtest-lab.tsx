"use client";

import { useId, useMemo, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import clsx from "clsx";
import { ChartLineUpIcon, RepeatIcon } from "@phosphor-icons/react";
import { Delta } from "@/components/ui/data";
import { Empty, TableWrap, td, tdNum, th, thNum, tr } from "@/components/ui/layout";
import type { RuleLog } from "@/components/market/trade-logs";
import { simulateSip } from "@/lib/backtest-engine";
import { date, pct, price, rupees, rupeesCompact } from "@/lib/format";
import { ruleBacktest, type RuleBacktest } from "@/lib/rule-backtest";
import type { TradeLogRow } from "@/lib/trade-log";
import type { Candle } from "@/lib/types";

interface BacktestLabProps {
  symbol: string;
  candles: Candle[];
  /** Every rule's recorded trades on this stock: the same rows as Trade logs (ADR-082, ADR-085). */
  logs: RuleLog[];
  initialRule?: string;
}

const AMOUNTS = [25000, 100000, 500000, 1000000];
const COSTS = [0, 0.25, 0.5, 1];
const SIP_AMOUNTS = [5000, 10000, 25000, 50000];

const usable = (rows: TradeLogRow[]) => rows.filter((r) => r.entryDay && r.entryPrice != null && r.entryPrice > 0);
const money = (n: number) => rupees(n, { decimals: false });

const chip = (on: boolean) =>
  clsx(
    "inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-[12.5px] transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-60",
    on ? "border-primary bg-primary font-medium text-primary-foreground" : "border-border bg-card enabled:hover:bg-foreground/[0.05]",
  );

/**
 * The stock page's Backtest Lab. "Follow a rule" shows what an amount would have done by taking every trade a rule
 * recorded on this stock; the browser only does arithmetic on those results and never decides an entry or exit
 * (rule-backtest.ts, ADR-085). "Monthly SIP" compares a monthly purchase with one lump sum.
 */
export function BacktestLab({ symbol, candles, logs, initialRule }: BacktestLabProps) {
  const [mode, setMode] = useState<"rule" | "sip">("rule");
  const counts = useMemo(() => new Map(logs.map((l) => [l.rule, usable(l.rows).length])), [logs]);
  const mostTrades = logs.reduce<RuleLog | null>((best, l) => ((counts.get(l.rule) ?? 0) > (counts.get(best?.rule ?? "") ?? 0) ? l : best), null);
  const [picked, setPicked] = useState(initialRule && (counts.get(initialRule) ?? 0) > 0 ? initialRule : (mostTrades?.rule ?? ""));
  const [amountText, setAmountText] = useState("100000");
  const [costPct, setCostPct] = useState(0.5);
  const [monthly, setMonthly] = useState(10000);
  const amountId = useId();
  const sipId = useId();

  const amount = Number(amountText) > 0 ? Number(amountText) : 0;
  const active = logs.find((l) => l.rule === picked && (counts.get(l.rule) ?? 0) > 0) ?? null;
  const result = useMemo(
    () => (active && amount > 0 ? ruleBacktest(active.rows, candles, { amount, costPct }) : null),
    [active, amount, costPct, candles],
  );
  const sip = useMemo(() => simulateSip(candles, monthly), [candles, monthly]);

  return (
    <div className="flex flex-col gap-5" data-testid="backtest-lab">
      <div role="radiogroup" aria-label="Backtest type" className="flex flex-wrap gap-1.5">
        {(
          [
            ["rule", "Follow a rule", ChartLineUpIcon],
            ["sip", "Monthly SIP", RepeatIcon],
          ] as const
        ).map(([key, label, Icon]) => (
          <button key={key} type="button" role="radio" aria-checked={mode === key} onClick={() => setMode(key)} className={chip(mode === key)}>
            <Icon size={15} aria-hidden />
            {label}
          </button>
        ))}
      </div>

      {mode === "rule" ? (
        <>
          <div role="radiogroup" aria-label="Rule" className="flex flex-wrap gap-1.5">
            {logs.map((l) => {
              const n = counts.get(l.rule) ?? 0;
              const on = active?.rule === l.rule;
              return (
                <button
                  key={l.rule}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  disabled={n === 0}
                  onClick={() => setPicked(l.rule)}
                  className={clsx(chip(on), "h-auto min-h-9 py-1")}
                >
                  <span className={on ? "font-medium" : undefined}>{l.name}</span>
                  <span className={clsx("num text-[11.5px]", on ? "text-primary-foreground/80" : "text-muted-foreground")}>
                    {n === 0 ? `No trades on ${symbol} yet` : n === 1 ? "1 trade" : `${n} trades`}
                  </span>
                </button>
              );
            })}
          </div>

          {!active ? (
            <Empty title={`No rule has traded ${symbol} yet.`}>The monthly SIP view still works on this stock.</Empty>
          ) : (
            <>
              <p className="-mt-2 text-[12.5px] text-muted-foreground">
                <span className="font-medium text-foreground">{active.name}</span> looks for {active.why}.
              </p>

              <div className="flex flex-wrap items-end gap-x-6 gap-y-4">
                <div className="flex flex-col gap-1.5">
                  <label htmlFor={amountId} className="eyebrow">
                    Amount (₹)
                  </label>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <input
                      id={amountId}
                      type="number"
                      inputMode="numeric"
                      min={1000}
                      step={1000}
                      value={amountText}
                      onChange={(e) => setAmountText(e.target.value)}
                      className="num h-9 w-32 rounded-md border border-border bg-card px-2.5 text-[13px] text-foreground focus:border-foreground focus:outline-none"
                    />
                    {AMOUNTS.map((a) => (
                      <button
                        key={a}
                        type="button"
                        aria-pressed={amount === a}
                        onClick={() => setAmountText(String(a))}
                        className={clsx(
                          "num h-9 rounded-md border px-2.5 text-[12px] transition-colors duration-150",
                          amount === a ? "border-foreground bg-foreground/5 text-foreground" : "border-border text-muted-foreground hover:border-foreground/30",
                        )}
                      >
                        {money(a)}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex flex-col gap-1.5">
                  <span id={`${amountId}-cost`} className="eyebrow">
                    Cost per trade (buy and sell together)
                  </span>
                  <div role="radiogroup" aria-labelledby={`${amountId}-cost`} className="flex gap-1.5">
                    {COSTS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        role="radio"
                        aria-checked={costPct === c}
                        onClick={() => setCostPct(c)}
                        className={clsx(
                          "num h-9 rounded-md border px-3 text-[12px] transition-colors duration-150",
                          costPct === c ? "border-foreground bg-foreground/5 text-foreground" : "border-border text-muted-foreground hover:border-foreground/30",
                        )}
                      >
                        {c}%
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {result ? (
                <RuleResult symbol={symbol} ruleName={active.name} amount={amount} r={result} />
              ) : (
                <Empty title={amount > 0 ? "No trades to follow here yet." : "Enter an amount to start."} />
              )}

              <p className="text-[11.5px] leading-relaxed text-muted-foreground">
                Uses {active.name}&rsquo;s recorded signals on {symbol}, the same trades as Trade logs. After your cost, before tax. Past results on one
                stock, not a forecast or advice.
                {result && result.summary.slices > 1
                  ? ` Trades overlap here, so the amount is split into ${result.summary.slices} equal parts, one for each trade that can be open at once; gains are not reinvested.`
                  : ""}
              </p>
            </>
          )}
        </>
      ) : (
        <>
          <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
            <div className="flex flex-col gap-1.5">
              <label htmlFor={sipId} className="eyebrow">
                Each month (₹)
              </label>
              <div className="flex flex-wrap items-center gap-1.5">
                <input
                  id={sipId}
                  type="number"
                  inputMode="numeric"
                  step={1000}
                  min={500}
                  value={monthly}
                  onChange={(e) => setMonthly(Math.max(500, Number(e.target.value) || 500))}
                  className="num h-9 w-28 rounded-md border border-border bg-card px-2.5 text-[13px] text-foreground focus:border-foreground focus:outline-none"
                />
                {SIP_AMOUNTS.map((a) => (
                  <button
                    key={a}
                    type="button"
                    aria-pressed={monthly === a}
                    onClick={() => setMonthly(a)}
                    className={clsx(
                      "num h-9 rounded-md border px-2.5 text-[12px] transition-colors duration-150",
                      monthly === a ? "border-foreground bg-foreground/5 text-foreground" : "border-border text-muted-foreground hover:border-foreground/30",
                    )}
                  >
                    {money(a)}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {sip ? (
            <>
              <div className="grid grid-cols-2 gap-x-4 gap-y-4 border-y border-border py-4 sm:grid-cols-4">
                <Figure label="Total put in" sub={`${sip.durationMonths} monthly buys`}>
                  <span className="num">{money(sip.totalInvested)}</span>
                </Figure>
                <Figure label="Worth today" sub={`${sip.totalUnits.toFixed(2)} shares`}>
                  <span className="num">{money(sip.finalValue)}</span>
                </Figure>
                <Figure label="SIP return" sub="Buying a little each month">
                  <Delta value={sip.roiPct} />
                </Figure>
                <Figure label="One lump sum instead" sub={`${money(sip.lumpSumFinalValue)} if bought on day one`}>
                  <Delta value={sip.lumpSumRoiPct} />
                </Figure>
              </div>
              <TableWrap label="Monthly buys">
                <table className="w-full min-w-[420px]">
                  <thead>
                    <tr>
                      <th className={th}>Month</th>
                      <th className={thNum}>Price</th>
                      <th className={thNum}>Shares bought</th>
                      <th className={thNum}>Put in so far</th>
                      <th className={thNum}>Worth</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sip.entries
                      .slice(-8)
                      .reverse()
                      .map((e) => (
                        <tr key={e.date} className={tr}>
                          <td className={td + " num text-muted-foreground"}>{e.date}</td>
                          <td className={tdNum}>{price(e.price)}</td>
                          <td className={tdNum}>{Number(e.units).toFixed(3)}</td>
                          <td className={tdNum}>{money(e.cumulativeInvested)}</td>
                          <td className={tdNum}>{money(e.currentValue)}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </TableWrap>
            </>
          ) : (
            <Empty title="Not enough price history for a SIP yet." />
          )}
          <p className="text-[11.5px] leading-relaxed text-muted-foreground">
            Uses {symbol}&rsquo;s daily closing prices. Before costs and tax. Past results on one stock, not a forecast or advice.
          </p>
        </>
      )}
    </div>
  );
}

function Figure({ label, sub, children }: { label: string; sub: string; children: ReactNode }) {
  return (
    <div>
      <p className="eyebrow">{label}</p>
      <p className="mt-1 text-[17px] font-medium">{children}</p>
      <p className="mt-0.5 text-[11.5px] text-muted-foreground">{sub}</p>
    </div>
  );
}

function RuleResult({ symbol, ruleName, amount, r }: { symbol: string; ruleName: string; amount: number; r: RuleBacktest }) {
  const s = r.summary;
  const total = s.closed + s.open;
  return (
    <>
      <p className="text-[15px] leading-relaxed" data-testid="backtest-headline">
        Following <span className="font-medium">{ruleName}</span> on {symbol} since {date(s.startDay)} turned{" "}
        <span className="num">{money(amount)}</span> into <span className="num font-medium">{money(s.finalValue)}</span> <Delta value={s.totalPct} />. Buying and
        holding: <span className="num">{money(s.holdFinal)}</span> <Delta value={s.holdPct} />.
      </p>

      <div className="grid grid-cols-2 gap-x-4 gap-y-4 border-y border-border py-4 sm:grid-cols-4">
        <Figure
          label="Trades"
          sub={s.closed ? `Made money in ${s.won} of ${s.closed}${s.open ? `, ${s.open} still open` : ""}` : `${s.open} still open`}
        >
          <span className="num">{total}</span>
        </Figure>
        <Figure
          label="Average per trade"
          sub={s.bestPct != null && s.worstPct != null ? `After cost. Best ${pct(s.bestPct, 1)}, worst ${pct(s.worstPct, 1)}` : "After cost, once one closes"}
        >
          <Delta value={s.avgPct} />
        </Figure>
        <Figure label="Biggest fall from a high" sub="Lowest point after the best value so far">
          <Delta value={s.maxDrawdownPct > 0 ? -s.maxDrawdownPct : 0} />
        </Figure>
        <Figure label="Time invested" sub="Share of days money was in a trade">
          <span className="num">{s.investedPct.toFixed(0)}%</span>
        </Figure>
      </div>

      <EquityChart symbol={symbol} ruleName={ruleName} r={r} />

      <details className="group rounded-md border border-border bg-card/50" data-testid="backtest-trades">
        <summary className="flex h-10 cursor-pointer items-center px-3 text-[13px] font-medium">See each trade</summary>
        <div className="px-3 pb-3">
          <TableWrap label="Each trade">
            <table className="w-full min-w-[520px]">
              <thead>
                <tr>
                  <th className={th}>Bullish day</th>
                  <th className={th}>Bearish day</th>
                  <th className={thNum}>Result after cost</th>
                  <th className={thNum}>Value after</th>
                </tr>
              </thead>
              <tbody>
                {[...r.trades].reverse().map((t) => (
                  <tr key={t.id} className={tr}>
                    <td className={td + " num"}>{date(t.entryDay)}</td>
                    <td className={td + " num"}>{t.exitDay ? date(t.exitDay) : <span className="font-sans text-muted-foreground">Still open</span>}</td>
                    <td className={tdNum}>
                      <Delta value={t.resultPct} />
                      {t.open ? <span className="ml-1 font-sans text-[11px] text-muted-foreground">so far</span> : null}
                    </td>
                    <td className={tdNum}>{money(t.valueAfter)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        </div>
      </details>
    </>
  );
}

const W = 640;
const H = 240;
const M = { l: 58, r: 10, t: 18, b: 26 };

/** Two lines on one money axis: following the rule (solid) and buying and holding (dashed), with a crosshair readout. */
function EquityChart({ symbol, ruleName, r }: { symbol: string; ruleName: string; r: RuleBacktest }) {
  const [at, setAt] = useState<number | null>(null);
  const { curve, summary: s } = r;
  const n = curve.length;
  const g = useMemo(() => {
    const vals = curve.flatMap((p) => [p.value, p.hold]);
    const lo = Math.min(...vals);
    const hi = Math.max(...vals);
    const pad = (hi - lo || hi * 0.05 || 1) * 0.08;
    const min = lo - pad;
    const max = hi + pad;
    const iw = W - M.l - M.r;
    const ih = H - M.t - M.b;
    const x = (i: number) => M.l + (n > 1 ? (i / (n - 1)) * iw : 0);
    const y = (v: number) => M.t + ih - ((v - min) / (max - min)) * ih;
    const path = (k: "value" | "hold") => curve.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(p[k]).toFixed(1)}`).join(" ");
    // Round steps (1, 2, 2.5 or 5 x 10^k) so the axis reads ₹95,000 / ₹1.00 L, never ₹97,837.
    const raw = (max - min) / 4;
    const mag = 10 ** Math.floor(Math.log10(raw || 1));
    const step = ([1, 2, 2.5, 5, 10].find((m) => m * mag >= raw) ?? 10) * mag;
    const ticks: number[] = [];
    for (let t = Math.ceil(min / step) * step; t <= max; t += step) ticks.push(t);
    return { iw, x, y, ruleD: path("value"), holdD: path("hold"), ticks, step, max };
  }, [curve, n]);

  const move = (e: PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const vx = ((e.clientX - box.left) / box.width) * W;
    setAt(Math.max(0, Math.min(n - 1, Math.round(((vx - M.l) / g.iw) * (n - 1)))));
  };
  const key = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 10 : 1;
    const cur = at ?? n - 1;
    const next = e.key === "ArrowLeft" ? cur - step : e.key === "ArrowRight" ? cur + step : e.key === "Home" ? 0 : e.key === "End" ? n - 1 : null;
    if (next == null) return;
    e.preventDefault();
    setAt(Math.max(0, Math.min(n - 1, next)));
  };

  const endV = curve[n - 1];
  const ruleAbove = endV.value >= endV.hold;
  const labelY = (v: number, above: boolean) => Math.min(H - M.b - 4, Math.max(M.t + 10, g.y(v) + (above ? -7 : 15)));
  const p = at != null ? curve[at] : null;
  const summary = `Line chart for ${symbol}, ${date(s.startDay)} to ${date(s.endDay)}. Following ${ruleName}: ${money(s.finalValue)}, ${pct(s.totalPct, 1)}. Buying and holding: ${money(s.holdFinal)}, ${pct(s.holdPct, 1)}.`;

  return (
    <div className="flex flex-col gap-2">
      <ul className="flex flex-wrap items-center gap-x-5 gap-y-1 text-[12.5px]" aria-label="Legend">
        <li className="flex items-center gap-2">
          <svg width="22" height="8" aria-hidden>
            <line x1="0" y1="4" x2="22" y2="4" strokeWidth="2.5" style={{ stroke: "var(--series-ours)" }} />
          </svg>
          Following {ruleName}
        </li>
        <li className="flex items-center gap-2">
          <svg width="22" height="8" aria-hidden>
            <line x1="0" y1="4" x2="22" y2="4" strokeWidth="2.5" strokeDasharray="5 3" style={{ stroke: "var(--series-usual)" }} />
          </svg>
          Buying and holding
        </li>
      </ul>

      <div
        role="group"
        aria-label="Chart readout: use the left and right arrow keys to read each day"
        tabIndex={0}
        onKeyDown={key}
        onBlur={() => setAt(null)}
        className="rounded-md outline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-foreground"
      >
        <div className="num flex min-h-[22px] flex-wrap items-center gap-x-4 text-[12px] text-muted-foreground" aria-live="polite">
          {p ? (
            <>
              <span className="text-foreground">{date(p.day)}</span>
              <span>
                Following {ruleName} <span className="text-foreground">{money(p.value)}</span>
              </span>
              <span>
                Holding <span className="text-foreground">{money(p.hold)}</span>
              </span>
            </>
          ) : (
            <span className="font-sans">Hover over the chart, or use the arrow keys, to read a day.</span>
          )}
        </div>
        <svg
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-label={summary}
          className="h-auto w-full touch-pan-y select-none"
          onPointerMove={move}
          onPointerLeave={() => setAt(null)}
        >
          {g.ticks.map((t) => (
            <g key={t}>
              <line x1={M.l} x2={W - M.r} y1={g.y(t)} y2={g.y(t)} className="stroke-border" strokeWidth="1" />
              <text x={M.l - 6} y={g.y(t) + 4} textAnchor="end" className="num fill-muted-foreground" fontSize="10.5">
                {axisRupees(t, g.step, g.max)}
              </text>
            </g>
          ))}
          <text x={M.l} y={H - 6} className="num fill-muted-foreground" fontSize="10.5">
            {date(s.startDay)}
          </text>
          <text x={W - M.r} y={H - 6} textAnchor="end" className="num fill-muted-foreground" fontSize="10.5">
            {date(s.endDay)}
          </text>
          <path d={g.holdD} fill="none" strokeWidth="1.75" strokeDasharray="5 3" strokeLinejoin="round" style={{ stroke: "var(--series-usual)" }} />
          <path d={g.ruleD} fill="none" strokeWidth="2.25" strokeLinejoin="round" style={{ stroke: "var(--series-ours)" }} />
          {/* End labels, written next to where each line finishes */}
          <text x={W - M.r - 4} y={labelY(endV.value, ruleAbove)} textAnchor="end" fontSize="11.5" fontWeight="600" className="num fill-foreground" style={{ paintOrder: "stroke", stroke: "var(--card)", strokeWidth: 3 }}>
            {rupeesCompact(endV.value)}
          </text>
          <text x={W - M.r - 4} y={labelY(endV.hold, !ruleAbove)} textAnchor="end" fontSize="11.5" fontWeight="600" className="num fill-foreground" style={{ paintOrder: "stroke", stroke: "var(--card)", strokeWidth: 3 }}>
            {rupeesCompact(endV.hold)}
          </text>
          {p && at != null ? (
            <g>
              <line x1={g.x(at)} x2={g.x(at)} y1={M.t} y2={H - M.b} className="stroke-foreground" strokeWidth="1" opacity="0.5" />
              <circle cx={g.x(at)} cy={g.y(p.hold)} r="4" strokeWidth="2" className="fill-card" style={{ stroke: "var(--series-usual)" }} />
              <circle cx={g.x(at)} cy={g.y(p.value)} r="4" strokeWidth="2" className="fill-card" style={{ stroke: "var(--series-ours)" }} />
            </g>
          ) : null}
        </svg>
      </div>
    </div>
  );
}

/** One unit for the whole axis (lakh or crore once the top reaches it), with just enough decimals for the step. */
function axisRupees(v: number, step: number, top: number): string {
  const [unit, suffix] = top >= 1e7 ? [1e7, " Cr"] : top >= 1e5 ? [1e5, " L"] : [1, ""];
  const dec = unit === 1 ? 0 : Math.max(0, Math.min(2, Math.ceil(-Math.log10(step / unit) - 1e-9)));
  const n = v / unit;
  return `₹${unit === 1 ? Math.round(n).toLocaleString("en-IN") : n.toFixed(dec)}${suffix}`;
}
