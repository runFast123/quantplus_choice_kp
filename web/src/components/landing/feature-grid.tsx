import type { CSSProperties, ReactNode } from "react";
import { BinocularsIcon, ChartLineUpIcon, FlaskIcon, HourglassMediumIcon, ListChecksIcon, PiggyBankIcon } from "@phosphor-icons/react/ssr";
import { Tilt } from "@/components/marketing/tilt";
import { MiniCandles, series } from "./mini-candles";
import "./landing.css";

/**
 * What's inside, as a grid of small pieces of the app (landing.md; Groww's product grid). Each card is one title, one
 * line and a miniature marked as an example. Cards tilt on hover and rise in as they scroll into view.
 */
// made-up series for the examples
const SIGNALS = series([-1, -2, 1, -1, 2, 3, 2, -1, 3, 2, 1, -1, 2, 3, 1, -1, 1, -3, -2, 1, -3, -1, -2, 1, -1, -2]);
const PRACTICE = series([1, -1, 2, 1, -2, -1, 2, 2, -1, 3, 1, -2, 2, 1]);

const BOX = "rounded-md border border-border bg-background/60";
const delay = (i: number) => ({ animationDelay: `${i * 60}ms` }) as CSSProperties;

// QuantGrowth's idea, month by month: what waits in reserve, then moves into the stock at a signal. No money figures.
const MONTHS = [
  { reserve: 1, stock: 0 },
  { reserve: 2, stock: 0 },
  { reserve: 3, stock: 0 },
  { reserve: 4, stock: 0 },
  { reserve: 0, stock: 5 },
  { reserve: 1, stock: 5 },
  { reserve: 2, stock: 5 },
  { reserve: 3, stock: 5 },
];

