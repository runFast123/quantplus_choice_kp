"use client";

import clsx from "clsx";
import { Panel, TableWrap, td, tdNum, th, thNum, tr } from "@/components/ui/layout";
import { qty } from "@/lib/format";
import { Facts, useResults, whole } from "./shared";

export function MoneyTab() {
  const { view } = useResults();
  const r = view.reserve;
  const d = view.dividends;
  return (
    <div data-testid="wealth-money" className="grid min-w-0 gap-4 lg:grid-cols-3">
      <Panel title="Monthly instalments">
        <TableWrap label="Instalments per year">
          <table className="w-full">
            <thead>
              <tr>
                <th className={th}>Year</th>
                <th className={thNum}>Instalments</th>
                <th className={thNum}>Paid in</th>
              </tr>
            </thead>
            <tbody>
              {view.years.map((y) => (
                <tr key={y.year} className={tr}>
                  <td className={clsx(td, "num")}>{y.year}</td>
                  <td className={tdNum}>{y.instalments}</td>
                  <td className={tdNum}>{whole(y.paidIn)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
      <Panel title="Cash reserve">
        <p className="mb-2 text-[12.5px] leading-5 text-muted-foreground">
          The reserve is a simulation at the return you set ({Number((view.inputs.reserveYield * 100).toFixed(2))}% a year). It is not a real fund.
        </p>
        <Facts
          rows={[
            ["Units bought", qty(r.bought)],
            ["Units sold", qty(r.sold)],
            ["Units added as income", qty(r.credited)],
            ["Whole units held", qty(r.wholeUnits)],
            ["Part unit held", qty(r.fraction)],
            ["Units still building up", qty(r.waiting)],
            ["Income so far", whole(r.income)],
            ["Free cash", whole(view.summary.cash)],
          ]}
        />
      </Panel>
      <Panel title="Dividends">
        <Facts
          rows={[
            ["Received", whole(d.earned)],
            ["Reinvested", whole(d.spent)],
            ["Share of received that was reinvested", d.earned > 0 ? `${((d.spent / d.earned) * 100).toFixed(1)}%` : "n/a"],
            ["Waiting", whole(d.waiting)],
            ["Purchases", qty(d.purchases)],
            ["Shares bought with dividends", qty(d.shares)],
          ]}
        />
      </Panel>
    </div>
  );
}
