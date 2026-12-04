"use client";

import { useEffect, useRef, useState } from "react";
import { makeDatafeed } from "@/lib/tv-datafeed";
import type { RawChartMarker } from "@/lib/trade-plan";
import type { Candle } from "@/lib/types";

/**
 * TradingView's Charting Library (ADR-071): TradingView's full chart, drawing tools and indicators, fed our own NSE
 * candles with the rules' signals as marks. The library is licensed to the owner and self-hosted in
 * `public/charting_library/` (kept out of git); until it is there this chart is never offered.
 */
const LIBRARY = "/charting_library/";
const SCRIPT = `${LIBRARY}charting_library.standalone.js`;

type Widget = { remove(): void };
type TvGlobal = { widget: new (options: Record<string, unknown>) => Widget };
declare global {
  interface Window {
    TradingView?: TvGlobal;
  }
}

let present: Promise<boolean> | null = null;
/** Whether the library is installed: one HEAD request per page load. */
function libraryInstalled(): Promise<boolean> {
  present ??= fetch(SCRIPT, { method: "HEAD" })
    .then((r) => r.ok && !(r.headers.get("content-type") ?? "").includes("text/html"))
    .catch(() => false);
  return present;
}

let loading: Promise<TvGlobal> | null = null;
function loadLibrary(): Promise<TvGlobal> {
  loading ??= new Promise<TvGlobal>((resolve, reject) => {
    if (window.TradingView) return resolve(window.TradingView);
    const s = document.createElement("script");
    s.src = SCRIPT;
    s.async = true;
    s.onload = () => (window.TradingView ? resolve(window.TradingView) : reject(new Error("no TradingView global")));
    s.onerror = () => reject(new Error("library failed to load"));
    document.head.appendChild(s);
  });
  return loading;
}

/** Whether the Charting Library is installed: null while checking. */
export function useLibraryInstalled(): boolean | null {
  const [ok, setOk] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    libraryInstalled().then((v) => {
      if (live) setOk(v);
    });
    return () => {
      live = false;
    };
  }, []);
  return ok;
}

export function TvLibraryChart({
  symbol,
  exchange = "NSE",
  candles,
  markers,
}: {
  symbol: string;
  exchange?: string;
  candles: Candle[];
  markers: RawChartMarker[];
}) {
  const el = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const [dark, setDark] = useState<boolean | null>(null);

  useEffect(() => {
    const read = () => setDark(document.documentElement.classList.contains("dark"));
    const id = requestAnimationFrame(read);
    const obs = new MutationObserver(read);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => {
      cancelAnimationFrame(id);
      obs.disconnect();
    };
  }, []);

  useEffect(() => {
    if (dark == null) return;
    let widget: Widget | null = null;
    let live = true;
    loadLibrary()
      .then((tv) => {
        if (!live || !el.current) return;
        widget = new tv.widget({
          container: el.current,
          library_path: LIBRARY,
          datafeed: makeDatafeed({ symbol, exchange, candles, markers }),
          symbol,
          interval: "1D",
          timezone: "Asia/Kolkata",
          locale: "en",
          theme: dark ? "dark" : "light",
          autosize: true,
          // One stock, daily bars: no symbol search, compare or intraday intervals to offer.
          disabled_features: ["header_symbol_search", "symbol_search_hot_key", "header_compare", "header_resolutions"],
        });
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
      widget?.remove();
    };
  }, [symbol, exchange, candles, markers, dark]);

  if (failed) {
    return <p className="py-10 text-center text-[13px] text-muted-foreground">TradingView&apos;s chart could not load. Use the Signals Chart.</p>;
  }
  return <div ref={el} data-testid="tv-library-chart" className="h-[520px] w-full md:h-[600px]" />;
}
