"use client";

import { CaretRightIcon } from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { Field, FormMessage, Input } from "@/components/ui/field";
import { Panel } from "@/components/ui/layout";
import { DEFAULT_WEALTH_CONFIG, type WealthInputs } from "@/lib/wealth-report";
import { StockPicker } from "./stock-picker";
import type { WealthMeta } from "./shared";

/** The plan as typed; numbers stay text until they are sent. */
export interface PlanDraft {
  symbols: string[];
  monthly: string;
  start: string;
  end: string;
  day: string;
  yieldPct: string;
  unit: string;
  every: string;
  feePct: string;
  reinvest: boolean;
}

export function firstPlan(meta: WealthMeta): PlanDraft {
  const chosen = meta.stocks.find((s) => s.symbol === "RELIANCE") ?? meta.stocks.find((s) => s.signals > 0);
  const tenYearsBefore = `${Number(meta.asOf.slice(0, 4)) - 10}-01-01`;
  const c = DEFAULT_WEALTH_CONFIG;
  return {
    symbols: chosen ? [chosen.symbol] : [],
    monthly: String(c.monthlySip),
    start: tenYearsBefore < meta.first ? meta.first : tenYearsBefore,
    end: meta.asOf,
    day: String(c.sipDay),
    yieldPct: String(c.reserveYield * 100),
    unit: String(c.reservePrice),
    every: String(c.creditEveryDays),
    feePct: String(c.feeBps / 100),
    reinvest: c.reinvestDividends,
  };
}

const num = (s: string) => (s.trim() === "" ? NaN : Number(s));

export function planInputs(d: PlanDraft): WealthInputs {
  return {
    symbols: d.symbols,
    start: d.start,
    end: d.end,
    monthlySip: num(d.monthly),
    sipDay: num(d.day),
    reserveYield: num(d.yieldPct) / 100,
    reservePrice: num(d.unit),
    creditEveryDays: num(d.every),
    feeBps: num(d.feePct) * 100,
    reinvestDividends: d.reinvest,
  };
}

export function PlanForm({ meta, draft, onChange, onRun, running, error }: {
  meta: WealthMeta;
  draft: PlanDraft;
  onChange: (d: PlanDraft) => void;
  onRun: () => void;
  running: boolean;
  error: string | null;
}) {
  const set = <K extends keyof PlanDraft>(key: K, value: PlanDraft[K]) => onChange({ ...draft, [key]: value });
  const number = (id: string, key: "monthly" | "day" | "yieldPct" | "unit" | "every" | "feePct", label: string, step: string, hint?: string) => (
    <Field label={label} htmlFor={id} hint={hint}>
      <Input id={id} type="number" inputMode="decimal" min={0} step={step} className="num" value={draft[key]} onChange={(e) => set(key, e.target.value)} />
    </Field>
  );

  return (
    <Panel title="Your plan">
      <form
        noValidate
        data-testid="wealth-plan"
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          onRun();
        }}
      >
        <StockPicker stocks={meta.stocks} chosen={draft.symbols} onChange={(s) => set("symbols", s)} />
        <div className="grid gap-3 sm:grid-cols-3">
          {number("wealth-monthly", "monthly", "Monthly amount (₹)", "500")}
          <Field label="From" htmlFor="wealth-from">
            <Input id="wealth-from" type="date" className="num" min={meta.first} max={meta.asOf} value={draft.start} onChange={(e) => set("start", e.target.value)} />
          </Field>
          <Field label="To" htmlFor="wealth-to">
            <Input id="wealth-to" type="date" className="num" min={meta.first} max={meta.asOf} value={draft.end} onChange={(e) => set("end", e.target.value)} />
          </Field>
        </div>
        <details className="group">
          <summary className="flex w-fit cursor-pointer list-none items-center gap-1.5 rounded text-[13px] text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
            <CaretRightIcon size={12} aria-hidden className="transition-transform group-open:rotate-90 motion-reduce:transition-none" />
            More settings
          </summary>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {number("wealth-day", "day", "Day of the month", "1", "1 to 28")}
            {number("wealth-yield", "yieldPct", "Reserve's yearly return (%)", "0.1")}
            {number("wealth-unit", "unit", "Reserve unit price (₹)", "1")}
            {number("wealth-every", "every", "Add reserve income every (days)", "1")}
            {number("wealth-fee", "feePct", "Costs per trade (%)", "0.05")}
            <label className="flex items-center gap-2 self-end pb-2.5 text-[13px] text-foreground">
              <input type="checkbox" className="size-4 accent-foreground" checked={draft.reinvest} onChange={(e) => set("reinvest", e.target.checked)} />
              Reinvest dividends
            </label>
          </div>
        </details>
        <FormMessage state={{ error: error ?? undefined }} />
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" data-testid="wealth-run" disabled={!draft.symbols.length} className="min-w-28">
            {running ? "Running…" : "Run"}
          </Button>
          {!draft.symbols.length ? <span className="text-[13px] text-muted-foreground">Add at least one stock.</span> : null}
        </div>
      </form>
    </Panel>
  );
}
