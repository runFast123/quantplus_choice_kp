"use client";

import { useEffect, useRef, useState } from "react";
import clsx from "clsx";
import { BellRingingIcon, PauseIcon, PlayIcon } from "@phosphor-icons/react";
import { LogoMark } from "@/components/brand/logo";
import { ruleOf } from "@/lib/rules";
import { DIP_RESULTS, ruleSentence, STRONG_TREND_RESULTS } from "@/lib/signal-trade";
import "./landing.css";

/**
 * The hero scene (ADR-076): one evening after the close. NSE stocks drift past in two rows; a rule stops one, says in
 * its own sentence (ruleSentence) why it fired, the way out is typed under it, and later the closed trade comes back as
 * the notice members get (sent from the rule's words on wide screens). The names are real listings with no prices; the picks are examples and say so. Motion is one
 * rAF loop writing transforms (React re-renders only on a change of step); it stops off screen and with the Pause
 * button, and with "reduce motion" or under test the scene is one still, finished frame.
 */
const FRONT = ["TCS", "INFY", "RELIANCE", "HDFCBANK", "ITC", "LT", "SBIN", "TITAN", "BHARTIARTL", "MARUTI", "SUNPHARMA", "NTPC",
  "ASIANPAINT", "ONGC", "WIPRO", "CIPLA", "TATASTEEL", "HCLTECH", "ICICIBANK", "COALINDIA", "DRREDDY", "POWERGRID", "BAJFINANCE", "ULTRACEMCO"];
const BACK = ["NESTLEIND", "EICHERMOT", "DIVISLAB", "HINDALCO", "GRASIM", "BPCL", "TECHM", "JSWSTEEL", "BRITANNIA", "HEROMOTOCO",
  "DABUR", "PIDILITIND", "HAVELLS", "SIEMENS", "TRENT", "GAIL", "BEL", "VEDL", "AMBUJACEM", "TATAPOWER", "LUPIN", "MARICO", "BOSCHLTD", "SRF"];

const CHIP = 120; // front chip width, px
const PITCH = CHIP + 12; // chip + gap
const SPAN = FRONT.length * PITCH;
const B_PITCH = 100 + 10;
const B_SPAN = BACK.length * B_PITCH;
const SPEED = 42; // px/s, front row
const B_SPEED = 18; // px/s, back row (the other way)

/** Three example evenings: a rule, its way out (true to how that rule exits) and how its trade later closed. */
const EXAMPLES = [
  { rule: "ma200_trend", out: "a safety stop under the entry, and a review after 60 sessions.", later: "60 sessions later", result: STRONG_TREND_RESULTS.REVIEW_60 },
  { rule: "rsi_dip", out: "a safety stop under the entry; closed on the bounce, or after 10 sessions.", later: "A few sessions later", result: DIP_RESULTS.BOUNCE },
  { rule: "strong_trend", out: "a safety stop under the entry, and a review after 60 sessions.", later: "Weeks later", result: STRONG_TREND_RESULTS.STOP_HIT },
] as const;

/** The rule's own bullish sentence without its name in front ("Bedrock: a long…" → "A long…"). */
const why = (rule: string) => {
  const s = ruleSentence(rule, "buy").replace(/^[^:]+:\s*/, "");
  return s.charAt(0).toUpperCase() + s.slice(1);
};
const STILL = { phase: 6, ex: 0, picked: 3, typed: Infinity };

// Steps: 0 drift, 1 slowing to a stock, 2 picked, 3 the rule speaks, 4 the way out is typed, 5 sent, 6 the trade comes back, 7 clearing
const HOLD = [2.6, Infinity, 0.6, 0.7, Infinity, 0.9, 2.8, 0.55];
const TYPE_STEP = 0.026;
const mod = (a: number, n: number) => ((a % n) + n) % n;

