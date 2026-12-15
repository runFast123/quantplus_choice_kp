/**
 * The Pulse Value check in plain words (ADR-070; numbers from public.market_valuation, migration 67). Pulse Value is
 * the classic value yardstick √(22.5 × EPS × book value per share); the checklist is the seven long-term value tests.
 * Research, not advice: built on Yahoo's latest yearly figures, never tested as a signal.
 */
export interface Valuation {
  symbol: string;
  fiscal_year_end: string;
  years: number;
  last_price: number | null;
  eps: number | null;
  bvps: number | null;
  pulse_value: number | null;
  margin_pct: number | null;
  pe: number | null;
  pb: number | null;
  c_size: boolean;
  c_finances: boolean | null;
  c_profit: boolean;
  c_dividend: boolean;
  c_growth: boolean;
  c_pe: boolean;
  c_pb: boolean;
  checks_met: number;
  checks_total: number;
  avg_roe_pct: number | null;
  debt_to_equity: number | null;
  fcf_positive_years: number;
  financial: boolean;
  strength: Strength;
}
export type Strength = "strong" | "fair" | "weak";

/**
 * A P/E above 0 but under this means the price is less than three years of last year's profit. That happens when a
 * one-off gain (a debt write-back, an asset or stake sale) carried the year, when the company is in trouble, or when
 * Yahoo's yearly figures are off (ADR-083 fixed the currency and demerger cases it found). Pulse Value assumes steady
 * profits, so these companies are left out of the value list and their value check carries a note (ADR-082).
 */
export const LOW_PE = 3;
export const peTooLow = (pe: number | string | null | undefined) => pe != null && Number(pe) > 0 && Number(pe) < LOW_PE;

export interface FinancialYear {
  fiscal_year_end: string;
  revenue: number | null;
  net_income: number | null;
  eps: number | null;
  book_value_per_share: number | null;
  operating_cf: number | null;
  capex: number | null;
  total_debt: number | null;
}

export const VALUATION_COLUMNS =
  "symbol, fiscal_year_end, years, last_price, eps, bvps, pulse_value, margin_pct, pe, pb, c_size, c_finances, c_profit, c_dividend, c_growth, c_pe, c_pb, checks_met, checks_total, avg_roe_pct, debt_to_equity, fcf_positive_years, financial, strength";

type CheckKey = "c_size" | "c_finances" | "c_profit" | "c_dividend" | "c_growth" | "c_pe" | "c_pb";
export const CHECKS: { key: CheckKey; label: string; info: string }[] = [
  { key: "c_size", label: "A large company", info: "Among the 500 largest NSE companies by market value. Big, established businesses are steadier." },
  { key: "c_finances", label: "Strong finances", info: "Current assets at least twice its current bills (current ratio 2 or more). Not used for banks and finance companies, which borrow by design." },
  { key: "c_profit", label: "Profit every year", info: "A profit in every year we have, with no loss year." },
  { key: "c_dividend", label: "Dividend every year", info: "Paid a dividend in every year we have." },
  { key: "c_growth", label: "Profit is growing", info: "Earnings per share in the latest year are higher than in the first year we have." },
  { key: "c_pe", label: "Fair price for its profit", info: "Price is 15 times its yearly profit per share or less (P/E ≤ 15)." },
  { key: "c_pb", label: "Fair price for its assets", info: "Price is 1.5 times its book value per share or less, or P/E × P/B is 22.5 or less." },
];

export const STRENGTH: Record<Strength, { label: string; tone: "gain" | "neutral" | "loss"; info: string }> = {
  strong: { label: "Strong", tone: "gain", info: "Return on equity of 15% or more, cash from the business every year, little debt." },
  fair: { label: "Fair", tone: "neutral", info: "Return on equity of 8% or more, cash in most years, debt under 1.5 times equity." },
  weak: { label: "Weak", tone: "loss", info: "Low return on equity, uneven cash or heavy debt." },
};

/** "Price is 49% below its Pulse Value" / "above" / null when there is no value. */
export function marginSentence(margin: number | null): string | null {
  if (margin == null) return null;
  if (Math.abs(margin) < 1) return "Price is about at its Pulse Value";
  return margin > 0 ? `Price is ${Math.round(margin)}% below its Pulse Value` : `Price is ${Math.round(-margin)}% above its Pulse Value`;
}

/** The checklist as rows: passed, failed, or not used (a bank's finances test). */
export function checkRows(v: Valuation) {
  return CHECKS.map((c) => ({ ...c, state: v[c.key] == null ? ("skip" as const) : v[c.key] ? ("pass" as const) : ("fail" as const) }));
}
