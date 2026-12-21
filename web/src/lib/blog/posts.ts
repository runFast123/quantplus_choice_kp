// The five blog posts: each live rule next to the usual way of using the same indicator. Every number in the text is
// read from data.ts (the test, research/strategies/compare_blog.py), so the words and the charts cannot disagree.
// House style for this text: plain words, no jargon without a one line meaning, no hyphens or dashes, research not
// advice, and the result that goes against us is said as plainly as the ones that go for us.
import { BLOG_DATA as D } from "./data";
import { count, in100, pct, result } from "./format";
import type { Block, Post, RuleKey } from "./types";

const PUBLISHED = "2026-11-05";

const yearsWon = (k: RuleKey) => {
  const u = new Map(D[k].usual.years.map((y) => [y.year, y.made_money_pct]));
  const o = D[k].ours.years.filter((y) => u.has(y.year));
  return { won: o.filter((y) => y.made_money_pct > u.get(y.year)!).length, of: o.length };
};

const method = (usualHow: string): Block[] => [
  { type: "h2", id: "how-we-tested", text: "How we tested it" },
  {
    type: "p",
    text:
      `Both versions ran on exactly the same stocks and the same days: each year's 300 most traded NSE stocks, from July 2019 to ` +
      `October 2026. Each year uses the stocks that were most traded in that year, so the test cannot cheat by looking only at ` +
      `today's winners. Every trade starts the session after its signal, and ` +
      `every trade pays 0.5% for brokerage, taxes and slippage. A trade still open at the end is left out. Nothing was picked ` +
      `by hand and no losing trade was removed.`,
  },
  { type: "p", text: usualHow },
];

const limits = (k: RuleKey, extra: string[]): Block[] => [
  { type: "h2", id: "what-this-does-not-mean", text: "What this does not mean" },
  {
    type: "list",
    items: [
      `**It is not a promise.** These are results on past prices. Markets change, and a rule that worked for seven years can have a bad year, or several.`,
      `**Our rule still loses.** About ${in100(100 - D[k].ours.all.made_money_pct)} of its trades lost money after costs. Any single trade can be one of them.`,
      ...extra,
      `**It is research, not advice.** A signal is the output of a fixed rule applied the same way to every stock. It does not know your money, your goals or your risk.`,
    ],
  },
];

const howToSee = (ruleName: string, chartButton: string): Block[] => [
  { type: "h2", id: "how-to-use-it", text: "How to see it on your own charts" },
  {
    type: "p",
    text:
      `On QuantsPulse, open any of the 500 largest NSE stocks and open **Trade logs**, then choose **${chartButton}**. You see every ` +
      `past trade of the ${ruleName} rule on that stock, with its bullish signal, its safety stop and how it ended, and can open any ` +
      `of them on the chart. [Open a free account](/signup) to try it.`,
  },
];

const ex = (k: RuleKey) => D[k].example;

