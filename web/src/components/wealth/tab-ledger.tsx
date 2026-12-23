"use client";

import { CaretRightIcon, DownloadSimpleIcon } from "@phosphor-icons/react";
import clsx from "clsx";
import { Fragment, useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, FormMessage, Input, Select } from "@/components/ui/field";
import { Panel, TableWrap, td, tdNum, th, thNum, tr } from "@/components/ui/layout";
import { date, price, qty, rupees } from "@/lib/format";
import { TRADE_LABEL, tradesCsv, type TradeKind, type TradeRow } from "@/lib/wealth-report";
import { ClientPager, saveFile, useResults } from "./shared";

const PAGE = 50;
const NONE = { symbol: "", kind: "", from: "", to: "" };

const change = (n: number) => (n === 0 ? "0" : `${n > 0 ? "+" : "−"}${qty(Math.abs(n))}`);

/** Everything about one line that the table has no column for. */
function More({ t }: { t: TradeRow }) {
  const all: [string, string | null][] = [
    ["Signal date", t.signalDate && date(t.signalDate)],
    ["Ex-date", t.exDate && date(t.exDate)],
    ["Dividend dates reinvested", t.exDates.length ? t.exDates.map((d) => date(d)).join(", ") : null],
    ["Ratio", t.ratio],
    ["Shares before", qty(t.sharesBefore)],
    ["Purchase value", t.value === null ? null : rupees(t.value)],
    ["Costs", t.cost === null ? null : rupees(t.cost)],
    ["Closing price that day", t.close === null ? null : `₹${price(t.close)}`],
    ["Dividend per share", t.perShare === null ? null : rupees(t.perShare)],
    ["Shares entitled", t.eligible === null ? null : qty(t.eligible)],
    ["Amount set aside", t.target === null ? null : rupees(t.target)],
    ["Spent on signals so far", rupees(t.signalSpent)],
    ["Dividends reinvested so far", rupees(t.dividendSpent)],
    ["Total invested so far", rupees(t.signalSpent + t.dividendSpent)],
    ["Dividends waiting", rupees(t.dividendCash)],
    ["Note", t.note],
  ];
  return (
    <dl className="sticky left-0 grid max-w-[calc(100vw-4rem)] grid-cols-2 gap-x-4 gap-y-2 whitespace-normal py-2 md:max-w-none md:grid-cols-4">
      {all.filter(([, v]) => v).map(([k, v]) => (
        <div key={k}>
          <dt className="text-[11.5px] text-muted-foreground">{k}</dt>
          <dd className="num text-[12.5px]">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export function LedgerTab() {
  const { view, download, downloading, downloadError } = useResults();
  const [filter, setFilter] = useState(NONE);
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<number | null>(null);
  const [ran, setRan] = useState(view);
  // A new run starts at the first page, and drops a stock filter that no longer applies.
  if (ran !== view) {
    setRan(view);
    setPage(1);
    setOpen(null);
    if (filter.symbol && !view.inputs.symbols.includes(filter.symbol)) setFilter({ ...filter, symbol: "" });
  }

  const rows = view.trades
    .filter((t) => (!filter.symbol || t.symbol === filter.symbol) && (!filter.kind || t.kind === filter.kind) && (!filter.from || t.date >= filter.from) && (!filter.to || t.date <= filter.to))
    .reverse();
  const at = Math.min(page, Math.max(1, Math.ceil(rows.length / PAGE)));
  const set = (patch: Partial<typeof NONE>) => {
    setFilter({ ...filter, ...patch });
    setPage(1);
    setOpen(null);
  };

  return (
    <Panel title="Stock ledger" meta="newest first">
      <div data-testid="wealth-ledger" className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Field label="Stock" htmlFor="ledger-stock">
            <Select id="ledger-stock" value={filter.symbol} onChange={(e) => set({ symbol: e.target.value })}>
              <option value="">All stocks</option>
              {view.stocks.map((s) => <option key={s.symbol} value={s.symbol}>{s.name}</option>)}
            </Select>
          </Field>
          <Field label="Event" htmlFor="ledger-kind">
            <Select id="ledger-kind" value={filter.kind} onChange={(e) => set({ kind: e.target.value })}>
              <option value="">All events</option>
              {(Object.keys(TRADE_LABEL) as TradeKind[]).map((k) => <option key={k} value={k}>{TRADE_LABEL[k]}</option>)}
            </Select>
          </Field>
          <Field label="From date" htmlFor="ledger-from">
            <Input id="ledger-from" type="date" className="num" value={filter.from} onChange={(e) => set({ from: e.target.value })} />
          </Field>
          <Field label="To date" htmlFor="ledger-to">
            <Input id="ledger-to" type="date" className="num" value={filter.to} onChange={(e) => set({ to: e.target.value })} />
          </Field>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="secondary" size="sm" disabled={downloading === "trades"} onClick={() => download("trades")}>
            <DownloadSimpleIcon size={14} aria-hidden /> Download all
          </Button>
          <Button type="button" variant="secondary" size="sm" disabled={!rows.length} onClick={() => saveFile(new Blob([`\uFEFF${tradesCsv([...rows].reverse())}`], { type: "text/csv;charset=utf-8" }), "quantgrowth-trades-filtered.csv")}>
            <DownloadSimpleIcon size={14} aria-hidden /> Download filtered rows
          </Button>
        </div>
        <FormMessage state={{ error: downloadError ?? undefined }} />
        {rows.length === 0 ? (
          <p className="text-[13px] text-muted-foreground">{view.trades.length ? "No rows match these filters." : "Nothing happened to these stocks between those dates."}</p>
        ) : (
          <TableWrap label="Stock ledger">
            <table className="w-full">
              <thead>
                <tr>
                  <th className={th}>Date</th>
                  <th className={th}>Stock</th>
                  <th className={th}>Event</th>
                  <th className={thNum}>Shares change</th>
                  <th className={thNum}>Shares after</th>
                  <th className={thNum}>Price</th>
                  <th className={thNum}>Spent or received</th>
                  <th className={thNum}>Holding value</th>
                </tr>
              </thead>
              <tbody>
                {rows.slice((at - 1) * PAGE, at * PAGE).map((t) => (
                  <Fragment key={t.n}>
                    <tr className={tr}>
                      <td className={td}>
                        <button
                          type="button"
                          aria-expanded={open === t.n}
                          onClick={() => setOpen(open === t.n ? null : t.n)}
                          className="num flex items-center gap-1.5 rounded py-1 focus-visible:outline-2 focus-visible:outline-ring"
                        >
                          <CaretRightIcon size={11} aria-hidden className={clsx("transition-transform motion-reduce:transition-none", open === t.n && "rotate-90")} />
                          {date(t.date)}
                          <span className="sr-only">, more about this line</span>
                        </button>
                      </td>
                      <td className={clsx(td, "max-w-32 truncate md:max-w-52")} title={t.name}>{t.name}</td>
                      <td className={td}>{TRADE_LABEL[t.kind]}</td>
                      <td className={tdNum}>{change(t.change)}</td>
                      <td className={tdNum}>{qty(t.sharesAfter)}</td>
                      <td className={tdNum}>{price(t.price)}</td>
                      <td className={tdNum}>{t.spent !== null ? `${rupees(t.spent)} spent` : t.dividend !== null ? `${rupees(t.dividend)} received` : "—"}</td>
                      <td className={tdNum}>{rupees(t.holdingValue)}</td>
                    </tr>
                    {open === t.n ? (
                      <tr className="bg-foreground/[0.035]">
                        <td colSpan={8} className="px-3">
                          <More t={t} />
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </TableWrap>
        )}
        <ClientPager page={at} pageSize={PAGE} total={rows.length} onPage={(p) => { setPage(p); setOpen(null); }} />
      </div>
    </Panel>
  );
}
