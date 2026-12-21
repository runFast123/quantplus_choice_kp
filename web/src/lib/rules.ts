/**
 * The signal rules in one list: the seven in use, in the order every page shows them (trend rules first), and the old
 * rules they replaced, whose signals stay as history. Add a rule here first; the chart, the stock page, rule health
 * and the trend-plan check read this list.
 */
export const RULES = [
  // Members see these brand names and plain reasons, never the technique (owner's request, 27 Nov 2026). The real
  // rules are in docs/DECISIONS.md and the research scripts; keys stay as they are in the database.
  { key: "strong_trend", name: "Apex", tag: "APX", kind: "trend", why: "strength breaking out to new ground, in a healthy market" },
  { key: "sma_trend", name: "Structural Momentum", tag: "STM", kind: "trend", why: "a long-term turn up in a stock's momentum" },
  { key: "ma200_trend", name: "Trend Strength", tag: "TST", kind: "trend", why: "a long, steady uptrend that has just been confirmed" },
  { key: "secular_trend", name: "Momentum Revival", tag: "MRV", kind: "trend", why: "a deep, long slump starting to turn up" },
  { key: "supertrend_breakout", name: "Trend Acceleration", tag: "TAC", kind: "trend", why: "a fresh trend in a rising market, ridden until it turns" },
  { key: "rsi_dip", name: "Recoil", tag: "RCL", kind: "dip", why: "a sharp, short pullback in a rising stock" },
  { key: "kk_dip", name: "Springboard", tag: "SPB", kind: "dip", why: "a deeper pullback in a rising stock" },
] as const;

export type Rule = (typeof RULES)[number];
export type RuleKey = Rule["key"];

/** Replaced by the dip rules and SMA 20/50 trend (ADR-036, ADR-037); listed as history. */
export const OLD_RULES = [
  { key: "sma_20_50_cross", tag: "OLD" },
  { key: "rsi_reversal", tag: "OLD" },
  { key: "kk_breakout", tag: "OLD" },
] as const;

export const RULE_KEYS: readonly RuleKey[] = RULES.map((r) => r.key);
/** Rules that message someone about a stock they hold until they choose otherwise: the first three trend rules (the
 * default of public.notification_prefs.exit_rules, migration 50). Secular trend (migration 55) and SuperTrend breakout
 * (migration 62) are chosen, not default. */
export const DEFAULT_EXIT_RULES: readonly RuleKey[] = ["strong_trend", "sma_trend", "ma200_trend"];
/**
 * Trend rules with their own exit instead of the safety stop and 60-session review: SuperTrend breakout (ADR-061, ADR-086)
 * closes on the session its trend turns down, at that close, with no stop and no time limit.
 */
export const SUPERTREND_EXIT_RULES: readonly RuleKey[] = ["supertrend_breakout"];
export const hasSuperTrendExit = (s: string | null | undefined) => SUPERTREND_EXIT_RULES.includes(s as RuleKey);
export const isRule = (s: string | null | undefined): s is RuleKey => RULE_KEYS.includes(s as RuleKey);
export const isOldRule = (s: string | null | undefined) => OLD_RULES.some((r) => r.key === s);
export const ruleOf = (s: string | null | undefined): Rule | undefined => RULES.find((r) => r.key === s);

/** The rule's name in links (?strategy=trend-strength): the display name slug, never the internal key. Old rules keep their key. */
export const slugOf = (key: string) => ruleOf(key)?.name.toLowerCase().replace(/\s+/g, "-") ?? key;
/**
 * Links saved before the rename (?strategy=bedrock) and the older technique names keep working. Internal keys are
 * accepted on the way in only; slugOf never writes them.
 */
const OLD_SLUGS: Readonly<Record<string, RuleKey>> = {
  bedrock: "ma200_trend",
  voyager: "supertrend_breakout",
  phoenix: "secular_trend",
  vanguard: "sma_trend",
  "strong-trend": "strong_trend",
  "sma-20/50-trend": "sma_trend",
  "secular-trend": "secular_trend",
  "supertrend-breakout": "supertrend_breakout",
  "rsi-dip": "rsi_dip",
  "kk-dip": "kk_dip",
};
export const keyOfSlug = (slug: string): RuleKey | undefined => {
  const norm = slug.trim().toLowerCase().replace(/\s+/g, "-");
  return RULES.find((r) => r.name.toLowerCase().replace(/\s+/g, "-") === norm)?.key ?? (Object.hasOwn(OLD_SLUGS, norm) ? OLD_SLUGS[norm] : undefined) ?? RULE_KEYS.find((k) => k === norm);
};

/**
 * The four rules live today (ADR-086), in display order. Public pages (method, llms.txt) describe only these: the
 * other three are hidden and stay out of public copy. Members' lists come from rule_settings (server/live-rules.ts).
 */
export const PUBLIC_RULE_KEYS = ["sma_trend", "ma200_trend", "secular_trend", "supertrend_breakout"] as const satisfies readonly RuleKey[];

/** A rule's display name by key (the brand name; old rules fall back to the key). */
export const strategyName = (key: string) => ruleOf(key)?.name ?? key;

/** The short tag shown on chart markers and timeline chips ("200D", "KK·old"). */
export const ruleTag = (s: string | null | undefined) => ruleOf(s)?.tag ?? OLD_RULES.find((r) => r.key === s)?.tag ?? "Signal";

/**
 * Four rules enter at the close of their signal session (the signal price S) instead of the next open (migration 77,
 * ADR-086). Verified on 2007–Aug 2026 PIT-top-300 NSE prices (migration 80, ADR-088).
 */
export const SIGNAL_CLOSE_RULES: readonly RuleKey[] = ["ma200_trend", "supertrend_breakout", "secular_trend", "sma_trend"];
export const entersAtSignalClose = (s: string | null | undefined) => SIGNAL_CLOSE_RULES.includes(s as RuleKey);
/** Long-term rules (Momentum Revival, Structural Momentum): an entry only. They never send a closing signal, so their trades stay open. */
export const LONG_TERM_RULES: readonly RuleKey[] = ["secular_trend", "sma_trend"];
export const isLongTermRule = (s: string | null | undefined) => LONG_TERM_RULES.includes(s as RuleKey);
/** True for every rule in use: each now carries a verified tested record (ADR-088). */
export const hasTestedRecord = (s: string | null | undefined) => isRule(s);
