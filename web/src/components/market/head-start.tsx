import clsx from "clsx";
import { RangeBar } from "@/components/ui/data";
import { InfoTip } from "@/components/ui/info-tip";
import { price } from "@/lib/format";
import { SAME_MONEY, stageOf } from "@/lib/head-start";

/**
 * "Am I too late?" on the stock page: where today's price stands against its 1-year low, the tested answer (a stock
 * that had already risen was not a worse buy for our signals, research/strategies/head_start.py), and the same ₹10 lakh
 * following our trend signals against the plain indicators other chart sites show (portfolio_plain.py). Past results,
 * never a forecast.
 */
export function HeadStart({ lastPrice, low, high }: { lastPrice: number | null; low: number | null; high: number | null }) {
  const stage = stageOf(lastPrice, low, high);
  if (!stage) return <p className="text-[13px] text-muted-foreground">Needs a year of prices for this stock.</p>;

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

      <div className="rounded-md border border-border p-3">
        <p className="text-[14px] font-medium">Not by itself.</p>
        <p className="mt-0.5 text-[13px] leading-5 text-muted-foreground">
          In testing, our signals did no worse on stocks that had already risen: for most of them the average trade was higher the
          further the stock was above its 1-year low.
        </p>
      </div>

      <div data-testid="same-money">
        <p className="eyebrow mb-2 flex items-center gap-1">
          ₹10 lakh, followed the same way
          <InfoTip label="How this was tested" className="-my-1">
            The same ₹10 lakh in 10 equal slots, each year&apos;s 300 most traded NSE stocks, after 0.5% costs a round trip. Our
            trend signals are the five trend rules together; the others are the plain indicators chart sites show, entered and
            closed the textbook way. Worst falls: ours −24.5% and −23.6%; Nifty 50 −38.4% and −15.8%. Past results, not a forecast
            or advice.
          </InfoTip>
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          {SAME_MONEY.periods.map((period, p) => {
            const max = Math.max(...SAME_MONEY.rows.map((r) => r.end[p])); // each period on its own scale
            return (
            <div key={period} className="min-w-0">
              <p className="mb-1.5 text-[12px] text-muted-foreground">{period}</p>
              <ul className="flex flex-col gap-1.5">
                {SAME_MONEY.rows.map((r) => (
                  <li key={r.key} className="grid grid-cols-[minmax(0,9.5rem)_1fr_auto] items-center gap-2 text-[12.5px]">
                    <span className={clsx("truncate", r.key === "ours" ? "font-medium text-foreground" : "text-muted-foreground")}>{r.name}</span>
                    <span className="h-2 rounded-full bg-foreground/[0.06]" aria-hidden>
                      <span
                        className={clsx("block h-2 rounded-full", r.key === "ours" ? "bg-foreground" : "bg-foreground/30")}
                        style={{ width: `${(100 * r.end[p]) / max}%` }}
                      />
                    </span>
                    <span className={clsx("num text-right", r.key === "ours" && "font-semibold")}>₹{r.end[p].toFixed(1)} L</span>
                  </li>
                ))}
              </ul>
            </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