// ---------------------------------------------------------------------------------------------------------------- 1
const sma = (): Post => {
  const u = D.sma.usual, o = D.sma.ours, w = yearsWon("sma");
  return {
    slug: "20-50-day-average-crossover-tested-on-nse",
    rule: "sma",
    ruleName: "Structural Momentum",
    usualName: "Usual crossover",
    title: "The 20 and 50 Day Average Crossover Tested on NSE Stocks: Seven Years of Data",
    seoTitle: "20 and 50 Day Average Crossover Tested on NSE Stocks",
    description:
      `The usual 20 and 50 day average crossover made money on ${in100(u.all.made_money_pct)} NSE trades. ` +
      `Our rule Structural Momentum, tested the same way, made money on ${in100(o.all.made_money_pct)}.`,
    keywords: ["SMA 20 50 crossover", "moving average crossover strategy", "golden cross NSE", "20 50 SMA strategy India",
      "moving average backtest NSE", "SMA crossover win rate"],
    published: PUBLISHED,
    updated: PUBLISHED,
    answer:
      `The usual crossover (buy when the 20 day average crosses above the 50 day, sell when it crosses back) made money ` +
      `on ${in100(u.all.made_money_pct)} trades on NSE stocks from 2019 to 2026. Structural Momentum, our rule for a market leader's ` +
      `trend turning up, made money on ${in100(o.all.made_money_pct)}, did better in ${w.won} of ${w.of} years, and took ` +
      `about ${count(o.all.per_year)} trades a year against ${count(u.all.per_year)}.`,
    takeaways: [
      `The plain crossover fires about ${count(u.all.per_year)} trades a year on 300 stocks; most are small losses in sideways markets.`,
      `Structural Momentum is far more selective: about ${count(o.all.per_year)} trades a year on the same stocks.`,
      `Trades that made money: ${pct(u.all.made_money_pct)} for the usual way, ${pct(o.all.made_money_pct)} for Structural Momentum.`,
      `The usual way's average trade was higher over all seven years, thanks to the big runs of 2020 and 2023. In 2024 to 2026 Structural Momentum's was higher.`,
      `When Structural Momentum loses, it loses more per trade. Size each trade so that loss is one you can take.`,
    ],
    blocks: [
      { type: "stats" },
      { type: "h2", id: "the-usual-way", text: "What the usual crossover does" },
      {
        type: "p",
        text:
          `The 20 and 50 day crossover is one of the first tools most traders learn. A moving average is simply the average ` +
          `closing price of the last few days. When the 20 day average rises above the 50 day average, the short term trend has ` +
          `turned up, so you buy. When it falls back under, you sell. It is free on every chart, it is easy to follow, and it ` +
          `catches every big trend.`,
      },
      {
        type: "p",
        text:
          `The trouble is that it also catches everything else. In a sideways market the two averages cross back and forth, and ` +
          `every cross is a new trade. In our test the usual crossover fired about ${count(u.all.per_year)} trades a year on 300 ` +
          `stocks, and the middle trade was ${result(u.all.median_pct)}.`,
      },
      { type: "h2", id: "what-we-change", text: "Where Structural Momentum fits in" },
      {
        type: "p",
        text:
          `Structural Momentum is our rule for a market leader's trend turning up. It is fixed, tested on past prices and run after each ` +
          `close, the same way on every stock. We publish what it did, not how it works.`,
      },
      ...method(
        `The usual crossover was tested the way most people use it: buy at the next open after the 20 day average closes above the ` +
          `50 day, sell when it closes back under, with no stop. One trade per stock at a time for both.`,
      ),
      { type: "h2", id: "results", text: "The results" },
      {
        type: "chart",
        chart: "periods",
        title: "Trades that made money, after costs",
        caption: "Out of every 100 trades. The buttons switch to the average trade and the middle trade.",
      },
      {
        type: "p",
        text:
          `Over all seven years the usual crossover made money on ${pct(u.all.made_money_pct)} of its trades and Structural Momentum on ` +
          `${pct(o.all.made_money_pct)}. The middle trade tells the same story: ${result(u.all.median_pct)} for the usual way, ` +
          `${result(o.all.median_pct)} for Structural Momentum.`,
      },
      {
        type: "p",
        text:
          `One number goes the other way, and you should know it. The **average** usual trade was higher: ` +
          `${result(u.all.avg_pct)} against ${result(o.all.avg_pct)} for Structural Momentum. That average comes from a few huge trends in 2020 ` +
          `and 2023, when almost any crossover worked and a trade held until the cross back could run for many months. In the ` +
          `last three years, 2024 to 2026, that edge was gone: the usual average was ${result(u.recent.avg_pct)} and Structural Momentum's ` +
          `${result(o.recent.avg_pct)}, and Structural Momentum still made money more often (${pct(o.recent.made_money_pct)} against ` +
          `${pct(u.recent.made_money_pct)}).`,
      },
      { type: "table", title: "The usual crossover and Structural Momentum, side by side" },
      { type: "h2", id: "year-by-year", text: "Year by year" },
      {
        type: "chart",
        chart: "years",
        title: "Trades that made money, each year",
        caption: "2019 starts in July and 2026 ends in October. Hover or tap a bar for the trades and the average result.",
      },
      {
        type: "p",
        text:
          `Structural Momentum made money on a larger share of its trades in ${w.won} of the ${w.of} years. A rule that holds up year after ` +
          `year is easier to stick with than one that depends on catching a rare great year.`,
      },
      { type: "h2", id: "spread", text: "Where the results land" },
      {
        type: "chart",
        chart: "spread",
        title: "How every trade ended",
        caption: "Share of each version's trades in each result range, after costs.",
      },
      {
        type: "p",
        text:
          `The usual crossover's losers are spread out, most of them between 2% and 10%: trades that crossed up, crossed back ` +
          `and cost a little each time. Structural Momentum's losers bunch up at 10 to 20%, when a trend fails outright. The average losing ` +
          `trade was ${result(o.all.avg_loss_pct)} for Structural Momentum and ${result(u.all.avg_loss_pct)} for the usual way. In return its ` +
          `winners ran further: ${pct(o.hist.slice(8).reduce((a, b) => a + b, 0), 0)} of its trades made more than 10%, against ` +
          `${pct(u.hist.slice(8).reduce((a, b) => a + b, 0), 0)} for the usual way.`,
      },
      { type: "h2", id: "example", text: `One real stock: ${ex("sma")?.symbol ?? ""}` },
      {
        type: "chart",
        chart: "example",
        title: `${ex("sma")?.symbol ?? ""} daily closes, January 2025 to September 2026`,
        caption:
          "Picked by a fixed rule, not by its result: the most traded stock of 2025 with at least two trades of each kind from January 2025 to June 2026. Hover a mark to see the trade.",
      },
      ...limits("sma", []),
      ...howToSee("Structural Momentum", "Structural Momentum"),
    ],
    faq: [
      {
        q: "Does the 20 and 50 day moving average crossover work on Indian stocks?",
        a: `On its own it made money on ${in100(u.all.made_money_pct)} trades on NSE's most traded stocks from 2019 to 2026, after costs. Its average trade was positive because of a few long trends, but the middle trade was ${result(u.all.median_pct)}. Structural Momentum, our rule for a market leader's trend turning up, made money on ${in100(o.all.made_money_pct)}.`,
      },
      {
        q: "What is Structural Momentum?",
        a: "Our rule for a market leader's trend turning up. It is fixed, tested on past prices and run after each close. We publish its tested results but not its exact conditions.",
      },
      {
        q: "Is the usual crossover's higher average trade a reason to prefer it?",
        a: `Over all seven years its average trade was higher, but that came from a few huge trends in 2020 and 2023. Its middle trade was ${result(u.all.median_pct)} and only ${in100(u.all.made_money_pct)} of its trades made money. In 2024 to 2026 the gap closed.`,
      },
      {
        q: "Can I see this rule's past trades on a stock?",
        a: "Yes. Open any of the 500 largest NSE stocks, choose Structural Momentum under Trade logs, and every past trade shows with its bullish signal, its safety stop, how it ended and how high and low the price went in between.",
      },
    ],
  };
};

