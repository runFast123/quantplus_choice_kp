"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import clsx from "clsx";
import { SAME_MONEY } from "@/lib/head-start";
import "./landing.css";

/**
 * "Your money, followed two ways" (landing.md): pick an amount and a period, and see what it became following our trend
 * signals against the common indicators. The growth is SAME_MONEY's (₹10 lakh in 10 slots, scaled to the amount;
 * research/strategies/portfolio_plain.py), so ₹10 lakh shows exactly the tested figures. Bars grow and amounts count up
 * once the block comes into view and when the period changes; with "reduce motion" they show at once.
 */
const AMOUNTS = [10_000, 25_000, 50_000, 1_00_000, 2_50_000, 5_00_000, 10_00_000];
const SHORT = ["2019–23", "2024–26"];
const rupees = (v: number) => "₹" + Math.round(v).toLocaleString("en-IN");

export function MoneyRace() {
  const ref = useRef<HTMLDivElement>(null);
  const [inView, setInView] = useState(false);
  const [p, setP] = useState(1); // 2024-26 first: the recent period
  const [a, setA] = useState(3); // ₹1 lakh
  const amount = AMOUNTS[a];
  const rows = SAME_MONEY.rows.map((r) => ({ key: r.key, name: r.name, m: r.end[p] / 10 })); // growth of ₹1
  const max = Math.max(...rows.map((r) => r.m));
  const shown = useCountUp(rows.map((r) => r.m), inView, p);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => e.isIntersecting && (setInView(true), io.disconnect()), { threshold: 0.3 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <div ref={ref} data-in={inView} className="panel p-5 md:p-7">
      <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_auto] md:items-end">
        <div>
          <label htmlFor="race-amount" className="eyebrow">
            If you started with
          </label>
          <p className="num mt-1 text-[30px] leading-none md:text-[36px]">{rupees(amount)}</p>
          <input
            id="race-amount"
            type="range"
            min={0}
            max={AMOUNTS.length - 1}
            step={1}
            value={a}
            onChange={(e) => setA(Number(e.target.value))}
            aria-valuetext={rupees(amount)}
            className="mt-3 w-full max-w-[360px] accent-[var(--foreground)]"
          />
        </div>
        <div role="group" aria-label="Period" className="flex w-fit rounded-md border border-border p-0.5 text-[12.5px]">
          {SAME_MONEY.periods.map((label, i) => (
            <button
              key={label}
              type="button"
              aria-pressed={p === i}
              aria-label={label}
              onClick={() => setP(i)}
              className={clsx("rounded-[5px] px-3 py-1.5 transition-colors", p === i ? "bg-primary font-medium text-primary-foreground" : "text-muted-foreground hover:text-foreground")}
            >
              <span className="sm:hidden">{SHORT[i]}</span>
              <span className="hidden sm:inline">{label}</span>
            </button>
          ))}
        </div>
      </div>

      <ul className="mt-7 flex flex-col gap-4" key={p}>
        {rows.map((r, i) => (
          <li key={r.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 sm:grid-cols-[minmax(0,13rem)_minmax(0,1fr)_7.5rem]">
            <span className={clsx("text-[13.5px]", r.key === "ours" ? "font-semibold" : "text-muted-foreground")}>{r.name}</span>
            <span className="relative order-last col-span-2 h-3.5 rounded-full bg-foreground/[0.06] sm:order-none sm:col-span-1">
              <span
                className={clsx("race-fill block h-3.5 rounded-full", r.key === "ours" ? "bg-foreground" : "bg-foreground/25")}
                style={{ "--w": r.m / max, "--d": `${i * 90}ms` } as CSSProperties}
              />
              {/* the amount you started with */}
              <span className="absolute -top-1 bottom-[-4px] w-px bg-muted-foreground/60" style={{ left: `${100 / max}%` }} aria-hidden />
            </span>
            <span className={clsx("num text-right text-[15px]", r.key === "ours" && "font-semibold")}>
              <span aria-hidden>{rupees(shown[i] * amount)}</span>
              <span className="sr-only">{rupees(r.m * amount)}</span>
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-5 text-[12px] text-muted-foreground">
        Same money, same stocks, same 0.5% costs, split across 10 positions. The thin line is what you started with. Past results, not a promise.
      </p>
    </div>
  );
}

/** Counts each value up from 1 (what you started with) over 1.1 s once `run`; the prerender and "reduce motion" show the final values. */
function useCountUp(targets: number[], run: boolean, key: number) {
  const reduced = useReducedMotion();
  const [vals, setVals] = useState(() => targets.map(() => 1));
  const t = targets.join(",");
  useEffect(() => {
    if (reduced || !run) return;
    const to = t.split(",").map(Number);
    let raf = 0;
    const start = performance.now();
    const step = (now: number) => {
      const k = Math.min(1, (now - start) / 1100);
      const e = 1 - Math.pow(1 - k, 3);
      setVals(to.map((v) => 1 + (v - 1) * e));
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [run, key, t, reduced]);
  return reduced ? targets : run ? vals : targets.map(() => 1);
}

/** "Reduce motion", read without an effect; the server (prerender) counts as reduced, so it shows final values. */
export function useReducedMotion() {
  return useSyncExternalStore(
    (cb) => {
      const m = matchMedia("(prefers-reduced-motion: reduce)");
      m.addEventListener("change", cb);
      return () => m.removeEventListener("change", cb);
    },
    () => matchMedia("(prefers-reduced-motion: reduce)").matches,
    () => true,
  );
}
