/**
 * Chart indicators on daily closes, for the Signals Chart's extra studies (EMA, Bollinger Bands, MACD, RSI). Pure and
 * index-aligned: each result has one value per input close, null until there is enough history. These are drawing
 * aids for members; the rules' own signals are worked out on the server and never from these.
 */
export type Series = (number | null)[];

/** Exponential moving average, seeded with the simple average of the first `n` values. */
export function ema(values: Series, n: number): Series {
  const out: Series = Array(values.length).fill(null);
  const k = 2 / (n + 1);
  let prev: number | null = null;
  let seed: number[] = [];
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (v == null) continue;
    if (prev == null) {
      seed.push(v);
      if (seed.length === n) {
        prev = seed.reduce((a, b) => a + b, 0) / n;
        out[i] = prev;
        seed = [];
      }
      continue;
    }
    prev = v * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

/** Bollinger Bands: the `n`-day simple average and `mult` population standard deviations either side. */
export function bollinger(closes: number[], n = 20, mult = 2): { mid: Series; upper: Series; lower: Series } {
  const mid: Series = [], upper: Series = [], lower: Series = [];
  for (let i = 0; i < closes.length; i++) {
    if (i < n - 1) {
      mid.push(null);
      upper.push(null);
      lower.push(null);
      continue;
    }
    const w = closes.slice(i - n + 1, i + 1);
    const m = w.reduce((a, b) => a + b, 0) / n;
    const sd = Math.sqrt(w.reduce((a, b) => a + (b - m) ** 2, 0) / n);
    mid.push(m);
    upper.push(m + mult * sd);
    lower.push(m - mult * sd);
  }
  return { mid, upper, lower };
}

/** MACD (12, 26, 9): fast EMA − slow EMA, its 9-day EMA as the signal line, and the gap as the histogram. */
export function macd(closes: number[], fast = 12, slow = 26, signalN = 9): { line: Series; signal: Series; hist: Series } {
  const f = ema(closes, fast);
  const s = ema(closes, slow);
  const line: Series = closes.map((_, i) => (f[i] != null && s[i] != null ? f[i]! - s[i]! : null));
  const signal = ema(line, signalN);
  const hist: Series = line.map((v, i) => (v != null && signal[i] != null ? v - signal[i]! : null));
  return { line, signal, hist };
}

/** Wilder's RSI over `n` days (14 by default): 0-100, 70 or more rose fast, 30 or less fell fast. */
export function rsi(closes: number[], n = 14): Series {
  const out: Series = Array(closes.length).fill(null);
  if (closes.length <= n) return out;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= n; i++) {
    const d = closes[i] - closes[i - 1];
    gain += Math.max(d, 0);
    loss += Math.max(-d, 0);
  }
  gain /= n;
  loss /= n;
  out[n] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
  for (let i = n + 1; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    gain = (gain * (n - 1) + Math.max(d, 0)) / n;
    loss = (loss * (n - 1) + Math.max(-d, 0)) / n;
    out[i] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
  }
  return out;
}
