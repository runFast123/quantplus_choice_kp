"use client";

import Link from "next/link";
import { useDeferredValue, useEffect, useMemo, useState } from "react";
import { InfoIcon, MagnifyingGlassIcon, WarningIcon } from "@phosphor-icons/react";
import { Badge, Delta, Stat } from "@/components/ui/data";
import { Input, Select } from "@/components/ui/field";
import { TableWrap, td, tdNum, th, thNum, tr } from "@/components/ui/layout";
import { date, pct, price, qty, rupeesCompact } from "@/lib/format";
import {
  breakoutOutcome,
  breakoutSummary,
  holdingToday,
  portfolioXirr,
  type BreakoutView,
  type HoldingView,
  type OwnerLive,
  type OwnerNotes,
  type OwnerRecords,
} from "@/lib/owner-strategies";

const PAGE = 150;
const label = "mb-1 block text-[11.5px] font-medium text-muted-foreground";
const chip = (on: boolean) =>
  `inline-flex items-center gap-1.5 border text-[12px] transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground ${
    on ? "border-foreground bg-foreground text-background" : "border-border hover:border-muted-foreground/50 hover:bg-foreground/[0.04]"
  }`;
const share = (n: number, of: number) => (of ? `${((n / of) * 100).toFixed(1)}%` : "—");
const plain = (n: number | null | undefined, digits = 1) => (n == null ? "—" : `${n.toFixed(digits)}%`);

type View = "breakout" | "cycle";
const BREAKOUT_SHOW = {
  all: "All trades",
  held: "Still held",
  sold: "Sold at the stop",
  reachedThenStopped: "Reached +20%, then stopped",
  never: "Never reached +20%",
} as const;
type BreakoutShow = keyof typeof BREAKOUT_SHOW;
const BREAKOUT_SORT = { newest: "Newest buy first", oldest: "Oldest buy first", best: "Best result first", worst: "Worst result first" } as const;
const CYCLE_SORT = { value: "Largest value today", xirr: "Highest XIRR (file)", buys: "Most buys", name: "Name A–Z" } as const;

function Review({ notes, title }: { notes: OwnerNotes; title: string }) {
  const y = notes.yardstick ?? {};
  const line = typeof y.random === "string" ? y.random : typeof y.text === "string" ? y.text : null;
  return (
    <section className="panel min-w-0 p-4" aria-label={title}>
      <h3 className="mb-2 flex items-center gap-2 text-[13px] font-semibold">
        <WarningIcon size={15} aria-hidden /> {title}
      </h3>
      <ul className="flex max-w-[110ch] list-disc flex-col gap-1.5 pl-5 text-[12.5px] leading-5 text-muted-foreground">
        {(notes.review ?? []).map((r) => (
          <li key={r}>{r}</li>
        ))}
        {line ? <li className="font-medium text-foreground">{line}</li> : null}
      </ul>
    </section>
  );
}

function Search({ id, value, onChange, placeholder }: { id: string; value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <div className="relative">
      <label htmlFor={id} className={label}>
        Stock
      </label>
      <MagnifyingGlassIcon size={14} aria-hidden className="pointer-events-none absolute bottom-[11px] left-2.5 text-muted-foreground" />
      <Input
        id={id}
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value.slice(0, 40))}
        placeholder={placeholder}
        autoComplete="off"
        className="h-9 pl-8 text-[13px]"
      />
    </div>
  );
}

const StockCell = ({ sym, name }: { sym: string | null; name: string }) => (
  <div className="flex min-w-0 flex-col">
    {sym ? (
      <Link prefetch={false} href={`/app/markets/${encodeURIComponent(sym)}`} className="num text-[13px] font-medium underline-offset-4 hover:underline">
        {sym}
      </Link>
    ) : (
      <span className="num text-[13px] text-muted-foreground">no NSE match</span>
    )}
    <span className="max-w-[22ch] truncate text-[11.5px] text-muted-foreground">{name}</span>
  </div>
);

/**
 * Admin → Owner strategies (ADR-065), in the browser: both records arrive with the page, so the switch, filters and
 * sorting answer at once; the URL keeps the chosen record (replaceState).
 */
