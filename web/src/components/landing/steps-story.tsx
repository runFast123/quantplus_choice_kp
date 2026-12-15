"use client";

import { useEffect, useRef, useState } from "react";
import clsx from "clsx";
import "./landing.css";

/**
 * "How it works" as a scroll story (landing.md; Linear/Stripe-style): three steps on the left, one picture pinned on the
 * right that changes as each step reaches the middle of the screen. The pictures are examples; on phones each step
 * shows its own picture inline. With "reduce motion" the pictures swap without moving.
 */
const STEPS = [
  { time: "3:30 pm", title: "The market closes.", line: "Each weekday we load the official NSE close for about 3,600 listings." },
  { time: "5 pm", title: "Seven rules check every stock.", line: "The same tested rules, the same way, for every stock. Nothing is picked by hand." },
  { time: "Evening", title: "You get the signal and its plan.", line: "A bullish signal comes with a safety stop and a way out, set before you start." },
] as const;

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
            className="flex min-h-0 flex-col justify-center py-6 lg:min-h-[62vh]"
          >
            <p className="num text-[12px] uppercase tracking-[0.08em] text-muted-foreground">{s.time}</p>
            <h3 className={clsx("display mt-2 text-[28px] leading-tight transition-colors duration-500 md:text-[34px]", active === i ? "text-foreground" : "lg:text-foreground/35")}>
              {s.title}
            </h3>
            <p className={clsx("mt-2 max-w-[28rem] text-[15px] leading-7 transition-colors duration-500", active === i ? "text-muted-foreground" : "lg:text-muted-foreground/50")}>
              {s.line}
            </p>
            <div className="mt-6 lg:hidden" aria-hidden>
              <Picture i={i} on />
            </div>
          </li>
        ))}
      </ol>
      <div className="relative hidden lg:block" aria-hidden>
        <div className="sticky top-[18vh] h-[420px]">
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
    const bars = [62, 48, 70, 55, 80, 66, 90, 74, 98, 86, 110, 104];
    return (
      <div className="panel flex h-full min-h-[260px] flex-col justify-end gap-3 p-6">
        <p className="eyebrow">NSE · official close</p>
        <div className="flex flex-1 items-end gap-2">
          {bars.map((h, k) => (
            <span
              key={k}
              className={clsx("ss-grow flex-1 rounded-sm", k % 3 === 1 ? "bg-loss/80" : "bg-gain/85")}
              style={{ height: `${h * 1.8}px`, transitionDelay: `${k * 40}ms`, transform: on ? "none" : "scaleY(0.1)" }}
            />
          ))}
        </div>
        <p className="num text-right text-[12px] text-muted-foreground">close · 3:30 pm IST</p>
      </div>
    );
  }
  if (i === 1) {
    // a field of stocks; the ones a rule fired on light up
    const lit = new Set([7, 23, 31, 48, 56, 70, 85, 99, 112, 127]);
    return (
      <div className="panel flex h-full min-h-[260px] flex-col gap-4 p-6">
        <p className="eyebrow">Every stock, every rule</p>
        <div className="grid flex-1 grid-cols-[repeat(16,minmax(0,1fr))] content-center gap-1.5">
          {Array.from({ length: 144 }, (_, k) => (
            <span
              key={k}
              className={clsx("ss-dot aspect-square rounded-full", lit.has(k) && on ? "bg-gain" : "bg-foreground/12")}
              style={{ transitionDelay: lit.has(k) ? `${300 + (k % 9) * 60}ms` : "0ms" }}
            />
          ))}
        </div>
        <p className="text-[12px] text-muted-foreground">Lit: stocks a rule fired on today (example)</p>
      </div>
    );
  }
  return (
    <div className="panel flex h-full min-h-[260px] flex-col overflow-hidden">
      <div className="flex items-center justify-between border-b border-border px-5 py-4">
        <div>
          <p className="text-[14px] font-semibold">Example stock</p>
          <p className="text-[12px] text-muted-foreground">Vanguard · this evening</p>
        </div>
        <span className="rounded bg-gain-soft px-2 py-0.5 text-[12px] font-semibold text-gain">▲ Bullish</span>
      </div>
      <dl className="grid flex-1 grid-cols-3 content-center text-[12px]">
        {[["Signal", "₹842.10", ""], ["Safety stop", "₹781.40", "text-loss"], ["Review", "60 days", ""]].map(([k, v, c], n) => (
          <div key={k} className={clsx("ss-rise border-l border-border px-5 py-6 first:border-l-0", on && "ss-on")} style={{ transitionDelay: `${n * 90}ms` }}>
            <dt className="text-muted-foreground">{k}</dt>
            <dd className={`num mt-1 text-[20px] ${c}`}>{v}</dd>
          </div>
        ))}
      </dl>
      <p className="border-t border-border px-5 py-3 text-[12px] text-muted-foreground">Example signal. Research, not advice.</p>
    </div>
  );
}
