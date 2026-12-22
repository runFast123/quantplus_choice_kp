"use client";

import { XIcon } from "@phosphor-icons/react";
import clsx from "clsx";
import { useMemo, useState } from "react";
import { inputClass } from "@/components/ui/field";
import { MAX_WEALTH_STOCKS } from "@/lib/wealth-report";
import type { StockOption } from "./shared";

const SHOWN = 30;

/** Type a name or symbol, pick from the list, and it becomes a chip. */
export function StockPicker({ stocks, chosen, onChange }: { stocks: StockOption[]; chosen: string[]; onChange: (s: string[]) => void }) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const bySymbol = useMemo(() => new Map(stocks.map((s) => [s.symbol, s])), [stocks]);
  const full = chosen.length >= MAX_WEALTH_STOCKS;

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    const free = stocks.filter((s) => !chosen.includes(s.symbol));
    if (!q) return free.slice(0, SHOWN);
    const starts = free.filter((s) => s.symbol.toLowerCase().startsWith(q) || s.name.toLowerCase().startsWith(q));
    const rest = free.filter((s) => !starts.includes(s) && (s.symbol.toLowerCase().includes(q) || s.name.toLowerCase().includes(q)));
    return [...starts, ...rest].slice(0, SHOWN);
  }, [stocks, chosen, query]);

  const shown = open && !full;
  const pick = (s: StockOption) => {
    onChange([...chosen, s.symbol]);
    setQuery("");
    setActive(0);
  };
  const move = (to: number) => {
    const i = Math.max(0, Math.min(matches.length - 1, to));
    setActive(i);
    document.getElementById(`wealth-option-${i}`)?.scrollIntoView({ block: "nearest" });
  };

  return (
    <div className="flex flex-col gap-2">
      <label htmlFor="wealth-stock" className="text-[13px] font-medium text-foreground">Stocks</label>
      {chosen.length ? (
        <ul className="flex flex-wrap gap-1.5" aria-label="Chosen stocks">
          {chosen.map((sym) => (
            <li key={sym} className="flex max-w-full items-center gap-1.5 rounded-full border border-border bg-foreground/[0.05] py-1 pl-3 pr-1 text-[12.5px]">
              <span className="truncate">{bySymbol.get(sym)?.name ?? sym}</span>
              {bySymbol.get(sym)?.signals === 0 ? <span className="shrink-0 text-[11.5px] text-muted-foreground">no signals</span> : null}
              <button
                type="button"
                onClick={() => onChange(chosen.filter((c) => c !== sym))}
                aria-label={`Remove ${bySymbol.get(sym)?.name ?? sym}`}
                className="grid size-5 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-foreground/10 hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
              >
                <XIcon size={11} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="relative">
        <input
          id="wealth-stock"
          role="combobox"
          aria-expanded={shown}
          aria-controls="wealth-options"
          aria-autocomplete="list"
          aria-activedescendant={shown && matches[active] ? `wealth-option-${active}` : undefined}
          autoComplete="off"
          className={inputClass}
          placeholder={full ? `That's the most: ${MAX_WEALTH_STOCKS} stocks` : "Add a stock by name or symbol"}
          disabled={full}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
            setActive(0);
          }}
          onClick={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              if (!shown) setOpen(true);
              else move(active + (e.key === "ArrowDown" ? 1 : -1));
            } else if (e.key === "Enter") {
              // Enter picks a stock; it never runs the plan from this box.
              e.preventDefault();
              if (shown && matches[active]) pick(matches[active]);
            } else if (e.key === "Escape") setOpen(false);
          }}
        />
        <ul
          id="wealth-options"
          role="listbox"
          aria-label="Matching stocks"
          hidden={!shown}
          className="absolute inset-x-0 top-full z-30 mt-1 max-h-64 overflow-y-auto rounded-md border border-border bg-popover py-1 shadow-pop"
        >
          {matches.map((s, i) => (
            <li
              key={s.symbol}
              id={`wealth-option-${i}`}
              role="option"
              aria-selected={i === active}
              // Keep focus in the box, so the list doesn't close before the click lands.
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setActive(i)}
              onClick={() => pick(s)}
              className={clsx("flex cursor-pointer items-baseline justify-between gap-3 px-3 py-2 text-[13px]", i === active && "bg-foreground/[0.07]")}
            >
              <span className="min-w-0 truncate">{s.name}</span>
              <span className="num shrink-0 text-[11.5px] text-muted-foreground">
                {s.symbol}
                {s.signals === 0 ? " · no signals" : ""}
              </span>
            </li>
          ))}
          {matches.length === 0 ? <li role="option" aria-selected={false} aria-disabled className="px-3 py-2 text-[13px] text-muted-foreground">No stock matches that.</li> : null}
        </ul>
      </div>
    </div>
  );
}
