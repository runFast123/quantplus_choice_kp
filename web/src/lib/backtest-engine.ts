// The Backtest Lab's two plain calculators: the moving average the chart replay draws, and the monthly SIP.
// The rule backtest ("Follow a rule") is rule-backtest.ts; it only does arithmetic on recorded trades (ADR-085).
import type { Candle } from "./types";

export interface SipMonthEntry {
  date: string;
  price: number;
  units: number;
  cumulativeInvested: number;
  cumulativeUnits: number;
  currentValue: number;
}

export interface SipResult {
  totalInvested: number;
  finalValue: number;
  totalUnits: number;
  roiPct: number;
  durationMonths: number;
  entries: SipMonthEntry[];
  lumpSumFinalValue: number;
  lumpSumRoiPct: number;
}

/** Pure SMA calculator */
export function computeSma(values: number[], period: number): (number | null)[] {
  const result: (number | null)[] = new Array(values.length).fill(null);
  if (period <= 0 || values.length < period) return result;
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= period) {
      sum -= values[i - period];
    }
    if (i >= period - 1) {
      result[i] = sum / period;
    }
  }
  return result;
}

/** Simulate systematic monthly SIP vs Lump Sum investment over candle history */
export function simulateSip(
  candles: Candle[],
  monthlyAmount = 10000,
): SipResult | null {
  if (!candles || candles.length < 20 || monthlyAmount <= 0) return null;

  // Group by YYYY-MM
  const monthMap = new Map<string, Candle>();
  for (const c of candles) {
    const ym = String(c.ts).slice(0, 7);
    if (!monthMap.has(ym)) {
      monthMap.set(ym, c);
    }
  }

  const sortedMonths = [...monthMap.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  if (sortedMonths.length === 0) return null;

  const latestPrice = candles[candles.length - 1].close;
  const firstPrice = sortedMonths[0][1].close;

  let cumulativeInvested = 0;
  let cumulativeUnits = 0;
  const entries: SipMonthEntry[] = [];

  for (const [ym, candle] of sortedMonths) {
    const p = candle.close;
    if (p <= 0) continue;
    const units = monthlyAmount / p;
    cumulativeInvested += monthlyAmount;
    cumulativeUnits += units;
    entries.push({
      date: ym,
      price: p,
      units,
      cumulativeInvested,
      cumulativeUnits,
      currentValue: cumulativeUnits * latestPrice,
    });
  }

  const finalValue = cumulativeUnits * latestPrice;
  const roiPct = cumulativeInvested > 0 ? ((finalValue - cumulativeInvested) / cumulativeInvested) * 100 : 0;

  // Lump sum benchmark: invest totalInvested upfront at first price
  const lumpUnits = firstPrice > 0 ? cumulativeInvested / firstPrice : 0;
  const lumpSumFinalValue = lumpUnits * latestPrice;
  const lumpSumRoiPct = cumulativeInvested > 0 ? ((lumpSumFinalValue - cumulativeInvested) / cumulativeInvested) * 100 : 0;

  return {
    totalInvested: cumulativeInvested,
    finalValue,
    totalUnits: cumulativeUnits,
    roiPct: Number(roiPct.toFixed(2)),
    durationMonths: entries.length,
    entries,
    lumpSumFinalValue,
    lumpSumRoiPct: Number(lumpSumRoiPct.toFixed(2)),
  };
}
