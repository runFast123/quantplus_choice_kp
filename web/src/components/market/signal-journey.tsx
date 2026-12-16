"use client";

import { CaretDownIcon } from "@phosphor-icons/react";
import clsx from "clsx";
import { useMemo } from "react";
import { Delta } from "@/components/ui/data";
import { date, price } from "@/lib/format";
import { istDay, type SignalJourney } from "@/lib/trade-log";
import type { Candle } from "@/lib/types";

/** One trade's journey since its bullish signal, worked out on the server (lib/trade-log.ts). */
export type { SignalJourney };

/** A trade's journey plus the few facts the card needs to introduce it. */
export interface JourneyView {
  journey: SignalJourney;
  ruleName: string;
  /** The rule's plain description (lib/rules.ts `why`). */
  why: string;
  open: boolean;
  signalDay: string;
}

type Mark = { name: "Signal" | "Low" | "Peak" | "Now" | "Bearish"; i: number };

/**
 * One trade's journey since its bullish signal (ADR-082), in plain words: where the price was at the signal, where it is
 * now (or where it closed, once a bearish signal ended the trade), the highest and lowest it went, and a small line of
 * the daily closes in between. The line uses the closes the chart already has, so the page carries no second copy.
 * Reference prices at the close, before costs; peak upside is not realised profit.
 */
