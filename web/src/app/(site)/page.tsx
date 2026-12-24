import Link from "next/link";
import type { Metadata } from "next";
import { DeletedBanner } from "@/components/marketing/deleted-banner";
import { LegacyHashRedirect } from "@/components/marketing/legacy-hash";
import { DEFINITION, FaqList, MorePages, ORGANIZATION, PrivacyBand } from "@/components/marketing/sections";
import { SessionButtonLink } from "@/components/marketing/session-links";
import { ChartBand } from "@/components/landing/chart-band";
import { CountUp } from "@/components/landing/count-up";
import { FeatureGrid } from "@/components/landing/feature-grid";
import { ProductVideo } from "@/components/landing/product-video";
import { CloseScene } from "@/components/landing/close-scene";
import { TrustPoints, WorksWith } from "@/components/landing/proof";
import { StepsStory } from "@/components/landing/steps-story";
import { TradeField } from "@/components/landing/trade-field";
import { publicField } from "@/lib/trade-field";
import { TRADE_FIELD } from "@/lib/trade-field-data";
import { getPublicLiveRuleKeys } from "@/server/privileged/rules";
import { SITE_URL } from "@/lib/env";
import { ButtonLink } from "@/components/ui/button";

/**
 * The home page (ADR-055): the hero, the brokers strip, the 30-second video, four numbers, how it works, what's
 * inside, the chart band, the tested trades, the privacy band, a card for each public page and three common questions.
 * The method, the Chrome extension, pricing and the full FAQ each have their own page, so each can rank for its own
 * searches; old /#section links are forwarded there. Prerendered (ADR-058): the "account deleted" note
 * and the signed-in hero button are client islands.
 */
const TITLE = "QuantsPulse: rule-based signals for NSE stocks";
const DESCRIPTION =
  "Four fixed rules check the NSE stocks you follow after every close. Each signal shows its rule's tested record. Research, not advice; signals on your broker's chart with the Chrome extension.";

export const metadata: Metadata = {
  title: { absolute: TITLE },
  description: DESCRIPTION,
  alternates: { canonical: "/" },
  openGraph: { type: "website", title: TITLE, description: DESCRIPTION, url: "/", siteName: "QuantsPulse", locale: "en_IN" },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION },
};