export function StrategiesExplorer({ rec, live, initialView }: { rec: OwnerRecords; live: OwnerLive; initialView: View }) {
  const [view, setView] = useState<View>(rec.breakout || !rec.cycle ? initialView : "cycle");
  useEffect(() => {
    const u = new URL(window.location.href);
    u.searchParams.set("view", view);
    window.history.replaceState(window.history.state, "", u.pathname + u.search + u.hash);
  }, [view]);

  return (
    <div className="flex flex-col gap-6" data-testid="admin-strategies">
      <section className="panel min-w-0">
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
          <div className="flex min-w-0 flex-[1_1_auto] items-baseline gap-2">
            <h2 className="shrink-0 text-[13px] font-semibold tracking-wide">Owner strategies</h2>
            <span className="min-w-0 truncate text-[12px] text-muted-foreground">
              the owner&apos;s two records, as given{live.asOf ? `, priced at the ${date(live.asOf)} close` : ""}
            </span>
          </div>
          <Badge>Research record</Badge>
        </div>
        <div className="p-4">
          <div role="group" aria-label="Strategy" className="flex flex-wrap gap-1.5">
            {(
              [
                ["breakout", "Monthly Breakout", "signal strategy", rec.breakout?.trades.length ?? 0, "trades"],
                ["cycle", "Cycle Analysis", "portfolio strategy", rec.cycle?.holdings.length ?? 0, "stocks"],
              ] as const
            ).map(([k, name, kind, n, unit]) => (
              <button key={k} type="button" aria-pressed={view === k} onClick={() => setView(k)} className={`${chip(view === k)} rounded-md px-3 py-1.5`}>
                <span className="font-medium">{name}</span>
                <span className="opacity-80">· {kind}</span>
                <span className={`num rounded px-1 text-[11px] ${view === k ? "bg-background/20" : "bg-muted"}`}>
                  {n.toLocaleString("en-IN")} {unit}
                </span>
              </button>
            ))}
          </div>
          <p className="mt-3 flex max-w-[100ch] items-start gap-2 text-[12.5px] leading-5 text-muted-foreground">
            <InfoIcon size={15} className="mt-0.5 shrink-0" aria-hidden />
            <span>
              Stored exactly as the owner&apos;s files give them and priced at today&apos;s close. Neither file says what
              makes a buy, so neither strategy makes new signals: these are past records, not live rules, and not advice.
              Send the entry rule to test it like the seven live rules.
            </span>
          </p>
        </div>
      </section>

      {view === "breakout" ? (
        rec.breakout ? (
          <Breakout rec={rec.breakout} live={live} />
        ) : (
          <NotLoaded name="Monthly Breakout" />
        )
      ) : rec.cycle ? (
        <Cycle rec={rec.cycle} live={live} />
      ) : (
        <NotLoaded name="Cycle Analysis" />
      )}
    </div>
  );
}

function NotLoaded({ name }: { name: string }) {
  return (
    <section className="panel p-6 text-center text-[13px] text-muted-foreground">
      {name} is not loaded yet. Run <code className="num">research/strategies/load_owner_strategies.py</code> with the
      owner&apos;s files.
    </section>
  );
}

