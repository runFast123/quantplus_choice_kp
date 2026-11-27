"use client";

import { useEffect, useRef, type CSSProperties } from "react";
import { BellRingingIcon } from "@phosphor-icons/react";
import { SAME_MONEY } from "@/lib/head-start";
import "./landing.css";

/**
 * The hero's 3D stage (landing.md): three real product cards in perspective. They rise in on load, float gently, turn
 * toward the pointer (eased with rAF, written straight to CSS variables, so React never re-renders) and part in depth
 * as the hero scrolls away (CSS scroll timeline). Decoration only (aria-hidden): the headline carries the content. The
 * signal card is a marked example; the ₹1 lakh card is the tested figure (SAME_MONEY, 2024-26).
 */
export function HeroStage() {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || matchMedia("(prefers-reduced-motion: reduce)").matches || !matchMedia("(pointer: fine)").matches) return;
    let tx = 0, ty = 0, cx = 0, cy = 0, raf = 0;
    const tick = () => {
      cx += (tx - cx) * 0.07;
      cy += (ty - cy) * 0.07;
      el.style.setProperty("--ry", `${cx.toFixed(3)}deg`);
      el.style.setProperty("--rx", `${cy.toFixed(3)}deg`);
      raf = Math.abs(tx - cx) > 0.005 || Math.abs(ty - cy) > 0.005 ? requestAnimationFrame(tick) : 0;
    };
    const move = (e: PointerEvent) => {
      tx = (e.clientX / innerWidth - 0.5) * 12;
      ty = -(e.clientY / innerHeight - 0.5) * 8;
      if (!raf) raf = requestAnimationFrame(tick);
    };
    window.addEventListener("pointermove", move, { passive: true });
    return () => {
      window.removeEventListener("pointermove", move);
      cancelAnimationFrame(raf);
    };
  }, []);

  const late = SAME_MONEY.rows.map((r) => ({ name: r.name, v: r.end[1] / 10, ours: r.key === "ours" }));
  const top = Math.max(...late.map((r) => r.v));

  return (
    <div ref={ref} className="hs relative mx-auto h-[340px] w-full max-w-[1000px] sm:h-[420px]" aria-hidden>
      <div className="hs-rig">
        {/* left: what ₹1 lakh became (tested) */}
        <div className="hs-slot left-[2%] top-[18%] hidden w-[270px] md:block" style={slot("-10px", "0", "-40px", "-90px", "40px", "-160px")}>
          <div className="hs-card panel p-4" style={{ "--d": "260ms", "--float": "-10px" } as CSSProperties}>
            <p className="eyebrow">₹1 lakh · 2024–26</p>
            <ul className="mt-3 flex flex-col gap-2">
              {late.slice(0, 4).map((r) => (
                <li key={r.name} className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 text-[11.5px]">
                  <span className={r.ours ? "font-semibold text-foreground" : "text-muted-foreground"}>{r.name}</span>
                  <span className="num">₹{r.v.toFixed(2)} L</span>
                  <span className="col-span-2 h-1.5 rounded-full bg-foreground/[0.07]">
                    <span className={`block h-1.5 rounded-full ${r.ours ? "bg-foreground" : "bg-foreground/30"}`} style={{ width: `${(100 * r.v) / top}%` }} />
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        {/* centre: an example signal card, with its chart drawing itself */}
        <div className="hs-slot left-1/2 top-[4%] w-[min(380px,88vw)] -translate-x-1/2" style={slot("0", "0", "40px", "0", "-30px", "120px")}>
          <div className="hs-card panel overflow-hidden" style={{ "--d": "80ms", "--float": "-6px" } as CSSProperties}>
            <div className="flex items-center justify-between border-b border-border px-4 py-3">
              <div>
                <p className="text-[13px] font-semibold">Example stock</p>
                <p className="text-[11px] text-muted-foreground">Apex · today&apos;s close</p>
              </div>
              <span className="rounded bg-gain-soft px-2 py-0.5 text-[11px] font-semibold text-gain">▲ BUY</span>
            </div>
            <svg viewBox="0 0 380 130" className="block h-[130px] w-full">
              <path d="M0 108 C 40 104, 60 112, 90 98 S 140 70, 170 80 S 220 60, 250 48 S 310 34, 340 22 L 380 14" fill="none" stroke="currentColor" strokeOpacity="0.12" strokeWidth="8" />
              <path className="hs-draw text-foreground" pathLength={1} d="M0 108 C 40 104, 60 112, 90 98 S 140 70, 170 80 S 220 60, 250 48 S 310 34, 340 22 L 380 14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              <line x1="0" x2="380" y1="96" y2="96" className="stroke-loss" strokeDasharray="4 4" strokeWidth="1" />
              <circle cx="340" cy="22" r="4.5" className="fill-gain" />
            </svg>
            <dl className="grid grid-cols-3 border-t border-border text-[11px]">
              {[["Signal", "₹1,420.50", ""], ["Safety stop", "₹1,318.20", "text-loss"], ["Review", "~21 Feb", ""]].map(([k, v, c]) => (
                <div key={k} className="border-l border-border px-3 py-2.5 first:border-l-0">
                  <dt className="text-muted-foreground">{k}</dt>
                  <dd className={`num mt-0.5 text-[13px] font-medium ${c}`}>{v}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>

        {/* front: a price alert arriving (example) */}
        <div className="hs-slot right-[14%] top-[2%] hidden w-[250px] lg:block" style={slot("0", "0", "90px", "60px", "-60px", "220px")}>
          <div className="hs-card panel flex items-center gap-3 p-3" style={{ "--d": "620ms", "--float": "-14px" } as CSSProperties}>
            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-foreground text-background">
              <BellRingingIcon size={16} aria-hidden />
            </span>
            <span className="text-[12px] leading-4">
              <span className="block font-semibold">Price alert</span>
              <span className="text-muted-foreground">Example A crossed ₹1,450</span>
            </span>
          </div>
        </div>

        {/* right: how often each kind of signal made money (tested) */}
        <div className="hs-slot right-[2%] top-[30%] hidden w-[250px] md:block" style={slot("10px", "0", "-20px", "90px", "50px", "-140px")}>
          <div className="hs-card panel p-4" style={{ "--d": "380ms", "--float": "-12px" } as CSSProperties}>
            <p className="eyebrow">Made money, tested</p>
            <div className="mt-3 flex items-end gap-3">
              {[["Apex", 52], ["Bedrock", 56], ["Recoil", 64], ["Springboard", 68]].map(([n, v]) => (
                <div key={n} className="flex flex-1 flex-col items-center gap-1.5">
                  <span className="num text-[11.5px]">{v}%</span>
                  <span className="w-full rounded-t bg-foreground/80" style={{ height: `${Number(v) * 0.9}px` }} />
                  <span className="text-[10px] text-muted-foreground">{n}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

const slot = (x0: string, y0: string, z0: string, x1: string, y1: string, z1: string) =>
  ({ "--x0": x0, "--y0": y0, "--z0": z0, "--x1": x1, "--y1": y1, "--z1": z1 }) as CSSProperties;