export function CloseScene() {
  const front = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const motion = useRef<SVGAnimateMotionElement>(null);
  const [view, setView] = useState(STILL);
  const [live, setLive] = useState(false); // false until motion is known to be allowed: the server and tests get the still frame
  const [paused, setPaused] = useState(false);
  const pausedRef = useRef(false);

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches || navigator.webdriver) return;
    const el = stage.current;
    if (!el) return;
    let onScreen = true;
    const io = new IntersectionObserver(([e]) => (onScreen = e.isIntersecting), { threshold: 0.15 });
    io.observe(el);

    const s = { x: STILL.picked * PITCH + CHIP / 2, v: SPEED, target: 0, bx: 40, phase: 0, t: 0, ex: 0, picked: -1, typed: 0 };
    const push = () => setView({ phase: s.phase, ex: s.ex, picked: s.picked, typed: s.typed });
    const go = (phase: number) => {
      s.phase = phase;
      s.t = 0;
      if (phase === 5) motion.current?.beginElement();
      push();
    };

    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (onScreen && !pausedRef.current && !document.hidden) {
        s.t += dt;
        s.bx += B_SPEED * dt;
        if (s.phase === 0) {
          s.x += SPEED * dt;
          if (s.t >= HOLD[0]) {
            // the next chip at least 40px ahead stops in the middle
            const m = Math.ceil((s.x + 40 - CHIP / 2) / PITCH);
            s.target = m * PITCH + CHIP / 2;
            s.picked = mod(m, FRONT.length);
            s.v = SPEED;
            go(1);
          }
        } else if (s.phase === 1) {
          // a critically damped spring keeps the speed the row had, so it slows down instead of jumping
          const w = 2.4;
          s.v += (w * w * (s.target - s.x) - 2 * w * s.v) * dt;
          s.x += s.v * dt;
          if (Math.abs(s.target - s.x) < 0.4 && Math.abs(s.v) < 3) {
            s.x = s.target;
            go(2);
          }
        } else if (s.phase === 4) {
          const full = EXAMPLES[s.ex].out.length;
          const typed = Math.min(full, Math.floor(s.t / TYPE_STEP));
          if (typed !== s.typed) {
            s.typed = typed;
            push();
          }
          if (s.t >= full * TYPE_STEP + 0.45) go(5);
        } else if (s.t >= HOLD[s.phase]) {
          if (s.phase === 7) {
            s.ex = (s.ex + 1) % EXAMPLES.length;
            s.typed = 0;
            go(0);
          } else go(s.phase + 1);
        }
      }
      if (front.current) front.current.style.transform = `translateX(${-SPAN - mod(s.x, SPAN)}px)`;
      if (back.current) back.current.style.transform = `translateX(${-2 * B_SPAN + mod(s.bx, B_SPAN)}px)`;
      raf = requestAnimationFrame(tick);
    };
    // start from a clean, moving market (one frame later, so this is not a state update inside the effect body)
    raf = requestAnimationFrame((now) => {
      setLive(true);
      push();
      last = now;
      tick(now);
    });
    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
    };
  }, []);

  const { phase, ex, picked } = view;
  const example = EXAMPLES[ex];
  const rule = ruleOf(example.rule);
  const lit = phase >= 2 && phase < 7;
  const speaks = phase >= 3 && phase < 7;
  const typed = example.out.slice(0, Math.max(0, view.typed));
  const sent = phase >= 5 && phase < 7;
  const returned = phase === 6;

  return (
    <figure className="mx-auto w-full max-w-[1000px]">
      <div
        ref={stage}
        aria-hidden
        data-testid="close-scene"
        data-phase={phase}
        className="relative flex w-full flex-col items-center gap-5 lg:block lg:aspect-[1000/380]"
      >
        {/* the threads, wide screens only: from the mark to the rule's words, from the stock to the notice */}
        <svg viewBox="0 0 1000 380" className="pointer-events-none absolute inset-0 hidden size-full lg:block" fill="none">
          <path d="M118 74 C118 168, 190 196, 268 196" pathLength={1} strokeWidth="1.5" className={clsx("cs-thread stroke-foreground/30", lit && "cs-on")} />
          <path id="cs-send" d="M732 176 C 800 176, 855 160, 855 108" pathLength={1} strokeWidth="1.5" className={clsx("cs-thread stroke-foreground/30", sent && "cs-on")} />
          <circle r="5" className={clsx("fill-coral transition-opacity duration-200", phase === 5 ? "opacity-100" : "opacity-0")}>
            <animateMotion ref={motion} dur="0.9s" begin="indefinite" fill="freeze" calcMode="spline" keyPoints="0;1" keyTimes="0;1" keySplines="0.45 0 0.2 1">
              <mpath href="#cs-send" />
            </animateMotion>
          </circle>
        </svg>

        {/* the mark: the rules run after the close */}
        <div className="panel inline-flex items-center gap-2 rounded-full py-1.5 pl-1.5 pr-3.5 lg:absolute lg:left-[2%] lg:top-[5%]">
          <LogoMark className="size-6" />
          <span className="text-[12.5px] text-foreground">
            After the <span className="num">3:30 pm</span> close
          </span>
        </div>

        {/* what the rule says, and the way out typed under it */}
        <div className="flex h-[176px] w-[min(440px,100%)] flex-col justify-end lg:absolute lg:inset-x-[27%] lg:bottom-[43%] lg:h-auto lg:w-auto">
          <div className={clsx("cs-pop panel relative rounded-xl p-4 text-left", speaks && "cs-on")}>
            <div className="flex items-center gap-2">
              <span className="rounded bg-gain-soft px-1.5 py-0.5 text-[11px] font-semibold text-gain">▲ Bullish</span>
              <span className="text-[13.5px] font-semibold text-foreground">{rule?.name}</span>
              <span className="ml-auto rounded border border-border px-1.5 py-0.5 text-[10.5px] text-muted-foreground">Example</span>
            </div>
            <p className="mt-2 text-[13.5px] leading-5 text-foreground">{why(example.rule)}</p>
            <p className="mt-2 min-h-[2.75rem] border-t border-border pt-2 text-[12.5px] leading-5 text-muted-foreground">
              <span className="font-medium text-foreground">Way out: </span>
              {typed}
              {live && phase === 4 ? <span className="cs-caret ml-px inline-block h-3.5 w-[1.5px] translate-y-[2px] bg-foreground" /> : null}
            </p>
            <span className="absolute -bottom-[7px] left-1/2 size-3.5 -translate-x-1/2 rotate-45 border-b border-r border-border bg-card" />
          </div>
        </div>

        {/* the market: two rows of NSE stocks; the front one stops for the rule */}
        <div className="w-full">
          <div className="relative h-11 w-full overflow-hidden lg:absolute lg:inset-x-0 lg:top-[63.2%]">
            <div ref={front} className="absolute left-1/2 top-0 flex gap-3" style={{ transform: `translateX(${-SPAN - (STILL.picked * PITCH + CHIP / 2)}px)` }}>
              {[0, 1, 2].flatMap((c) =>
                FRONT.map((sym, i) => (
                  <span
                    key={`${c}${sym}`}
                    className={clsx(
                      "num grid h-11 w-[120px] shrink-0 place-items-center rounded-full border text-[13px] transition-[background-color,border-color,color] duration-300",
                      lit && i === picked ? "border-foreground bg-card font-semibold text-foreground" : "border-border bg-card text-muted-foreground",
                    )}
                  >
                    {sym}
                  </span>
                )),
              )}
            </div>
          </div>
          <div className="relative mt-3 h-9 w-full overflow-hidden lg:absolute lg:inset-x-0 lg:top-[80%] lg:mt-0">
            <div ref={back} className="absolute left-1/2 top-0 flex gap-2.5" style={{ transform: `translateX(${-2 * B_SPAN + 40}px)` }}>
              {[0, 1, 2].flatMap((c) =>
                BACK.map((sym) => (
                  <span key={`${c}${sym}`} className="num grid h-9 w-[100px] shrink-0 place-items-center rounded-full border border-border/60 text-[11.5px] text-muted-foreground">
                    {sym}
                  </span>
                )),
              )}
            </div>
          </div>
        </div>

        {/* later: the closed trade comes back as a notice */}
        <div className="flex h-[84px] w-[min(320px,100%)] items-start lg:absolute lg:right-[2%] lg:top-[5%] lg:h-auto lg:w-[250px]">
          <div className={clsx("cs-pop panel flex w-full items-center gap-3 rounded-xl p-3 text-left", returned && "cs-on")}>
            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-foreground text-background">
              <BellRingingIcon size={16} aria-hidden />
            </span>
            <span className="min-w-0 text-[12px] leading-4">
              <span className="block text-[11px] text-muted-foreground">{example.later}</span>
              <span className="block font-semibold text-foreground">{rule?.name} closed its trade</span>
              <span className="block text-muted-foreground">{example.result}</span>
            </span>
          </div>
        </div>
      </div>
      <figcaption className="mt-5 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-[12.5px] text-muted-foreground">
        <span>An illustration: real NSE names, example signals.</span>
        {live ? (
          <button
            type="button"
            onClick={() => setPaused((p) => !p)}
            className="inline-flex h-8 items-center gap-1.5 rounded-full border border-border px-3 text-[12px] text-foreground transition-colors hover:bg-foreground/[0.04]"
          >
            {paused ? <PlayIcon size={12} weight="fill" aria-hidden /> : <PauseIcon size={12} weight="fill" aria-hidden />}
            {paused ? "Play the scene" : "Pause the scene"}
          </button>
        ) : null}
      </figcaption>
    </figure>
  );
}