export default async function Home() {
  // The trade field draws only the rules switched on (ADR-086); a read that fails draws none, never all.
  const liveKeys = await getPublicLiveRuleKeys();
  return (
    <>
      <LegacyHashRedirect />
      <DeletedBanner />
      <main>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify([
              ORGANIZATION,
              { "@context": "https://schema.org", "@type": "WebSite", "@id": `${SITE_URL}/#site`, name: "QuantsPulse", url: SITE_URL, description: DEFINITION, inLanguage: "en-IN", publisher: { "@id": ORGANIZATION["@id"] } },
            ]).replace(/</g, "\\u003c"),
          }}
        />
        {/* ---------------- Hero: one line, one button, and one evening after the close (ADR-076) ---------------- */}
        <section className="mx-auto max-w-[1240px] overflow-x-clip px-5 pt-12 text-center md:px-8 lg:pt-16">
          <p className="eyebrow hero-in">For NSE stocks, after every close</p>
          <h1 className="display mx-auto mt-5 max-w-[16ch] text-[42px] leading-[1.04] text-foreground sm:text-[58px] lg:text-[68px]">
            <span className="hero-in inline-block" style={{ "--d": "80ms" } as React.CSSProperties}>
              NSE stock signals,
            </span>{" "}
            <span className="hero-in inline-block" style={{ "--d": "200ms" } as React.CSSProperties}>
              tested before they <em className="relative whitespace-nowrap">reach you<Underline /></em>.
            </span>
          </h1>
          <p className="hero-in mx-auto mt-5 max-w-[34rem] text-[17px] leading-7 text-muted-foreground" style={{ "--d": "320ms" } as React.CSSProperties}>
            Four rules read every NSE stock each evening. When one fires, you see the signal and the rule&apos;s tested record.
          </p>
          <div className="hero-in mt-8 flex flex-wrap items-center justify-center gap-3" style={{ "--d": "420ms" } as React.CSSProperties}>
            <SessionButtonLink href="/signup" signedInHref="/app" signedInLabel="Open the desk" size="lg">
              Start free for 3 months
            </SessionButtonLink>
            <ButtonLink href="/method" size="lg" variant="secondary">
              See how it works
            </ButtonLink>
          </div>
          <p className="mt-3 text-[12.5px] text-muted-foreground">No card needed.</p>
          <div className="mt-10 lg:mt-12">
            <CloseScene />
          </div>
        </section>

        <WorksWith />

        {/* ---------------- The video (ADR-101) ---------------- */}
        <section aria-labelledby="tour" className="mx-auto max-w-[1240px] px-5 pt-12 md:px-8 md:pt-24">
          <h2 id="tour" className="reveal display text-center text-[34px] leading-[1.1] md:text-[46px]">
            Watch it in 30 seconds.
          </h2>
          <div className="mt-8 md:mt-12">
            <ProductVideo />
          </div>
        </section>

        {/* ---------------- Numbers ---------------- */}
        <section aria-label="In numbers" className="mx-auto max-w-[1240px] px-5 pt-12 md:px-8 md:pt-20">
          <dl className="grid grid-cols-2 gap-x-3 gap-y-6 border-y border-border py-8 md:grid-cols-4 md:gap-y-8 md:py-10">
            {(
              [
                [3600, "+", "NSE listings checked"],
                [28766, "", "tested closed trades, 2007–26"],
                [4, "", "signal rules"],
                [5, " pm", "IST, every weekday"],
              ] as const
            ).map(([n, suf, label]) => (
              <div key={label} className="flex flex-col-reverse items-center justify-end text-center">
                <dt className="mt-2 text-balance text-[13px] leading-5 text-muted-foreground">{label}</dt>
                <dd className="num text-[34px] leading-none md:text-[42px]">
                  <CountUp to={n} suffix={suf} />
                </dd>
              </div>
            ))}
          </dl>
        </section>

        {/* ---------------- How it works: a scroll story ---------------- */}
        <section aria-labelledby="how" className="mx-auto max-w-[1240px] px-5 pt-12 md:px-8 md:pt-24">
          <h2 id="how" className="reveal display text-center text-[34px] leading-[1.1] md:text-[46px]">
            How it works.
          </h2>
          <div className="mt-6">
            <StepsStory />
          </div>
        </section>

        {/* ---------------- What's inside: small live pieces of the app ---------------- */}
        <section aria-labelledby="inside" className="mx-auto max-w-[1240px] px-5 py-12 md:px-8 md:py-24">
          <h2 id="inside" className="reveal display text-center text-[34px] leading-[1.1] md:text-[46px]">
            Everything after the close, in one place.
          </h2>
          <div className="mt-8 md:mt-12">
            <FeatureGrid />
          </div>
        </section>

        <ChartBand />

        {/* ---------------- Trust, by design ---------------- */}
        <section aria-labelledby="trust" className="mx-auto max-w-[1240px] px-5 py-12 md:px-8 md:py-24">
          <h2 id="trust" className="reveal display text-center text-[34px] leading-[1.1] md:text-[46px]">
            Built to be trusted.
          </h2>
          <div className="mt-8 md:mt-12">
            <TradeField field={publicField(TRADE_FIELD, liveKeys)} />
          </div>
          <div className="mt-10 md:mt-16">
            <TrustPoints />
          </div>
        </section>

        <PrivacyBand />

        {/* ---------------- One page each ---------------- */}
        <section aria-labelledby="explore" className="mx-auto max-w-[1240px] px-5 pt-12 md:px-8 md:pt-24">
          <h2 id="explore" className="reveal display text-[30px] leading-[1.1] md:text-[36px]">
            Read more.
          </h2>
          <div className="mt-8">
            <MorePages />
          </div>
        </section>

        {/* ---------------- A few questions; the rest on /faq ---------------- */}
        <section aria-labelledby="questions" className="mx-auto max-w-[1240px] px-5 py-12 md:px-8 md:py-24">
          <div className="reveal grid gap-4 md:grid-cols-[220px_1fr]">
            <p className="eyebrow pt-3">Questions</p>
            <div>
              <h2 id="questions" className="sr-only">
                Common questions
              </h2>
              <FaqList limit={3} />
              <Link href="/faq" className="mt-6 inline-block text-[14px] font-medium underline decoration-border underline-offset-4 hover:decoration-foreground">
                All questions and answers
              </Link>
            </div>
          </div>
        </section>

        {/* ---------------- Close ---------------- */}
        <section aria-labelledby="start" className="mx-auto max-w-[1240px] px-5 pb-12 md:px-8 md:pb-24">
          <div className="reveal panel flex flex-col items-center gap-5 px-6 py-8 text-center md:py-14">
            <h2 id="start" className="display text-[32px] leading-[1.1] md:text-[42px]">Start with three free months.</h2>
            <SessionButtonLink href="/signup" signedInHref="/app" signedInLabel="Open the desk" size="lg">
              Open an account
            </SessionButtonLink>
            <p className="text-[12.5px] text-muted-foreground">Research, not advice. No card needed.</p>
          </div>
        </section>
      </main>
    </>
  );
}

function Underline() {
  return (
    <svg viewBox="0 0 200 14" preserveAspectRatio="none" className="absolute -bottom-1 left-0 h-3 w-full text-coral" aria-hidden>
      <path d="M2 9 C 40 3, 80 12, 120 6 S 180 4, 198 8" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}