// ---------------------------------------------------------------------------------------------------------------- 2

const rsi = (): Post => {
  const u = D.rsi.usual, o = D.rsi.ours, w = yearsWon("rsi");
  return {
    slug: "rsi-below-30-tested-on-nse",
    rule: "rsi",
    ruleName: "Recoil",
    usualName: "Usual RSI 30 buy",
    title: "RSI Below 30 Is Not a Buy Signal: Tested on NSE Stocks",
    seoTitle: "RSI Oversold Strategy Tested on NSE Stocks",
    description:
      `Buying when RSI climbs back above 30 made money on only ${in100(u.all.made_money_pct)} NSE trades. ` +
      `Our rule Recoil, for a sharp, short pullback in a rising stock, made money on ${in100(o.all.made_money_pct)}.`,
    keywords: ["RSI oversold strategy", "RSI 30 buy signal", "RSI strategy NSE", "RSI backtest India", "buy the dip RSI"],
    published: PUBLISHED,
    updated: PUBLISHED,
    answer:
      `Buying when the 14 day RSI climbs back above 30, the way most people read "oversold", made money on only ` +
      `${in100(u.all.made_money_pct)} trades on NSE stocks from 2019 to 2026, and the average trade lost money after costs. ` +
      `Recoil, our rule for a sharp, short pullback in a rising stock, made money on ${in100(o.all.made_money_pct)} and did ` +
      `better in ${w.won} of ${w.of} years.`,
    takeaways: [
      `"Oversold" is not a reason to buy on its own: a stock under RSI 30 is often falling for a good reason.`,
      `The usual RSI 30 buy made money on ${pct(u.all.made_money_pct)} of trades; its average trade was ${result(u.all.avg_pct)}.`,
      `Recoil looks only at a sharp, short pullback in a stock that is still rising.`,
      `It is a short trade: about ${Math.round(o.all.avg_days)} sessions on average.`,
      `It made money on ${pct(o.all.made_money_pct)} of trades. The gains are small per trade, so costs and discipline matter.`,
    ],
    blocks: [
      { type: "stats" },
      { type: "h2", id: "the-usual-way", text: "What the usual RSI signal does" },
      {
        type: "p",
        text:
          `RSI, the Relative Strength Index, scores a stock from 0 to 100 by comparing its recent up days with its down days. ` +
          `Under 30 is called oversold, over 70 overbought. The usual way to trade it: when RSI falls under 30 and then climbs ` +
          `back above it, buy, because the selling seems to be over. Sell when RSI later falls back from above 70, or take a ` +
          `fixed profit or loss.`,
      },
      {
        type: "p",
        text:
          `It sounds sensible, but a stock does not fall under RSI 30 by accident. Often a result disappointed, a sector turned, ` +
          `or the whole market is sliding. Buying every such stock means buying a lot of falling knives. In our test the middle ` +
          `trade of the usual way was ${result(u.all.median_pct)}, which is where its 5% stop sits once costs are paid: at least ` +
          `half of the trades were stopped out.`,
      },
      { type: "h2", id: "what-we-change", text: "Where Recoil fits in" },
      {
        type: "p",
        text:
          `Recoil is our rule for a sharp, short pullback in a rising stock. It is fixed, tested on past prices and run after each ` +
          `close, the same way on every stock. We publish what it did, not how it works.`,
      },
      ...method(
        `The usual RSI signal was tested as many traders use it: buy at the next open after the 14 day RSI closes back above 30, ` +
          `with a 5% stop and an 8% target, and sell when RSI falls back under 70 if neither is hit first. One trade per stock at a time for both.`,
      ),
      { type: "h2", id: "results", text: "The results" },
      {
        type: "chart",
        chart: "periods",
        title: "Trades that made money, after costs",
        caption: "Out of every 100 trades. The buttons switch to the average trade and the middle trade.",
      },
      {
        type: "p",
        text:
          `This is the clearest difference of all five rules. The usual RSI 30 buy made money on ${pct(u.all.made_money_pct)} ` +
          `of trades and its average trade was ${result(u.all.avg_pct, 2)}, so after costs it lost money over seven years. ` +
          `Recoil made money on ${pct(o.all.made_money_pct)}, with an average of ${result(o.all.avg_pct, 2)} and a middle ` +
          `trade of ${result(o.all.median_pct)}. It also held up in the last three years: ${pct(o.recent.made_money_pct)} of trades ` +
          `made money in 2024 to 2026, against ${pct(u.recent.made_money_pct)} for the usual way.`,
      },
      { type: "table", title: "The usual RSI 30 buy and Recoil, side by side" },
      { type: "h2", id: "year-by-year", text: "Year by year" },
      {
        type: "chart",
        chart: "years",
        title: "Trades that made money, each year",
        caption: "2019 starts in July and 2026 ends in October. Hover or tap a bar for the trades and the average result.",
      },
      {
        type: "p",
        text:
          `Recoil made money on a larger share of trades in ${w.won} of ${w.of} years. It was not perfect: in 2020, the year of ` +
          `the crash, more of its trades made money but the losers were deep, so the average trade that year was ` +
          `${result(o.years.find((y) => y.year === 2020)?.avg_pct ?? 0)}.`,
      },
      { type: "h2", id: "spread", text: "Where the results land" },
      {
        type: "chart",
        chart: "spread",
        title: "How every trade ended",
        caption: "Share of each version's trades in each result range, after costs.",
      },
      {
        type: "p",
        text:
          `The usual RSI buy has two piles: a loss of 5 to 10%, where its stop sits, and a gain of 5 to 10%, its target. More ` +
          `trades land in the first pile. Recoil's trades cluster at small gains instead: most bounces are modest, a few ` +
          `percent. A losing trade can still hurt (the average loser was ${result(o.all.avg_loss_pct)}), but about ` +
          `${in100(100 - o.all.made_money_pct)} of its trades lost money.`,
      },
      { type: "h2", id: "example", text: `One real stock: ${ex("rsi")?.symbol ?? ""}` },
      {
        type: "chart",
        chart: "example",
        title: `${ex("rsi")?.symbol ?? ""} daily closes, January 2025 to September 2026`,
        caption:
          "Picked by a fixed rule, not by its result: the most traded stock of 2025 with at least two trades of each kind from January 2025 to June 2026. Hover a mark to see the trade.",
      },
      ...limits("rsi", [
        `**Small gains need low costs.** The average trade is under 1% after our 0.5% cost. If your costs per trade are much higher, the edge shrinks fast.`,
      ]),
      ...howToSee("Recoil", "Recoil"),
    ],
    faq: [
      {
        q: "Is RSI below 30 a good buy signal?",
        a: `Not on its own. Buying when the 14 day RSI climbed back above 30 made money on ${in100(u.all.made_money_pct)} trades on NSE's most traded stocks from 2019 to 2026, and lost money on average after costs. Oversold stocks are often falling for a reason.`,
      },
      {
        q: "What is Recoil?",
        a: "Our rule for a sharp, short pullback in a rising stock. It is fixed, tested on past prices and run after each close. We publish its tested results but not its exact conditions.",
      },
      {
        q: "Why does the usual RSI buy lose money?",
        a: "A stock under RSI 30 has usually fallen for a reason, such as a weak result, a sector turning or a falling market. Buying all of them means buying many stocks that keep falling, and the usual stop and target leave more trades in the loss pile than the gain pile.",
      },
      {
        q: "How long does a Recoil trade last?",
        a: `About ${Math.round(o.all.avg_days)} sessions on average in our test. It is a short trade by design.`,
      },
    ],
  };
};

