"use client";

import clsx from "clsx";
import { Panel, TableWrap, td, tdNum, th, thNum, tr } from "@/components/ui/layout";
import { date, price, qty } from "@/lib/format";
import { useResults, whole } from "./shared";

export function StocksTab() {
  const { view } = useResults();
  const rows = view.stocks;
  const total = (f: (r: (typeof rows)[number]) => number) => rows.reduce((a, r) => a + f(r), 0);
  const value = rows.some((r) => r.value === null) ? null : total((r) => r.value!);
  return (
    <Panel title="Stocks">
      <div data-testid="wealth-stocks" className="flex flex-col gap-3">
        <TableWrap label="Stocks">
          <table className="w-full">
            <thead>
              <tr>
                <th className={th}>Stock</th>
                <th className={thNum}>Spent on signals</th>
                <th className={thNum}>Dividends reinvested</th>
                <th className={thNum}>Total invested</th>
                <th className={thNum}>Shares</th>
                <th className={thNum}>Price</th>
                <th className={thNum}>Value</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.symbol} className={tr}>
                  <td className={td}>{r.name}</td>
                  <td className={tdNum}>{whole(r.signalSpent)}</td>
                  <td className={tdNum}>{whole(r.dividendSpent)}</td>
                  <td className={tdNum}>{whole(r.invested)}</td>
                  <td className={tdNum}>{qty(r.shares)}</td>
                  <td className={clsx(tdNum, "py-1.5")}>
                    {r.status === "none" ? (
                      <span className="text-muted-foreground">no shares</span>
                    ) : (
                      <>
                        {price(r.mark)}
                        <span className="block text-[11px] text-muted-foreground">
                          {date(r.markDate)}
                          {r.status === "stale" ? " · older price" : ""}
                        </span>
                      </>
                    )}
                  </td>
                  <td className={tdNum}>{whole(r.value)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-border font-medium">
                <th scope="row" className={clsx(td, "text-left")}>Total</th>
                <td className={tdNum}>{whole(total((r) => r.signalSpent))}</td>
                <td className={tdNum}>{whole(total((r) => r.dividendSpent))}</td>
                <td className={tdNum}>{whole(total((r) => r.invested))}</td>
                <td className={tdNum} />
                <td className={tdNum} />
                <td className={tdNum}>{whole(value)}</td>
              </tr>
            </tfoot>
          </table>
        </TableWrap>
        <p className="text-[12.5px] text-muted-foreground">
          Dividends received: <span className="num text-foreground">{whole(view.dividends.earned)}</span>. Waiting to be reinvested:{" "}
          <span className="num text-foreground">{whole(view.dividends.waiting)}</span>.
        </p>
      </div>
    </Panel>
  );
}
