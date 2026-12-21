/**
 * What the public method page and /llms.txt say about the four live rules (ADR-085, ADR-086, ADR-088): the display
 * name and plain reason from lib/rules.ts, and the tested record read from lib/strong-trend.ts (never typed here).
 * Never a rule's technique or settings. The other three rules are hidden and are not described.
 *
 * Honesty rules for every record: a forward-return average always comes with its median and, where the rule closes
 * trades, the closed-trade record (made-money share and average) beside it; entry-only rules say they have none; the
 * tested stocks are today's largest companies (survivorship).
 */
import { PUBLIC_RULE_KEYS, ruleOf, type RuleKey } from "./rules";
import {
  MOMENTUM_REVIVAL_TESTED,
  STRUCTURAL_MOMENTUM_TESTED,
  TREND_ACCELERATION_TESTED,
  TREND_STRENGTH_TESTED,
} from "./strong-trend";

export const SURVIVORSHIP_NOTE =
  "The tested stocks are today's largest NSE companies, looked at back through time. Companies that fell away or were delisted are not in the test, so every record here is better than a live investor could have had.";

const signed = (n: number, digits = 1) => `${n < 0 ? "−" : "+"}${Math.abs(n).toFixed(digits)}%`;
const inHundred = (pct: number) => `${Math.round(pct)} in 100`;
const count = (n: number) => n.toLocaleString("en-IN");

type Forward = { n: number; posPct: number; avgPct: number; medPct: number };
const oneYear = (f: Forward) =>
  `1 year after a signal, ${inHundred(f.posPct)} were higher (${signed(f.avgPct)} average, ${signed(f.medPct)} median)`;

export interface MethodRule {
  key: RuleKey;
  name: string;
  kind: "Trend" | "Dip";
  /** One plain line: what it looks for (lib/rules.ts `why`). */
  looks: string;
  /** The tested record, with the closed-trade record, the median and the period. */
  record: string;
}

function recordOf(key: (typeof PUBLIC_RULE_KEYS)[number]): string {
  switch (key) {
    case "sma_trend": {
      const t = STRUCTURAL_MOMENTUM_TESTED;
      return `Tested ${t.period} (${count(t.signals)} signals). It never sends a closing signal, so it has no closed-trade record. ${oneYear(t.y1)}.`;
    }
    case "secular_trend": {
      const t = MOMENTUM_REVIVAL_TESTED;
      return `Tested ${t.period} (${count(t.signals)} signals). It never sends a closing signal, so it has no closed-trade record. ${oneYear(t.y1)}.`;
    }
    case "ma200_trend": {
      const t = TREND_STRENGTH_TESTED;
      return (
        `Tested ${t.period}. Every signal is followed on its own, so a stock can have several trades open at once. Closed trades (${count(t.closedTrades)}): ${inHundred(t.madeMoneyPct)} made money, ${signed(t.avgClosedPct)} average, ` +
        `${signed(t.medianClosedPct)} median. ${count(t.openTrades)} more are still open. Across all ${count(t.signals)} signals, 1 year after a signal: ` +
        `${signed(t.forward.y1AvgPct)} average, ${signed(t.forward.y1MedianPct)} median.`
      );
    }
    case "supertrend_breakout": {
      const t = TREND_ACCELERATION_TESTED;
      return (
        `Tested ${t.period}. Closed trades (${count(t.trades)}): ${inHundred(t.madeMoneyPct)} made money, ${signed(t.avgTradePct)} average, ` +
        `${signed(t.medianTradePct)} median, after costs.`
      );
    }
  }
}

export const METHOD_RULES: readonly MethodRule[] = PUBLIC_RULE_KEYS.map((key) => {
  const r = ruleOf(key)!;
  return {
    key,
    name: r.name,
    kind: r.kind === "trend" ? "Trend" : "Dip",
    looks: `Looks for ${r.why}.`,
    record: recordOf(key),
  };
});
