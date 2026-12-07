import Link from "next/link";
import { Delta, Sparkline, StanceBadge } from "@/components/ui/data";
import { SignalBadge } from "@/components/market/signal-badge";
import { price, relative } from "@/lib/format";
import type { Quote } from "@/lib/types";
import type { ResearchNote } from "@/server/news-data";

/**
 * Market Radar on the Overview (ADR-075): one row per stock instead of a wide table. The stock and its name, the last
 * 45 sessions in ink, the price with its change; under them on a phone (beside them on a wide screen) how hot it is in
 * words, the research note and the last signal. Nothing scrolls sideways.
 */
export function RadarList({
  symbols,
  quotes,
  sparks,
  notes,
}: {
  symbols: string[];
  quotes: Map<string, Quote>;
  sparks: Map<string, number[]>;
  notes: Map<string, ResearchNote>;
}) {
  return (
    <ul data-testid="radar-list" className="divide-y divide-border">
      {symbols.map((sym) => {
        const q = quotes.get(sym);
        const note = notes.get(sym);
        const href = `/app/markets/${encodeURIComponent(sym)}`;
        return (
          <li
            key={sym}
            className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 px-4 py-3 sm:grid-cols-[minmax(0,1fr)_96px_auto] lg:grid-cols-[minmax(0,1fr)_96px_7rem_minmax(15.5rem,auto)]"
          >
            <Link prefetch={false} href={href} className="group min-w-0">
              <span className="num text-[13.5px] font-medium group-hover:underline">{sym}</span>
              <span className="block truncate text-[11.5px] text-muted-foreground">{q?.name}</span>
            </Link>
            <Sparkline values={sparks.get(sym) ?? []} className="hidden sm:block" />
            <div className="flex flex-col items-end">
              <span className="num text-[13.5px]">{price(q?.last_price)}</span>
              <Delta value={q?.change_pct} className="text-[11.5px]" />
            </div>
            <div className="col-span-full flex flex-wrap items-center gap-x-3 gap-y-1.5 lg:col-span-1 lg:flex-col lg:items-end lg:gap-1.5">
              <span className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                {q?.rsi != null ? (
                  <span className="whitespace-nowrap text-[11.5px] text-muted-foreground" title="RSI 14: 70 or more means it rose fast, 30 or less that it fell fast">
                    {q.rsi >= 70 ? "Running hot" : q.rsi <= 30 ? "Beaten down" : "Calm"}, <span className="num">RSI {q.rsi.toFixed(0)}</span>
                  </span>
                ) : null}
                {note ? (
                  <Link prefetch={false} href={`${href}#research`} title={note.headline} aria-label={`Research note on ${sym}: ${note.stance}`}>
                    <StanceBadge stance={note.stance} />
                  </Link>
                ) : null}
              </span>
              {q?.last_signal ? (
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <SignalBadge signal={q.last_signal} strategy={q.last_signal_strategy} />
                  <span className="text-[11px] text-muted-foreground">{relative(q.last_signal_at)}</span>
                </span>
              ) : (
                <span className="text-[11.5px] text-muted-foreground">No signal yet</span>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