// ---------------------------------------------------------------------------------------------------------------- 3

const kk = (): Post => {
  const u = D.kk.usual, o = D.kk.ours, w = yearsWon("kk");
  return {
    slug: "break-of-the-20-day-low-tested-on-nse",
    rule: "kk",
    ruleName: "Springboard",
    usualName: "Wait for the bounce",
    title: "Buying a Dip Under the 20 Day Low: Why Waiting for the Bounce Costs You",
    seoTitle: "20 Day Low Dip Strategy Tested on NSE Stocks",
    description:
      `Waiting for a bounce after a break of the 20 day low made money on ${in100(u.all.made_money_pct)} NSE trades. ` +
      `Springboard, our rule for a deeper pullback, made money on ${in100(o.all.made_money_pct)}.`,
    keywords: ["buy the dip strategy", "20 day low strategy", "support breakdown reversal", "swing trading NSE",
      "dip buying backtest India"],
    published: PUBLISHED,
    updated: PUBLISHED,
    answer:
      `When a stock breaks under its 20 day low, the usual advice is to wait for proof of a bounce before buying. On NSE stocks ` +
      `from 2019 to 2026 that made money on only ${in100(u.all.made_money_pct)} trades, and lost money after costs. ` +
      `Springboard, our rule for a deeper pullback in a rising stock, made money on ${in100(o.all.made_money_pct)} and did ` +
      `better in ${w.won} of ${w.of} years.`,
    takeaways: [
      `A break under the 20 day low is a common setup, and the usual way waits for the price to climb back before buying.`,
      `Waiting for that proof means buying late, after the cheap part of the bounce: ${pct(u.all.made_money_pct)} of those trades made money.`,
      `Springboard looks only at a deeper pullback in a stock that is still rising.`,
      `Springboard's trades made money ${pct(o.all.made_money_pct)} of the time.`,
      `It trades far less: about ${count(o.all.per_year)} trades a year against ${count(u.all.per_year)}.`,
    ],
    blocks: [
      { type: "stats" },
      { type: "h2", id: "the-usual-way", text: "What the usual dip trade does" },
      {
        type: "p",
        text:
          `The 20 day low is the lowest price of the last month or so. Many traders treat it as support: a floor where buyers ` +
          `showed up before. When the price pushes at least 1% under that floor, two things can happen. Either the floor breaks ` +
          `and the fall goes on, or sellers run out and the price snaps back.`,
      },
      {
        type: "p",
        text:
          `The usual way plays it safe: wait for proof. Buy only once the price climbs back above the high of the day that broke ` +
          `the floor, within five sessions, then take a quick profit at set targets. The problem is that by the time the proof ` +
          `arrives, much of the bounce has already happened, and the stop under the low is close enough to be hit by normal noise. ` +
          `In our test the middle trade was ${result(u.all.median_pct)}.`,
      },
      { type: "h2", id: "what-we-change", text: "Where Springboard fits in" },
      {
        type: "p",
        text:
          `Springboard is our rule for a deeper pullback in a rising stock. It is fixed, tested on past prices and run after each ` +
          `close, the same way on every stock. We publish what it did, not how it works.`,
      },
      ...method(
        `The usual version was tested as a confirmed reversal: after a low at least 1% under the 20 day low, buy when the price ` +
          `climbs back above that day's high within five sessions; stop at that day's low; half the trade sold at 0.75 times the ` +
          `risk and the rest at 2 times, or at the close of the fifth session. One trade per stock at a time for both.`,
      ),
      { type: "h2", id: "results", text: "The results" },
      {
        type: "chart",
        chart: "periods",
        title: "Trades that made money, after costs",
        caption: "Out of every 100 trades. The buttons switch to the average trade and the middle trade.",
      },
      {
        type: "p",
        text:
          `The usual confirmed bounce made money on ${pct(u.all.made_money_pct)} of its trades, and the average trade was ` +
          `${result(u.all.avg_pct, 2)}. Springboard made money on ${pct(o.all.made_money_pct)}, with an average of ` +
          `${result(o.all.avg_pct, 2)} and a middle trade of ${result(o.all.median_pct)}. By average result the last three years were ` +
          `its best: ${pct(o.recent.made_money_pct)} of trades made money in 2024 to 2026, with an average of ${result(o.recent.avg_pct)}.`,
      },
      { type: "table", title: "Waiting for the bounce and Springboard, side by side" },
      { type: "h2", id: "year-by-year", text: "Year by year" },
      {
        type: "chart",
        chart: "years",
        title: "Trades that made money, each year",
        caption: "2019 starts in July and 2026 ends in October. Hover or tap a bar for the trades and the average result.",
      },
      {
        type: "p",
        text:
          `Springboard made money on a larger share of trades in ${w.won} of ${w.of} years. Its weakest year was 2020: dips in March ` +
          `of that year kept falling, and the average trade was ${result(o.years.find((y) => y.year === 2020)?.avg_pct ?? 0)}. ` +
          `Buying dips works when dips are brief, and in a crash they are not.`,
      },
      { type: "h2", id: "spread", text: "Where the results land" },
      {
        type: "chart",
        chart: "spread",
        title: "How every trade ended",
        caption: "Share of each version's trades in each result range, after costs.",
      },
      {
        type: "p",
        text:
          `The usual version's results stack up at small losses, where its tight stop sits. Springboard's stack up at small gains ` +
          `of up to 5%. Its losers are fewer but larger (on average ${result(o.all.avg_loss_pct)}).`,
      },
      { type: "h2", id: "example", text: `One real stock: ${ex("kk")?.symbol ?? ""}` },
      {
        type: "chart",
        chart: "example",
        title: `${ex("kk")?.symbol ?? ""} daily closes, January 2025 to September 2026`,
        caption:
          "Picked by a fixed rule, not by its result: the most traded stock of 2025 with at least two trades of each kind from January 2025 to June 2026. Hover a mark to see the trade.",
      },
      ...limits("kk", [
        `**Crashes hurt dip buying.** In a market wide fall, dips do not bounce quickly. 2020 was this rule's weakest year.`,
      ]),
      ...howToSee("Springboard", "Springboard"),
    ],
    faq: [
      {
        q: "Should you buy when a stock breaks its 20 day low?",
        a: `Not blindly, and waiting for a bounce did not help either: that version made money on ${in100(u.all.made_money_pct)} trades on NSE's most traded stocks from 2019 to 2026. Springboard, our rule for a deeper pullback in a rising stock, made money on ${in100(o.all.made_money_pct)}.`,
      },
      {
        q: "What is Springboard?",
        a: "Our rule for a deeper pullback in a rising stock. It is fixed, tested on past prices and run after each close. We publish its tested results but not its exact conditions.",
      },
      {
        q: "Why does waiting for the bounce cost money?",
        a: `By the time the bounce is proven, much of it has already happened, and the stop under the low is close enough to be hit by normal noise. That version made money on ${in100(u.all.made_money_pct)} trades in our test.`,
      },
      {
        q: "How often does Springboard trade?",
        a: `About ${count(o.all.per_year)} trades a year across 300 stocks in our test, against ${count(u.all.per_year)} for the usual version. Fewer trades also means less paid in costs.`,
      },
    ],
  };
};