const CARDS: { title: string; line: string; icon: ReactNode; ui: ReactNode; wide?: boolean }[] = [
  {
    title: "Signals on the chart",
    line: "See the day each signal came, and the day it closed.",
    icon: <ChartLineUpIcon size={18} aria-hidden />,
    wide: true,
    ui: (
      <div className={`${BOX} px-3 py-2`}>
        <p className="text-[12px]">
          <span className="font-medium">Example stock</span> <span className="text-muted-foreground">· Trend Strength</span>
        </p>
        <MiniCandles data={SIGNALS} marks={[{ at: 4, dir: "up" }, { at: 17, dir: "down" }]} className="mt-1 h-[96px] md:h-[140px]" />
      </div>
    ),
  },
  {
    title: "Trade logs",
    line: "Every trade a rule took on a stock, losses included.",
    icon: <ListChecksIcon size={18} aria-hidden />,
    ui: (
      <ul className={`${BOX} flex flex-col divide-y divide-border text-[12px]`}>
        {([["Example A", "12 Mar to 2 May", 1], ["Example B", "8 Jun to 30 Jun", -1]] as const).map(([s, when, sign], i) => (
          <li key={s} className="fg-rise flex items-center justify-between gap-2 px-3 py-1.5 md:py-3" style={delay(i)}>
            <span>
              <span className="block font-medium">{s}</span>
              <span className="num text-[11px] text-muted-foreground">{when}</span>
            </span>
            <span className={sign > 0 ? "text-gain" : "text-loss"}>{sign > 0 ? "▲ Closed up" : "▼ Closed down"}</span>
          </li>
        ))}
      </ul>
    ),
  },
  {
    title: "QuantGrowth",
    line: "Put in a monthly amount, wait for a signal, and see how that went on past prices.",
    icon: <PiggyBankIcon size={18} aria-hidden />,
    wide: true,
    ui: (
      <div className={`${BOX} px-3 py-2.5 text-[11px]`} aria-hidden>
        <div className="flex h-[72px] items-end md:h-[92px] gap-1.5 md:gap-3">
          {MONTHS.map((m, i) => (
            <span key={i} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
              {i === 4 ? <span className="whitespace-nowrap font-semibold leading-none text-gain">▲ Bullish</span> : null}
              <span className="fg-bar flex w-full flex-col-reverse gap-0.5">
                {Array.from({ length: m.stock }, (_, k) => (
                  <span key={`s${k}`} className="h-2 rounded-sm bg-foreground md:h-2.5" />
                ))}
                {Array.from({ length: m.reserve }, (_, k) => (
                  <span key={`r${k}`} className="h-2 rounded-sm border border-foreground/35 bg-foreground/[0.07] md:h-2.5" />
                ))}
              </span>
            </span>
          ))}
        </div>
        <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border pt-2 text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-sm border border-foreground/35 bg-foreground/[0.07]" /> Waiting in reserve
          </span>
          <span className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-sm bg-foreground" /> In the stock
          </span>
          <span className="ml-auto hidden sm:inline">Month by month</span>
        </p>
      </div>
    ),
  },
  {
    title: "Market Radar",
    line: "Your stocks, with every rule watching them.",
    icon: <BinocularsIcon size={18} aria-hidden />,
    ui: (
      <ul className={`${BOX} flex flex-col divide-y divide-border text-[12px]`}>
        {(
          [
            ["Example A", "▲ 1.2%", "text-gain", "▲ Bullish"],
            ["Example B", "▼ 0.6%", "text-loss", "No new signal"],
            ["Example C", "▲ 0.3%", "text-gain", "No new signal"],
          ] as const
        ).map(([s, move, tone, state], i) => (
          <li key={s} className="fg-rise grid grid-cols-[1fr_auto_6.5rem] items-center gap-2 px-3 py-1.5 md:py-2" style={delay(i)}>
            <span className="font-medium">{s}</span>
            <span className={`num ${tone}`}>{move}</span>
            <span className={state === "▲ Bullish" ? "text-right font-semibold text-gain" : "text-right text-muted-foreground"}>{state}</span>
          </li>
        ))}
      </ul>
    ),
  },
  {
    title: "Dry Run",
    line: "Practise with play money on real past prices.",
    icon: <FlaskIcon size={18} aria-hidden />,
    ui: (
      <div className={`${BOX} px-3 py-2.5 text-[12px]`}>
        <p className="flex justify-between gap-2">
          <span className="text-muted-foreground">Play money</span>
          <span className="num">₹1,00,000</span>
        </p>
        <div className="mt-1.5 flex h-[46px] gap-1 md:mt-2 md:h-[52px]">
          <MiniCandles data={PRACTICE} className="flex-[2]" />
          {/* the days not shown yet */}
          <span className="grid flex-1 place-items-center rounded border border-dashed border-border text-[11px] text-muted-foreground">Next day ?</span>
        </div>
      </div>
    ),
  },
  {
    title: "Am I too late?",
    line: "How far a stock has run, and what that meant in testing.",
    icon: <HourglassMediumIcon size={18} aria-hidden />,
    wide: true,
    ui: (
      <div className={`${BOX} p-3 text-[12px]`}>
        <p className="flex justify-between gap-2 text-muted-foreground">
          <span>Signal day</span>
          <span>Today</span>
        </p>
        <span className="relative mx-1.5 mt-2 block h-1.5 rounded-full bg-foreground/[0.08]">
          <span className="absolute inset-y-0 left-0 w-[64%] rounded-full bg-foreground/35" />
          <span className="absolute left-0 top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-foreground bg-card" />
          <span className="absolute left-[64%] top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-foreground" />
        </span>
        <p className="mt-3 flex flex-wrap items-baseline justify-between gap-x-3">
          <span>
            <span className="num text-gain">▲ 8.4%</span> <span className="text-muted-foreground">since the signal</span>
          </span>
          <span className="font-medium">Too late? Not by itself.</span>
        </p>
      </div>
    ),
  },
];

export function FeatureGrid() {
  return (
    <ul className="grid grid-cols-1 gap-3 md:grid-cols-3 md:gap-4" data-testid="feature-grid">
      {CARDS.map((c) => (
        <li key={c.title} className={c.wide ? "min-w-0 md:col-span-2" : "min-w-0"}>
          <Tilt max={4} className="h-full">
            <div className="panel fg-rise flex h-full flex-col gap-2.5 p-3.5 md:gap-4 md:p-5">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-muted-foreground">{c.icon}</span>
                  <h3 className="display text-[20px] leading-tight md:text-[21px]">{c.title}</h3>
                  <span className="ml-auto text-[11px] text-muted-foreground">Example</span>
                </div>
                <p className="mt-1 text-[13px] leading-5 text-muted-foreground md:text-[13.5px]">{c.line}</p>
              </div>
              <div className="mt-auto">{c.ui}</div>
            </div>
          </Tilt>
        </li>
      ))}
    </ul>
  );
}
