"use client";

import { ChartLineUpIcon } from "@phosphor-icons/react";
import clsx from "clsx";
import { useState } from "react";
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

/**
 * The stock page's Trade logs (ADR-082): one rule at a time, every trade it took on this stock with its result, how
 * high the price rose after the signal and how low it went. The rule follows the chart's choice both ways
 * (chart-selection.ts); "See on chart" opens a trade on the chart, with its journey and "What usually happens next?" under it.
 */
export function TradeLogs({ symbol, logs, initialRule }: { symbol: string; logs: RuleLog[]; initialRule: string }) {
  const selection = useChartSelection(symbol);
  const [picked, setPicked] = useState(initialRule);
  const [all, setAll] = useState(false);
  const active = logs.find((l) => l.rule === selection.rule) ?? logs.find((l) => l.rule === picked) ?? logs[0];
  if (!active) return <Empty title="No rule trades yet." />;
  const names = milestoneNames(active.rule);
  const rows = all ? active.rows : active.rows.slice(0, SHOW);
  const s = active.summary;

  const choose = (rule: string) => {
    setPicked(rule);
    setAll(false);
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
          {/* The record in four numbers: closed trades only, open ones counted apart */}
          <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-border bg-border sm:grid-cols-4" data-testid="trade-log-summary">
            <Figure label="Closed trades" value={<span className="num">{s.closed}</span>} sub={s.open ? `${s.open} still open` : undefined} />
            <Figure
              label="Made money"
              value={
                s.closed ? (
                  <span className="num">
                    {s.won} <span className="text-muted-foreground">of {s.closed}</span>
                  </span>
                ) : (
                  "—"
                )
              }
            />
            <Figure label="Average result" value={s.avgPct != null ? <Delta value={s.avgPct} /> : "—"} sub={s.bestPct != null && s.worstPct != null ? <BestWorst best={s.bestPct} worst={s.worstPct} /> : undefined} />
            <Figure label="Average high after signal" value={s.avgPeakPct != null ? <Delta value={s.avgPeakPct} /> : "—"} sub="the most it rose, on average" />
          </dl>

          {/* Phones: one card per trade */}
          <ul className="flex flex-col gap-2 sm:hidden" data-testid="trade-log-cards">
            {rows.map((r) => (
              <li key={r.id} className="rounded-lg border border-border bg-card p-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 text-[12.5px] leading-5">
                    <p>
                      <span className="text-gain">▲ {BULLISH}</span> <span className="num">{date(r.signalDay)}</span>
                      {r.entryPrice != null ? <span className="num text-muted-foreground"> · ₹{price(r.entryPrice)}</span> : null}
                    </p>
                    <p>
                      {r.open ? (
                        <span className="text-muted-foreground">Still open</span>
                      ) : r.exitDay ? (
                        <>
                          <span className="text-loss">▼ {BEARISH}</span> <span className="num">{date(r.exitDay)}</span>
                          {r.exitPrice != null ? <span className="num text-muted-foreground"> · ₹{price(r.exitPrice)}</span> : null}
                        </>
                      ) : (
                        <span className="text-muted-foreground">No close recorded</span>
                      )}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-[11px] text-muted-foreground">{r.open ? "Now" : "Result"}</p>
                    {r.resultPct != null ? <Delta value={r.resultPct} className="text-[14px] font-medium" /> : <span className="text-muted-foreground">—</span>}
                  </div>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border/70 pt-2 text-[12px] text-muted-foreground">
                  <span>
                    High <Delta value={r.peakPct} className="text-[12px]" />
                  </span>
                  <span>
                    Low <Delta value={r.lowPct} className="text-[12px]" />
                  </span>
                  {r.sessions != null ? <span className="num">{r.sessions} sessions</span> : null}
                  {r.milestone ? <MilestoneChip name={r.milestone} /> : null}
                  <button type="button" onClick={() => seeOnChart(r)} className="ml-auto inline-flex items-center gap-1 text-foreground underline-offset-4 hover:underline">
                    <ChartLineUpIcon size={13} aria-hidden /> See on chart
                  </button>
                </div>
              </li>
            ))}
          </ul>

          <div className="hidden sm:block">
            <TableWrap label={`${active.name} trades on ${symbol}`}>
              <table className="w-full min-w-[760px]" data-testid="trade-log-table">
                <thead>
                  <tr>
                    <th className={th}>{BULLISH} signal</th>
                    <th className={th}>{BEARISH} signal</th>
                    <th className={thNum}>Result</th>
                    <th className={thNum}>Highest after</th>
                    <th className={thNum}>Lowest after</th>
                    <th className={thNum}>Sessions</th>
                    <th className={th}>Closed by</th>
                    <th className={th}>
                      <span className="sr-only">Chart</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id} className={tr}>
                      <td className={td}>
                        <span className="num">{date(r.signalDay)}</span>
                        {r.entryPrice != null ? <span className="num block text-[11.5px] text-muted-foreground">entry ₹{price(r.entryPrice)}</span> : null}
                      </td>
                      <td className={td}>
                        {r.open ? (
                          <span className="rounded-[4px] bg-foreground/[0.06] px-1.5 py-0.5 text-[11.5px] font-medium">Still open</span>
                        ) : r.exitDay ? (
                          <>
                            <span className="num">{date(r.exitDay)}</span>
                            {r.exitPrice != null ? <span className="num block text-[11.5px] text-muted-foreground">₹{price(r.exitPrice)}</span> : null}
                          </>
                        ) : (
                          <span className="text-muted-foreground">No close recorded</span>
                        )}
                      </td>
                      <td className={tdNum}>
                        {r.resultPct != null ? (
                          <>
                            <Delta value={r.resultPct} className="font-medium" />
                            {r.open ? <span className="block text-[11px] text-muted-foreground">so far</span> : null}
                          </>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className={tdNum}>
                        <Delta value={r.peakPct} />
                        {r.milestone ? (
                          <span className="mt-0.5 flex justify-end">
                            <MilestoneChip name={r.milestone} />
                          </span>
                        ) : null}
                      </td>
                      <td className={tdNum}>
                        <Delta value={r.lowPct} />
                      </td>
                      <td className={tdNum}>{r.sessions ?? "—"}</td>
                      <td className={td + " text-muted-foreground"}>{r.reason ?? (r.open ? "—" : "")}</td>
                      <td className={td}>
                        <button
                          type="button"
                          onClick={() => seeOnChart(r)}
                          aria-label={`See the ${date(r.signalDay)} trade on the chart`}
                          title="See it on the chart, with what usually happens next"
                          className="inline-flex h-7 items-center gap-1 rounded-md border border-border px-2 text-[12px] transition-colors duration-150 hover:bg-foreground/[0.05]"
                        >
                          <ChartLineUpIcon size={13} aria-hidden /> Chart
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          </div>

          {active.rows.length > SHOW ? (
            <button type="button" onClick={() => setAll((v) => !v)} className="w-fit text-[12.5px] text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
              {all ? "Show fewer" : `Show all ${active.rows.length} trades`}
            </button>
          ) : null}

          <p className="text-[11.5px] leading-5 text-muted-foreground">
            Before costs. The entry is the price the rule entered at; the highest and lowest prices are counted from the entry to the
            close. {active.name}&apos;s milestones mark how high the price went: {names[0]} +{MILESTONE_STEPS[0]}%, {names[1]} +{MILESTONE_STEPS[1]}%,{" "}
            {names[2]} +{MILESTONE_STEPS[2]}%. A few trades on one stock say little about a rule. Research on past signals, not advice.
          </p>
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

function BestWorst({ best, worst }: { best: number; worst: number }) {
  return (
    <span className="num">
      best <Delta value={best} className="text-[11.5px]" showGlyph={false} /> · worst <Delta value={worst} className="text-[11.5px]" showGlyph={false} />
    </span>
  );
}

function MilestoneChip({ name }: { name: string }) {
  return <span className="rounded-[4px] bg-gain-soft px-1.5 py-0.5 text-[10.5px] font-medium text-gain">{name}</span>;
}
