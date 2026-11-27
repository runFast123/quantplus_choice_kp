"use client";

import clsx from "clsx";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { InfoIcon } from "@phosphor-icons/react";

const WIDTH = 288; // the bubble's width, clamped to the screen on phones
const GAP = 8; // between the icon and the bubble
const EDGE = 12; // kept free at the screen's edges

/**
 * A small "i" next to a title or number: the explanation opens on hover, focus or tap, so the page itself stays short.
 * Keep the text to a sentence or three. The text is also in the page for screen readers (aria-describedby), the bubble
 * stays open while the pointer is on it, and Escape or a tap elsewhere closes it (WCAG 1.4.13).
 */
export function InfoTip({ children, label = "More information", className }: { children: ReactNode; label?: string; className?: string }) {
  const id = useId();
  const btn = useRef<HTMLButtonElement>(null);
  const bubble = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dismissed = useRef(false); // closed while focused: focus alone doesn't reopen it until the icon is left
  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(false); // opened by a tap or click: stays until closed
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);

  const cancel = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  const show = () => {
    cancel();
    setOpen(true);
  };
  const hideSoon = () => {
    if (pinned) return;
    cancel();
    timer.current = setTimeout(() => setOpen(false), 120);
  };
  const close = useCallback(() => {
    cancel();
    setOpen(false);
    setPinned(false);
    if (document.activeElement === btn.current) dismissed.current = true;
  }, []);

  const place = useCallback(() => {
    const b = btn.current?.getBoundingClientRect();
    if (!b) return;
    const w = Math.min(WIDTH, window.innerWidth - EDGE * 2);
    const left = Math.min(Math.max(b.left + b.width / 2 - w / 2, EDGE), window.innerWidth - w - EDGE);
    const h = bubble.current?.offsetHeight ?? 80;
    const above = b.bottom + GAP + h > window.innerHeight - EDGE && b.top - GAP - h > EDGE;
    setPos({ top: above ? b.top - GAP - h : b.bottom + GAP, left });
  }, []);

  useLayoutEffect(() => {
    if (open) place();
  }, [open, place]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!btn.current?.contains(t) && !bubble.current?.contains(t)) close();
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [open, close, place]);

  useEffect(() => cancel, []);

  return (
    <>
      <button
        ref={btn}
        type="button"
        aria-label={label}
        aria-describedby={id}
        aria-expanded={open}
        data-info-tip=""
        onPointerEnter={(e) => e.pointerType === "mouse" && show()}
        onPointerLeave={(e) => e.pointerType === "mouse" && hideSoon()}
        onFocus={() => !dismissed.current && show()}
        onBlur={() => {
          dismissed.current = false;
          if (!pinned) close();
          dismissed.current = false;
        }}
        onClick={() => {
          if (open && pinned) close();
          else {
            dismissed.current = false;
            setPinned(true);
            show();
          }
        }}
        className={clsx(
          "inline-grid size-5 shrink-0 cursor-help place-items-center rounded-full align-middle text-muted-foreground transition-colors duration-150",
          "hover:text-foreground focus-visible:text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring",
          open && "text-foreground",
          className,
        )}
      >
        <InfoIcon size={14} weight={open ? "fill" : "regular"} aria-hidden />
      </button>
      {/* For screen readers, always in the page; the bubble below is the visible copy. */}
      <span id={id} className="sr-only">
        {children}
      </span>
      {open
        ? createPortal(
            <div
              ref={bubble}
              aria-hidden
              data-info-bubble=""
              onPointerEnter={(e) => e.pointerType === "mouse" && show()}
              onPointerLeave={(e) => e.pointerType === "mouse" && hideSoon()}
              style={{ top: pos?.top ?? -9999, left: pos?.left ?? -9999, width: `min(${WIDTH}px, calc(100vw - ${EDGE * 2}px))` }}
              className="fixed z-[80] rounded-md border border-border bg-popover px-3 py-2.5 text-left text-[12.5px] font-normal normal-case leading-5 tracking-normal text-popover-foreground shadow-md"
            >
              {children}
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
