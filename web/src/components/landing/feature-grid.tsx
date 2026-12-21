import type { CSSProperties, ReactNode } from "react";
import { BinocularsIcon, FlaskIcon, HourglassMediumIcon, LightningIcon, ListChecksIcon, ShieldCheckIcon } from "@phosphor-icons/react/ssr";
import { Tilt } from "@/components/marketing/tilt";
import "./landing.css";

/**
 * What's inside, as a grid of small live-looking pieces of the app (landing.md; Groww's product grid). Each card is one
 * title, one line and a miniature of the real screen; the miniatures are examples, not data. Cards tilt on hover and
 * rise in as they scroll into view.
 */
const CARDS: { title: string; line: string; icon: ReactNode; ui: ReactNode; wide?: boolean; full?: boolean }[] = [
  {
    title: "Signals every evening",
    line: "Four rules check every NSE stock after the close.",
    icon: <LightningIcon size={18} aria-hidden />,
    wide: true,
    ui: (
      <ul className="flex flex-col divide-y divide-border rounded-md border border-border bg-background/60 text-[12px]">
        {[["Example A", "Trend Strength"], ["Example B", "Structural Momentum"], ["Example C", "Trend Acceleration"]].map(([s, r], i) => (
          <li key={s} className="fg-rise flex items-center justify-between px-3 py-2" style={{ animationDelay: `${i * 60}ms` } as CSSProperties}>
            <span>
              <span className="font-medium">{s}</span> <span className="text-muted-foreground">· {r}</span>
            </span>
            <span className="rounded bg-gain-soft px-1.5 py-0.5 text-[10.5px] font-semibold text-gain">▲ Bullish</span>
          </li>
        ))}
      </ul>
    ),
  },
  {
    title: "A way out with every signal",
    line: "A safety stop and a planned close, set before you start.",
    icon: <ShieldCheckIcon size={18} aria-hidden />,
    ui: (
      <dl className="grid grid-cols-2 gap-2 text-[12px]">
        <div className="rounded-md border border-border bg-background/60 p-2.5">
          <dt className="text-muted-foreground">Safety stop</dt>
          <dd className="num mt-0.5 text-[14px] text-loss">−7.2%</dd>
        </div>
        <div className="rounded-md border border-border bg-background/60 p-2.5">
          <dt className="text-muted-foreground">Review</dt>
          <dd className="num mt-0.5 text-[14px]">60 days</dd>
        </div>
      </dl>
    ),
  },
  {
    title: "Am I too late?",
    line: "How far a stock has run, and what that meant in testing.",
    icon: <HourglassMediumIcon size={18} aria-hidden />,
    ui: (
      <div className="rounded-md border border-border bg-background/60 p-3 text-[12px]">
        <span className="relative block h-1.5 rounded-full bg-foreground/[0.08]">
          <span className="absolute top-1/2 size-3 -translate-y-1/2 rounded-full bg-foreground" style={{ left: "34%" }} />
        </span>
        <p className="mt-2.5 font-medium">Not by itself.</p>
      </div>
    ),
  },
  {
    title: "Trade logs",
    line: "Every trade a rule took on a stock, losses included.",
    icon: <ListChecksIcon size={18} aria-hidden />,
    ui: (
      <ul className="flex flex-col divide-y divide-border rounded-md border border-border bg-background/60 text-[12px]">
        {([["Example A", 1], ["Example B", -1]] as const).map(([s, sign], i) => (
          <li key={s} className="fg-rise flex items-center justify-between px-3 py-2" style={{ animationDelay: `${i * 60}ms` } as CSSProperties}>
            <span>{s}</span>
            <span className={sign > 0 ? "text-gain" : "text-loss"}>{sign > 0 ? "▲ Closed up" : "▼ Closed down"}</span>
          </li>
        ))}
      </ul>
    ),
  },
  {
    title: "Market Radar",
    line: "Your stocks, with every rule watching them.",
    icon: <BinocularsIcon size={18} aria-hidden />,
    ui: (
      <svg viewBox="0 0 220 60" className="h-[60px] w-full text-foreground" aria-hidden>
        {[
          "M0 40 L30 36 L60 42 L90 30 L120 32 L150 22 L180 24 L220 12",
          "M0 20 L30 26 L60 22 L90 34 L120 30 L150 40 L180 38 L220 46",
        ].map((d, i) => (
          <path key={d} d={d} fill="none" stroke="currentColor" strokeOpacity={i ? 0.3 : 0.9} strokeWidth="1.8" strokeLinejoin="round" />
        ))}
      </svg>
    ),
  },
  {
    title: "Dry Run",
    line: "Practise with play money on real past prices.",
    icon: <FlaskIcon size={18} aria-hidden />,
    full: true,
    ui: (
      <div className="flex h-[72px] items-end gap-1.5">
        {[22, 30, 26, 38, 34, 46, 42, 55, 50, 62, 58, 70].map((h, i) => (
          <span key={i} className="fg-bar flex-1 rounded-t bg-foreground/70" style={{ height: `${h}px` }} />
        ))}
      </div>
    ),
  },
];

export function FeatureGrid() {
  return (
    <ul className="grid gap-4 md:grid-cols-3" data-testid="feature-grid">
      {CARDS.map((c) => (
        <li key={c.title} className={c.full ? "md:col-span-3" : c.wide ? "md:col-span-2" : undefined}>
          <Tilt max={4} className="h-full">
            <div className="panel fg-rise flex h-full flex-col gap-4 p-5">
              <div>
                <p className="flex items-center gap-2 text-muted-foreground">{c.icon}</p>
                <h3 className="display mt-2 text-[21px] leading-tight">{c.title}</h3>
                <p className="mt-1 text-[13.5px] text-muted-foreground">{c.line}</p>
              </div>
              <div className="mt-auto">{c.ui}</div>
            </div>
          </Tilt>
        </li>
      ))}
    </ul>
  );
}
