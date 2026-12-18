/**
 * Which rules members see (ADR-086, public.rule_settings). The seed of migration 76 and the owner's choice of 2026-12-18:
 * four live, three hidden. If the platform admin switches a rule, change these two lists with it.
 */
export const LIVE_RULES = ["Structural Momentum", "Trend Strength", "Momentum Revival", "Trend Acceleration"] as const;
export const LIVE_RULE_KEYS = ["sma_trend", "ma200_trend", "secular_trend", "supertrend_breakout"] as const;
export const HIDDEN_RULES = ["Apex", "Recoil", "Springboard"] as const;
