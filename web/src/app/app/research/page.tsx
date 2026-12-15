import type { Metadata } from "next";
import Link from "next/link";
import clsx from "clsx";
import { ArrowDownRightIcon, ArrowUpRightIcon, ChartLineUpIcon, MagnifyingGlassIcon, WarningCircleIcon, XIcon } from "@phosphor-icons/react/ssr";
import { FilterBar } from "@/components/market/filter-bar";
import { ValueCheck } from "@/components/market/value-check";
import { Badge, ScoreBar, StanceBadge } from "@/components/ui/data";
import { Empty, PageHeader, Panel, TableWrap, td, tdNum, th, thNum, tr } from "@/components/ui/layout";
import { date, price, signedInt } from "@/lib/format";
import { LOW_PE, peTooLow, STRENGTH, VALUATION_COLUMNS, type FinancialYear, type Strength, type Valuation } from "@/lib/valuation";
import { Pager, pageParam } from "@/components/ui/pager";
import { getResearch, normalizeNote, type ResearchNote } from "@/server/news-data";
import { requireSession } from "@/server/session";

export const metadata: Metadata = { title: "QuantsPulse Value" };

type Db = Awaited<ReturnType<typeof requireSession>>["supabase"];
const SYMBOL = /^[A-Z0-9&\-.]{1,20}$/;
// The value list's choices (URL values → what they keep and how they sort).
const VALUE_SORT: Record<string, { col: string; asc: boolean }> = {
  margin: { col: "margin_pct", asc: false },
  checks: { col: "checks_met", asc: false },
  pe: { col: "pe", asc: true },
};

const PAGE_SIZE = 50;
const SORT: Record<string, { col: string; asc: boolean }> = {
  score: { col: "score", asc: false },
  low: { col: "score", asc: true },
  change: { col: "score_change", asc: false },
  news: { col: "news_count", asc: false },
};
// What each stance means, in a few words.
const STANCE_MEANS: Record<string, string> = {
  constructive: "Most signs point up",
  neutral: "Signs are mixed",
  cautious: "Most signs point down",
};

/**
 * QuantsPulse Value (ADR-082): the research notes and the value check in one place. `?view=value` lists every company's
 * value check; `?symbol=X` opens one company's value check and note at the top (the stock page links here).
 */
export default async function ValuePage({ searchParams }: PageProps<"/app/research">) {
  const s = await requireSession();
  const sp = await searchParams;
  const str = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const view = str("view") === "value" ? "value" : "notes";
  const scope = str("scope") === "mine" ? "mine" : "all";
  // Search by symbol or name: letters, digits, spaces, & and - only (it goes into a PostgREST filter).
  const q = str("q").replace(/[^A-Za-z0-9 &-]/g, "").trim().slice(0, 40);
  const focus = str("symbol").toUpperCase();
  const symbol = SYMBOL.test(focus) ? focus : "";

  let mine: string[] | undefined;
  if (scope === "mine") {
    const [w, h] = await Promise.all([s.supabase.from("watchlist_items").select("symbol"), s.supabase.from("holdings").select("symbol")]);
    mine = [...new Set([...(w.data ?? []), ...(h.data ?? [])].map((r) => r.symbol))];
  }
  const params = Object.fromEntries(
    ["view", "symbol", "scope", "stance", "sort", "segment", "q", "show", "strength"].filter((k) => str(k)).map((k) => [k, str(k)]),
  );
  const keep = (patch: Record<string, string>) =>
    `/app/research?${new URLSearchParams(Object.fromEntries(Object.entries({ ...params, ...patch }).filter(([, v]) => v)))}`;
  // Switching views keeps the stock open, the scope and the search; each view's own filters start fresh.
  const viewHref = (v: "notes" | "value") =>
    `/app/research?${new URLSearchParams(Object.entries({ view: v === "value" ? "value" : "", symbol, scope: str("scope"), q }).filter(([, x]) => x))}`;

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="QuantsPulse Value"
        description={
          <>
            Two reads of every stock. The research note scores its trend, momentum, place in the year, the latest rule signal and
            news tone after each close. The value check compares the price with what the business earns and owns, from its latest
            yearly figures. Mechanical summaries, not recommendations.
          </>
        }
      />

      {symbol ? <StockFocus db={s.supabase} symbol={symbol} close={keep({ symbol: "" })} /> : null}

      <nav aria-label="QuantsPulse Value views" className="flex w-fit gap-1 rounded-full border border-border bg-card p-1" data-testid="value-views">
        {(
          [
            ["notes", "Research notes"],
            ["value", "Value check"],
          ] as const
        ).map(([v, label]) => (
          <Link
            key={v}
            prefetch={false}
            href={viewHref(v)}
            aria-current={view === v ? "page" : undefined}
            className={clsx(
              "inline-flex h-8 items-center rounded-full px-3.5 text-[13px] transition-colors duration-150",
              view === v ? "bg-primary font-medium text-primary-foreground" : "text-muted-foreground hover:bg-foreground/[0.05] hover:text-foreground",
            )}
          >
            {label}
          </Link>
        ))}
      </nav>

      {view === "value" ? (
        <ValueList db={s.supabase} str={str} sp={sp} q={q} mine={mine} params={params} keep={keep} />
      ) : (
        <NotesList db={s.supabase} str={str} sp={sp} q={q} scope={scope} mine={mine} params={params} keep={keep} />
      )}
    </div>
  );
}

