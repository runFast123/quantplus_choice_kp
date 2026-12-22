"use client";

import { Delta } from "@/components/ui/data";
import { InfoTip } from "@/components/ui/info-tip";
import { date, rupees, rupeesCompact } from "@/lib/format";
import { Figure, Money, useResults } from "./shared";
import { WealthChart } from "./wealth-chart";

/** The plan's result in one sentence, one chart and five figures. */
export function Answer() {
  const { view } = useResults();
  const s = view.summary;
  const up = (s.profit ?? 0) > 0;
  return (
    <section data-testid="wealth-answer" className="panel flex min-w-0 flex-col gap-5 p-4 md:p-5">
      <div>
        <h2 className="display text-[21px] leading-8 text-foreground md:text-[24px]">
          You&apos;d have paid in <Money value={s.paidIn} className="text-[0.9em]" /> over <span className="num text-[0.9em]">{s.instalments}</span>{" "}
          {s.instalments === 1 ? "month" : "months"}.{" "}
          {s.wealth === null ? (
            <>Its value on {date(view.to)} can&apos;t be worked out because a price is missing.</>
          ) : (
            <>
              On {date(view.to)} it would have been worth <Money value={s.wealth} className="text-[0.9em]" />.
            </>
          )}
        </h2>
        <p className="mt-1 text-[12.5px] text-muted-foreground">Simulated on past prices. It is not advice, and it doesn&apos;t tell you what will happen next.</p>
      </div>
      <WealthChart points={view.chart} />
      <dl className="grid grid-cols-2 gap-x-4 gap-y-4 border-t border-border pt-4 md:grid-cols-5">
        <Figure label="Gain or loss">
          {s.profit === null ? (
            "n/a"
          ) : (
            <span className={up ? "text-gain" : s.profit < 0 ? "text-loss" : "text-muted-foreground"} title={rupees(s.profit)}>
              {s.profit !== 0 ? <span aria-hidden className="mr-1 text-[0.7em]">{up ? "▲" : "▼"}</span> : null}
              {up ? "+" : ""}
              {rupeesCompact(s.profit)}
            </span>
          )}
        </Figure>
        <Figure
          label={
            <>
              Yearly return
              <InfoTip label="About yearly return" className="-my-1">
                The steady yearly rate that would turn each monthly payment, from the day you made it, into the final value. Money paid in later has had less time to grow, and this allows for that.
              </InfoTip>
            </>
          }
        >
          {s.xirr === null ? "n/a" : <Delta value={s.xirr * 100} />}
        </Figure>
        <Figure
          label={
            <>
              Deepest fall
              <InfoTip label="About deepest fall" className="-my-1">The biggest drop from a high point to a later low. New money you paid in is not counted as a rise.</InfoTip>
            </>
          }
        >
          {s.maxDrawdown === null ? "n/a" : <Delta value={s.maxDrawdown * 100} />}
        </Figure>
        <Figure label="In stocks" sub={`on ${date(view.to)}`}>
          <Money value={s.stocks} />
        </Figure>
        <Figure label="Waiting in reserve" sub={`on ${date(view.to)}`}>
          <Money value={s.reserve + s.cash} />
        </Figure>
      </dl>
    </section>
  );
}
