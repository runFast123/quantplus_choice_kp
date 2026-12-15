import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { after } from "next/server";
import { ArrowLeftIcon } from "@phosphor-icons/react/ssr";
import { MarketChartView } from "@/components/charts/market-chart-view";
import type { ChartMarker } from "@/components/charts/price-chart";
import { BacktestLab } from "@/components/market/backtest-lab";
import { RememberSymbol } from "@/components/shell/recent-symbols";
import { RadarToggle } from "@/components/market/radar-toggle";
import { TradePlan } from "@/components/market/trade-plan";
import { TradeLogs, type RuleLog } from "@/components/market/trade-logs";
import { HeadStart } from "@/components/market/head-start";
import { StayInCard } from "@/components/market/stay-in";
import { NewsList } from "@/components/news/news-list";
import { AiRead } from "@/components/research/ai-read";
import { SymbolAiChat } from "@/components/research/symbol-ai-chat";
import { FactorBreakdown } from "@/components/research/factor-breakdown";
import { Delta, RangeBar, ScoreBar, StanceBadge } from "@/components/ui/data";
import { Glance, GlanceStrip, RsiTrack, TrendSpark } from "@/components/market/at-a-glance";
import { Empty, Panel, PlanGate } from "@/components/ui/layout";
import { date, price, priceMean, qty, rupees, signedInt, strategyLabel, volume } from "@/lib/format";
import { DIP_EXIT, isDipRule } from "@/lib/dip-rules";
import { RULES, hasSuperTrendExit, ruleOf } from "@/lib/rules";
import { isTrendRule, reviewDate } from "@/lib/strong-trend";
import { checkKey, signalDayOf } from "@/lib/signal-checks";
import { CheckTag } from "@/components/market/check-tag";
import { HealthChip } from "@/components/market/rule-health";
import { SectionTabs } from "@/components/ui/section-tabs";
import { InfoTip } from "@/components/ui/info-tip";
import { PRICE_SOURCE } from "@/lib/market";
import { setAsideSentence, type CandleCheck } from "@/lib/price-checks";
import type { Holding, Quote, RetiredSymbol, Signal } from "@/lib/types";
import { RetiredNote } from "@/components/market/retired-note";
import { setupsOf } from "@/lib/setups";
import { stayInState } from "@/lib/stay-in";
import { markerFromSignal } from "@/lib/signal-trade";
import { BULLISH, milestoneNames } from "@/lib/signal-words";
import { buildTradeLog, summarizeTradeLog } from "@/lib/trade-log";
import { getCandles, getLatestRuleHealth, getRetired, normalizeQuote } from "@/server/market-data";
import { getNews, getResearch } from "@/server/news-data";
import { refreshSymbolNews } from "@/server/privileged/news";
import { can, requireSession } from "@/server/session";

export async function generateMetadata({ params }: PageProps<"/app/markets/[symbol]">): Promise<Metadata> {
  return { title: decodeURIComponent((await params).symbol).toUpperCase() };
}

