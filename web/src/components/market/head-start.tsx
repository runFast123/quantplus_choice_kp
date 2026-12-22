import clsx from "clsx";
import { Delta, RangeBar } from "@/components/ui/data";
import { InfoTip } from "@/components/ui/info-tip";
import { TableWrap, td, tdNum, th, thNum, tr } from "@/components/ui/layout";
import { price } from "@/lib/format";
import { BANDS, PERIODS, rowsFor, stageOf, summaryOf } from "@/lib/head-start";
import type { RuleKey } from "@/lib/rules";

/**
 * "Am I too late?" on the stock page: where today's price stands against its 1-year low, and how each closed-trade
 * rule performed when starting from this stage in 2007–Aug 2026 PIT-top-300 testing (0.5% closed trade cost).
 * Entry-only rules (Structural Momentum, Momentum Revival) have no closing trade so they are excluded here. Past
 * results, never a forecast.
 */
export function HeadStart({
  lastPrice,
  low,
  high,
  liveKeys,
}: {
  lastPrice: number | null;
  low: number | null;
  high: number | null;
  liveKeys?: readonly RuleKey[];
}) {
  const stage = stageOf(lastPrice, low, high);
  if (!stage) return <p className="text-[13px] text-muted-foreground">Needs a year of prices for this stock.</p>;

  const rows = rowsFor(stage.band, liveKeys);
  const bandLabel = BANDS.find((b) => b.key === stage.band)?.label ?? stage.band;

  return (
    <div className="flex flex-col gap-4">
      <div>
        <p className="text-[14px] leading-6">
          <strong className="num font-semibold">{Math.round(stage.run * 100)}%</strong> above its 1-year low, {stage.where} of its range.
        </p>
        <div className="mt-3 max-w-[420px]">
          <RangeBar low={low} high={high} value={lastPrice} />
          <span className="num mt-1.5 flex justify-between text-[11.5px] text-muted-foreground">
            <span>1-year low ₹{price(low)}</span>
            <span>high ₹{price(high)}</span>
          </span>
        </div>
      </div>

      {rows.length ? (
        <div className="rounded-md border border-border p-3">
          <p className="eyebrow mb-2 flex items-center gap-1">
            In testing from {bandLabel}
            <InfoTip label="About the stage comparison" className="-my-1">
              Closed trades after 0.5% round-trip cost, from each year&apos;s top 300 traded NSE stocks (surviving 500 equities,
              Jan 2007 – Aug 2026; periods split 2019–23 and 2024–Aug 2026). Entry-only rules have no closing trade and are
              omitted; Trend Strength keeps rising winners open until its un-trailed safety level breaks. Past results, not a
              forecast or advice.
            </InfoTip>
          </p>
          <TableWrap label={`Tested trades starting ${bandLabel}`}>
            <table className="w-full text-[12.5px] max-sm:[&_td]:px-1 max-sm:[&_th]:whitespace-normal max-sm:[&_th]:px-1">
              <thead>
                <tr>
                  <th className={th}>Rule</th>
                  <th className={clsx(thNum, "max-sm:hidden")}>Trades (20y)</th>
                  {PERIODS.map((p) => (
                    <th key={p.key} className={thNum}>
                      {p.short} med
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.rule} className={tr}>
                    <td className={clsx(td, "font-medium max-sm:whitespace-normal")}>{r.name}</td>
                    <td className={clsx(tdNum, "max-sm:hidden")}>{r.band.n.toLocaleString("en-IN")}</td>
                    {PERIODS.map((p, idx) => {
                      const st = r.periods[idx]?.band;
                      return (
                        <td key={p.key} className={tdNum}>
                          {st?.median != null ? <Delta value={st.median} /> : "—"}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
          <p className="mt-2.5 text-[12.5px] leading-5 text-muted-foreground">{summaryOf(rows)}</p>
        </div>
      ) : null}
    </div>
  );
}
