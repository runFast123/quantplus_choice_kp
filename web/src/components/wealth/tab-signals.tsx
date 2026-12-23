"use client";

import clsx from "clsx";
import { useState } from "react";
import { Delta } from "@/components/ui/data";
import { Field, Select } from "@/components/ui/field";
import { Panel, TableWrap, td, tdNum, th, thNum, tr } from "@/components/ui/layout";
import { date, pct } from "@/lib/format";
import { CYCLE_LABEL } from "@/lib/wealth-report";
import { ClientPager, Figure, useResults } from "./shared";

const PAGE = 50;

export function SignalsTab() {
  const { view, choose } = useResults();
  const seeOnChart = (stock: string, signalDate: string) => {
    choose(stock, signalDate, true);
    const chart = document.getElementById("signal-chart");
    chart?.focus({ preventScroll: true });
    chart?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
  };
  const [symbol, setSymbol] = useState("");
  const [page, setPage] = useState(1);
  const picked = view.inputs.symbols.includes(symbol) ? symbol : "";
  const stats = (picked && view.signals.perStock.find((s) => s.symbol === picked)) || view.signals.all;
  const rows = view.signals.cycles.filter((c) => !picked || c.symbol === picked).sort((a, b) => b.signalDate.localeCompare(a.signalDate));
  const at = Math.min(page, Math.max(1, Math.ceil(rows.length / PAGE)));

  return (
    <Panel title="Signals and what followed">
      <div data-testid="wealth-signals" className="flex flex-col gap-5">
        <p className="max-w-2xl text-[13px] leading-5 text-muted-foreground">
          Every bullish signal between your dates is shown, whether or not there was money for it. Each one is followed from the next day&apos;s opening price until the stock&apos;s next signal, which is where the result at the end is read. The highest rise is the best moment in between, not a profit anyone would have made. Signals still running are left out of the figures.
        </p>
        <Field label="Stock" htmlFor="signals-stock" className="max-w-xs">
          <Select id="signals-stock" value={picked} onChange={(e) => { setSymbol(e.target.value); setPage(1); }}>
            <option value="">All chosen stocks</option>
            {view.signals.perStock.map((s) => <option key={s.symbol} value={s.symbol}>{s.name}</option>)}
          </Select>
        </Field>
        <dl className="grid grid-cols-3 gap-4">
          <Figure label="Signals">{stats.signals}</Figure>
          <Figure label="Completed">{stats.completed}</Figure>
          <Figure label="Median highest rise">{stats.medianPeakPct === null ? "n/a" : pct(stats.medianPeakPct, 1)}</Figure>
        </dl>
        {stats.completed ? (
          <div>
            <h3 className="mb-2 text-[13px] font-medium">How many completed signals rose at least this much at some point</h3>
            <ul className="flex max-w-xl flex-col gap-1.5">
              {stats.reached.map((r) => (
                <li key={r.target} className="grid grid-cols-[3.5rem_1fr_6.5rem] items-center gap-2 text-[12.5px]">
                  <span className="num">+{r.target}%</span>
                  <span aria-hidden className="h-2 rounded-full bg-foreground/[0.07]">
                    <span className="block h-full rounded-full bg-foreground/75" style={{ width: `${r.pct ?? 0}%` }} />
                  </span>
                  <span className="num text-right text-muted-foreground">
                    {Math.round(((r.pct ?? 0) / 100) * stats.completed)} of {stats.completed}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {rows.length === 0 ? (
          <p className="text-[13px] text-muted-foreground">There are no signals between these dates.</p>
        ) : (
          <TableWrap label="Signals">
            <table className="w-full">
              <thead>
                <tr>
                  <th className={th}>Signal date</th>
                  <th className={th}>Chart</th>
                  <th className={th}>Stock</th>
                  <th className={th}>Entry date</th>
                  <th className={thNum}>Highest rise</th>
                  <th className={th}>Highest on</th>
                  <th className={thNum}>Trading days to it</th>
                  <th className={thNum}>Deepest fall</th>
                  <th className={thNum}>Result at the end</th>
                  <th className={th}>Status</th>
                </tr>
              </thead>
              <tbody>
                {rows.slice((at - 1) * PAGE, at * PAGE).map((c) => (
                  <tr key={`${c.symbol}-${c.signalDate}`} className={tr}>
                    <td className={clsx(td, "num")}>{date(c.signalDate)}</td>
                    <td className={td}>
                      <button type="button" onClick={() => seeOnChart(c.symbol, c.signalDate)} className="relative rounded text-[12.5px] underline underline-offset-2 hover:text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring">
                        See on chart
                        <span className="sr-only">: {c.name}, {date(c.signalDate)}</span>
                      </button>
                    </td>
                    <td className={clsx(td, "max-w-32 truncate md:max-w-52")} title={c.name}>{c.name}</td>
                    <td className={clsx(td, "num")}>{date(c.entryDate)}</td>
                    <td className={tdNum}><Delta value={c.peakUpsidePct} /></td>
                    <td className={clsx(td, "num")}>{date(c.peakDate)}</td>
                    <td className={tdNum}>{c.daysToPeak ?? "—"}</td>
                    <td className={tdNum}><Delta value={c.downsidePct} /></td>
                    <td className={tdNum}><Delta value={c.closeReturnPct} /></td>
                    <td className={td}>{CYCLE_LABEL[c.status]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        )}
        <ClientPager page={at} pageSize={PAGE} total={rows.length} onPage={setPage} />
      </div>
    </Panel>
  );
}
