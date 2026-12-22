"use client";

import { CaretDownIcon, ChartLineUpIcon } from "@phosphor-icons/react";
import clsx from "clsx";
import { Fragment, useState } from "react";
import { focusTrade, selectRule, useChartSelection } from "@/components/charts/chart-selection";
import { Delta } from "@/components/ui/data";
import { Empty, TableWrap, td, tdNum, th, thNum, tr } from "@/components/ui/layout";
import { date, price } from "@/lib/format";
import { BEARISH, BULLISH, MILESTONE_STEPS, milestoneNames } from "@/lib/signal-words";
import type { TradeLogRow, TradeLogSummary } from "@/lib/trade-log";

export interface RuleLog {
  rule: string;
  name: string;
  why: string;
  rows: TradeLogRow[];
  summary: TradeLogSummary;
}

const SHOW = 12;
/** On a phone the four columns must fit without sliding sideways. */
const tight = " max-sm:px-1.5 max-sm:text-[12px]";
const iconButton = "grid size-8 place-items-center rounded-md text-muted-foreground transition-colors duration-150 hover:bg-foreground/[0.06] hover:text-foreground";

/**
 * The stock page's Trade logs (ADR-082): one rule at a time, every trade it took on this stock: when it turned bullish
 * and bearish, and the result. A row opens to show its prices, how high and low it went and why it closed. The rule
 * follows the chart's choice both ways (chart-selection.ts); the chart button opens the trade on the chart.
 */