export function SignalJourneyCard({ symbol, view, candles }: { symbol: string; view: JourneyView; candles: Candle[] }) {
  const j = view.journey;
  const series = useMemo(() => {
    const out: { day: string; close: number }[] = [];
    for (const c of candles) {
      const day = istDay(c.ts);
      if (day >= view.signalDay && day <= j.nowDay) out.push({ day, close: c.close });
    }
    return out;
  }, [candles, view.signalDay, j.nowDay]);

  const plot = useMemo(() => {
    if (series.length < 2) return null;
    const closes = series.map((p) => p.close);
    const min = Math.min(...closes);
    const max = Math.max(...closes);
    const span = max - min || 1;
    const x = (i: number) => (i / (series.length - 1)) * 100;
    const y = (v: number) => 100 - ((v - min) / span) * 100;
    const at = (day: string, fallback: number) => {
      const i = series.findIndex((p) => p.day === day);
      return i >= 0 ? i : fallback;
    };
    const last = series.length - 1;
    const marks: Mark[] = [
      { name: "Signal", i: 0 },
      { name: "Low", i: at(j.lowDay, closes.indexOf(min)) },
      { name: "Peak", i: at(j.highDay, closes.indexOf(max)) },
      { name: view.open ? "Now" : "Bearish", i: last },
    ];
    // Marks that land on the same day share one dot and one label.
    const groups = new Map<number, Mark["name"][]>();
    for (const m of marks) groups.set(m.i, [...(groups.get(m.i) ?? []), m.name]);
    const points = [...groups.entries()].map(([i, names]) => ({ i, names, left: x(i), top: y(closes[i]), close: closes[i] }));
    return { line: series.map((p, i) => `${x(i).toFixed(2)},${y(p.close).toFixed(2)}`).join(" "), points };
  }, [series, j.lowDay, j.highDay, view.open]);

  const summary = `${symbol} ${view.ruleName} since ${date(view.signalDay)}: signal at ₹${price(j.signalPrice)}, ${view.open ? "now" : "closed at"} ₹${price(j.nowPrice)}, highest ₹${price(j.highPrice)} on ${date(j.highDay)}, lowest ₹${price(j.lowPrice)} on ${date(j.lowDay)}.`;

  return (
    <section aria-label={`${symbol} ${view.ruleName} signal journey`} className="animate-fade-quick rounded-xl border border-border/70 bg-card p-4" data-testid="signal-journey">
      <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <h3 className="text-[14px] font-semibold">
          {symbol} <span className="font-normal text-muted-foreground">· {view.ruleName}</span>
        </h3>
        <span className={clsx("rounded-[4px] px-1.5 py-0.5 text-[11.5px] font-medium", view.open ? "bg-foreground/[0.06]" : "bg-muted/60")}>{view.open ? "Open" : "Closed"}</span>
      </header>
      <p className="text-[12px] text-muted-foreground">
        Since the bullish signal on <span className="num">{date(view.signalDay)}</span>
      </p>

      <dl className="mt-3 grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-border bg-border sm:grid-cols-4">
        <Cell label="Signal price" value={<span className="num">₹{price(j.signalPrice)}</span>} sub={<span className="num">{date(view.signalDay)}</span>} />
        <Cell label={view.open ? "Now" : "Bearish close"} value={<span className="num">₹{price(j.nowPrice)}</span>} sub={<Delta value={j.returnPct} />} />
        <Cell label="Highest since" value={<span className="num">₹{price(j.highPrice)}</span>} sub={<Delta value={j.peakPct} />} />
        <Cell label="Lowest since" value={<span className="num">₹{price(j.lowPrice)}</span>} sub={<Delta value={j.lowPct} />} />
      </dl>

      {plot ? (
        <div role="img" aria-label={summary} className="relative mt-3 h-[150px] text-foreground">
          <div className="absolute inset-x-2 bottom-7 top-7">
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden className="absolute inset-0 h-full w-full overflow-visible">
              <polyline points={plot.line} fill="none" stroke="currentColor" strokeOpacity="0.55" strokeWidth="1.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
            </svg>
            {plot.points.map((p) => {
              const tone = p.names.includes("Peak") ? "bg-[var(--gain)]" : p.names.includes("Low") ? "bg-[var(--loss)]" : "bg-foreground";
              // Labels sit above a dot in the upper half of the plot and below it in the lower half; near an edge they
              // grow inward so they never run off the card.
              const above = p.top >= 50;
              const shift = p.left < 14 ? "translate-x-0" : p.left > 86 ? "-translate-x-full" : "-translate-x-1/2";
              return (
                <span key={p.i} className="absolute" style={{ left: `${p.left}%`, top: `${p.top}%` }}>
                  <span aria-hidden className={clsx("absolute block h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-card", tone)} />
                  <span
                    aria-hidden
                    className={clsx("num absolute whitespace-nowrap text-[11.5px] font-medium", shift, above ? "-top-6" : "top-2.5", "left-0")}
                  >
                    {p.names.join(" · ")}
                  </span>
                </span>
              );
            })}
          </div>
        </div>
      ) : null}

      <dl className="mt-3 grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-border bg-border sm:grid-cols-4">
        <Cell label="Days since signal" value={<span className="num">{j.ageDays}</span>} />
        <Cell label="Below peak" value={j.belowPeakPct === 0 ? <span className="num">At peak</span> : <Delta value={-Math.abs(j.belowPeakPct)} />} />
        {j.benchmarkPct != null ? <Cell label="Nifty 500 return" value={<Delta value={j.benchmarkPct} />} /> : null}
        {j.relativePts != null ? <Cell label="vs Nifty 500" value={<Delta value={j.relativePts} kind="abs" />} sub="percentage points" /> : null}
      </dl>

      <details className="group mt-3">
        <summary className="inline-flex cursor-pointer list-none items-center gap-1 text-[12.5px] text-muted-foreground transition-colors hover:text-foreground [&::-webkit-details-marker]:hidden">
          Why this signal? <CaretDownIcon size={12} aria-hidden className="transition-transform duration-150 group-open:rotate-180" />
        </summary>
        <p className="mt-1.5 text-[12.5px] leading-5 text-muted-foreground">
          <span className="font-medium text-foreground">{view.ruleName}</span> looks for {view.why}.
        </p>
      </details>

      <p className="mt-3 text-[11.5px] leading-5 text-muted-foreground">Reference prices at the close, before costs. Peak upside is not realised profit.</p>
    </section>
  );
}

function Cell({ label, value, sub }: { label: string; value: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 bg-card p-3">
      <dt className="text-[12px] text-muted-foreground">{label}</dt>
      <dd className="text-[16px] leading-6">{value}</dd>
      {sub ? <dd className="text-[11.5px] text-muted-foreground">{sub}</dd> : null}
    </div>
  );
}