function Breakout({ rec, live }: { rec: NonNullable<OwnerRecords["breakout"]>; live: OwnerLive }) {
  const views = useMemo(
    () => rec.trades.map((t) => breakoutOutcome(t, live.prices[t.sym], live.monthEnds[t.sym], live.highs[t.sym])),
    [rec.trades, live],
  );
  const s = useMemo(() => breakoutSummary(views), [views]);
  const [show, setShow] = useState<BreakoutShow>("all");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<keyof typeof BREAKOUT_SORT>("newest");
  const [limit, setLimit] = useState(PAGE);
  const fq = useDeferredValue(q);

  const counts: Record<BreakoutShow, number> = {
    all: views.length,
    held: s.held,
    sold: s.sold,
    reachedThenStopped: s.reachedThenStopped,
    never: views.filter((v) => !v.reached20).length,
  };
  const rows = useMemo(() => {
    const needle = fq.trim().toLowerCase();
    const keep = (v: BreakoutView) =>
      (show === "all" ||
        (show === "held" && v.state === "held") ||
        (show === "sold" && v.state === "sold") ||
        (show === "reachedThenStopped" && v.state === "sold" && v.reached20) ||
        (show === "never" && !v.reached20)) &&
      (!needle || v.t.sym.toLowerCase().includes(needle) || v.t.name.toLowerCase().includes(needle));
    const out = views.filter(keep);
    const r = (v: BreakoutView) => v.result ?? -Infinity;
    out.sort((a, b) =>
      sort === "newest" ? b.t.buy_date.localeCompare(a.t.buy_date) : sort === "oldest" ? a.t.buy_date.localeCompare(b.t.buy_date) : sort === "best" ? r(b) - r(a) : r(a) - r(b),
    );
    return out;
  }, [views, show, fq, sort]);
  const file = rec.meta.summary;

  return (
    <>
      <section className="panel grid grid-cols-2 gap-y-1 md:grid-cols-5 md:divide-x md:divide-border" aria-label="Monthly Breakout totals">
        <Stat
          className="p-4"
          label="Trades"
          value={s.trades.toLocaleString("en-IN")}
          sub={`${new Set(rec.trades.map((t) => t.sym)).size} stocks, from ${date(rec.trades[0]?.buy_date)}`}
        />
        <Stat className="p-4" label="The file's success rate" value={plain(file.success_rate_percent, 1)} sub="the high touched +20% before the stop" />
        <Stat
          className="p-4"
          label="Made money"
          value={share(s.madeMoney, s.priced)}
          sub={`${s.madeMoney} of ${s.priced}: at the stop's month-end close, or today's close`}
        />
        <Stat className="p-4" label="Median trade" value={<Delta value={s.median} />} sub="half did better, half worse" />
        <Stat
          className="p-4"
          label="Sold at the stop"
          value={s.sold.toLocaleString("en-IN")}
          sub={
            <>
              average <Delta value={s.soldAvg} showGlyph={false} />, worst <Delta value={s.soldWorst} showGlyph={false} />
              {s.soldSinceFile ? ` · ${s.soldSinceFile} since ${date(rec.meta.valuation_date)}` : ""}
            </>
          }
        />
      </section>

      <section className="panel min-w-0 p-4 text-[12.5px] leading-5" aria-label="How Monthly Breakout works">
        <h3 className="mb-2 text-[13px] font-semibold">How it works, as the file shows it</h3>
        <ul className="grid gap-x-6 gap-y-1.5 text-muted-foreground md:grid-cols-2">
          <li>
            <strong className="font-medium text-foreground">Buy:</strong> at a Monday open after a breakout week. The
            breakout rule itself is not in the file.
          </li>
          <li>
            <strong className="font-medium text-foreground">Stop:</strong> 20% below the buy, checked only on the
            month&apos;s last close; then sold at the next open.
          </li>
          <li>
            <strong className="font-medium text-foreground">&quot;Success&quot;:</strong> the high touched +20% before the
            stop. Nothing is sold there; the trade runs on until the stop.
          </li>
          <li>
            <strong className="font-medium text-foreground">Here:</strong> trades still held in the file are carried on
            with the stored month-end closes after {date(rec.meta.valuation_date)} and priced at today&apos;s close.
          </li>
        </ul>
      </section>

      <Review notes={rec.meta.notes} title="What the review of 26 Nov 2026 found" />

      <section className="panel min-w-0" aria-label="Monthly Breakout trades">
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
          <div className="flex min-w-0 items-baseline gap-2">
            <h2 className="text-[13px] font-semibold tracking-wide">Trades</h2>
            <span className="text-[12px] text-muted-foreground" aria-live="polite">
              {rows.length.toLocaleString("en-IN")} of {views.length.toLocaleString("en-IN")}
            </span>
          </div>
        </div>
        <div className="p-4">
          <div className="mb-3 flex flex-wrap gap-1.5" role="group" aria-label="Show">
            {(Object.keys(BREAKOUT_SHOW) as BreakoutShow[]).map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={show === k}
                onClick={() => {
                  setShow(k);
                  setLimit(PAGE);
                }}
                className={`${chip(show === k)} rounded-full px-3 py-1`}
              >
                {BREAKOUT_SHOW[k]}
                <span className="num text-[11px] opacity-80">{counts[k]}</span>
              </button>
            ))}
          </div>
          <div className="mb-4 grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-4" role="search" aria-label="Filter the trades">
            <Search id="mb-find" value={q} onChange={(v) => { setQ(v); setLimit(PAGE); }} placeholder="Symbol or name" />
            <div>
              <label htmlFor="mb-sort" className={label}>
                Order
              </label>
              <Select id="mb-sort" value={sort} onChange={(e) => setSort(e.target.value as keyof typeof BREAKOUT_SORT)} className="h-9 text-[13px]">
                {Object.entries(BREAKOUT_SORT).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </Select>
            </div>
          </div>
          <TableWrap label="Monthly Breakout trades">
            <table className="w-full min-w-[860px] border-collapse">
              <thead>
                <tr>
                  <th className={th}>Stock</th>
                  <th className={th}>Bought</th>
                  <th className={thNum}>Buy ₹</th>
                  <th className={thNum}>Stop ₹</th>
                  <th className={th}>+20% reached</th>
                  <th className={th}>Sold</th>
                  <th className={thNum}>Result</th>
                  <th className={thNum}>Close today ₹</th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, limit).map((v) => (
                  <tr key={`${v.t.sym}:${v.t.buy_date}`} className={tr}>
                    <td className={td}>
                      <StockCell sym={v.t.sym} name={v.t.name} />
                    </td>
                    <td className={`${td} num`}>{date(v.t.buy_date)}</td>
                    <td className={tdNum}>{price(v.t.buy)}</td>
                    <td className={tdNum}>{price(v.t.stop)}</td>
                    <td className={`${td} num`}>
                      {v.reachedOn ? (
                        <>
                          {date(v.reachedOn)}
                          {v.reachedSinceFile ? <Badge className="ml-1.5">since file</Badge> : null}
                        </>
                      ) : (
                        <span className="text-muted-foreground">not yet</span>
                      )}
                    </td>
                    <td className={`${td} num`}>
                      {v.state === "sold" ? (
                        <>
                          {date(v.soldOn)}
                          {v.soldSinceFile ? <Badge tone="loss" className="ml-1.5">since file</Badge> : null}
                        </>
                      ) : (
                        <Badge tone="ink">Held</Badge>
                      )}
                    </td>
                    <td className={tdNum}>
                      <Delta value={v.result} />
                    </td>
                    <td className={tdNum}>{v.state === "held" ? price(v.now) : <span className="text-muted-foreground">—</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
          {rows.length > limit ? (
            <button type="button" onClick={() => setLimit((n) => n + PAGE)} className="mt-3 text-[12.5px] font-medium underline underline-offset-4">
              Show {Math.min(PAGE, rows.length - limit)} more
            </button>
          ) : null}
          <p className="mt-3 text-[12px] text-muted-foreground">
            Results: a stopped trade at the month-end close below its stop (the file&apos;s own figure); a held trade at
            today&apos;s close. Before costs and taxes.
          </p>
        </div>
      </section>
    </>
  );
}

function Cycle({ rec, live }: { rec: NonNullable<OwnerRecords["cycle"]>; live: OwnerLive }) {
  const views = useMemo(() => rec.holdings.map((h) => holdingToday(h, h.sym ? live.prices[h.sym] : undefined)), [rec.holdings, live]);
  const totals = useMemo(() => {
    const fresh = views.reduce((a, v) => a + v.h.fresh, 0);
    const fileTotal = views.reduce((a, v) => a + v.h.total, 0);
    const today = views.reduce((a, v) => a + v.totalNow, 0);
    const priced = views.filter((v) => v.priced).length;
    const day = live.asOf ?? rec.meta.valuation_date;
    return { fresh, fileTotal, today, priced, xirrToday: portfolioXirr(rec.flows, today, day) };
  }, [views, rec.flows, rec.meta.valuation_date, live.asOf]);
  const [q, setQ] = useState("");
  const [onlyIssues, setOnlyIssues] = useState(false);
  const [sort, setSort] = useState<keyof typeof CYCLE_SORT>("value");
  const [limit, setLimit] = useState(PAGE);
  const fq = useDeferredValue(q);
  const flagged = views.filter((v) => v.h.issues.length || v.bigMove || !v.priced).length;

  const rows = useMemo(() => {
    const needle = fq.trim().toLowerCase();
    const out = views.filter(
      (v) =>
        (!onlyIssues || v.h.issues.length > 0 || v.bigMove || !v.priced) &&
        (!needle || (v.h.sym ?? "").toLowerCase().includes(needle) || v.h.name.toLowerCase().includes(needle)),
    );
    out.sort((a, b) =>
      sort === "value" ? b.totalNow - a.totalNow : sort === "xirr" ? (b.h.xirr ?? -Infinity) - (a.h.xirr ?? -Infinity) : sort === "buys" ? b.h.buys - a.h.buys : a.h.name.localeCompare(b.h.name),
    );
    return out;
  }, [views, fq, onlyIssues, sort]);
  const y = rec.meta.notes.yardstick ?? {};
  const types = Object.entries(rec.types).sort((a, b) => b[1] - a[1]);
  const buys = types.reduce((a, [, n]) => a + n, 0);
  const val = rec.meta.valuation_date;

  return (
    <>
      <section className="panel grid grid-cols-2 gap-y-1 md:grid-cols-3 xl:grid-cols-6 xl:divide-x xl:divide-border" aria-label="Cycle Analysis totals">
        <Stat className="p-4" label="Money put in" value={rupeesCompact(totals.fresh)} sub={`${buys.toLocaleString("en-IN")} buys of ₹1 lakh`} />
        <Stat className="p-4" label={`Value on ${date(val)}`} value={rupeesCompact(totals.fileTotal)} sub="the file's own figure" />
        <Stat
          className="p-4"
          label="Value today"
          value={rupeesCompact(totals.today)}
          sub={<Delta value={totals.fileTotal ? (totals.today / totals.fileTotal - 1) * 100 : null} />}
        />
        <Stat className="p-4" label="XIRR in the file" value={plain(rec.meta.summary.xirr_percent, 2)} sub={`to ${date(val)}`} />
        <Stat className="p-4" label="XIRR today" value={plain(totals.xirrToday, 2)} sub={live.asOf ? `to ${date(live.asOf)}` : "no prices yet"} />
        <Stat
          className="p-4"
          label="Nifty 500, same money"
          value={plain(typeof y.nifty500_xirr === "number" ? y.nifty500_xirr : null, 1)}
          sub={
            typeof y.random_xirr_low === "number" && typeof y.random_xirr_high === "number"
              ? `random dates, same stocks: ${y.random_xirr_low}–${y.random_xirr_high}%`
              : "the review's yardstick"
          }
        />
      </section>

      <section className="panel min-w-0 p-4 text-[12.5px] leading-5" aria-label="How Cycle Analysis works">
        <h3 className="mb-2 text-[13px] font-semibold">How it works, as the file shows it</h3>
        <ul className="grid gap-x-6 gap-y-1.5 text-muted-foreground md:grid-cols-2">
          <li>
            <strong className="font-medium text-foreground">Buy:</strong> ₹1 lakh at the next session&apos;s open on every
            signal (whole shares; the rest stays as cash). The signal rules are not in the file.
          </li>
          <li>
            <strong className="font-medium text-foreground">Sell:</strong> never. Every buy is kept.
          </li>
          <li>
            <strong className="font-medium text-foreground">Dividends:</strong> paid 30 days after the ex-date and put back
            into the same stock.
          </li>
          <li>
            <strong className="font-medium text-foreground">Here:</strong> today&apos;s value is the file&apos;s shares (with
            splits since {date(val)}) at today&apos;s close, plus the file&apos;s cash and dividends due. Dividends since
            then are not added.
          </li>
        </ul>
        <div className="mt-3 flex flex-wrap items-center gap-1.5" aria-label="Buys by signal">
          <span className="text-muted-foreground">Buys by signal:</span>
          {types.map(([t, n]) => (
            <Badge key={t}>
              {t} <span className="num">{n.toLocaleString("en-IN")}</span>
            </Badge>
          ))}
        </div>
      </section>

      <Review notes={rec.meta.notes} title="What the review of 26 Nov 2026 found" />

      <section className="panel min-w-0" aria-label="Cycle Analysis stocks">
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
          <div className="flex min-w-0 items-baseline gap-2">
            <h2 className="text-[13px] font-semibold tracking-wide">Stocks</h2>
            <span className="text-[12px] text-muted-foreground" aria-live="polite">
              {rows.length.toLocaleString("en-IN")} of {views.length.toLocaleString("en-IN")} · {totals.priced} priced today
            </span>
          </div>
        </div>
        <div className="p-4">
          <div className="mb-4 grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-4" role="search" aria-label="Filter the stocks">
            <Search id="ca-find" value={q} onChange={(v) => { setQ(v); setLimit(PAGE); }} placeholder="Symbol or name" />
            <div>
              <label htmlFor="ca-sort" className={label}>
                Order
              </label>
              <Select id="ca-sort" value={sort} onChange={(e) => setSort(e.target.value as keyof typeof CYCLE_SORT)} className="h-9 text-[13px]">
                {Object.entries(CYCLE_SORT).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <span className={label}>Problems</span>
              <button
                type="button"
                aria-pressed={onlyIssues}
                onClick={() => {
                  setOnlyIssues((x) => !x);
                  setLimit(PAGE);
                }}
                className={`${chip(onlyIssues)} h-9 rounded-md px-3`}
              >
                <WarningIcon size={13} aria-hidden /> Only stocks to check <span className="num text-[11px] opacity-80">{flagged}</span>
              </button>
            </div>
          </div>
          <TableWrap label="Cycle Analysis stocks">
            <table className="w-full min-w-[980px] border-collapse">
              <thead>
                <tr>
                  <th className={th}>Stock</th>
                  <th className={thNum}>Buys</th>
                  <th className={thNum}>Put in</th>
                  <th className={thNum}>Shares</th>
                  <th className={thNum}>Price {date(val)} ₹</th>
                  <th className={thNum}>Close today ₹</th>
                  <th className={thNum}>Value today</th>
                  <th className={thNum}>Since {date(val)}</th>
                  <th className={thNum}>XIRR (file)</th>
                  <th className={th}>Check</th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, limit).map((v) => (
                  <HoldingRow key={v.h.code} v={v} types={rec.typesByCode[v.h.code]} />
                ))}
              </tbody>
            </table>
          </TableWrap>
          {rows.length > limit ? (
            <button type="button" onClick={() => setLimit((n) => n + PAGE)} className="mt-3 text-[12.5px] font-medium underline underline-offset-4">
              Show {Math.min(PAGE, rows.length - limit)} more
            </button>
          ) : null}
          <p className="mt-3 text-[12px] text-muted-foreground">
            Value today = shares × today&apos;s close + the file&apos;s cash and dividends due. A stock without today&apos;s
            close keeps the file&apos;s value. Before costs and taxes.
          </p>
        </div>
      </section>
    </>
  );
}

