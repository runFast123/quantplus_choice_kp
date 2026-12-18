import type { RuleKey } from "./rules";

/**
 * How members read a signal (ADR-082): a rule's opening signal is "Bullish" and its closing signal "Bearish". The app
 * never calls a signal a buy, a sell or a target: signals are research on how a rule read the chart, not advice. Your
 * own trades in the portfolio still say buy and sell, because they are yours.
 */
export const BULLISH = "Bullish";
export const BEARISH = "Bearish";

/** "Bullish" for an opening signal, "Bearish" for anything that closes one (exits, and the old rules' covers). */
export function signalWord(kind: string | null | undefined): typeof BULLISH | typeof BEARISH {
  return kind === "buy" ? BULLISH : BEARISH;
}

/**
 * How far the price rose after a bullish signal, as three steps from the entry price. Each rule names its steps in
 * its own words (an Apex trade climbs to a Ridge, a Crest and the Summit) instead of "target 1, 2, 3". The current
 * rules have no price targets: a milestone only says how high the price went, never that the rule closed there.
 */
export const MILESTONE_STEPS = [5, 10, 20] as const;

export const MILESTONES: Record<RuleKey, readonly [string, string, string]> = {
  strong_trend: ["Ridge", "Crest", "Summit"],
  sma_trend: ["Advance", "Spearhead", "Conquest"],
  ma200_trend: ["Foundation", "Pillar", "Keystone"],
  secular_trend: ["Ember", "Flame", "Blaze"],
  supertrend_breakout: ["Liftoff", "Orbit", "Deep space"],
  rsi_dip: ["Rebound", "Snapback", "Full recoil"],
  kk_dip: ["Takeoff", "Leap", "Vault"],
};

/** Price levels that belong to no rule (the price plan from today's price, the old rules' levels). */
export const PULSE_LEVELS = ["Pulse 1", "Pulse 2", "Pulse 3"] as const;

/** The three level names for a rule, or the Pulse levels for anything else. */
export function milestoneNames(strategy: string | null | undefined): readonly [string, string, string] {
  return MILESTONES[strategy as RuleKey] ?? PULSE_LEVELS;
}

/** The highest milestone a rise of `peakPct` reached for this rule, or null under the first step. */
export function milestoneReached(
  strategy: string | null | undefined,
  peakPct: number | null | undefined,
): { name: string; step: number } | null {
  if (peakPct == null || !Number.isFinite(peakPct)) return null;
  const names = milestoneNames(strategy);
  let at = -1;
  MILESTONE_STEPS.forEach((step, i) => {
    if (peakPct >= step) at = i;
  });
  return at < 0 ? null : { name: names[at], step: MILESTONE_STEPS[at] };
}

/** Why a rule's trade closed, from the bearish signal's stored result, in a few words. */
const CLOSE_REASONS: Record<string, string> = {
  STOP_HIT: "Safety stop",
  SL_HIT: "Safety stop",
  REVIEW_60: "Planned review",
  BOUNCE: "Bounced",
  TIME_10: "Time limit",
  ST_RED: "Trend turned down",
  SWING_LOW: "Safety level broken",
  TIME_EXIT: "Time limit",
  TARGET_1_HIT_TIME_EXIT: `${PULSE_LEVELS[0]}, then time limit`,
  T1_HIT_THEN_TIME_EXIT: `${PULSE_LEVELS[0]}, then time limit`,
  TARGET_2_HIT: `Reached ${PULSE_LEVELS[1]}`,
  SL_HIT_AFTER_TARGET_1: `${PULSE_LEVELS[0]}, then safety stop`,
};

export function closeReason(result: string | null | undefined): string | null {
  if (!result) return null;
  return CLOSE_REASONS[result] ?? null;
}