type ListProps = {
  db: Db;
  str: (k: string) => string;
  sp: Record<string, string | string[] | undefined>;
  q: string;
  mine: string[] | undefined;
  params: Record<string, string>;
  keep: (patch: Record<string, string>) => string;
};

/** The research notes: every stock's note, with the stance counts and the stocks whose stance just turned. */
async function NotesList({ db, str, sp, q, scope, mine, params, keep }: ListProps & { scope: "mine" | "all" }) {
  const stance = str("stance");
  const sort = str("sort") || "score";
  const segment = (["sme", "etf", "index", "all"] as const).find((x) => x === str("segment")) ?? "equity";
  const page = pageParam(sp.page);
  const order = SORT[sort] ?? SORT.score;
  const base = (head: boolean, select = "*") => {
    // research_list (migration 56): the list's columns, one row per stock, kept in step with the notes; the
    // research_latest view walks every stock's notes and took 3.2 s cold (the page asks six times at once).
    let qb = db.from("research_list").select(head ? "symbol" : select, { count: "exact", head });
    if (mine) qb = qb.in("symbol", mine);
    if (segment !== "all") qb = qb.eq("segment", segment);
    if (q) qb = qb.or(`symbol.ilike.%${q}%,name.ilike.%${q}%`);
    return qb;
  };
  const countOf = (k: string) => base(true).eq("stance", k);
  // Stocks whose stance changed at the latest note, biggest scores first.
  const turned = (to: "constructive" | "cautious") =>
    base(false, "symbol, name, score, prev_score, stance, prev_stance")
      .eq("stance", to)
      .not("prev_stance", "is", null)
      .neq("prev_stance", to)
      .order("score", { ascending: to === "cautious" })
      .limit(6);
  const empty = mine !== undefined && mine.length === 0;
  // The list's own columns: `*` also read every note's factors (large JSON) for all 2,560 stocks before sorting, which
  // took 0.7–3 s cold as a signed-in user and could pass the 8 s limit under load (the page then showed "0 notes").
  let list = base(false, "symbol, exchange, name, sector, as_of, score, stance, prev_stance, prev_score, headline, news_count, filing_count, segment, mcap_rank, score_change");
  if (stance) list = list.eq("stance", stance);
  const [listRes, c1, c2, c3, upRes, downRes] = empty
    ? [{ data: [], count: 0 }, { count: 0 }, { count: 0 }, { count: 0 }, { data: [] }, { data: [] }]
    : await Promise.all([
        list
          .order(order.col, { ascending: order.asc, nullsFirst: false })
          .order("symbol")
          .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1),
        countOf("constructive"),
        countOf("neutral"),
        countOf("cautious"),
        turned("constructive"),
        turned("cautious"),
      ]);
  const counts = { constructive: c1.count ?? 0, neutral: c2.count ?? 0, cautious: c3.count ?? 0 } as Record<string, number>;
  // A failed read is said as one, never shown as "0 notes".
  const loadFailed = "error" in listRes && !!listRes.error;
  const notes = ((listRes.data ?? []) as unknown as Record<string, unknown>[]).map(normalizeNote);
  const total = listRes.count ?? notes.length;
  const delta = (n: ResearchNote) => (n.prev_score == null ? 0 : n.score - n.prev_score);
  const asOf = notes[0]?.as_of;
  type Turn = { symbol: string; name: string; score: number; prev_score: number | null; prev_stance: string };
  const up = (upRes.data ?? []) as unknown as Turn[];
  const down = (downRes.data ?? []) as unknown as Turn[];

  return (
    <div className="flex flex-col gap-5">
      <p className="max-w-[46rem] text-[12.5px] leading-5 text-muted-foreground">
        {asOf ? <>Notes from the {date(asOf)} close. </> : null}Five signs, each scored from −2 to +2 and weighted: trend 30%, momentum
        20%, place in the 52-week range 10%, the latest rule signal 15% and news tone 25%. The total runs from −100 to +100: constructive
        is +25 and above, cautious −25 and below.
      </p>

      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <form action="/app/research" className="relative w-full lg:max-w-sm" role="search">
          {Object.entries(params)
            .filter(([k]) => k !== "q")
            .map(([k, v]) => (
              <input key={k} type="hidden" name={k} value={v} />
            ))}
          <MagnifyingGlassIcon size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <input
            name="q"
            defaultValue={q}
            aria-label="Find a stock"
            placeholder="Find a stock by name or symbol…"
            className="h-9 w-full rounded-full border border-border bg-card pl-9 pr-3 text-[13px] outline-none focus:ring-2 focus:ring-ring"
          />
        </form>
        <FilterBar
          filters={[
            { name: "scope", label: "Stocks", options: [{ value: "", label: "Everything covered" }, { value: "mine", label: "My radar & portfolio" }] },
            {
              name: "segment",
              label: "Segment",
              options: [
                { value: "", label: "Stocks (main board)" },
                { value: "sme", label: "SME (Emerge)" },
                { value: "etf", label: "ETFs" },
                { value: "index", label: "Indices" },
                { value: "all", label: "Everything" },
              ],
            },
            {
              name: "sort",
              label: "Sort",
              options: [
                { value: "", label: "Score, high → low" },
                { value: "low", label: "Score, low → high" },
                { value: "change", label: "Biggest change" },
                { value: "news", label: "Most headlines" },
              ],
            },
          ]}
        />
      </div>

      <section className="grid grid-cols-3 gap-2.5" aria-label="Stance counts">
        {(["constructive", "neutral", "cautious"] as const).map((k) => (
          <Link
            prefetch={false}
            key={k}
            href={keep({ stance: stance === k ? "" : k, page: "" })}
            aria-current={stance === k ? "true" : undefined}
            className={clsx("panel flex flex-col gap-1 p-3 transition-colors hover:border-muted-foreground/50 sm:p-4", stance === k && "border-foreground")}
          >
            <span className="flex flex-wrap items-baseline justify-between gap-2">
              <StanceBadge stance={k} />
              <span className="num text-[18px] sm:text-[22px]">{counts[k].toLocaleString("en-IN")}</span>
            </span>
            <span className="hidden text-[11.5px] text-muted-foreground sm:block">{STANCE_MEANS[k]}</span>
          </Link>
        ))}
      </section>

      {up.length || down.length ? (
        <section aria-label="What changed" className="grid gap-3 md:grid-cols-2">
          {(
            [
              ["Turned constructive", "", up, ArrowUpRightIcon],
              ["Turned cautious", "", down, ArrowDownRightIcon],
            ] as const
          ).map(([title, sub, rows, Icon]) => (
            <div key={title} className="panel p-3.5">
              <p className="flex items-center gap-1.5 text-[13px] font-semibold">
                <Icon size={14} weight="bold" aria-hidden className={title === "Turned constructive" ? "text-gain" : "text-loss"} />
                {title}
                {sub ? <span className="text-[11.5px] font-normal text-muted-foreground">· {sub}</span> : null}
              </p>
              {rows.length === 0 ? (
                <p className="mt-2 text-[12px] text-muted-foreground">None this session.</p>
              ) : (
                <ul className="mt-2 flex flex-wrap gap-1.5">
                  {rows.map((r) => (
                    <li key={r.symbol}>
                      <Link
                        prefetch={false}
                        href={`/app/markets/${encodeURIComponent(r.symbol)}#research`}
                        title={`${r.name}: was ${r.prev_stance}, score ${signedInt(Number(r.score))}`}
                        className="num inline-flex items-center gap-1.5 rounded-full border border-border px-2.5 py-1 text-[12px] hover:border-foreground"
                      >
                        {r.symbol}
                        <span className="text-muted-foreground">{signedInt(Number(r.score))}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </section>
      ) : null}

      <Panel title={`${total.toLocaleString("en-IN")} notes`} meta={q ? `matching “${q}”` : stance ? STANCE_MEANS[stance]?.toLowerCase() : undefined}>
        {loadFailed ? (
          <Empty title="The notes didn't load.">
            <Link prefetch={false} href={keep({})} className="text-foreground underline underline-offset-4">
              Try again
            </Link>
          </Empty>
        ) : notes.length === 0 ? (
          <Empty title="No notes match.">
            {q ? (
              <Link prefetch={false} href={keep({ q: "", page: "" })} className="text-foreground underline underline-offset-4">
                Clear the search
              </Link>
            ) : scope === "mine" ? (
              "Add stocks to your radar, or switch to every stock."
            ) : (
              "Notes are rebuilt after each close."
            )}
          </Empty>
        ) : (
          <>
            {/* Phones: one card per stock */}
            <ul className="flex flex-col divide-y divide-border sm:hidden" data-testid="research-cards">
              {notes.map((n) => {
                const d = delta(n);
                return (
                  <li key={n.symbol}>
                    <Link prefetch={false} href={`/app/markets/${encodeURIComponent(n.symbol)}#research`} className="flex flex-col gap-1 py-2.5">
                      <span className="flex items-center justify-between gap-2">
                        <span className="min-w-0">
                          <span className="num font-medium">{n.symbol}</span>{" "}
                          <span className="truncate text-[11.5px] text-muted-foreground">{n.name}</span>
                        </span>
                        <StanceBadge stance={n.stance} />
                      </span>
                      <span className="text-[12.5px] leading-5 text-muted-foreground">{n.headline}</span>
                      <span className="num flex items-center gap-3 text-[11.5px] text-muted-foreground">
                        <span>score {signedInt(n.score)}</span>
                        {d ? <span className={d > 0 ? "text-gain" : "text-loss"}>{d > 0 ? "▲ +" : "▼ −"}{Math.abs(d).toFixed(1)}</span> : null}
                        {n.news_count ? <span>{n.news_count} headlines</span> : null}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>

            {/* Wider screens: the table */}
            <div className="hidden sm:block">
              <TableWrap>
                <table className="w-full min-w-[760px]">
                  <thead>
                    <tr>
                      <th className={th}>Stock</th>
                      <th className={th}>Stance</th>
                      <th className={th}>Score</th>
                      <th className={thNum}>Change</th>
                      <th className={th}>In short</th>
                      <th className={thNum}>News 14d</th>
                    </tr>
                  </thead>
                  <tbody>
                    {notes.map((n) => {
                      const d = delta(n);
                      return (
                        <tr key={n.symbol} className={tr}>
                          <td className={td}>
                            <Link prefetch={false} href={`/app/markets/${encodeURIComponent(n.symbol)}#research`} className="group block">
                              <span className="num font-medium group-hover:underline">{n.symbol}</span>
                              <span className="block max-w-[180px] truncate text-[11.5px] text-muted-foreground">{n.name}</span>
                            </Link>
                          </td>
                          <td className={td}>
                            <StanceBadge stance={n.stance} />
                            {n.prev_stance && n.prev_stance !== n.stance ? (
                              <span className="mt-0.5 block text-[10.5px] text-muted-foreground">was {n.prev_stance}</span>
                            ) : null}
                          </td>
                          <td className={td}>
                            <ScoreBar score={n.score} width={96} />
                          </td>
                          <td className={tdNum}>
                            {n.prev_score == null ? (
                              <span className="text-muted-foreground">new</span>
                            ) : (
                              <span className={d > 0 ? "text-gain" : d < 0 ? "text-loss" : "text-muted-foreground"}>
                                {d > 0 ? "▲ +" : d < 0 ? "▼ −" : ""}
                                {Math.abs(d).toFixed(1)}
                              </span>
                            )}
                          </td>
                          <td className={td + " max-w-[380px] whitespace-normal pr-6 text-[12.5px] text-muted-foreground"}>{n.headline}</td>
                          <td className={tdNum}>{n.news_count || <span className="text-muted-foreground">0</span>}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </TableWrap>
            </div>
          </>
        )}
        <Pager path="/app/research" params={params} page={page} pageSize={PAGE_SIZE} total={total} />
      </Panel>
    </div>
  );
}

/** One company's value check and note, opened from the stock page or a row of the value list. */
async function StockFocus({ db, symbol, close }: { db: Db; symbol: string; close: string }) {
  const [valueRes, yearsRes, [note]] = await Promise.all([
    db.from("market_valuation").select(VALUATION_COLUMNS).eq("symbol", symbol).eq("exchange", "NSE").maybeSingle(),
    db
      .from("company_financials")
      .select("fiscal_year_end, revenue, net_income, eps, book_value_per_share, operating_cf, capex, total_debt")
      .eq("symbol", symbol)
      .eq("exchange", "NSE")
      .order("fiscal_year_end", { ascending: false })
      .limit(6),
    getResearch(db, [symbol]),
  ]);
  const href = `/app/markets/${encodeURIComponent(symbol)}`;
  return (
    <section aria-label={`${symbol}: value check`} className="flex flex-col gap-3" data-testid="value-focus">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h2 className="display text-[24px] leading-tight">{note?.name ?? symbol}</h2>
          <p className="num mt-0.5 text-[13px] text-muted-foreground">{symbol}</p>
        </div>
        <div className="flex items-center gap-2">
          <Link
            prefetch={false}
            href={href}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border px-2.5 text-[12.5px] transition-colors duration-150 hover:bg-foreground/[0.05]"
          >
            <ChartLineUpIcon size={14} aria-hidden /> Stock page
          </Link>
          <Link
            prefetch={false}
            href={close}
            aria-label={`Close ${symbol}`}
            className="grid size-8 place-items-center rounded-md text-muted-foreground transition-colors duration-150 hover:bg-foreground/[0.05] hover:text-foreground"
          >
            <XIcon size={15} aria-hidden />
          </Link>
        </div>
      </div>
      {note ? (
        <Link prefetch={false} href={`${href}#research`} className="panel flex flex-wrap items-center gap-x-4 gap-y-2 p-3 transition-colors hover:border-muted-foreground/50">
          <StanceBadge stance={note.stance} />
          <ScoreBar score={note.score} width={120} />
          {/* Its own line on a phone; beside the score from sm up */}
          <span className="min-w-0 basis-full text-[13px] text-muted-foreground sm:basis-0 sm:flex-1">{note.headline}</span>
        </Link>
      ) : null}
      {peTooLow((valueRes.data as Valuation | null)?.pe) ? (
        <p role="note" className="flex items-start gap-2 rounded-lg border border-border bg-card p-3 text-[13px] leading-5" data-testid="value-suspect">
          <WarningCircleIcon size={17} aria-hidden className="mt-0.5 shrink-0 text-loss" />
          <span>
            <span className="font-medium">Pulse Value doesn&apos;t fit {symbol} right now.</span> A P/E of{" "}
            {Number((valueRes.data as Valuation).pe).toFixed(1)} means the price is under three years of last year&apos;s profit. That usually
            means a one-off gain (a debt write-back, an asset or stake sale) carried the year, the company is in trouble, or the yearly
            figures are off. Pulse Value assumes steady profits, so don&apos;t lean on this value check here.
          </span>
        </p>
      ) : null}
      <ValueCheck v={(valueRes.data as Valuation | null) ?? null} years={(yearsRes.data ?? []) as FinancialYear[]} />
    </section>
  );
}

/** Every company's value check, the widest margin of safety first: price, Pulse Value, the checklist and strength. */
async function ValueList({ db, str, sp, q, mine, params, keep }: ListProps) {
  const show = str("show");
  const strength = (["strong", "fair", "weak"] as const).find((x) => x === str("strength"));
  const sort = VALUE_SORT[str("sort")] ? str("sort") : "margin";
  const order = VALUE_SORT[sort];
  const page = pageParam(sp.page);

  // A search by name goes through the notes list (one row per stock, with names); the value view has symbols only.
  let found: string[] | undefined;
  if (q) {
    const r = await db.from("research_list").select("symbol").or(`symbol.ilike.%${q}%,name.ilike.%${q}%`).limit(200);
    found = (r.data ?? []).map((x) => x.symbol as string);
  }
  const none = (mine !== undefined && mine.length === 0) || (found !== undefined && found.length === 0);

  let list = db
    .from("market_valuation")
    .select("symbol, last_price, pulse_value, margin_pct, pe, checks_met, checks_total, strength", { count: "exact" })
    .eq("exchange", "NSE");
  if (mine) list = list.in("symbol", mine);
  if (found) list = list.in("symbol", found);
  if (show === "below") list = list.gt("margin_pct", 0);
  if (show === "checks5") list = list.gte("checks_met", 5);
  if (strength) list = list.eq("strength", strength);
  if (sort === "pe") list = list.gt("pe", 0);
  // A P/E under 3 (a one-off year, a company in trouble or bad figures) would lead the list; Pulse Value doesn't fit them.
  list = list.or(`pe.is.null,pe.lte.0,pe.gte.${LOW_PE}`);
  list = list.order(order.col, { ascending: order.asc, nullsFirst: false });
  if (sort === "checks") list = list.order("margin_pct", { ascending: false, nullsFirst: false });

  type Row = Pick<Valuation, "symbol" | "last_price" | "pulse_value" | "margin_pct" | "pe" | "checks_met" | "checks_total"> & { strength: Strength };
  const [res, outRes] = none
    ? [{ data: [] as Row[], count: 0, error: null }, { count: 0 }]
    : await Promise.all([
        list.order("symbol").range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1),
        db.from("market_valuation").select("symbol", { count: "exact", head: true }).eq("exchange", "NSE").gt("pe", 0).lt("pe", LOW_PE),
      ]);
  const leftOut = outRes.count ?? 0;
  const rows = (res.data ?? []) as Row[];
  const total = res.count ?? rows.length;
  const names = new Map<string, string>();
  if (rows.length) {
    const n = await db.from("research_list").select("symbol, name").in("symbol", rows.map((r) => r.symbol));
    for (const x of n.data ?? []) names.set(x.symbol as string, x.name as string);
  }
  const open = (symbol: string) => keep({ symbol });
  const margin = (m: number | null) =>
    m == null ? (
      <span className="text-muted-foreground">—</span>
    ) : Math.abs(m) < 1 ? (
      <span>at its value</span>
    ) : m > 0 ? (
      <span className="text-gain">{Math.round(m)}% under</span>
    ) : (
      <span className="text-muted-foreground">{Math.round(-m)}% over</span>
    );

  return (
    <div className="flex flex-col gap-5">
      <p className="max-w-[46rem] text-[12.5px] leading-5 text-muted-foreground">
        Pulse Value is √(22.5 × earnings per share × book value per share). A price under it leaves a margin of safety; the seven
        checks are the classic long-term value tests. From Yahoo Finance&apos;s latest yearly figures, never tested as a signal.
      </p>

      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <form action="/app/research" className="relative w-full lg:max-w-sm" role="search">
          {Object.entries(params)
            .filter(([k]) => k !== "q")
            .map(([k, v]) => (
              <input key={k} type="hidden" name={k} value={v} />
            ))}
          <MagnifyingGlassIcon size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <input
            name="q"
            defaultValue={q}
            aria-label="Find a stock"
            placeholder="Find a stock by name or symbol…"
            className="h-9 w-full rounded-full border border-border bg-card pl-9 pr-3 text-[13px] outline-none focus:ring-2 focus:ring-ring"
          />
        </form>
        <FilterBar
          filters={[
            { name: "scope", label: "Stocks", options: [{ value: "", label: "Everything covered" }, { value: "mine", label: "My radar & portfolio" }] },
            {
              name: "show",
              label: "Show",
              options: [
                { value: "", label: "Every company" },
                { value: "below", label: "Under its Pulse Value" },
                { value: "checks5", label: "Passes 5+ checks" },
              ],
            },
            {
              name: "strength",
              label: "Strength",
              options: [{ value: "", label: "Any strength" }, ...(["strong", "fair", "weak"] as const).map((k) => ({ value: k, label: STRENGTH[k].label }))],
            },
            {
              name: "sort",
              label: "Sort",
              options: [
                { value: "", label: "Widest margin first" },
                { value: "checks", label: "Most checks passed" },
                { value: "pe", label: "Lowest P/E" },
              ],
            },
          ]}
        />
      </div>

      <Panel title={`${total.toLocaleString("en-IN")} companies`} meta={q ? `matching “${q}”` : undefined}>
        {res.error ? (
          <Empty title="The value check didn't load.">
            <Link prefetch={false} href={keep({})} className="text-foreground underline underline-offset-4">
              Try again
            </Link>
          </Empty>
        ) : rows.length === 0 ? (
          <Empty title="No companies match.">
            {q ? (
              <Link prefetch={false} href={keep({ q: "", page: "" })} className="text-foreground underline underline-offset-4">
                Clear the search
              </Link>
            ) : (
              "Company figures are loaded each week for listed companies."
            )}
          </Empty>
        ) : (
          <>
            {/* Phones: one card per company */}
            <ul className="flex flex-col divide-y divide-border lg:hidden" data-testid="value-cards">
              {rows.map((r) => (
                <li key={r.symbol}>
                  <Link prefetch={false} href={open(r.symbol)} className="flex items-start justify-between gap-3 py-2.5">
                    <span className="min-w-0">
                      <span className="num font-medium">{r.symbol}</span>
                      <span className="block truncate text-[11.5px] text-muted-foreground">{names.get(r.symbol) ?? ""}</span>
                      <span className="num mt-0.5 block text-[11.5px] text-muted-foreground">
                        {r.checks_met} of {r.checks_total} checks · {STRENGTH[r.strength].label}
                      </span>
                    </span>
                    <span className="shrink-0 text-right text-[12.5px]">
                      <span className="num block">₹{price(r.last_price)}</span>
                      <span className="num block">{margin(r.margin_pct)}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>

            <div className="hidden lg:block">
              <TableWrap label="Value check by company">
                <table className="w-full min-w-[760px]" data-testid="value-table">
                  <thead>
                    <tr>
                      <th className={th}>Stock</th>
                      <th className={thNum}>Price</th>
                      <th className={thNum}>Pulse Value</th>
                      <th className={thNum}>Price vs value</th>
                      <th className={thNum}>Checks</th>
                      <th className={th}>Strength</th>
                      <th className={thNum}>P/E</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.symbol} className={tr}>
                        <td className={td}>
                          <Link prefetch={false} href={open(r.symbol)} className="group block">
                            <span className="num font-medium group-hover:underline">{r.symbol}</span>
                            <span className="block max-w-[200px] truncate text-[11.5px] text-muted-foreground">{names.get(r.symbol) ?? ""}</span>
                          </Link>
                        </td>
                        <td className={tdNum}>₹{price(r.last_price)}</td>
                        <td className={tdNum}>{r.pulse_value != null ? `₹${price(r.pulse_value)}` : <span className="text-muted-foreground">—</span>}</td>
                        <td className={tdNum}>{margin(r.margin_pct)}</td>
                        <td className={tdNum}>
                          {r.checks_met} <span className="text-muted-foreground">of {r.checks_total}</span>
                        </td>
                        <td className={td}>
                          <Badge tone={STRENGTH[r.strength].tone}>{STRENGTH[r.strength].label}</Badge>
                        </td>
                        <td className={tdNum}>{r.pe != null && r.pe > 0 ? r.pe.toFixed(1) : <span className="text-muted-foreground">—</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableWrap>
            </div>
          </>
        )}
        <Pager path="/app/research" params={params} page={page} pageSize={PAGE_SIZE} total={total} />
      </Panel>
      {leftOut ? (
        <p className="text-[12px] leading-5 text-muted-foreground" data-testid="value-left-out">
          {leftOut} {leftOut === 1 ? "company" : "companies"} with a P/E under {LOW_PE} {leftOut === 1 ? "is" : "are"} left out. A P/E that low
          usually means a one-off gain carried the year, the company is in trouble, or the figures are off, and Pulse Value assumes
          steady profits.
        </p>
      ) : null}
    </div>
  );
}
