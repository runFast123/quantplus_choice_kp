import clsx from "clsx";

/**
 * A small candle chart for the landing page's examples (made-up prices, no axes, no indicator lines). The candles are
 * SVG stretched to the box; the signal marks and the last-candle note are HTML on top, so their text never stretches.
 */
export type Candle = { o: number; c: number; h: number; l: number };

/** A fixed made-up series from its closes' moves; wicks vary by position so it reads as a price chart. */
export function series(moves: number[], start = 100): Candle[] {
  let p = start;
  return moves.map((m, i) => {
    const o = p;
    p += m;
    return { o, c: p, h: Math.max(o, p) + 0.5 + ((i * 7) % 5) * 0.35, l: Math.min(o, p) - 0.5 - ((i * 3) % 4) * 0.4 };
  });
}

export function MiniCandles({
  data,
  marks = [],
  note,
  grown = true,
  className,
}: {
  data: Candle[];
  marks?: { at: number; dir: "up" | "down" }[];
  /** A few words over the last candle. */
  note?: string;
  grown?: boolean;
  className?: string;
}) {
  const lo = Math.min(...data.map((k) => k.l));
  const hi = Math.max(...data.map((k) => k.h));
  // room above and below for the marks, in % of the height
  const PAD = marks.length ? 24 : note ? 14 : 4;
  const y = (v: number) => PAD + ((hi - v) / (hi - lo)) * (100 - PAD * 2);
  const x = (i: number) => ((i + 0.5) / data.length) * 100;

  return (
    <div className={clsx("relative", className)} aria-hidden>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible">
        {data.map((k, i) => {
          const tone = k.c >= k.o ? "fill-gain stroke-gain" : "fill-loss stroke-loss";
          const w = (100 / data.length) * 0.62;
          return (
            <g key={i} className={clsx("ss-grow", tone)} style={{ transformBox: "fill-box", transitionDelay: `${i * 18}ms`, transform: grown ? "none" : "scaleY(0.1)" }}>
              <line x1={x(i)} x2={x(i)} y1={y(k.h)} y2={y(k.l)} strokeWidth="1" vectorEffect="non-scaling-stroke" />
              <rect x={x(i) - w / 2} width={w} y={y(Math.max(k.o, k.c))} height={Math.max(1.2, Math.abs(y(k.o) - y(k.c)))} stroke="none" />
            </g>
          );
        })}
      </svg>
      {marks.map((m) => (
        <span
          key={m.at}
          className={clsx(
            "absolute -translate-x-1/2 whitespace-nowrap rounded border bg-card px-1.5 py-0.5 text-[10.5px] font-semibold leading-none",
            m.dir === "up" ? "mt-1 border-gain/40 text-gain" : "-mt-1 -translate-y-full border-loss/40 text-loss",
          )}
          style={{ left: `${x(m.at)}%`, top: `${y(m.dir === "up" ? data[m.at].l : data[m.at].h)}%` }}
        >
          {m.dir === "up" ? "▲ Bullish" : "▼ Bearish"}
        </span>
      ))}
      {note ? (
        <span className="num absolute right-0 top-0 whitespace-nowrap text-[11px] leading-none text-muted-foreground">{note}</span>
      ) : null}
    </div>
  );
}
