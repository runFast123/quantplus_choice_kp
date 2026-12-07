import type { ReactNode } from "react";
import { InfoTip } from "@/components/ui/info-tip";

/**
 * The stock page's "At a glance" strip (ADR-073): five plain answers, each with a small drawing of what it means.
 * A phone shows one row per answer (words left, drawing right); wide screens show five columns split by hairlines.
 */

export function GlanceStrip({ children }: { children: ReactNode }) {
  return (
    <section
      aria-label="At a glance"
      data-testid="at-a-glance"
      className="panel grid grid-cols-1 divide-y divide-border xl:grid-cols-5 xl:divide-x xl:divide-y-0"
    >
      {children}
    </section>
  );
}

/**
 * One answer: its question and the answer on the left; the drawing and the detail line on the right on a phone (one
 * row each), stacked under the answer from xl.
 */
export function Glance({
  label,
  info,
  answer,
  detail,
  visual,
  foot,
}: {
  label: string;
  info?: string;
  answer: ReactNode;
  detail?: ReactNode;
  visual?: ReactNode;
  foot?: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5 px-4 py-2.5 xl:gap-2 xl:px-3.5 xl:py-3.5">
      <div className="flex items-center justify-between gap-4 xl:flex-col xl:items-stretch xl:justify-start xl:gap-2.5">
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="flex items-center gap-1 text-[12px] text-muted-foreground">
            <span>{label}</span>
            {info ? (
              <InfoTip label={`About ${label}`} className="-my-1">
                {info}
              </InfoTip>
            ) : null}
          </span>
          <div className="text-[15px] font-medium leading-6">{answer}</div>
          {detail ? <p className="hidden text-[11.5px] leading-4 text-muted-foreground xl:block">{detail}</p> : null}
        </div>
        {visual || detail ? (
          <div className="flex w-[48%] max-w-[16rem] shrink-0 flex-col gap-1 xl:w-full xl:max-w-none">
            {visual}
            {detail ? <p className="text-right text-[11px] leading-4 text-muted-foreground xl:hidden">{detail}</p> : null}
          </div>
        ) : null}
      </div>
      {foot}
    </div>
  );
}

/** The last months of closes against the 200-day average (dashed), drawn to the width it is given. */
export function TrendSpark({ closes, average, above }: { closes: number[]; average: (number | null)[]; above: boolean }) {
  const values = [...closes, ...average.filter((v): v is number => v != null)];
  if (closes.length < 2) return null;
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const W = 120;
  const H = 30;
  const x = (i: number) => (i / (closes.length - 1)) * W;
  const y = (v: number) => (hi === lo ? H / 2 : 2 + (1 - (v - lo) / (hi - lo)) * (H - 4));
  const path = (pts: (number | null)[]) =>
    pts
      .map((v, i) => (v == null ? null : `${x(i).toFixed(2)},${y(v).toFixed(2)}`))
      .filter(Boolean)
      .join(" ");
  return (
    <figure className="flex flex-col gap-1">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        className="h-7 w-full overflow-visible xl:h-8"
        role="img"
        aria-label={`Last ${Math.round(closes.length / 21)} months: the price is ${above ? "above" : "below"} its 200-day average`}
      >
        <polyline
          points={path(average)}
          fill="none"
          strokeWidth="1.25"
          strokeDasharray="3 2.5"
          vectorEffect="non-scaling-stroke"
          style={{ stroke: "var(--sma-200)" }}
        />
        <polyline
          points={path(closes)}
          fill="none"
          strokeWidth="1.5"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
          style={{ stroke: "var(--foreground)" }}
        />
      </svg>
      <figcaption className="hidden gap-3 text-[10.5px] text-muted-foreground xl:flex">
        <span className="inline-flex items-center gap-1">
          <span className="h-[1.5px] w-3 bg-foreground" aria-hidden /> Price
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="w-3 border-t-[1.5px] border-dashed border-[var(--sma-200)]" aria-hidden /> 200-day avg
        </span>
      </figcaption>
    </figure>
  );
}

/** A dot on a short track, with labels under it. */
function Track({ pos, label, shade, children }: { pos: number; label: string; shade: ReactNode; children: ReactNode }) {
  return (
    <figure className="flex flex-col gap-1">
      <span role="img" aria-label={label} className="relative mt-1.5 block h-1.5 w-full rounded-full bg-foreground/[0.07]">
        {shade}
        <span
          className="absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-foreground ring-2 ring-card"
          style={{ left: `${Math.min(100, Math.max(0, pos))}%` }}
          aria-hidden
        />
      </span>
      {children}
    </figure>
  );
}

/** RSI 14 on its 0–100 track: the shaded ends are the "fell fast" (30 or less) and "rose fast" (70 or more) zones. */
export function RsiTrack({ rsi }: { rsi: number }) {
  return (
    <Track
      pos={rsi}
      label={`RSI ${rsi.toFixed(1)} on a 0 to 100 scale, with 30 and 70 marked`}
      shade={
        <>
          <span className="absolute inset-y-0 left-0 w-[30%] rounded-l-full bg-foreground/[0.12]" aria-hidden />
          <span className="absolute inset-y-0 right-0 w-[30%] rounded-r-full bg-foreground/[0.12]" aria-hidden />
        </>
      }
    >
      <figcaption className="num relative h-3.5 text-[10.5px] text-muted-foreground" aria-hidden>
        <span className="absolute left-[30%] -translate-x-1/2">30</span>
        <span className="absolute left-[70%] -translate-x-1/2">70</span>
      </figcaption>
    </Track>
  );
}

/** Where the price sits in its 52-week range, with the low and high under the ends. */
export function YearRange({ low, high, value, money }: { low: number; high: number; value: number; money: (n: number) => string }) {
  const pos = ((value - low) / (high - low)) * 100;
  return (
    <Track
      pos={pos}
      label={`${Math.round(pos)}% of its 52-week range`}
      shade={<span className="absolute inset-y-0 left-0 rounded-full bg-foreground/[0.14]" style={{ width: `${Math.min(100, Math.max(0, pos))}%` }} aria-hidden />}
    >
      <figcaption className="num flex justify-between text-[10.5px] text-muted-foreground">
        <span>₹{money(low)}</span>
        <span>₹{money(high)}</span>
      </figcaption>
    </Track>
  );
}
