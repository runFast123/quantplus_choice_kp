import { RangeBar } from "@/components/ui/data";
import { price } from "@/lib/format";
import { stageOf } from "@/lib/head-start";

/**
 * "Am I too late?" on the stock page: where today's price stands against its 1-year low, the tested answer (a stock
 * that had already risen was not a worse buy for the rules with a tested record, research/strategies/head_start.py).
 * The ₹10 lakh comparison of our trend signals is not shown since migration 77 (ADR-086): four of the five trend rules
 * were rewritten and their old record no longer describes them. Past results, never a forecast.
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
          In testing, Apex, Recoil and Springboard did no worse on stocks that had already risen: for most of them the average
          trade was higher the further the stock was above its 1-year low. Vanguard, Bedrock, Phoenix and Voyager are not yet tested on their current definitions.
        </p>
      </div>
    </div>
  );
}