export function TradeLogs({ symbol, logs, initialRule }: { symbol: string; logs: RuleLog[]; initialRule: string }) {
  const selection = useChartSelection(symbol);
  const [picked, setPicked] = useState(initialRule);
  const [all, setAll] = useState(false);
  const [openRow, setOpenRow] = useState<number | null>(null);
  const active = logs.find((l) => l.rule === selection.rule) ?? logs.find((l) => l.rule === picked) ?? logs[0];
  if (!active) return <Empty title="No rule trades yet." />;
  const names = milestoneNames(active.rule);
  const rows = all ? active.rows : active.rows.slice(0, SHOW);
  const s = active.summary;

  const choose = (rule: string) => {
    setPicked(rule);
    setAll(false);
    setOpenRow(null);
    selectRule(symbol, rule);
  };
  const seeOnChart = (r: TradeLogRow) =>
    focusTrade(symbol, r.strategy, r.signalTs, r.journey ? { journey: r.journey, ruleName: active.name, why: active.why, open: r.open, signalDay: r.signalDay } : null);

  return (
    <div className="flex flex-col gap-4" data-testid="trade-logs">
      {/* Which rule: one row of choices, scrolling sideways on a phone */}
      <div role="radiogroup" aria-label="Rule" className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1 [scrollbar-width:thin]">
        {logs.map((l) => (
          <button
            key={l.rule}
            type="button"
            role="radio"
            aria-checked={l.rule === active.rule}
            onClick={() => choose(l.rule)}
            className={clsx(
              "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[12.5px] transition-colors duration-150",
              l.rule === active.rule ? "border-primary bg-primary font-medium text-primary-foreground" : "border-border bg-card hover:bg-foreground/[0.05]",
            )}
          >
            {l.name}
            <span className={clsx("num text-[11.5px]", l.rule === active.rule ? "text-primary-foreground/80" : "text-muted-foreground")}>{l.rows.length}</span>
          </button>
        ))}
      </div>

      <p className="-mt-1 text-[12.5px] text-muted-foreground">
        <span className="font-medium text-foreground">{active.name}</span> looks for {active.why}.
      </p>

      {active.rows.length === 0 ? (
        <Empty title={`No ${active.name} trades on ${symbol} yet.`}>Its trades show here once it gives a bullish signal on this stock.</Empty>
      ) : (
        <>
          {/* The record in three numbers: closed trades only, open ones counted apart */}
          <dl className="grid grid-cols-3 gap-px overflow-hidden rounded-lg border border-border bg-border" data-testid="trade-log-summary">
            <Figure label="Trades" value={<span className="num">{active.rows.length}</span>} sub={s.open ? `${s.open} still open` : undefined} />
            <Figure label="Made money" value={s.closed ? <span className="num">{s.won} of {s.closed}</span> : "—"} />
            <Figure label="Average result" value={s.avgPct != null ? <Delta value={s.avgPct} /> : "—"} />
          </dl>

          {/* One row per trade; a row opens to show the rest */}
          <TableWrap label={`${active.name} trades on ${symbol}`}>
            <table className="w-full" data-testid="trade-log-table">
              <thead>
                <tr>
                  <th className={th + tight}>{BULLISH}</th>
                  <th className={th + tight}>{BEARISH}</th>
                  <th className={thNum + tight}>Result</th>
                  <th className={th}>
                    <span className="sr-only">More</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const shown = openRow === r.id;
                  return (
                    <Fragment key={r.id}>
                      <tr className={tr}>
                        <td className={td + " num whitespace-nowrap" + tight}>{date(r.signalDay)}</td>
                        <td className={td + " num whitespace-nowrap" + tight}>{r.open ? <span className="font-sans text-muted-foreground">Still open</span> : r.exitDay ? date(r.exitDay) : "—"}</td>
                        <td className={tdNum + tight}>{r.resultPct != null ? <Delta value={r.resultPct} className="font-medium" /> : "—"}</td>
                        <td className={td + tight}>
                          <span className="flex justify-end gap-1">
                            <button type="button" onClick={() => seeOnChart(r)} aria-label={`See the ${date(r.signalDay)} trade on the chart`} title="See on the chart" className={iconButton + " max-sm:hidden"}>
                              <ChartLineUpIcon size={14} aria-hidden />
                            </button>
                            <button
                              type="button"
                              onClick={() => setOpenRow(shown ? null : r.id)}
                              aria-expanded={shown}
                              aria-label={`Details of the ${date(r.signalDay)} trade`}
                              title="Details"
                              className={iconButton}
                            >
                              <CaretDownIcon size={13} aria-hidden className={clsx("transition-transform duration-150", shown && "rotate-180")} />
                            </button>
                          </span>
                        </td>
                      </tr>
                      {shown ? (
                        <tr data-testid="trade-log-detail">
                          <td colSpan={4} className="border-b border-border/60 bg-foreground/[0.02] px-3 py-3">
                            <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-[12.5px] sm:grid-cols-3">
                              <Detail label="Price at entry">{r.entryPrice != null ? <span className="num">₹{price(r.entryPrice)}</span> : "—"}</Detail>
                              <Detail label={r.open ? "Price now" : "Price at close"}>
                                {r.exitPrice != null ? <span className="num">₹{price(r.exitPrice)}</span> : r.open && r.journey ? <span className="num">₹{price(r.journey.nowPrice)}</span> : "—"}
                              </Detail>
                              <Detail label="Trading days">{r.sessions != null ? <span className="num">{r.sessions}</span> : "—"}</Detail>
                              <Detail label="Highest it went">{r.peakPct != null ? <Delta value={r.peakPct} /> : "—"}</Detail>
                              <Detail label="Lowest it went">{r.lowPct != null ? <Delta value={r.lowPct} /> : "—"}</Detail>
                              {r.reason ? <Detail label="Why it closed">{r.reason}</Detail> : null}
                              {r.milestone ? (
                                <Detail label="Milestone reached">
                                  {r.milestone}
                                  <span className="num text-muted-foreground"> +{MILESTONE_STEPS[names.indexOf(r.milestone)]}%</span>
                                </Detail>
                              ) : null}
                            </dl>
                            <button type="button" onClick={() => seeOnChart(r)} className="mt-3 inline-flex h-8 items-center gap-1.5 rounded-md border border-border px-2.5 text-[12.5px] sm:hidden">
                              <ChartLineUpIcon size={14} aria-hidden /> See on chart
                            </button>
                          </td>
                        </tr>
                      ) : null}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </TableWrap>

          {active.rows.length > SHOW ? (
            <button type="button" onClick={() => setAll((v) => !v)} className="w-fit text-[12.5px] text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
              {all ? "Show fewer" : `Show all ${active.rows.length} trades`}
            </button>
          ) : null}

          <p className="text-[11.5px] text-muted-foreground">Past signals, before costs. Research, not advice.</p>
        </>
      )}
    </div>
  );
}

function Figure({ label, value, sub }: { label: string; value: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 bg-card p-3">
      <dt className="text-[12px] text-muted-foreground">{label}</dt>
      <dd className="text-[18px] leading-7">{value}</dd>
      {sub ? <dd className="text-[11.5px] text-muted-foreground">{sub}</dd> : null}
    </div>
  );
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-[11.5px] text-muted-foreground">{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}