export default async function SymbolPage({ params }: PageProps<"/app/markets/[symbol]">) {
  const symbol = decodeURIComponent((await params).symbol).toUpperCase();
  const ALIAS_MAP: Record<string, string> = {
    FINNIFTY: "NIFTYFINSERV",
    "FIN-NIFTY": "NIFTYFINSERV",
    NIFTY50: "NIFTY",
    CNXNIFTY: "NIFTY",
    NIFTYBANK: "BANKNIFTY",
    CNXBANK: "BANKNIFTY",
    MIDCPNIFTY: "NIFTYMIDCAP50",
    NIFTYJR: "NIFTY100",
  };
  if (ALIAS_MAP[symbol]) {
    redirect(`/app/markets/${ALIAS_MAP[symbol]}`);
  }
  const s = await requireSession();
  const db = s.supabase;

  // Everything the page needs in one round trip (none of these depend on each other).
  const [quoteRes, candles, signalsRes, radarRes, holdingsRes, watchRes, [note], news, aiKeysRes, aiConsentRes, checkRes, health, priceChecksRes] = await Promise.all([
    db.from("market_snapshot").select("*").eq("symbol", symbol).eq("exchange", "NSE").maybeSingle(),
    getCandles(db, symbol),
    db.from("trading_signals").select("*").eq("symbol", symbol).order("generated_at", { ascending: false }).limit(200),
    db.from("watchlist_items").select("id").eq("symbol", symbol).limit(1),
    can(s, "portfolio") ? db.from("holdings").select("*").eq("symbol", symbol) : Promise.resolve({ data: [] as Holding[] }),
    db.from("signal_watch").select("strategy, signal_day, limit_price, stop").eq("symbol", symbol),
    getResearch(db, [symbol]),
    getNews(db, { symbols: [symbol], limit: 12 }),
    can(s, "ai_byok") ? db.from("ai_provider_keys").select("id").eq("status", "active").neq("provider", "other").limit(1) : Promise.resolve({ data: [] }),
    db.from("user_consents").select("id").eq("purpose", "ai_processing").is("withdrawn_at", null).limit(1),
    db.from("signal_checks").select("strategy, signal_day").eq("symbol", symbol).eq("tagged", true).limit(200),
    getLatestRuleHealth(db), // each rule's latest check only: the chips show no history (a year was 316 kB in two reads)
    // Days whose price looked wrong and the rules set aside (ADR-053), newest first; the 500 largest only (the rules'
    // stocks, which an admin can review).
    db.from("candle_checks_review")
      .select("symbol, exchange, day, prev_close, open, high, low, close, bad_open, bad_high, bad_low, status")
      .eq("symbol", symbol)
      .eq("exchange", "NSE")
      .in("status", ["suspect", "bad"])
      .order("day", { ascending: false })
      .limit(3),
  ]);
  if (!quoteRes.data) {
    const retired = (await getRetired(db, [symbol])).get(symbol);
    if (!retired) notFound();
    return <RetiredSymbolPage r={retired} />;
  }

  const q = normalizeQuote(quoteRes.data as Quote);
  // No headline in 6 hours: look for this company's news after the page is sent (never delays it; at most one search
  // per stock per 6 hours however many people open it, ADR-062). The next visit shows what it found.
  if (q.segment === "equity" || q.segment === "sme") {
    const newest = news[0]?.published_at ?? null;
    after(() => refreshSymbolNews(symbol, newest).catch(() => 0));
  }
  const signals = (signalsRes.data ?? []) as Signal[];
  const markers: ChartMarker[] = signals.map(markerFromSignal);

  // The targets calculator follows the last buy of a rule with targets. Strong trend (a safety stop and a 60-session
  // review) and the dip rules (a safety stop and a bounce exit) were tested with their own plans instead. Only the old
  // rules carry targets, so it follows one of theirs only from the last 30 days; otherwise it starts from today's price
  // (a months-old retired-rule buy with a breached stop read as a live plan next to "No open signal").
  const lastDay = candles.length ? new Date(candles[candles.length - 1].ts).getTime() : 0;
  const latestBuySignal = signals.find(
    (s) =>
      s.signal_type === "buy" && !isTrendRule(s.strategy) && !isDipRule(s.strategy) &&
      lastDay - new Date(s.generated_at).getTime() < 30 * 86400000,
  );
  // Each rule's latest signal on this stock, when it is a buy that has not closed yet (lib/rules.ts, in display order).
  const openOf = (kind: "trend" | "dip") =>
    RULES.filter((r) => r.kind === kind)
      .map((r) => signals.find((s) => s.strategy === r.key))
      .filter((s): s is Signal => s?.signal_type === "buy");
  const openTrends = openOf("trend");
  const openDips = openOf("dip");
  const watches = watchRes.data ?? [];
  // Signal checks (ADR-038): which of this stock's open signals and dip-buy levels carry a tag.
  const tagged = new Set((checkRes.data ?? []).map((c) => checkKey(c.strategy, symbol, c.signal_day)));
  const signalEntry = latestBuySignal ? Number(latestBuySignal.payload.close) : null;
  const signalStop = latestBuySignal?.payload.stop ? Number(latestBuySignal.payload.stop) : null;

  const closes = candles.map((c) => c.close);
  const sma = (n: number) => (closes.length >= n ? priceMean(closes.slice(-n)) : null);
  const sma20 = sma(20);
  const sma50 = sma(50);
  const sma200 = sma(200);

  const holdings = (holdingsRes.data ?? []) as Holding[];
  const held = holdings.reduce((a, h) => a + Number(h.quantity), 0);
  const avgCost = held ? holdings.reduce((a, h) => a + Number(h.quantity) * Number(h.avg_price), 0) / held : 0;

  // The Stay-in Plan (lib/stay-in.ts) follows the latest trend-rule buy, also after the rule's own 60-session trade ended.
  const stayIn = q.segment !== "index" ? stayInState(candles, signals) : null;
  const stayInMessages =
    stayIn && held > 0 && can(s, "stay_in")
      ? Boolean((await db.from("notification_prefs").select("stay_in").maybeSingle()).data?.stay_in)
      : false;

  const aiReason = !can(s, "ai_byok")
    ? "AI reads with your own key are part of Pro."
    : !aiConsentRes.data?.length
      ? "Allow AI processing in Settings → Privacy, then add a key in"
      : !aiKeysRes.data?.length
        ? "Add an Anthropic, OpenAI or Gemini key in"
        : undefined;

  // At a glance: where the price sits against its long average, how hot it is, and what the rules say now.
  const vs200 = sma200 && q.last_price ? ((q.last_price - sma200) / sma200) * 100 : null;
  // The last ~6 months of closes and the 200-day average under them, for the trend drawing.
  const TREND_DAYS = 126;
  const trendFrom = Math.max(0, closes.length - TREND_DAYS);
  const trendAvg: (number | null)[] = [];
  {
    let sum = closes.slice(Math.max(0, trendFrom - 199), trendFrom).reduce((a, b) => a + b, 0);
    for (let i = trendFrom; i < closes.length; i++) {
      sum += closes[i];
      if (i - 200 >= 0) sum -= closes[i - 200];
      trendAvg.push(i >= 199 ? sum / 200 : null);
    }
  }
  const openNow = [...openDips, ...openTrends][0];
  const watchNow = watches[0];
  const ruleNow = openNow?.strategy ?? watchNow?.strategy;

  const notes = (
    <>
      {openTrends.map((t) => (
        <div key={t.id} className="rounded-md border border-border p-3 text-[13px] leading-5">
          <p className="flex flex-wrap items-center gap-2 font-medium">
            Open {strategyLabel[t.strategy]} {BULLISH.toLowerCase()} signal · {date(t.generated_at)}
            {t.strategy === "strong_trend" && tagged.has(checkKey(t.strategy, symbol, signalDayOf(t))) ? <CheckTag rule="strong_trend" /> : null}
            <HealthChip row={health.get(t.strategy)} prefix="Rule:" />
            <InfoTip label={`About the ${strategyLabel[t.strategy]} signal`}>
              {ruleOf(t.strategy) ? `Why: ${ruleOf(t.strategy)!.why}. ` : ""}
              {hasSuperTrendExit(t.strategy)
                ? "Entered at the next open. It closes at the next open after its trend turns down. No safety stop and no time limit."
                : "No fixed level to close at: in testing, holding to the review after 60 trading sessions did better than closing early."}
            </InfoTip>
          </p>
          <p className="num mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-muted-foreground">
            <span>Signal ₹{price(Number(t.payload.close))}</span>
            {hasSuperTrendExit(t.strategy) ? (
              <span className="font-sans">Closes when its trend turns down</span>
            ) : (
              <>
                <span>
                  Stop <span className="text-loss">₹{price(Number(t.payload.stop))}</span>
                </span>
                <span>Review ~{date(reviewDate(t.generated_at).toISOString())}</span>
              </>
            )}
          </p>
        </div>
      ))}
      {openDips.map((d) => (
        <div key={d.id} className="rounded-md border border-border p-3 text-[13px] leading-5">
          <p className="flex flex-wrap items-center gap-2 font-medium">
            Open {strategyLabel[d.strategy]} trade · {date(d.generated_at)}
            {d.strategy === "rsi_dip" && tagged.has(checkKey(d.strategy, symbol, signalDayOf(d))) ? <CheckTag rule="rsi_dip" /> : null}
            <HealthChip row={health.get(d.strategy)} prefix="Rule:" />
            <InfoTip label={`About the ${strategyLabel[d.strategy]} trade`}>Entered on a dip in a rising stock. {DIP_EXIT}.</InfoTip>
          </p>
          <p className="num mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-muted-foreground">
            <span>Entered ₹{price(Number(d.payload.fill))}</span>
            <span>
              Stop <span className="text-loss">₹{price(Number(d.payload.stop))}</span>
            </span>
          </p>
        </div>
      ))}
      {watches.map((w) => (
        <div key={w.strategy} className="rounded-md border border-border p-3 text-[13px] leading-5">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-medium">
            <span>{strategyLabel[w.strategy]} level for the next session</span>
            {w.strategy === "rsi_dip" && tagged.has(checkKey(w.strategy, symbol, w.signal_day)) ? <CheckTag rule="rsi_dip" /> : null}
            <HealthChip row={health.get(w.strategy)} prefix="Rule:" />
            <InfoTip label="About this level">
              From the close of {date(w.signal_day)}. If the price trades down to the level in the next session the rule enters
              there; otherwise the level expires.
            </InfoTip>
          </p>
          <p className="num mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-muted-foreground">
            <span>
              Entry at or under <span className="text-foreground">₹{price(Number(w.limit_price))}</span>
            </span>
            <span>
              Stop ~<span className="text-loss">₹{price(Number(w.stop))}</span>
            </span>
          </p>
        </div>
      ))}
    </>
  );

  const planTab = (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_320px] xl:grid-cols-[minmax(0,1fr)_360px]">
      <div className="flex min-w-0 flex-col gap-4">
        {openTrends.length || openDips.length || watches.length ? <div className="flex flex-col gap-3">{notes}</div> : null}
        {stayIn ? (
          can(s, "stay_in") ? (
            <Panel title="Stay-in Plan" info="Optional: instead of closing on the 60th session, stay with a trend rule's bullish signal until the stock closes below its 200-day average.">
              <StayInCard state={stayIn} held={held > 0} messages={stayInMessages} />
            </Panel>
          ) : (
            <PlanGate feature="Stay-in Plan" />
          )
        ) : null}
        {q.segment !== "index" ? (
          can(s, "head_start") ? (
            <Panel title="Am I too late?" info="How far the stock has already run, and why following our signals has paid better than following the common indicators.">
              <HeadStart lastPrice={q.last_price} low={q.low_52w} high={q.high_52w} />
            </Panel>
          ) : (
            <PlanGate feature="Am I too late?" />
          )
        ) : null}
        {q.last_price ? (
          <Panel
            title="Your plan: stop and levels"
            meta={latestBuySignal ? `From the ${strategyLabel[latestBuySignal.strategy] ?? latestBuySignal.strategy} ${BULLISH.toLowerCase()} signal` : "From today's price"}
            info="A stop and three price levels for your own plan, worked out from the price, its averages and RSI. Research, not advice."
          >
            <TradePlan
              key={q.symbol}
              symbol={q.symbol}
              lastPrice={q.last_price}
              rsi={q.rsi}
              sma20={sma20}
              sma50={sma50}
              signalEntry={signalEntry}
              signalStop={signalStop}
              levelNames={milestoneNames(latestBuySignal?.strategy)}
            />
          </Panel>
        ) : null}
      </div>
      <div id="levels" className="flex min-w-0 flex-col gap-4">
        {held > 0 ? (
          <Panel title="Your position">
            <dl className="grid grid-cols-2 gap-3 text-[13px]">
              <Level label="Quantity" value={qty(held)} />
              <Level label="Avg cost" value={price(avgCost)} />
              <Level label="Value" value={rupees(held * (q.last_price ?? 0))} />
              <div>
                <dt className="eyebrow">P&amp;L</dt>
                <dd className="mt-0.5">
                  <Delta value={(q.last_price! - avgCost) * held} kind="inr" />
                </dd>
              </div>
            </dl>
          </Panel>
        ) : null}
        <Panel title="Key levels">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-[13px]">
            <Level label="Prev close" value={price(q.prev_close)} />
            <Level label="Volume" value={volume(q.volume)} />
            <Level label="SMA 20" value={price(sma20)} hint={sma20 && q.last_price ? (q.last_price >= sma20 ? "above" : "below") : undefined} />
            <Level label="SMA 50" value={price(sma50)} hint={sma50 && q.last_price ? (q.last_price >= sma50 ? "above" : "below") : undefined} />
            <Level label="SMA 200" value={price(sma200)} hint={sma200 && q.last_price ? (q.last_price >= sma200 ? "above" : "below") : undefined} />
            <Level label="RSI 14" value={q.rsi != null ? q.rsi.toFixed(1) : "—"} hint={q.rsi != null ? (q.rsi >= 70 ? "overbought" : q.rsi <= 30 ? "oversold" : "neutral") : undefined} />
            <div className="col-span-2 pt-1">
              <dt className="eyebrow mb-2">52-week range</dt>
              <dd>
                <RangeBar low={q.low_52w} high={q.high_52w} value={q.last_price} />
                <span className="num mt-1.5 flex justify-between text-[11.5px] text-muted-foreground">
                  <span>{price(q.low_52w)}</span>
                  <span>{price(q.high_52w)}</span>
                </span>
              </dd>
            </div>
          </dl>
        </Panel>
      </div>
    </div>
  );

  const aiBlock = aiReason ? (
    <div>
      <p className="eyebrow mb-2">AI research &amp; reads</p>
      <p className="text-[12.5px] leading-5 text-muted-foreground">
        {aiReason}{" "}
        <Link href="/app/integrations" className="text-foreground underline underline-offset-4 hover:text-foreground/80">
          Integrations
        </Link>
      </p>
    </div>
  ) : (
    <>
      <div>
        <p className="eyebrow mb-2">Ask about this stock</p>
        <SymbolAiChat symbol={q.symbol} ready={true} />
      </div>
      {note ? (
        <div>
          <p className="eyebrow mb-2">Full AI research note</p>
          <AiRead symbol={q.symbol} ready={true} />
        </div>
      ) : null}
    </>
  );

  const researchTab = (
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,0.85fr)]">
      <Panel
        title="Research note"
        meta={note ? date(note.as_of) : undefined}
        actions={
          <span className="flex items-center gap-3">
            {q.segment === "equity" || q.segment === "sme" ? (
              <Link href={`/app/research?symbol=${encodeURIComponent(q.symbol)}`} className="text-[12px] text-muted-foreground hover:text-foreground">
                Value check
              </Link>
            ) : null}
            <Link href="/app/research" className="text-[12px] text-muted-foreground hover:text-foreground">
              All notes
            </Link>
          </span>
        }
      >
        {!note ? (
          <div className="flex flex-col gap-5">
            <Empty title="No note yet." />
            <div className="flex flex-col gap-4 border-t border-border pt-4">{aiBlock}</div>
          </div>
        ) : (
          <div className="flex flex-col gap-5">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
              <StanceBadge stance={note.stance} />
              <ScoreBar score={note.score} width={160} />
              {note.prev_score != null ? (
                <span className="text-[12px] text-muted-foreground">
                  previous <span className="num">{signedInt(note.prev_score)}</span>
                  {note.prev_stance && note.prev_stance !== note.stance ? ` (${note.prev_stance})` : ""}
                </span>
              ) : null}
            </div>
            <p className="display text-[20px] leading-snug">{note.headline}</p>
            <FactorBreakdown factors={note.factors} />
            <div className="flex flex-col gap-4 border-t border-border pt-4">{aiBlock}</div>
          </div>
        )}
      </Panel>

      <Panel title="Headlines">
        {news.length === 0 ? (
          <Empty title="No headlines yet." />
        ) : (
          <>
            <NewsList items={news.slice(0, 5)} showSummary={false} hideSymbol={q.symbol} />
            {news.length > 5 ? (
              <details className="group mt-2">
                <summary className="cursor-pointer select-none text-[12.5px] text-muted-foreground hover:text-foreground">
                  <span className="group-open:hidden">Show {news.length - 5} more headlines</span>
                  <span className="hidden group-open:inline">Show fewer</span>
                </summary>
                <div className="mt-2">
                  <NewsList items={news.slice(5)} showSummary={false} hideSymbol={q.symbol} />
                </div>
              </details>
            ) : null}
          </>
        )}
      </Panel>
    </div>
  );

  // Trade logs (ADR-082): every trade each rule in use took on this stock, worked out from its signals and the candles
  // here on the server so the browser gets rows, not a second copy of the prices.
  const logs: RuleLog[] = RULES.map((r) => {
    const rows = buildTradeLog(signals, candles, r.key);
    return { rule: r.key, name: r.name, why: r.why, rows, summary: summarizeTradeLog(rows) };
  });
  // The log opens on the rule with a trade open now, else the one that signalled last.
  const latestRuleSignal = signals.find((sg) => RULES.some((r) => r.key === sg.strategy));
  const initialRule = ruleNow ?? latestRuleSignal?.strategy ?? RULES[0].key;

  const tradesTab = (
    <Panel
      title={`Trade logs on ${q.symbol}`}
      info="Every trade a rule took on this stock: when it turned bullish and bearish, the result, and how high and low the price went in between. Before costs. A rule's full record across all stocks is on the Signals page."
    >
      <TradeLogs symbol={q.symbol} logs={logs} initialRule={initialRule} />
    </Panel>
  );

  const backtestTab = (
    <Panel title="Backtest Lab" info="Try a monthly SIP or a rule on this stock's past prices.">
      {candles.length >= 20 ? <BacktestLab candles={candles} symbol={q.symbol} /> : <Empty title="Not enough price history yet." />}
    </Panel>
  );

  return (
    <div className="flex flex-col gap-5">
      <Link href="/app/markets" className="inline-flex w-fit items-center gap-1.5 text-[12.5px] text-muted-foreground hover:text-foreground">
        <ArrowLeftIcon size={13} aria-hidden /> Markets
      </Link>

      <header className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <p className="eyebrow">
            {q.exchange} · {q.segment === "index" ? "Index" : q.segment === "etf" ? "ETF" : `${q.sector ?? "Unclassified"}${q.segment === "sme" ? " · SME" : ""}`}
          </p>
          <h1 className="display mt-1 text-[32px] leading-tight md:text-[40px]">{q.name}</h1>
          <div className="mt-2 flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <span className="num text-[15px] font-medium">{q.symbol}</span>
            <span className="num text-[30px] leading-none">₹{price(q.last_price)}</span>
            <Delta value={q.change} kind="abs" className="text-[15px]" />
            <Delta value={q.change_pct} className="text-[15px]" showGlyph={false} />
            <span className="text-[12px] text-muted-foreground">
              Close · {date(q.as_of)} · {PRICE_SOURCE}
            </span>
          </div>
          {setupsOf(q.setups).length ? (
            <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[12px] text-muted-foreground" data-testid="symbol-setups">
              <span>Setups:</span>
              {setupsOf(q.setups).map((x) => (
                <Link
                  key={x.key}
                  href={`/app/markets?setup=${x.key}`}
                  title={`${x.rule} See every stock that matched today.`}
                  className="rounded-[4px] bg-foreground/[0.06] px-1.5 py-0.5 text-[11px] font-medium text-foreground/80 hover:bg-foreground/[0.1] hover:text-foreground"
                >
                  {x.label}
                </Link>
              ))}
            </div>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <RadarToggle symbol={q.symbol} exchange={q.exchange} onRadar={Boolean(radarRes.data?.length)} size="md" />
        </div>
      </header>

      <RememberSymbol symbol={q.symbol} name={q.name} segment={q.segment ?? "equity"} />

      {/* At a glance (ADR-073): five plain answers, each with a small drawing, before any detail */}
      <GlanceStrip>
        <Glance
          label="Long-term direction"
          info="The dashed line is the average of the last 200 closes. A price above it means the long trend is up."
          answer={
            vs200 != null ? (
              <span className={vs200 >= 0 ? "text-gain" : "text-loss"}>{vs200 >= 0 ? "▲ Rising" : "▼ Falling"}</span>
            ) : (
              <span className="text-[13px] font-normal text-muted-foreground">Not enough history</span>
            )
          }
          detail={vs200 != null ? `${Math.abs(vs200).toFixed(1)}% ${vs200 >= 0 ? "above" : "below"} its average` : undefined}
          visual={vs200 != null ? <TrendSpark closes={closes.slice(trendFrom)} average={trendAvg} above={vs200 >= 0} /> : undefined}
        />
        <Glance
          label="How hot it is"
          info="RSI 14: 70 or more means it rose fast lately, 30 or less that it fell fast."
          answer={
            q.rsi != null ? (
              <>
                {q.rsi >= 70 ? "Running hot" : q.rsi <= 30 ? "Beaten down" : "Calm"}{" "}
                <span className="text-[12px] font-normal text-muted-foreground">
                  RSI <span className="num">{q.rsi.toFixed(1)}</span>
                </span>
              </>
            ) : (
              <span className="text-muted-foreground">—</span>
            )
          }
          visual={q.rsi != null ? <RsiTrack rsi={q.rsi} /> : undefined}
        />
        <Glance
          label="Our rules now"
          answer={
            ruleNow ? (
              <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                <a href="#plan" className="hover:underline">
                  {openNow
                    ? `${strategyLabel[openNow.strategy]} ${isDipRule(openNow.strategy) ? "trade" : "signal"} open`
                    : `${strategyLabel[watchNow!.strategy]} level ₹${price(Number(watchNow!.limit_price))}`}
                </a>
                <HealthChip row={health.get(ruleNow)} prefix="Rule:" />
              </span>
            ) : (
              "No open signal"
            )
          }
        />
        <Glance
          label="Research note"
          answer={
            note ? (
              <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <a href="#research" className="inline-flex hover:underline">
                  <StanceBadge stance={note.stance} />
                </a>
                <ScoreBar score={note.score} width={88} />
              </span>
            ) : (
              <span className="text-[13px] font-normal text-muted-foreground">No note yet</span>
            )
          }
          foot={note ? <p className="line-clamp-2 text-[11.5px] leading-4 text-muted-foreground">{note.headline}</p> : undefined}
        />
      </GlanceStrip>

      <div id="chart" className="scroll-mt-28">
        <MarketChartView candles={candles} markers={markers} symbol={q.symbol} exchange={q.exchange} />
        {(priceChecksRes.data ?? []).length > 0 && (
          <div className="mt-2 rounded-md border border-border bg-card px-3 py-2 text-[12.5px] text-muted-foreground" data-testid="price-set-aside">
            <p className="font-medium text-foreground">A price we set aside</p>
            {((priceChecksRes.data ?? []) as CandleCheck[]).map((k) => (
              <p key={k.day} className="mt-0.5">
                {setAsideSentence(k)}
              </p>
            ))}
          </div>
        )}
      </div>

      <SectionTabs
        label="Stock details"
        tabs={[
          { id: "plan", label: "Plan", aliases: ["levels"], content: planTab },
          { id: "trades", label: "Trade logs", aliases: ["history"], content: tradesTab },
          { id: "research", label: "Research & news", aliases: ["news"], content: researchTab },
          { id: "backtest", label: "Backtest", content: backtestTab },
        ]}
      />
    </div>
  );
}

function Level({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div>
      <dt className="eyebrow">{label}</dt>
      <dd className="mt-0.5 flex items-baseline gap-1.5">
        <span className="num">{value}</span>
        {hint ? <span className="text-[11px] text-muted-foreground">{hint}</span> : null}
      </dd>
    </div>
  );
}

function RetiredSymbolPage({ r }: { r: RetiredSymbol }) {
  return (
    <div className="flex flex-col gap-6">
      <Link href="/app/markets" className="inline-flex w-fit items-center gap-1.5 text-[12.5px] text-muted-foreground hover:text-foreground">
        <ArrowLeftIcon size={13} aria-hidden /> Markets
      </Link>
      <header className="border-b border-border pb-6">
        <p className="eyebrow">NSE · no longer trades</p>
        <h1 className="display mt-1 text-[34px] leading-tight md:text-[42px]">{r.name}</h1>
        <p className="num mt-2 text-[15px] font-medium">{r.symbol}</p>
      </header>
      <Panel title="What happened">
        <p className="max-w-2xl text-[14px] leading-6">{r.status_note ?? "This symbol is no longer listed, so there are no new prices for it."}</p>
        <RetiredNote r={r} className="mt-3 block text-[13px] text-muted-foreground" />
      </Panel>
    </div>
  );
}
