import Link from "next/link";
import type { Metadata } from "next";
import { DeletedBanner } from "@/components/marketing/deleted-banner";
import { LegacyHashRedirect } from "@/components/marketing/legacy-hash";
import { DEFINITION, FaqList, MorePages, ORGANIZATION, PrivacyBand } from "@/components/marketing/sections";
import { SessionButtonLink } from "@/components/marketing/session-links";
import { ChartBand } from "@/components/landing/chart-band";
import { CountUp } from "@/components/landing/count-up";
import { FeatureGrid } from "@/components/landing/feature-grid";
import { CloseScene } from "@/components/landing/close-scene";
import { MoneyRace } from "@/components/landing/money-race";
import { ProductVideo } from "@/components/landing/product-video";
import { TrustPoints, WorksWith } from "@/components/landing/proof";
import { StepsStory } from "@/components/landing/steps-story";
import { TradeField } from "@/components/landing/trade-field";
import { SITE_URL } from "@/lib/env";
import { ButtonLink } from "@/components/ui/button";

/**
 * The home page (ADR-055): the hero, the ticker, a card for each public page, the privacy band and three common
 * questions. The method, the Chrome extension, pricing and the full FAQ each have their own page, so each can rank
 * for its own searches; old /#section links are forwarded there. Prerendered (ADR-058): the "account deleted" note
 * and the signed-in hero button are client islands.
 */
const TITLE = "QuantsPulse: rule-based signals for NSE stocks";
const DESCRIPTION =
  "Seven published rules check the NSE stocks you follow after every close. Each bullish signal comes with a plan for when it turns bearish (a safety stop for six of them) and the rule's tested record. Research, not advice; signals on your broker's chart with the Chrome extension.";

export const metadata: Metadata = {
  title: { absolute: TITLE },
  description: DESCRIPTION,
  alternates: { canonical: "/" },
  openGraph: { type: "website", title: TITLE, description: DESCRIPTION, url: "/", siteName: "QuantsPulse", locale: "en_IN" },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION },
};

export default function Home() {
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
            Seven tested rules read every NSE stock each evening. When one fires, you see why, and the way out is set before you act.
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

        {/* ---------------- The 21-second tour (ADR-074) ---------------- */}
        <section aria-labelledby="tour" className="mx-auto max-w-[1000px] px-5 pt-24 md:px-8">
          <h2 id="tour" className="reveal display text-center text-[34px] leading-[1.1] md:text-[46px]">
            See it in 21 seconds.
          </h2>
          <p className="reveal mx-auto mt-3 max-w-[36rem] text-center text-[15.5px] text-muted-foreground">
            A bullish signal, its way out, and a plain answer for the stock, on real screens.
          </p>
          <div className="mt-10">
            <ProductVideo />
          </div>
        </section>

        {/* ---------------- ₹1 lakh, followed two ways (the USP, in numbers) ---------------- */}
        <section aria-labelledby="race" className="mx-auto max-w-[1000px] px-5 pt-24 md:px-8">
          <h2 id="race" className="reveal display text-center text-[34px] leading-[1.1] md:text-[46px]">
            Your money, followed two ways.
          </h2>
          <p className="reveal mx-auto mt-3 max-w-[36rem] text-center text-[15.5px] text-muted-foreground">
            Our trend signals against the indicators every chart site shows.
          </p>
          <div className="reveal mt-10">
            <MoneyRace />
          </div>
        </section>

        {/* ---------------- Numbers ---------------- */}
        <section aria-label="In numbers" className="mx-auto max-w-[1240px] px-5 pt-20 md:px-8">
          <dl className="grid grid-cols-2 gap-y-8 border-y border-border py-10 md:grid-cols-4">
            {(
              [
                [3600, "+", "NSE listings checked"],
                [12871, "", "tested trades, 2019–26"],
                [7, "", "signal rules"],
                [5, " pm", "IST, every weekday"],
              ] as const
            ).map(([n, suf, label]) => (
              <div key={label} className="flex flex-col-reverse items-center text-center">
                <dt className="mt-2 text-[13px] text-muted-foreground">{label}</dt>
                <dd className="num text-[34px] leading-none md:text-[42px]">
                  <CountUp to={n} suffix={suf} />
                </dd>
              </div>
            ))}
          </dl>
        </section>

        {/* ---------------- How it works: a scroll story ---------------- */}
        <section aria-labelledby="how" className="mx-auto max-w-[1240px] px-5 pt-24 md:px-8">
          <h2 id="how" className="reveal display text-center text-[34px] leading-[1.1] md:text-[46px]">
            How it works.
          </h2>
          <div className="mt-6">
            <StepsStory />
          </div>
        </section>

        {/* ---------------- What's inside: small live pieces of the app ---------------- */}
        <section aria-labelledby="inside" className="mx-auto max-w-[1240px] px-5 py-24 md:px-8">
          <h2 id="inside" className="reveal display text-center text-[34px] leading-[1.1] md:text-[46px]">
            Everything after the close, in one place.
          </h2>
          <div className="mt-12">
            <FeatureGrid />
          </div>
        </section>

        <ChartBand />

        {/* ---------------- Trust, by design ---------------- */}
        <section aria-labelledby="trust" className="mx-auto max-w-[1240px] px-5 py-24 md:px-8">
          <h2 id="trust" className="reveal display text-center text-[34px] leading-[1.1] md:text-[46px]">
            Built to be trusted.
          </h2>
          <div className="mt-12">
            <TradeField />
          </div>
          <div className="mt-16">
            <TrustPoints />
          </div>
        </section>

        <PrivacyBand />

        {/* ---------------- One page each ---------------- */}
        <section aria-labelledby="explore" className="mx-auto max-w-[1240px] px-5 pt-24 md:px-8">
          <h2 id="explore" className="reveal display text-[30px] leading-[1.1] md:text-[36px]">
            Read more.
          </h2>
          <div className="mt-8">
            <MorePages />
          </div>
        </section>

        {/* ---------------- A few questions; the rest on /faq ---------------- */}
        <section aria-labelledby="questions" className="mx-auto max-w-[1240px] px-5 py-24 md:px-8">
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
        <section aria-labelledby="start" className="mx-auto max-w-[1240px] px-5 pb-24 md:px-8">
          <div className="reveal panel flex flex-col items-center gap-5 px-6 py-14 text-center">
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
