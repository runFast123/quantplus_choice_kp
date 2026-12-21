import Link from "next/link";
import { ArrowRightIcon } from "@phosphor-icons/react/ssr";
import "./landing.css";

/**
 * The dark band (landing.md; Groww's terminal section): the Chrome extension's signal bar on a broker chart. The
 * candles build up and the bar drops in as the band scrolls into view. Example prices, drawn from a fixed series.
 */
const CANDLES = (() => {
  // a fixed, made-up series: a dip, a base, then a climb
  const out: { o: number; c: number; h: number; l: number }[] = [];
  let p = 100;
  const moves = [-2, -3, 1, -2, -1, 2, -1, 1, 2, 1, -1, 3, 2, -1, 3, 2, 1, -2, 3, 4, 2, -1, 3, 2, 1, 3];
  for (const m of moves) {
    const o = p;
    const c = p + m;
    out.push({ o, c, h: Math.max(o, c) + 1.2, l: Math.min(o, c) - 1.2 });
    p = c;
  }
  return out;
})();

export function ChartBand() {
  const lo = Math.min(...CANDLES.map((k) => k.l));
  const hi = Math.max(...CANDLES.map((k) => k.h));
  const W = 640, H = 240, pad = 14, step = (W - pad * 2) / CANDLES.length;
  const y = (v: number) => pad + ((hi - v) / (hi - lo)) * (H - pad * 2);
  const signalAt = 11; // the candle the example signal fires on

  return (
    <section aria-labelledby="on-chart" className="bg-foreground text-background">
      <div className="mx-auto grid max-w-[1240px] items-center gap-10 px-5 py-20 md:px-8 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:py-28">
        <div>
          <h2 id="on-chart" className="display text-[34px] leading-[1.1] md:text-[44px]">
            On your broker&apos;s chart.
          </h2>
          <p className="mt-4 max-w-[30rem] text-[15.5px] leading-7 text-background/70">
            The Chrome extension puts the signal, its stop and its plan right on the chart you already use.
          </p>
          <Link
            href="/chrome-extension"
            className="mt-7 inline-flex items-center gap-2 rounded-md bg-background px-4 py-2.5 text-[14px] font-medium text-foreground transition-transform duration-200 hover:-translate-y-0.5"
          >
            Get the extension <ArrowRightIcon size={14} aria-hidden />
          </Link>
          <p className="mt-4 text-[12.5px] text-background/60">Works on TradingView and 20+ Indian broker sites.</p>
        </div>

        <div className="relative overflow-hidden rounded-xl border border-background/15 bg-background/[0.04] p-3" aria-hidden>
          <div className="cb-bar mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md bg-background px-3 py-2 text-[12px] text-foreground">
            <span className="font-semibold">QuantsPulse</span>
            <span className="rounded bg-gain-soft px-1.5 py-0.5 text-[10.5px] font-semibold text-gain">▲ Trend Strength · Bullish</span>
            <span className="num">Stop ₹94.80</span>
            <span className="num text-muted-foreground">Review in 60 days</span>
          </div>
          <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full">
            {CANDLES.map((k, i) => {
              const x = pad + i * step + step / 2;
              const up = k.c >= k.o;
              return (
                <g key={i} className="cb-candle" style={{ animationDelay: `${i * 25}ms` }}>
                  <line x1={x} x2={x} y1={y(k.h)} y2={y(k.l)} stroke="currentColor" strokeOpacity="0.55" strokeWidth="1" />
                  <rect
                    x={x - step * 0.32}
                    width={step * 0.64}
                    y={y(Math.max(k.o, k.c))}
                    height={Math.max(2, Math.abs(y(k.o) - y(k.c)))}
                    rx="1.5"
                    className={up ? "fill-gain" : "fill-loss"}
                  />
                </g>
              );
            })}
            <line x1={pad} x2={W - pad} y1={y(CANDLES[signalAt].c - 5.2)} y2={y(CANDLES[signalAt].c - 5.2)} className="stroke-loss" strokeDasharray="5 5" strokeWidth="1" />
            <circle cx={pad + signalAt * step + step / 2} cy={y(CANDLES[signalAt].l) + 10} r="5" className="fill-gain" />
          </svg>
          <p className="mt-1 px-1 text-[11px] text-background/75">Example chart</p>
        </div>
      </div>
    </section>
  );
}
