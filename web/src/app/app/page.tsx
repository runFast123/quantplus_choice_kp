import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowUpRightIcon } from "@phosphor-icons/react/ssr";
import { ButtonLink } from "@/components/ui/button";
import { NewsList } from "@/components/news/news-list";
import type { ReactNode } from "react";
import { Badge, Delta } from "@/components/ui/data";
import { Empty, Panel } from "@/components/ui/layout";
import { daysUntil, date, isoDaysAgo, longDate, price, relative, rupeesCompact, strategyLabel } from "@/lib/format";
import { RadarList } from "@/components/market/radar-list";
import { nseSession } from "@/lib/market";
import type { Holding, Signal, WatchlistItem } from "@/lib/types";
import { getBreadth, getQuotes, getSparks, positions, summarize } from "@/server/market-data";
import { getNews, getResearch } from "@/server/news-data";
import { can, displayName, requireSession } from "@/server/session";
import { MarketBreadthCard } from "@/components/market/market-breadth-card";
import { FirstRun, type FirstRunStep } from "@/components/onboarding/first-run";
import { throwIfFailed } from "@/lib/errors";
import { RULE_KEYS } from "@/lib/rules";

export const metadata: Metadata = { title: "Overview" };

function greeting() {
  const h = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", hour12: false }).format(new Date()));
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

export default async function OverviewPage() {
  const s = await requireSession();
  const db = s.supabase;

  const since = isoDaysAgo(14);
  // One round trip: the consent check runs with the first queries (it only decides a redirect).
  const [consentsRes, itemsRes, holdingsRes, breadth, alertsRes, pushRes] = await Promise.all([
    db.from("user_consents").select("purpose").eq("purpose", "terms").is("withdrawn_at", null).limit(1),
    db.from("watchlist_items").select("id, watchlist_id, symbol, exchange, added_at").order("added_at"),
    can(s, "portfolio") ? db.from("holdings").select("*") : Promise.resolve({ data: [] as Holding[] }),
    getBreadth(db),
    db.from("price_alerts").select("id", { count: "exact", head: true }),
    db.from("push_subscriptions").select("id", { count: "exact", head: true }),
  ]);
  throwIfFailed(consentsRes, itemsRes, holdingsRes, alertsRes, pushRes); // a failed read shows the error screen, never "none"
  if (!consentsRes.data?.length) redirect("/app/welcome");

  const items = (itemsRes.data ?? []) as WatchlistItem[];
  const radarSymbols = [...new Set(items.map((i) => i.symbol))];
  const holdings = (holdingsRes.data ?? []) as Holding[];
  const tracked = [...new Set([...radarSymbols, ...holdings.map((h) => h.symbol)])];

  const [allQuotes, sparks, signalsRes, notes, headlines] = await Promise.all([
    getQuotes(db, tracked),
    getSparks(db, radarSymbols, 45),
    tracked.length
      ? db.from("trading_signals").select("*").in("symbol", tracked).in("strategy", [...RULE_KEYS]).gte("generated_at", since).order("generated_at", { ascending: false }).limit(12)
      : Promise.resolve({ data: [] as Signal[] }),
    getResearch(db, radarSymbols),
    getNews(db, { symbols: tracked, limit: 6, kind: "news" }),
  ]);
  const noteBySymbol = new Map(notes.map((n) => [n.symbol, n]));
  const signals = (signalsRes.data ?? []) as Signal[];

  const ps = positions(holdings, allQuotes);
  const port = summarize(ps);
  const asOf = breadth.asOf;

  // First-run checklist: what makes the app useful, in the order it pays off.
  const firstRun: FirstRunStep[] = [
    {
      key: "radar",
      label: "Add 3 stocks to Market Radar",
      detail: `${radarSymbols.length} of 3 added`,
      href: "/app/markets",
      done: radarSymbols.length >= 3,
    },
    ...(can(s, "alerts")
      ? [{ key: "alert", label: "Set a price alert", detail: "Checked after every close", href: "/app/alerts", done: (alertsRes.count ?? 0) > 0 }]
      : []),
    {
      key: "push",
      label: "Turn on browser notifications",
      detail: "Get alerts without opening the app",
      href: "/app/settings?tab=notifications",
      done: (pushRes.count ?? 0) > 0,
    },
  ];

  const ent = s.entitlements;
  const expiringIn = ent ? daysUntil(ent.current_period_end) : null;
  const session = nseSession();
  const used = ent?.watchlist_symbols_used ?? radarSymbols.length;
  const counted = breadth.up + breadth.down;
  const portfolioShown = can(s, "portfolio") && holdings.length > 0;
  const buys = signals.filter((sg) => sg.signal_type === "buy").length;

  // The day in one sentence: your signals first, then the market (ADR-075).
  const yourLine = !tracked.length
    ? "Add a few stocks to your radar and their signals will show up here."
    : signals.length
      ? `${signals.length} signal${signals.length === 1 ? "" : "s"} on your stocks in the last 14 days (${buys} buy${buys === 1 ? "" : "s"}, ${signals.length - buys} exit${signals.length - buys === 1 ? "" : "s"}).`
      : "No new signals on your stocks in the last 14 days.";
  const marketLine =
    counted > 0
      ? breadth.up / counted >= 0.58
        ? `More NSE stocks rose than fell${asOf ? ` on ${date(asOf)}` : ""}.`
        : breadth.down / counted >= 0.58
          ? `More NSE stocks fell than rose${asOf ? ` on ${date(asOf)}` : ""}.`
          : `About as many NSE stocks rose as fell${asOf ? ` on ${date(asOf)}` : ""}.`
      : "";

  return (
    <div className="flex flex-col gap-6">
      <header className="grid gap-6 border-b border-border pb-6 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
        <div className="min-w-0">
          <p className="text-[13px] text-muted-foreground">
            {longDate(new Date())}. {sessionLine(session)}
            {asOf ? `; prices are from the ${date(asOf)} close.` : "."}
          </p>
          <h1 className="display mt-2 text-[34px] leading-[1.08] md:text-[44px]">
            {greeting()}, <em>{displayName(s).split(" ")[0]}</em>.
          </h1>
          <p data-testid="day-line" className="mt-3 max-w-[44rem] text-[15px] leading-6 text-foreground/80">
            {yourLine} {marketLine}
          </p>
        </div>
        {ent && expiringIn != null && expiringIn <= 14 ? (
          <div className="panel flex items-center gap-4 border-coral/50 p-4">
            <p className="text-[13px] font-medium">
              {ent.plan_name} {ent.status === "trialing" ? "trial" : "plan"} ends in {Math.max(expiringIn, 0)} day{expiringIn === 1 ? "" : "s"}
            </p>
            <ButtonLink href="/app/billing" size="sm" variant="coral">
              Renew
            </ButtonLink>
          </div>
        ) : null}
      </header>

      <FirstRun userId={s.userId} steps={firstRun} />

      <section aria-label="Summary" data-testid="overview-summary" className="panel grid grid-cols-2 divide-border md:grid-cols-4 md:divide-x">
        {!can(s, "portfolio") ? (
          <div className="col-span-2 flex flex-col justify-center gap-1 p-4 lg:col-span-3">
            <span className="text-[12.5px] text-muted-foreground">Your portfolio</span>
            <p className="text-[13.5px]">
              Holdings and P&amp;L are on Pro.{" "}
              <Link href="/app/billing" className="underline underline-offset-4">
                See plans
              </Link>
            </p>
          </div>
        ) : holdings.length === 0 ? (
          <div className="col-span-2 flex flex-col justify-center gap-1 p-4 lg:col-span-3">
            <span className="text-[12.5px] text-muted-foreground">Your portfolio</span>
            <p className="text-[13.5px]">
              No holdings yet. Add what you own to see its value and your P&amp;L here.{" "}
              <Link href="/app/portfolio" className="underline underline-offset-4">
                Add a holding
              </Link>
            </p>
          </div>
        ) : (
          <>
            <Figure label="Portfolio value" value={rupeesCompact(port.value)} sub={`${holdings.length} holding${holdings.length === 1 ? "" : "s"}`} />
            <Figure label="Today's P&L" value={<Delta value={port.dayPnl} kind="inr" />} sub={<Delta value={port.dayPct} />} />
            <Figure label="Total P&L" value={<Delta value={port.totalPnl} kind="inr" />} sub={<Delta value={port.totalPct} />} />
          </>
        )}
        <Figure
          className={portfolioShown ? undefined : "md:col-span-2 lg:col-span-1"}
          label="On your radar"
          value={
            <>
              {used}
              <span className="text-muted-foreground"> of {ent?.max_watchlist_symbols ?? "∞"}</span>
            </>
          }
          sub={ent ? `${ent.plan_name} plan` : undefined}
        />
      </section>

      <div className="grid min-w-0 gap-6 xl:grid-cols-[minmax(0,1fr)_360px] xl:items-start">
        <Panel
          title="Market Radar"
          meta={radarSymbols.length ? `${radarSymbols.length} stock${radarSymbols.length === 1 ? "" : "s"}` : undefined}
          bodyClassName={radarSymbols.length ? "p-0" : undefined}
          actions={
            <Link href="/app/watchlist" className="inline-flex items-center gap-1 text-[12px] text-muted-foreground hover:text-foreground">
              Manage <ArrowUpRightIcon size={12} aria-hidden />
            </Link>
          }
        >
          {radarSymbols.length === 0 ? (
            <Empty title="Your radar is empty." action={<ButtonLink href="/app/markets" size="sm">Browse the market</ButtonLink>}>
              Add up to {ent?.max_watchlist_symbols ?? 10} stocks to follow. Their price, signals and research show up here.
            </Empty>
          ) : (
            <RadarList symbols={radarSymbols} quotes={allQuotes} sparks={sparks} notes={noteBySymbol} />
          )}
        </Panel>

        <div className="flex min-w-0 flex-col gap-6">
          <Panel title="Your signals" meta="Last 14 days" info="Buy and exit signals on stocks on your radar or in your portfolio, from the last 14 days." bodyClassName="p-0">
            {signals.length === 0 ? (
              <p className="px-4 py-6 text-[13px] text-muted-foreground">
                {tracked.length ? "No signals on your stocks in the last 14 days." : "Signals on your stocks will show here."}
              </p>
            ) : (
              <ol>
                {signals.map((sg) => (
                  <li key={sg.id} className="flex items-start gap-3 border-b border-border/70 px-4 py-3 last:border-0">
                    <Badge tone={sg.signal_type === "buy" ? "gain" : "loss"} className="mt-0.5 w-14 justify-center">
                      {sg.signal_type === "buy" ? "▲ Buy" : "▼ Exit"}
                    </Badge>
                    <div className="min-w-0 flex-1">
                      <Link prefetch={false} href={`/app/markets/${encodeURIComponent(sg.symbol)}`} className="num text-[13px] font-medium hover:underline">
                        {sg.symbol}
                      </Link>
                      <p className="text-[12px] text-muted-foreground">
                        {strategyLabel[sg.strategy] ?? sg.strategy}, at <span className="num">{price(Number(sg.payload.close))}</span>
                      </p>
                    </div>
                    <span className="num shrink-0 text-[11px] text-muted-foreground">{relative(sg.generated_at)}</span>
                  </li>
                ))}
              </ol>
            )}
          </Panel>

          <Panel
            title="Your headlines"
            actions={
              <Link href="/app/news" className="inline-flex items-center gap-1 text-[12px] text-muted-foreground hover:text-foreground">
                All news <ArrowUpRightIcon size={12} aria-hidden />
              </Link>
            }
          >
            {headlines.length === 0 ? (
              <p className="text-[13px] text-muted-foreground">
                {tracked.length ? "No headlines on your stocks yet." : "News about your stocks will show here."}
              </p>
            ) : (
              <NewsList items={headlines} showSummary={false} />
            )}
          </Panel>
        </div>
      </div>

      <MarketBreadthCard breadth={breadth} />
    </div>
  );
}

/** Whether the NSE is open now, in words. */
function sessionLine(session: ReturnType<typeof nseSession>) {
  if (session.state === "open") return session.isHoliday ? "NSE's Muhurat session is open" : "NSE is open";
  if (session.state === "pre-open") return "NSE is in its pre-open session";
  if (session.isWeekend) return "NSE is closed for the weekend";
  if (session.isHoliday && session.holidayName) return `NSE is closed for ${session.holidayName}`;
  return "NSE is closed";
}

/** One figure in the summary band: a plain label, the number, a line under it. */
function Figure({ label, value, sub, className }: { label: string; value: ReactNode; sub?: ReactNode; className?: string }) {
  return (
    <div className={`flex min-w-0 flex-col gap-1 p-4 ${className ?? ""}`}>
      <span className="text-[12.5px] text-muted-foreground">{label}</span>
      <span className="num truncate text-[22px] leading-7">{value}</span>
      {sub ? <span className="text-[12px] text-muted-foreground">{sub}</span> : null}
    </div>
  );
}
