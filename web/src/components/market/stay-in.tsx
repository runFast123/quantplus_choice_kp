import Link from "next/link";
import { Badge } from "@/components/ui/data";
import { InfoTip } from "@/components/ui/info-tip";
import { TableWrap, td, tdNum, th, thNum, tr } from "@/components/ui/layout";
import { date, price, strategyLabel } from "@/lib/format";
import { STAY_IN_RECORD, STAY_IN_WIN_2024, type StayIn } from "@/lib/stay-in";
import { BULLISH } from "@/lib/signal-words";
import { reviewDate } from "@/lib/strong-trend";

const pct = (v: number) => `${v > 0 ? "+" : ""}${v.toFixed(1)}%`;

/**
 * The Stay-in Plan card on the stock page (lib/stay-in.ts): where the plan stands for the latest trend-rule bullish signal, the
 * line that would end it, the tested record next to today's 60-session plan, and its caveats. Research, not advice.
 */
export function StayInCard({ state, held, messages }: { state: StayIn; held: boolean; messages: boolean }) {
  const rule = strategyLabel[state.signal.strategy] ?? state.signal.strategy;
  const above = state.sma200 != null && state.last != null ? ((state.last - state.sma200) / state.sma200) * 100 : null;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2 text-[13.5px] leading-6">
        <p className="flex flex-wrap items-center gap-2">
          <Badge tone={state.status === "running" ? "ink" : "neutral"}>{state.status === "running" ? "still holding" : "ended"}</Badge>
          <span>
            {rule} {BULLISH.toLowerCase()} · {date(state.from)}
          </span>
        </p>
        {state.status === "running" ? (
          <>
            <p className="num flex flex-wrap gap-x-5 gap-y-1 text-[13px] text-muted-foreground">
              <span>
                Closes below <span className="text-foreground">₹{price(state.sma200)}</span>
                {above != null ? ` (${above >= 0 ? "+" : "−"}${Math.abs(above).toFixed(1)}%)` : ""}
              </span>
              {state.stop != null ? (
                <span>
                  Stop <span className="text-loss">₹{price(state.stop)}</span>
                </span>
              ) : null}
              <span>Standard plan ends ~{date(reviewDate(state.signal.generated_at).toISOString())}</span>
            </p>
            {above != null && above < 0 ? (
              <p className="text-[13px] font-medium">Below the line: the plan closes at the next close unless the price closes back above.</p>
            ) : null}
          </>
        ) : (
          <p className="text-[13px] text-muted-foreground">
            Ended {date(state.endedOn!)}: {state.how === "stop" ? "hit the safety stop" : "closed below its long-term line"}.
          </p>
        )}
      </div>

      <TableWrap label="The Stay-in Plan's tested record">
        <table className="w-full max-sm:[&_td]:px-1 max-sm:[&_th]:whitespace-normal max-sm:[&_th]:px-1">
          <thead>
            <tr>
              <th className={th}>Period</th>
              <th className={thNum}>Standard plan</th>
              <th className={thNum}>Stay-in Plan</th>
            </tr>
          </thead>
          <tbody>
            {STAY_IN_RECORD.map((r) => (
              <tr key={r.period} className={tr}>
                <td className={`${td} max-sm:w-20 max-sm:whitespace-normal`}>{r.period}</td>
                <td className={`${tdNum} py-1.5`}>
                  {pct(r.plan.cagr)} a year
                  <span className="block text-[11px] text-muted-foreground">worst fall {r.plan.fall.toFixed(1)}%</span>
                </td>
                <td className={`${tdNum} py-1.5`}>
                  {pct(r.stay.cagr)} a year
                  <span className="block text-[11px] text-muted-foreground">worst fall {r.stay.fall.toFixed(1)}%</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>

      <p className="flex items-center gap-1 text-[12px] text-muted-foreground">
        Tested record, after costs. Past research, not advice.
        <InfoTip label="About the tested record">
          The four trend rules&apos; bullish signals in each year&apos;s 300 most traded NSE stocks, as a portfolio of 10 equal slots, after 0.5%
          costs. Only about {STAY_IN_WIN_2024}% of Stay-in trades made money in 2024–26, so a few long winners carried it; that period
          had {STAY_IN_RECORD[1].stay.trades} portfolio trades, and part of its gain is in positions still open in October 2026.
        </InfoTip>
      </p>

      {held ? (
        <p className="text-[13px]" data-testid="stay-in-messages">
          {messages ? "You get a message when it closes." : "Close messages are off."}{" "}
          <Link href="/app/settings?tab=notifications" className="underline underline-offset-2 hover:text-foreground">
            {messages ? "Change" : "Turn on"}
          </Link>
          .
        </p>
      ) : null}
    </div>
  );
}
