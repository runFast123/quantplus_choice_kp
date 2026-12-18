"use client";

import { CaretDownIcon } from "@phosphor-icons/react";
import clsx from "clsx";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

/**
 * Pieces of the Signals Chart's control bar: a menu button that opens a panel (a sheet above the bottom bar on a
 * phone) and the small drawing of how each indicator looks on the chart, shared by the menu and the chart's key.
 */

export type SwatchKind = "line" | "dash" | "bars" | "wave" | "level";

/** How an indicator is drawn, in its own colour: a solid line, a dashed band, bars, an oscillator. */
export function Swatch({ color, kind }: { color: string; kind: SwatchKind }) {
  const stroke = { stroke: color };
  return (
    <svg width="18" height="10" viewBox="0 0 18 10" aria-hidden className="shrink-0">
      {kind === "line" ? <line x1="1" y1="5" x2="17" y2="5" strokeWidth="2" strokeLinecap="round" style={stroke} /> : null}
      {kind === "dash" ? <line x1="1" y1="5" x2="17" y2="5" strokeWidth="1.5" strokeDasharray="3 2.5" style={stroke} /> : null}
      {kind === "level" ? <line x1="1" y1="5" x2="17" y2="5" strokeWidth="1.25" strokeDasharray="5 2.5" style={stroke} /> : null}
      {kind === "bars"
        ? [2, 6, 10, 14].map((x, i) => <rect key={x} x={x} y={[4, 1, 5, 3][i]} width="2.5" height={10 - [4, 1, 5, 3][i]} rx="0.5" style={{ fill: color }} />)
        : null}
      {kind === "wave" ? (
        <polyline points="1,7 4,3 7,6 10,2 13,5 17,3" fill="none" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" style={stroke} />
      ) : null}
    </svg>
  );
}

/**
 * A button that opens a panel under it; on a phone the panel is a sheet above the bottom bar. Escape or a click outside
 * closes it and gives focus back to the button. `children` gets `close` for choices that should shut the panel.
 */
export function ChartMenu({
  label,
  count,
  testId,
  title,
  children,
}: {
  label: ReactNode;
  count?: number | string | null;
  testId: string;
  title: string;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const id = useId();
  const buttonId = `${id}-button`;
  const focusButton = () => document.getElementById(buttonId)?.focus();

  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      document.getElementById(buttonId)?.focus();
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", key);
    };
  }, [open, buttonId]);

  const close = () => {
    setOpen(false);
    focusButton();
  };

  return (
    <div ref={wrap} className="relative">
      <button
        id={buttonId}
        type="button"
        data-testid={testId}
        aria-expanded={open}
        aria-controls={id}
        title={title}
        onClick={() => setOpen((o) => !o)}
        className={clsx(
          "inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-[12.5px] text-foreground transition-colors duration-150",
          open ? "border-foreground/40 bg-foreground/[0.06]" : "border-border bg-card hover:bg-foreground/[0.04]",
        )}
      >
        {label}
        {count != null ? <span className="num text-[11.5px] text-foreground/70">{count}</span> : null}
        <CaretDownIcon size={12} aria-hidden className={clsx("text-muted-foreground transition-transform duration-150", open && "rotate-180")} />
      </button>
      {open ? (
        <>
          <div className="fixed inset-0 z-40 bg-foreground/15 sm:hidden" aria-hidden onClick={() => setOpen(false)} />
          <div
            id={id}
            className={clsx(
              "animate-scale-in z-50 flex flex-col gap-1 border border-border bg-popover p-2 shadow-pop",
              "fixed inset-x-3 bottom-[84px] max-h-[62vh] overflow-y-auto rounded-xl",
              "sm:absolute sm:inset-x-auto sm:bottom-auto sm:left-0 sm:top-full sm:mt-1.5 sm:max-h-[70vh] sm:w-[20rem] sm:rounded-lg",
            )}
          >
            {children(close)}
            <button
              type="button"
              onClick={close}
              className="mt-1 h-9 rounded-md border border-border text-[13px] font-medium sm:hidden"
            >
              Done
            </button>
          </div>
        </>
      ) : null}
    </div>
  );
}

/** A quiet heading inside a menu panel. */
export function MenuGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col">
      <p className="px-2 pb-1 pt-1.5 text-[11.5px] text-muted-foreground">{title}</p>
      {children}
    </div>
  );
}
