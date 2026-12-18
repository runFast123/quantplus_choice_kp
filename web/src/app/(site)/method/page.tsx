import type { Metadata } from "next";
import { HowSteps, JsonLd, MorePages, PageHead } from "@/components/marketing/sections";
import Link from "next/link";
import { Tilt } from "@/components/marketing/tilt";
import { ButtonLink } from "@/components/ui/button";

const TITLE = "Method: how seven published rules check NSE stocks";
const DESCRIPTION =
  "The QuantsPulse method: after every NSE close, seven published rules (five trend rules, two dip rules) check the stocks on your radar. Short-term bullish signals come with a plan for when they turn bearish; Structural Momentum and Momentum Revival are long-term and have no closing signal. Tested on 2007–Aug 2026 and 2019–26 NSE prices with losing trades kept in.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/method" },
  openGraph: { type: "website", title: TITLE, description: DESCRIPTION, url: "/method", siteName: "QuantsPulse", locale: "en_IN" },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION },
};

// [name, kind, what it reads, research note]: the names and plain reasons match lib/rules.ts (the techniques stay private)
const RULE_CARDS: [string, string, string, [string, string] | null][] = [
  ["Apex", "Trend", "Looks for strength breaking out to new ground, in a healthy market.", ["/blog/52-week-high-breakout-tested-on-nse", "The 52-week high breakout, tested"]],
  ["Structural Momentum", "Trend", "Looks for a long-term turn up in a stock's momentum. Long-term: it has no closing signal. Tested 2007–Aug 2026: 63 in 100 higher after 1 year (+27.1% average).", null],
  ["Trend Strength", "Trend", "Looks for a long, steady uptrend that has just been confirmed. Tested 2007–Aug 2026: +25.7% 1-year average across 1,671 signals; un-trailed safety level keeps winners open.", null],
  ["Momentum Revival", "Trend", "Looks for a deep, long slump starting to turn up. Long-term: it has no closing signal. Tested 2009–Aug 2026: 63 in 100 higher after 1 year (+32.0% average).", null],
  ["Trend Acceleration", "Trend", "Looks for a fresh trend in a rising market, ridden until it turns. Tested 2007–Aug 2026 (17,329 closed trades): 40 in 100 positive, +1.6% average after costs.", null],
  ["Recoil", "Dip", "Looks for a sharp, short pullback in a rising stock.", ["/blog/rsi-below-30-tested-on-nse", "RSI oversold, tested"]],
  ["Springboard", "Dip", "Looks for a deeper pullback in a rising stock.", ["/blog/break-of-the-20-day-low-tested-on-nse", "Buying the 20-day low, tested"]],
];

const AFTER_CLOSE: [string, string][] = [
  ["About 5 pm IST, each weekday", "The day's end-of-day prices for about 3,600 NSE listings are loaded once the session has settled."],
  ["Right after", "The seven rules run on every stock. Each new short-term bullish signal gets a plan for when it turns bearish."],
];

export default function HowItWorksPage() {
  return (
    <main className="mx-auto max-w-[1240px] px-5 pb-24 pt-10 md:px-8 md:pt-16">
      <JsonLd name="Method" path="/method" />
      <PageHead
        eyebrow="Method"
        title="Seven published rules, checked after every close."
        lead="QuantsPulse is research for people who pick NSE stocks themselves. You choose the stocks; seven published rules check each one after every market close; a short-term bullish signal comes with a plan for when it turns bearish; and you decide what to do."
      />
      <HowSteps />

      <section aria-labelledby="six-rules" className="mt-24 grid gap-4 md:grid-cols-[220px_1fr]">
        <p className="eyebrow pt-3">The rules</p>
        <div>
          <h2 id="six-rules" className="reveal display text-[30px] leading-[1.1] md:text-[36px]">
            The seven rules, in plain words
          </h2>
          <p className="mt-4 max-w-2xl text-[14.5px] leading-7 text-muted-foreground">
            Five rules follow a trend and two look for a pullback in a rising stock. We publish what each looks for and how it did, not how it is built. Each is fixed and applied to every stock the same way, tested on NSE prices (Jan 2007 – Aug 2026 on surviving top-300 equities for the four current trend definitions; 2019–26 for Apex, Recoil and Springboard) with losing trades kept in the record.
          </p>
          <div className="mt-8 grid gap-4 md:grid-cols-2">
            {RULE_CARDS.map(([name, kind, what, note]) => (
              <div key={name} className="reveal">
              <Tilt max={4} className="h-full">
              <article className="panel h-full p-5">
                <p className="eyebrow">{kind}</p>
                <h3 className="display mt-2 text-[22px]">{name}</h3>
                <p className="mt-2 text-[13.5px] leading-6 text-muted-foreground">{what}</p>
                {note ? (
                  <Link href={note[0]} className="mt-3 inline-block text-[13px] font-medium underline decoration-border underline-offset-4 hover:decoration-foreground">
                    {note[1]}
                  </Link>
                ) : null}
              </article>
              </Tilt>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section aria-labelledby="after-close" className="mt-24 grid gap-4 md:grid-cols-[220px_1fr]">
        <p className="eyebrow pt-3">Every evening</p>
        <div>
          <h2 id="after-close" className="reveal display text-[30px] leading-[1.1] md:text-[36px]">
            What happens after each close
          </h2>
          <ol className="mt-8 grid gap-4 md:grid-cols-3">
            {AFTER_CLOSE.map(([when, what], i) => (
              <li key={when} className="reveal panel p-5">
                <p className="num text-[12px] text-coral-ink">0{i + 1}</p>
                <h3 className="mt-2 text-[15px] font-semibold">{when}</h3>
                <p className="mt-2 text-[13.5px] leading-6 text-muted-foreground">{what}</p>
              </li>
            ))}
          </ol>
          <p className="mt-6 max-w-2xl text-[13px] leading-6 text-muted-foreground">
            There are no live intraday prices. A signal is the output of a fixed rule, not advice: what to trade, how much and when stays your decision.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <ButtonLink href="/signup">Start free for 3 months</ButtonLink>
            <ButtonLink href="/blog" variant="secondary">
              Read how the rules were tested
            </ButtonLink>
          </div>
        </div>
      </section>

      <section aria-label="More pages" className="mt-24">
        <MorePages current="/method" title="Keep reading" />
      </section>
    </main>
  );
}
