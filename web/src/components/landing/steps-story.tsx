"use client";

import { useEffect, useRef, useState } from "react";
import clsx from "clsx";
import { MiniCandles, series } from "./mini-candles";
import "./landing.css";

/**
 * "How it works" as a scroll story (landing.md; Linear/Stripe-style): three steps on the left, one picture pinned on the
 * right that changes as each step reaches the middle of the screen. The pictures are examples; on phones each step
 * shows its own picture inline. With "reduce motion" the pictures swap without moving.
 */
const STEPS = [
  { time: "3:30 pm", title: "The market closes.", line: "Each weekday we load the official NSE close for about 3,600 listings." },
  { time: "5 pm", title: "Four rules check every stock.", line: "The same rules, the same way, for every stock. Nothing is picked by hand." },
  { time: "Evening", title: "You get the signal.", line: "A trend signal stays open until its closing signal. Long-term signals have none." },
] as const;

// made-up series for the examples
const DAY = series([1, 2, -1, 1, -2, -1, 2, 3, -1, 1, 2, -2, 3, 1, -1, 2, 4, -1, 2, 3, -2, 1, 3, 2]);
const SIGNAL = series([-2, -1, 1, -2, -1, 1, -1, 1, 1, -1, 2, 4, 1, -1, 2, 2, -1, 3, 1, 2]);

export function StepsStory() {
  const refs = useRef<(HTMLLIElement | null)[]>([]);
  const [active, setActive] = useState(0);

  useEffect(() => {
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) setActive(Number((e.target as HTMLElement).dataset.i));
      },
      { rootMargin: "-45% 0px -45% 0px" },
    );
    refs.current.forEach((el) => el && io.observe(el));
    return () => io.disconnect();
  }, []);

  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:gap-16">
      <ol className="flex flex-col">
        {STEPS.map((s, i) => (
          <li
            key={s.title}
            ref={(el) => {
              refs.current[i] = el;
            }}
            data-i={i}
            className="flex min-h-0 flex-col justify-center py-3 lg:min-h-[44vh]"
          >
            <p className="num text-[12px] uppercase tracking-[0.08em] text-muted-foreground">{s.time}</p>
            <h3 className={clsx("display mt-2 text-[28px] leading-tight transition-colors duration-500 md:text-[34px]", active === i ? "text-foreground" : "lg:text-foreground/35")}>
              {s.title}
            </h3>
            <p className={clsx("mt-2 max-w-[28rem] text-[15px] leading-7 transition-colors duration-500", active === i ? "text-muted-foreground" : "lg:text-muted-foreground/50")}>
              {s.line}
            </p>
            <div className="mt-3 h-[220px] lg:hidden" aria-hidden>
              <Picture i={i} on />
            </div>
          </li>
        ))}
      </ol>
      <div className="relative hidden lg:block" aria-hidden>
        <div className="sticky top-[calc(50vh-180px)] h-[360px]">
          {STEPS.map((_, i) => (
            <div key={i} className={clsx("ss-pic absolute inset-0", active === i && "ss-on")}>
              <Picture i={i} on={active === i} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function Picture({ i, on }: { i: number; on: boolean }) {
  if (i === 0) {
    // the day's candles, the last one marked "close"
    return (
      <div className="panel flex h-full flex-col gap-3 p-4 lg:p-6">
        <p className="eyebrow">NSE · official close</p>
        <MiniCandles data={DAY} note="3:30 pm close ▾" grown={on} className="min-h-0 flex-1" />
        <p className="text-[12px] text-muted-foreground">Example chart</p>
      </div>
    );
  }
  if (i === 1) {
    // a field of stocks; the ones a rule fired on light up
    const lit = new Set([7, 23, 31, 48, 56, 70, 85, 99, 112, 127]);
    return (
      <div className="panel flex h-full flex-col gap-3 p-4 lg:p-6">
        <p className="eyebrow">Every stock, every rule</p>
        {/* one drawing, so it always fits its box: 18 across, 8 down */}
        <svg viewBox="0 0 18 8" className="min-h-0 w-full flex-1">
          {Array.from({ length: 144 }, (_, k) => (
            <circle
              key={k}
              cx={(k % 18) + 0.5}
              cy={Math.floor(k / 18) + 0.5}
              r="0.38"
              className={clsx("ss-dot", lit.has(k) && on ? "fill-gain" : "fill-foreground/12")}
              style={{ transitionDelay: lit.has(k) ? `${300 + (k % 9) * 60}ms` : "0ms" }}
            />
          ))}
        </svg>
        <p className="text-[12px] text-muted-foreground">Lit: stocks a rule fired on today (example)</p>
      </div>
    );
  }
  return (
    <div className="panel flex h-full flex-col overflow-hidden">
      <div className="flex items-center justify-between border-b border-border px-4 py-2 lg:px-5 lg:py-4">
        <div>
          <p className="text-[14px] font-semibold">Example stock</p>
          <p className="text-[12px] text-muted-foreground">Trend Strength · this evening</p>
        </div>
        <span className="rounded bg-gain-soft px-2 py-0.5 text-[12px] font-semibold text-gain">▲ Bullish</span>
      </div>
      <MiniCandles data={SIGNAL} marks={[{ at: 11, dir: "up" }]} grown={on} className="mx-4 my-1 min-h-0 flex-1 lg:mx-5 lg:my-3" />
      <dl className="grid grid-cols-3 border-t border-border text-[11px] lg:text-[12px]">
        {[["Signal", "₹842.10", ""], ["Safety level", "₹781.40", "text-loss"], ["Status", "Open", ""]].map(([k, v, c], n) => (
          <div key={k} className={clsx("ss-rise border-l border-border px-3 py-1.5 first:border-l-0 lg:px-5 lg:py-3", on && "ss-on")} style={{ transitionDelay: `${n * 90}ms` }}>
            <dt className="text-muted-foreground">{k}</dt>
            <dd className={`num mt-0.5 text-[15px] lg:text-[20px] ${c}`}>{v}</dd>
          </div>
        ))}
      </dl>
      <p className="border-t border-border px-4 py-1.5 text-[11px] text-muted-foreground lg:px-5 lg:py-2.5 lg:text-[12px]">Example signal. Research, not advice.</p>
    </div>
  );
}
