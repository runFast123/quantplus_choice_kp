/**
 * A datafeed for TradingView's Charting Library (its JS Datafeed API), built from what the stock page already has:
 * our daily NSE candles and the rules' stored signals. Nothing new is fetched and no Pine runs: the signals are the
 * server's own, drawn as marks on their bars under the rules' brand names (ADR-067, ADR-071). Pure apart from the
 * library's callbacks, so the mapping is unit-tested.
 */
import type { RawChartMarker } from "./trade-plan";
import type { Candle } from "./types";

export type TvBar = { time: number; open: number; high: number; low: number; close: number; volume: number };
export type TvMark = {
  id: string;
  time: number;
  color: "green" | "red";
  text: string;
  label: string;
  labelFontColor: string;
  minSize: number;
};

/** The trading day a candle belongs to, in India, as 00:00 UTC of that date (what the library expects for 1D bars). */
export function dayStartMs(ts: string): number {
  const ist = new Date(new Date(ts).getTime() + 5.5 * 3600_000);
  return Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate());
}

/** Bars from `from` (inclusive) to `to` (exclusive), both in seconds; `noData` once nothing is left before `from`. */
export function barsBetween(candles: Candle[], from: number, to: number): { bars: TvBar[]; noData: boolean } {
  const bars: TvBar[] = [];
  let earlier = false;
  for (const c of candles) {
    const t = dayStartMs(c.ts);
    if (t < from * 1000) earlier = true;
    else if (t < to * 1000) bars.push({ time: t, open: c.open, high: c.high, low: c.low, close: c.close, volume: c.volume });
  }
  return { bars, noData: bars.length === 0 && !earlier };
}

/** One mark per stored signal: B for a buy, E for an exit, the result in the hover text. */
export function signalMarks(markers: RawChartMarker[], from: number, to: number): TvMark[] {
  return markers
    .map((m, i) => {
      const time = dayStartMs(m.ts) / 1000;
      const buy = m.kind === "buy";
      const won = (m.pnlPct ?? 0) >= 0;
      const parts = [m.label];
      if (m.price) parts.push(`at ₹${m.price.toFixed(2)}`);
      if (!buy && m.pnlPct != null) parts.push(`${m.pnlPct >= 0 ? "+" : "−"}${Math.abs(m.pnlPct).toFixed(2)}%`);
      return {
        id: `${m.ts}|${m.label}|${i}`,
        time,
        color: buy || won ? ("green" as const) : ("red" as const),
        text: parts.join(" "),
        label: buy ? "B" : "E",
        labelFontColor: "#FFFFFF",
        minSize: 18,
      };
    })
    .filter((m) => m.time >= from && m.time < to);
}

type Callback<T> = (value: T) => void;

/** The object `new TradingView.widget({ datafeed })` takes. End-of-day data: no live updates to subscribe to. */
export function makeDatafeed(opts: { symbol: string; exchange: string; candles: Candle[]; markers: RawChartMarker[] }) {
  const { symbol, exchange, candles, markers } = opts;
  return {
    onReady(cb: Callback<object>) {
      setTimeout(() =>
        cb({ supported_resolutions: ["1D"], supports_marks: true, supports_timescale_marks: false, supports_time: false }),
      );
    },
    searchSymbols(_q: string, _e: string, _t: string, onResult: Callback<unknown[]>) {
      onResult([]);
    },
    resolveSymbol(_name: string, onResolve: Callback<object>) {
      setTimeout(() =>
        onResolve({
          name: symbol,
          ticker: symbol,
          full_name: `${exchange}:${symbol}`,
          description: symbol,
          type: "stock",
          session: "0915-1530",
          timezone: "Asia/Kolkata",
          exchange,
          listed_exchange: exchange,
          format: "price",
          minmov: 1,
          pricescale: 100,
          has_intraday: false,
          has_daily: true,
          supported_resolutions: ["1D"],
          volume_precision: 0,
          data_status: "endofday",
          currency_code: "INR",
        }),
      );
    },
    getBars(
      _info: unknown,
      _res: string,
      period: { from: number; to: number },
      onResult: (bars: TvBar[], meta: { noData: boolean }) => void,
    ) {
      const { bars, noData } = barsBetween(candles, period.from, period.to);
      onResult(bars, { noData });
    },
    subscribeBars() {},
    unsubscribeBars() {},
    getMarks(_info: unknown, from: number, to: number, onData: Callback<TvMark[]>) {
      onData(signalMarks(markers, from, to));
    },
  };
}
