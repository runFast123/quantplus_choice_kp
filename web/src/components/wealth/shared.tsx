"use client";

import clsx from "clsx";
import { createContext, useContext, type ReactNode } from "react";
import { rupees, rupeesCompact } from "@/lib/format";
import type { WealthFile, WealthIndex, WealthStock, WealthView } from "@/lib/wealth-report";

export type StockOption = Pick<WealthStock, "symbol" | "name" | "first" | "signals">;

/** The only parts of the data index the browser is given. */
export interface WealthMeta {
  stocks: StockOption[];
  first: string;
  asOf: string;
  /** The last day the signals cover; prices can run later. */
  signalsTo: string;
  coverage: WealthIndex["coverage"];
  audit: WealthIndex["audit"];
}

/** The stock and signal shown on the chart. `seq` counts every choice; `jump` only those made from the list of signals. */
export interface ChartPick {
  symbol: string;
  signalDate: string | null;
  seq: number;
  jump: number;
}

/** What every result tab reads. A context, so the tab list itself never changes between runs. */
export interface Results {
  view: WealthView;
  meta: WealthMeta;
  download: (file: WealthFile) => void;
  downloading: WealthFile | null;
  downloadError: string | null;
  pick: ChartPick | null;
  choose: (symbol: string, signalDate: string | null, fromList?: boolean) => void;
}

export const ResultsContext = createContext<Results | null>(null);
export function useResults(): Results {
  const r = useContext(ResultsContext);
  if (!r) throw new Error("Results are not available here.");
  return r;
}

export function saveFile(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const whole = (n: number | null | undefined) => rupees(n, { decimals: false });

/** A headline amount: short on screen, exact on hover. */
export function Money({ value, className }: { value: number | null | undefined; className?: string }) {
  return (
    <span className={clsx("num whitespace-nowrap", className)} title={value == null ? undefined : rupees(value)}>
      {rupeesCompact(value)}
    </span>
  );
}

export function Figure({ label, children, sub }: { label: ReactNode; children: ReactNode; sub?: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <dt className="eyebrow flex items-center gap-1">{label}</dt>
      <dd className="num text-[20px] leading-7 text-foreground">{children}</dd>
      {sub ? <dd className="text-[12px] text-muted-foreground">{sub}</dd> : null}
    </div>
  );
}

/** Label on the left, number on the right. */
export function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="flex flex-col">
      {rows.map(([label, value]) => (
        <div key={label} className="flex items-baseline justify-between gap-4 border-t border-border/80 py-2 first:border-t-0">
          <dt className="text-[13px] text-muted-foreground">{label}</dt>
          <dd className="num text-right text-[13px] text-foreground">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function ClientPager({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  const btn = "inline-flex h-8 items-center rounded-md border border-border px-2.5 text-[12.5px] text-foreground hover:border-foreground disabled:opacity-40 disabled:hover:border-border";
  return (
    <nav aria-label="Pages" className="mt-4 flex flex-wrap items-center justify-between gap-3 text-[12.5px] text-muted-foreground">
      <span className="num">
        {((page - 1) * pageSize + 1).toLocaleString("en-IN")}–{Math.min(page * pageSize, total).toLocaleString("en-IN")} of {total.toLocaleString("en-IN")}
      </span>
      <span className="flex items-center gap-2">
        <button type="button" className={btn} disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</button>
        <span className="num">Page {page} of {pages}</span>
        <button type="button" className={btn} disabled={page >= pages} onClick={() => onPage(page + 1)}>Next</button>
      </span>
    </nav>
  );
}
