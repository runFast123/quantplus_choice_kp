"use client";

import { PauseIcon, PlayIcon } from "@phosphor-icons/react";
import clsx from "clsx";
import { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "./money-race";

/**
 * The 21-second tour of the product (ADR-074), made in 21st's video editor from real screens. Silent, so it needs no
 * captions; the list under it says what each part shows. It plays by itself only while it is on screen, and never
 * with "reduce motion" on: then the poster stays until the visitor presses play. One button plays and pauses it, and
 * a pause by hand stays until the visitor plays it again.
 */
const SRC = "/video/quantspulse-tour.mp4";
const POSTER = "/video/quantspulse-tour-poster.webp";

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
      <div className="screen-in relative overflow-hidden rounded-xl border border-border bg-card shadow-pop">
        <video
          ref={ref}
          data-testid="product-video"
          className="block aspect-video h-auto w-full"
          width={1280}
          height={720}
          poster={POSTER}
          preload="none"
          muted
          loop
          playsInline
          aria-label="A 21-second tour of QuantsPulse"
          aria-describedby="product-video-parts"
          onPlay={() => {
            setPlaying(true);
            setStarted(true);
          }}
          onPause={() => setPlaying(false)}
          onClick={toggle}
        >
          <source src={SRC} type="video/mp4" />
        </video>
        {started ? (
          <button
            type="button"
            onClick={toggle}
            data-testid="product-video-toggle"
            aria-label={playing ? "Pause the tour" : "Play the tour"}
            className="absolute bottom-3 right-3 inline-flex size-9 items-center justify-center rounded-full border border-border bg-foreground text-background shadow-pop transition-colors duration-150 hover:bg-foreground/90 dark:bg-card dark:text-foreground dark:hover:bg-muted"
          >
            {playing ? <PauseIcon size={15} weight="fill" aria-hidden /> : <PlayIcon size={15} weight="fill" aria-hidden />}
          </button>
        ) : (
          <button
            type="button"
            onClick={toggle}
            data-testid="product-video-toggle"
            className={clsx(
              "absolute left-1/2 top-1/2 inline-flex -translate-x-1/2 -translate-y-1/2 items-center gap-2 rounded-full",
              "border border-border bg-foreground px-4 py-2.5 text-[14px] font-medium text-background shadow-pop transition-colors duration-150",
              "hover:bg-foreground/90 dark:bg-card dark:text-foreground dark:hover:bg-muted",
            )}
          >
            <PlayIcon size={15} weight="fill" aria-hidden /> Play the tour
          </button>
        )}
      </div>
      <figcaption className="flex flex-col items-center gap-2 text-center text-[12.5px] text-muted-foreground">
        <span>21 seconds, no sound. Real screens from the app; TCS is just the example.</span>
        <details className="w-full max-w-[34rem] text-left">
          <summary className="mx-auto w-fit cursor-pointer rounded-md px-2 py-1 text-[12.5px] text-foreground/80 hover:text-foreground">
            What the video shows
          </summary>
          <ol id="product-video-parts" className="mt-2 flex list-decimal flex-col gap-1 pl-5 text-[13px] leading-6">
            <li>&ldquo;Tested first.&rdquo; Seven rules check every NSE stock after the close.</li>
            <li>The Signals Chart with each rule&apos;s bullish and bearish signals, then the stock page&apos;s five plain answers.</li>
            <li>18,684 tested closed trades on NSE stocks, 2007&ndash;26.</li>
            <li>QuantsPulse at quantplus-ten.vercel.app: start free.</li>
          </ol>
        </details>
      </figcaption>
    </figure>
  );
}