function HoldingRow({ v, types }: { v: HoldingView; types: Record<string, number> | undefined }) {
  const notes = [
    ...v.h.issues,
    ...(v.bigMove ? ["Today's close is under half or over twice the file's price: a split or bonus may be missing."] : []),
    ...(!v.priced ? ["No close today: the file's value is kept."] : []),
  ];
  return (
    <tr className={`${tr} align-top`}>
      <td className={`${td} py-2`}>
        <StockCell sym={v.h.sym} name={v.h.name} />
      </td>
      <td className={`${tdNum} py-2`} title={types ? Object.entries(types).map(([t, n]) => `${t}: ${n}`).join(", ") : undefined}>
        {v.h.buys}
      </td>
      <td className={`${tdNum} py-2`}>{rupeesCompact(v.h.fresh)}</td>
      <td className={`${tdNum} py-2`}>{qty(v.qtyNow)}</td>
      <td className={`${tdNum} py-2`}>{price(v.h.cmp)}</td>
      <td className={`${tdNum} py-2`}>{price(v.priceNow)}</td>
      <td className={`${tdNum} py-2`}>{rupeesCompact(v.totalNow)}</td>
      <td className={`${tdNum} py-2`}>
        <Delta value={v.priced && v.h.total ? (v.totalNow / v.h.total - 1) * 100 : null} />
      </td>
      <td className={`${tdNum} py-2`}>{v.h.xirr == null ? "—" : pct(v.h.xirr, 1)}</td>
      <td className={`${td} py-2 whitespace-normal`}>
        {notes.length ? (
          <ul className="flex max-w-[44ch] flex-col gap-1 text-[11.5px] leading-4 text-muted-foreground">
            {notes.map((n) => (
              <li key={n} className="flex items-start gap-1">
                <WarningIcon size={12} className="mt-0.5 shrink-0 text-coral-ink" aria-hidden />
                {n}
              </li>
            ))}
          </ul>
        ) : (
          <span className="text-[12px] text-muted-foreground">—</span>
        )}
      </td>
    </tr>
  );
}
