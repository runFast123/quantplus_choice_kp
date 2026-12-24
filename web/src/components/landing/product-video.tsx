"use client";

import { PauseIcon, PlayIcon } from "@phosphor-icons/react";
import clsx from "clsx";
import { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "@/lib/use-reduced-motion";

/**
 * The 30-second story of one evening (ADR-101), drawn by scripts/tour from real past prices and signals: a wide cut and
 * a taller one for phones. Silent, so it needs no captions; the list under it says what each part shows. It loads
 * nothing until it is near the screen, plays by itself only while at least half of it is visible, and never with
 * "reduce motion" on (then the picture stays until the visitor presses play). One button plays and pauses it, and a
 * pause by hand stays until the visitor plays it again.
 */
const FILE = (cut: "wide" | "tall", ext: "mp4" | "webp") => `/video/quantspulse-evening-${cut}.${ext}`;
const PHONE = "(max-width: 639px)";

export function ProductVideo() {
  const ref = useRef<HTMLVideoElement>(null);
  const stoppedByVisitor = useRef(false);
  const [playing, setPlaying] = useState(false);
  const [started, setStarted] = useState(false);
  const still = useReducedMotion();

  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    if (still) {
      if (!video.paused) video.pause();
      return;
    }
    const seen = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          if (!stoppedByVisitor.current) void video.play().catch(() => {});
        } else if (!video.paused) {
          video.pause();
        }
      },
      { threshold: 0.5 },
    );
    seen.observe(video);
    return () => seen.disconnect();
  }, [still]);

  const toggle = () => {
    const video = ref.current;
    if (!video) return;
    if (video.paused) {
      stoppedByVisitor.current = false;
      void video.play().catch(() => {});
    } else {
      stoppedByVisitor.current = true;
      video.pause();
    }
  };

  return (
    <figure className="flex flex-col gap-3">
      <div className="relative aspect-[4/5] overflow-hidden rounded-xl border border-border bg-card shadow-pop sm:aspect-video">
        {/* the first picture, one per shape; it leaves once the film has started */}
        <picture>
          <source media={PHONE} srcSet={FILE("tall", "webp")} />
          <img src={FILE("wide", "webp")} alt="" width={1920} height={1080} loading="lazy" decoding="async" className="absolute inset-0 size-full object-cover" />
        </picture>
        <video
          ref={ref}
          data-testid="product-video"
          className={clsx("absolute inset-0 size-full object-cover", !started && "opacity-0")}
          preload="none"
          muted
          loop
          playsInline
          aria-label="One evening with QuantsPulse, in 30 seconds"
          aria-describedby="product-video-parts"
          onPlaying={() => {
            setPlaying(true);
            setStarted(true);
          }}
          onPause={() => setPlaying(false)}
          onClick={toggle}
        >
          <source media={PHONE} src={FILE("tall", "mp4")} type="video/mp4" />
          <source src={FILE("wide", "mp4")} type="video/mp4" />
        </video>
        <button
          type="button"
          onClick={toggle}
          data-testid="product-video-toggle"
          aria-label={playing ? "Pause the video" : "Play the video"}
          className={clsx(
            "absolute inline-flex items-center justify-center gap-2 rounded-full border border-border bg-foreground text-[14px] font-medium text-background shadow-pop",
            "transition-colors duration-150 hover:bg-foreground/90 dark:bg-card dark:text-foreground dark:hover:bg-muted",
            started ? "bottom-3 right-3 size-11" : "left-1/2 top-1/2 h-11 -translate-x-1/2 -translate-y-1/2 px-5",
          )}
        >
          {playing ? <PauseIcon size={16} weight="fill" aria-hidden /> : <PlayIcon size={16} weight="fill" aria-hidden />}
          {!started && "Play"}
        </button>
      </div>
      <figcaption className="flex flex-col items-center gap-1 text-center text-[12.5px] text-muted-foreground">
        <span>30 seconds, no sound. Real past prices and signals; Titan is just the example.</span>
        <details className="w-full max-w-[36rem] text-left">
          <summary className="mx-auto w-fit cursor-pointer rounded-md px-2 py-1 text-[12.5px] text-foreground/80 hover:text-foreground">What the video shows</summary>
          <ol id="product-video-parts" className="mt-2 flex list-decimal flex-col gap-1 pl-5 text-[13px] leading-6">
            <li>The market closes at 3:30 pm. Four rules then read every NSE stock.</li>
            <li>Titan Company, 2026: a bullish signal on 5 June closes on 11 June, down 5.52%. The next, on 15 June, closes on 8 September, up 16.42%.</li>
            <li>Both sit in the stock&apos;s trade log with every other trade of that rule: 7 of 14 closed trades made money.</li>
            <li>QuantGrowth, on a made-up price: a monthly amount waits for a signal, then goes into the stock.</li>
            <li>Start free for 3 months. Research, not advice.</li>
          </ol>
        </details>
      </figcaption>
    </figure>
  );
}