// ---------------------------------------------------------------------------------------------------------------- 4

const strong = (): Post => {
  const u = D.strong.usual, o = D.strong.ours, t = D.strong.usualTrail!;
  return {
    slug: "52-week-high-breakout-tested-on-nse",
    rule: "strong",
    ruleName: "Apex",
    usualName: "Every 52 week high",
    title: "52 Week High Breakouts on NSE: Why the Exit Plan Matters More Than the Signal",
    seoTitle: "52 Week High Breakout Strategy Tested on NSE Stocks",
    description:
      `Every new 52 week high, sold under the 50 day average, made money on ${in100(t.all.made_money_pct)} NSE trades. ` +
      `Our rule Apex, which plans its exit in advance, made money on ${in100(o.all.made_money_pct)}.`,
    keywords: ["52 week high breakout", "breakout strategy NSE", "52 week high stocks India", "momentum strategy India",
      "breakout backtest", "volume breakout"],
    published: PUBLISHED,
    updated: PUBLISHED,
    answer:
      `Buying a stock at a new 52 week high works better with a plan than without one. On NSE stocks from 2019 to 2026, the ` +
      `common way (buy the breakout, sell when it closes under its 50 day average) made money on ${in100(t.all.made_money_pct)} ` +
      `trades. Apex, our rule for strength breaking out to new ground in a healthy market, made money on ` +
      `${in100(o.all.made_money_pct)}. Most of that gain comes from planning the exit; Apex's entry checks mainly cut the number of trades.`,
    takeaways: [
      `A new 52 week high is one of the strongest signals a stock can give, but how you get out decides most of the result.`,
      `Selling when the close drops under the 50 day average made money on ${pct(t.all.made_money_pct)} of breakout trades.`,
      `The same breakouts with a safety stop and a planned exit made money on ${pct(u.all.made_money_pct)}.`,
      `Apex's entry checks cut trades by about ${Math.round(100 - (100 * o.all.per_year) / u.all.per_year)}%, with similar results over seven years and better ones in 2024 to 2026.`,
      `Breakouts lose often and lose big when they fail: plan your size around the stop.`,
    ],
    blocks: [
      { type: "stats" },
      { type: "h2", id: "the-usual-way", text: "What the usual breakout trade does" },
      {
        type: "p",
        text:
          `A stock that closes above every close of the past year has made a new 52 week high. Everyone who bought in the last ` +
          `twelve months is now in profit, and there is no one left above who is waiting to sell at break even. That is why ` +
          `breakouts can run, and why so many traders scan for them.`,
      },
      {
        type: "p",
        text:
          `The common way to trade it is to buy the breakout and hold while the trend lasts, selling when the price closes under ` +
          `its 50 day average. It sounds fine, but a breakout often pulls back for a few days before it moves, and that pullback is ` +
          `enough to dip under the 50 day line and sell. In our test that version made money on ${pct(t.all.made_money_pct)} of ` +
          `trades, and the middle trade was ${result(t.all.median_pct)}.`,
      },
      { type: "h2", id: "what-we-change", text: "Where Apex fits in" },
      {
        type: "p",
        text:
          `Apex is our rule for strength breaking out to new ground, in a healthy market. It is fixed, tested on past prices and ` +
          `run after each close, the same way on every stock. We publish what it did, not how it works.`,
      },
      ...method(
        `We tested two usual versions, and we are open about the order. Before seeing any result we chose "every new 52 week ` +
          `high, with the same safety stop and planned exit as Apex", to measure what Apex's entry checks add. When that ` +
          `came out close to Apex, we added the common way traders actually exit (sell on the first close under the 50 day ` +
          `average, no stop), so you can see what the plan adds. Both are shown below.`,
      ),
      { type: "h2", id: "results", text: "The results" },
      {
        type: "chart",
        chart: "periods",
        title: "Trades that made money, after costs",
        caption: "Out of every 100 trades. The buttons switch to the average trade and the middle trade.",
      },
      {
        type: "p",
        text:
          `Three versions of the same idea. Selling under the 50 day average: ${pct(t.all.made_money_pct)} of trades made money, ` +
          `middle trade ${result(t.all.median_pct)}. Every breakout with a planned exit: ${pct(u.all.made_money_pct)}, middle trade ` +
          `${result(u.all.median_pct)}. Apex: ${pct(o.all.made_money_pct)}, middle trade ${result(o.all.median_pct)}. ` +
          `The big step is the plan. Apex's entry checks then made little difference over seven years.`,
      },
      {
        type: "p",
        text:
          `They did matter lately. In 2024 to 2026 Apex's average trade was ${result(o.recent.avg_pct)} against ` +
          `${result(u.recent.avg_pct)} for every breakout with the same plan, and ${pct(o.recent.made_money_pct)} of trades made ` +
          `money against ${pct(u.recent.made_money_pct)}. They also cut the work: about ${count(o.all.per_year)} trades a year ` +
          `instead of ${count(u.all.per_year)}. In 2022, a choppy year, the checks did worse, so this is not a one way story.`,
      },
      { type: "table", title: "Every breakout and Apex, side by side" },
      {
        type: "callout",
        title: "The common exit, for comparison",
        text:
          `Every new 52 week high, sold on the first close under the 50 day average, no stop: ${count(t.all.trades)} trades, ` +
          `${pct(t.all.made_money_pct)} made money, average ${result(t.all.avg_pct)}, middle trade ${result(t.all.median_pct)}. ` +
          `In 2024 to 2026: ${pct(t.recent.made_money_pct)} made money, average ${result(t.recent.avg_pct)}.`,
      },
      { type: "h2", id: "year-by-year", text: "Year by year" },
      {
        type: "chart",
        chart: "years",
        title: "Trades that made money, each year",
        caption: "Every breakout with a planned exit, against Apex. Hover or tap a bar for the trades and the average result.",
      },
      {
        type: "p",
        text:
          `Year by year the two are close, and each wins some years. That is the honest result: on breakouts, the entry checks are a ` +
          `fine tuning. What turns a breakout from a coin toss into a trade with a plan is knowing your stop and your exit before you start.`,
      },
      { type: "h2", id: "spread", text: "Where the results land" },
      {
        type: "chart",
        chart: "spread",
        title: "How every trade ended",
        caption: "Share of each version's trades in each result range, after costs.",
      },
      {
        type: "p",
        text:
          `Breakouts are a game of a few big winners. About one trade in ten made more than ${pct(o.all.best10_pct, 0)}, while ` +
          `the average losing trade was ${result(o.all.avg_loss_pct)}. A rule like this needs patience through runs of losers ` +
          `to be there for the big moves.`,
      },
      { type: "h2", id: "example", text: `One real stock: ${ex("strong")?.symbol ?? ""}` },
      {
        type: "chart",
        chart: "example",
        title: `${ex("strong")?.symbol ?? ""} daily closes, January 2025 to September 2026`,
        caption:
          "Picked by a fixed rule, not by its result: the most traded stock of 2025 with at least two trades of each kind from January 2025 to June 2026. Hover a mark to see the trade.",
      },
      ...limits("strong", [
        `**The entry checks are not magic.** Over seven years Apex and every breakout with the same plan ended close together. We say so because it is true.`,
        `**Losers are big.** A failed breakout costs about ${pct(Math.abs(o.all.avg_loss_pct), 0)}. Keep each trade small enough for that.`,
      ]),
      ...howToSee("Apex", "Apex"),
    ],
    faq: [
      {
        q: "Does buying 52 week high stocks work in India?",
        a: `With a plan, it has. On NSE's most traded stocks from 2019 to 2026, buying new 52 week highs with a safety stop and a planned exit made money on ${in100(u.all.made_money_pct)} trades after costs, against ${in100(t.all.made_money_pct)} when selling on a close under the 50 day average.`,
      },
      {
        q: "What is Apex?",
        a: "Our rule for strength breaking out to new ground, in a healthy market. It is fixed, tested on past prices and run after each close. We publish its tested results but not its exact conditions.",
      },
      {
        q: "Does the exit plan matter more than the signal?",
        a: `In our test, yes. Selling under the 50 day average made money on ${in100(t.all.made_money_pct)} trades; the same breakouts with a safety stop and a planned exit made money on ${in100(u.all.made_money_pct)}. Apex's entry checks then changed little over seven years, though they cut the number of trades.`,
      },
      {
        q: "How often does Apex trade?",
        a: `About ${count(o.all.per_year)} trades a year across 300 stocks in our test, against ${count(u.all.per_year)} for every breakout with the same plan.`,
      },
    ],
  };
};

