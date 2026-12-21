import type { Metadata } from "next";
import { HowSteps, JsonLd, MorePages, PageHead } from "@/components/marketing/sections";
import { METHOD_RULES, SURVIVORSHIP_NOTE } from "@/lib/method-rules";
import { Tilt } from "@/components/marketing/tilt";
import { ButtonLink } from "@/components/ui/button";

const TITLE = "Method: how four published rules check NSE stocks";
const DESCRIPTION =
  "The QuantsPulse method: after every NSE close, four published rules check the stocks on your radar. Trend Strength and Trend Acceleration close their trades with a plan; Structural Momentum and Momentum Revival are long-term and have no closing signal. Tested on 2007–Aug 2026 NSE prices with losing trades kept and the survivorship caveat stated.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/method" },
  openGraph: { type: "website", title: TITLE, description: DESCRIPTION, url: "/method", siteName: "QuantsPulse", locale: "en_IN" },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION },
};

const AFTER_CLOSE: [string, string][] = [
  ["About 5 pm IST, each weekday", "The day's end-of-day prices for about 3,600 NSE listings are loaded once the session has settled."],
  ["Right after", "The four rules run on every stock. Each new bullish signal from a rule that closes its trades gets a plan for when it turns bearish."],
];

export default function HowItWorksPage() {
  return (
    <main className="mx-auto max-w-[1240px] px-5 pb-24 pt-10 md:px-8 md:pt-16">
      <JsonLd name="Method" path="/method" />
      <PageHead
        eyebrow="Method"
        title="Four published rules, checked after every close."
        lead="QuantsPulse is research for people who pick NSE stocks themselves. You choose the stocks; four published rules check each one after every market close; a bullish signal from a rule that closes its trades comes with a plan for when it turns bearish; and you decide what to do."
      />
      <HowSteps />

      <section aria-labelledby="the-rules" className="mt-24 grid gap-4 md:grid-cols-[220px_1fr]">
        <p className="eyebrow pt-3">The rules</p>
        <div>
          <h2 id="the-rules" className="reveal display text-[30px] leading-[1.1] md:text-[36px]">
            The four rules, in plain words
          </h2>
          <p className="mt-4 max-w-2xl text-[14.5px] leading-7 text-muted-foreground">
            All four follow a trend. We publish what each looks for and how it did, not how it is built. Each is fixed and applied to every stock the same way, tested on NSE prices from 2007 to August 2026 with losing trades kept in the record.
          </p>
          <p className="mt-3 max-w-2xl text-[13.5px] leading-6 text-muted-foreground">{SURVIVORSHIP_NOTE}</p>
          <div className="mt-8 grid gap-4 md:grid-cols-2">
            {METHOD_RULES.map((r) => (
              <div key={r.key} className="reveal">
                <Tilt max={4} className="h-full">
                  <article className="panel h-full p-5">
                    <p className="eyebrow">{r.kind}</p>
                    <h3 className="display mt-2 text-[22px]">{r.name}</h3>
                    <p className="mt-2 text-[13.5px] leading-6 text-muted-foreground">{r.looks}</p>
                    <p className="num mt-2 text-[12.5px] leading-6 text-muted-foreground">{r.record}</p>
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