// ---------------------------------------------------------------------------------------------------------------- 5

const ma200 = (): Post => {
  const u = D.ma200.usual, o = D.ma200.ours, w = yearsWon("ma200");
  return {
    slug: "200-day-average-cross-tested-on-nse",
    rule: "ma200",
    ruleName: "Trend Strength",
    usualName: "Usual 200 day cross",
    title: "The 200 Day Moving Average Cross Tested on NSE Stocks: Seven Years of Data",
    seoTitle: "200 Day Moving Average Strategy Tested on NSE Stocks",
    description:
      `Buying when price crosses above the 200 day average made money on only ${in100(u.all.made_money_pct)} NSE trades. ` +
      `Our rule Trend Strength, for a long, steady uptrend, made money on ${in100(o.all.made_money_pct)}.`,
    keywords: ["200 day moving average strategy", "200 DMA strategy", "200 day moving average India", "price above 200 DMA",
      "long term trend strategy NSE", "moving average backtest"],
    published: PUBLISHED,
    updated: PUBLISHED,
    answer:
      `The usual 200 day moving average trade (buy when the price crosses above the 200 day average, sell when it crosses back ` +
      `under) made money on only ${in100(u.all.made_money_pct)} trades on NSE stocks from 2019 to 2026. Trend Strength, our rule for a ` +
      `long, steady uptrend that has just been confirmed, made money on ${in100(o.all.made_money_pct)} and did better in ` +
      `${w.won} of ${w.of} years.`,
    takeaways: [
      `Price crosses the 200 day average back and forth many times; each false cross is a small loss.`,
      `The usual cross made money on only ${pct(u.all.made_money_pct)} of trades; a few giant winners carried its average.`,
      `Trend Strength waits for a long, steady uptrend to be confirmed before it turns bullish.`,
      `It made money on ${pct(o.all.made_money_pct)} of trades, and in 2024 to 2026 it stayed positive while the usual cross lost.`,
      `Its losses are bigger per trade. Size for that.`,
    ],
    blocks: [
      { type: "stats" },
      { type: "h2", id: "the-usual-way", text: "What the usual 200 day trade does" },
      {
        type: "p",
        text:
          `The 200 day moving average is the average close of roughly the last ten months. It is the line long term investors ` +
          `watch most. Above it, a stock is in an uptrend; below it, a downtrend. The usual trade: buy when the price closes ` +
          `above the line, sell when it closes back under.`,
      },
      {
        type: "p",
        text:
          `The idea is right but the trigger is loose. A stock moving sideways around its 200 day line crosses it again and again, ` +
          `and each cross is a trade that ends a few days later with a small loss. In our test only ${pct(u.all.made_money_pct)} ` +
          `of the usual trades made money. Their average was lifted by a handful of huge rallies, most of them in 2020.`,
      },
      { type: "h2", id: "what-we-change", text: "Where Trend Strength fits in" },
      {
        type: "p",
        text:
          `Trend Strength is our rule for a long, steady uptrend that has just been confirmed. It is fixed, tested on past prices and run ` +
          `after each close, the same way on every stock. We publish what it did, not how it works.`,
      },
      ...method(
        `The usual 200 day trade was tested as it is usually taught: buy at the next open after the close crosses above the 200 ` +
          `day average, sell at the next open after it closes back under, no stop. In this test both held one trade per stock at a time; ` +
          `Trend Strength now follows every signal on its own, and its current record is on the Method page.`,
      ),
      { type: "h2", id: "results", text: "The results" },
      {
        type: "chart",
        chart: "periods",
        title: "Trades that made money, after costs",
        caption: "Out of every 100 trades. The buttons switch to the average trade and the middle trade.",
      },
      {
        type: "p",
        text:
          `The usual cross made money on ${pct(u.all.made_money_pct)} of trades: roughly four in five lost. Trend Strength made money on ` +
          `${pct(o.all.made_money_pct)}, and its middle trade was ${result(o.all.median_pct)} against ${result(u.all.median_pct)}.`,
      },
      {
        type: "p",
        text:
          `As with the other moving average tests, the usual way's **average** trade was higher over all seven years: ` +
          `${result(u.all.avg_pct)} against ${result(o.all.avg_pct)}. Almost all of that came from 2019 to 2023, when the usual ` +
          `average trade was ${result(u.early.avg_pct)}, mostly from the rally after the 2020 crash. In 2024 to 2026 the usual cross ` +
          `averaged ${result(u.recent.avg_pct)} per trade and made money only ${pct(u.recent.made_money_pct)} of the time, while ` +
          `Trend Strength averaged ${result(o.recent.avg_pct)} and made money ${pct(o.recent.made_money_pct)} of the time.`,
      },
      { type: "table", title: "The usual 200 day cross and Trend Strength, side by side" },
      { type: "h2", id: "year-by-year", text: "Year by year" },
      {
        type: "chart",
        chart: "years",
        title: "Trades that made money, each year",
        caption: "2019 starts in July and 2026 ends in October. Hover or tap a bar for the trades and the average result.",
      },
      {
        type: "p",
        text:
          `Trend Strength made money on a larger share of trades in ${w.won} of ${w.of} years, by a wide margin every time. The usual ` +
          `cross never made money on more than ${pct(Math.max(...u.years.map((y) => y.made_money_pct)), 0)} of its trades in any year.`,
      },
      { type: "h2", id: "spread", text: "Where the results land" },
      {
        type: "chart",
        chart: "spread",
        title: "How every trade ended",
        caption: "Share of each version's trades in each result range, after costs.",
      },
      {
        type: "p",
        text:
          `The usual cross is a lottery: a mountain of small losses and a thin tail of very large wins. Trend Strength's results sit in ` +
          `the middle, with more modest gains and fewer, larger losses (the average loser was ${result(o.all.avg_loss_pct)} ` +
          `against ${result(u.all.avg_loss_pct)}). Which you prefer depends on whether you can sit through dozens of small losses ` +
          `waiting for one huge trend.`,
      },
      { type: "h2", id: "example", text: `One real stock: ${ex("ma200")?.symbol ?? ""}` },
      {
        type: "chart",
        chart: "example",
        title: `${ex("ma200")?.symbol ?? ""} daily closes, January 2025 to September 2026`,
        caption:
          "Picked by a fixed rule, not by its result: the most traded stock of 2025 with at least two trades of each kind from January 2025 to June 2026. Hover a mark to see the trade.",
      },
      ...limits("ma200", [
        `**The big rallies are smaller.** Trend Strength gets off long runs earlier than the usual cross does. In a year like 2020 the usual cross earned more.`,
        `**Losers are bigger.** A losing trade averaged about ${pct(Math.abs(o.all.avg_loss_pct), 0)}. Keep each trade small enough for that.`,
      ]),
      ...howToSee("Trend Strength", "Trend Strength"),
    ],
    faq: [
      {
        q: "Is the 200 day moving average a good buy signal?",
        a: `As a trend filter it is useful, but the plain cross is a weak trigger. Buying every cross above the 200 day average made money on only ${in100(u.all.made_money_pct)} trades on NSE's most traded stocks from 2019 to 2026, after costs. Trend Strength, our rule for a long, steady uptrend that has just been confirmed, made money on ${in100(o.all.made_money_pct)}.`,
      },
      {
        q: "What is Trend Strength?",
        a: "Our rule for a long, steady uptrend that has just been confirmed. It is fixed, tested on past prices and run after each close. We publish its tested results but not its exact conditions.",
      },
      {
        q: "Why does the plain 200 day cross lose so often?",
        a: "A stock moving sideways around its 200 day line crosses it again and again, and each cross is a trade that tends to end a few days later with a small loss. A handful of huge rallies lift the average, but most trades lose.",
      },
      {
        q: "Does Trend Strength beat the usual cross in every year?",
        a: `It made money on a larger share of trades in ${w.won} of ${w.of} years. The usual cross had the higher average trade over all seven years, thanks to the rally after the 2020 crash.`,
      },
    ],
  };
};

export const POSTS: Post[] = [sma(), rsi(), kk(), strong(), ma200()];

export const postBySlug = (slug: string) => POSTS.find((p) => p.slug === slug);

/** Every piece of text a reader sees in a post (for the reading time and the no hyphen check). */
export function postText(p: Post): string[] {
  const out: string[] = [p.title, p.description, p.answer, ...p.takeaways, ...p.faq.flatMap((f) => [f.q, f.a])];
  for (const b of p.blocks) {
    if (b.type === "p" || b.type === "h2" || b.type === "h3") out.push(b.text);
    if (b.type === "list") out.push(...b.items);
    if (b.type === "chart") out.push(b.title, b.caption);
    if (b.type === "table") out.push(b.title);
    if (b.type === "callout") out.push(b.title, b.text);
  }
  return out;
}
