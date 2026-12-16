import type { Metadata } from "next";
import Link from "next/link";
import { FilterBar } from "@/components/market/filter-bar";
import { SectorPulse } from "@/components/market/sector-pulse";
import { RadarToggle } from "@/components/market/radar-toggle";
import { SetupBadges } from "@/components/market/setup-badges";
import { Delta, RangeBar } from "@/components/ui/data";
import { Empty, PageHeader, Panel, TableWrap, td, tdNum, th, thNum, tr } from "@/components/ui/layout";
import { date, price, volume } from "@/lib/format";
import { SignalBadge } from "@/components/market/signal-badge";
import { PRICE_SOURCE } from "@/lib/market";
import { isSetupKey, SETUPS } from "@/lib/setups";
import { Pager, pageParam } from "@/components/ui/pager";
import { loadMarkets, MARKETS_PAGE_SIZE } from "@/server/data/markets";
import { requireSession } from "@/server/session";
import { InfoTip } from "@/components/ui/info-tip";

// What each column means, behind the list's "i".
const COLUMNS = [
  ["Last · Chg", "The last closing price, and how much it moved that day."],
  ["Volume", "Shares traded that day (L = lakh, Cr = crore)."],
  ["52-week range", "The lowest and highest close of the past year; the dot is the price now."],
  ["RSI", "A 0–100 gauge of recent moves: 70 or more rose fast, 30 or less fell hard."],
  ["Signal", "The last time one of our rules fired: Buy or Exit. Research, not advice."],
  ["Setups", "Chart patterns the last close matched, such as a new 20-day high."],
] as const;

export const metadata: Metadata = { title: "Markets" };

const PAGE_SIZE = MARKETS_PAGE_SIZE;

const SORTS: Record<string, { col: string; asc: boolean; label: string }> = {
  size: { col: "mcap_rank", asc: true, label: "Largest first" },
  movers: { col: "change_pct", asc: false, label: "Top gainers" },
  laggards: { col: "change_pct", asc: true, label: "Top losers" },
  volume: { col: "volume", asc: false, label: "Volume" },
  rsi_low: { col: "rsi", asc: true, label: "RSI, low → high" },
  rsi_high: { col: "rsi", asc: false, label: "RSI, high → low" },
  symbol: { col: "symbol", asc: true, label: "Symbol A–Z" },
  value: { col: "value_margin_pct", asc: false, label: "Most below Pulse Value" },
};

export default async function MarketsPage({ searchParams }: PageProps<"/app/markets">) {
  const s = await requireSession();
  const sp = await searchParams;
  const str = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const sector = str("sector");
  const signal = str("signal");
  const rsi = str("rsi");
  const setup = isSetupKey(str("setup")) ? str("setup") : "";
  const value = (["below", "checks5"] as const).find((x) => x === str("value")) ?? "";
  const sort = SORTS[str("sort")] ? str("sort") : "size";
  const segment = (["sme", "etf", "index", "all"] as const).find((x) => x === str("segment")) ?? "equity";
  const page = pageParam(sp.page);

  const { rows, total, onRadar } = await loadMarkets(s, { segment, sector, signal, rsi, setup, value, order: SORTS[sort], page });
  const params = Object.fromEntries(["sector", "signal", "rsi", "setup", "value", "sort", "segment"].filter((k) => str(k)).map((k) => [k, str(k)]));
  const asOf = rows.find((r) => r.as_of)?.as_of;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={asOf ? `End of day · ${date(asOf)} · ${PRICE_SOURCE}` : `End of day · ${PRICE_SOURCE}`}
        title="Markets"
        description="Every NSE stock, SME issue, major ETF and NSE index, with the last close."
      />

      <SectorPulse />

      <FilterBar
        primary={["segment", "sort", "signal"]}
        filters={[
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
          { name: "sort", label: "Sort", options: Object.entries(SORTS).map(([value, v]) => ({ value: value === "size" ? "" : value, label: v.label })) },
          {
            name: "signal",
            label: "Last signal",
            options: [
              { value: "", label: "Any" },
              { value: "buy", label: "Bullish" },
              { value: "exit", label: "Bearish" },
            ],
          },
          {
            name: "value",
            label: "Value",
            options: [
              { value: "", label: "Any" },
              { value: "below", label: "Below Pulse Value" },
              { value: "checks5", label: "Passes 5+ value checks" },
            ],
          },
          {
            name: "setup",
            label: "Setup today",
            options: [{ value: "", label: "Any" }, ...SETUPS.map((x) => ({ value: x.key, label: x.label }))],
          },
          {
            name: "rsi",
            label: "RSI 14",
            options: [
              { value: "", label: "Any" },
              { value: "oversold", label: "Oversold (≤ 30)" },
              { value: "overbought", label: "Overbought (≥ 70)" },
            ],
          },
        ]}
      />

      {setup ? (
        <p className="-mt-3 text-[12.5px] text-muted-foreground" data-testid="setup-rule">
          <span className="font-medium text-foreground">{SETUPS.find((x) => x.key === setup)?.label}:</span>{" "}
          {SETUPS.find((x) => x.key === setup)?.rule}{" "}
          <InfoTip label="About setups" className="-my-1">
            Tagged on each stock&apos;s last close. A setup is a rule match on a chart, not a recommendation.
          </InfoTip>
        </p>
      ) : null}

      <Panel
        title={`${total.toLocaleString("en-IN")} ${segment === "index" ? "indices" : segment === "etf" ? "ETFs" : "symbols"}`}
        meta={sector || undefined}
        info={
          <>
            {COLUMNS.map(([k, v]) => (
              <span key={k} className="block">
                <strong className="font-medium">{k}:</strong> {v}
              </span>
            ))}
          </>
        }
      >
        {rows.length === 0 ? (
          <Empty title="Nothing matches.">Try fewer filters.</Empty>
        ) : (
          <>
          <TableWrap>
            <table className="w-full min-w-[440px] md:min-w-[1040px]">
              <thead>
                <tr>
                  {/* Price and move next to the name: on a phone they are what shows before the table scrolls. */}
                  <th className={th}>Symbol</th>
                  <th className={thNum}>Last</th>
                  <th className={thNum}>Chg</th>
                  <th className={th + " hidden md:table-cell"}>Sector</th>
                  <th className={thNum + " hidden md:table-cell"}>Volume</th>
                  <th className={th + " w-[150px] hidden md:table-cell"}>52-week range</th>
                  <th className={thNum + " hidden md:table-cell"}>RSI</th>
                  <th className={th}>Signal</th>
                  <th className={th + " hidden md:table-cell"}>Setups</th>
                  <th className={th + " w-10"}>
                    <span className="sr-only">Radar</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.exchange + r.symbol} className={tr}>
                    <td className={td}>
                      <Link prefetch={false} href={`/app/markets/${encodeURIComponent(r.symbol)}`} className="group block">
                        <span className="num font-medium group-hover:underline">{r.symbol}</span>
                        <span className="block max-w-[200px] truncate text-[11.5px] text-muted-foreground">{r.name}</span>
                      </Link>
                    </td>
                    <td className={tdNum}>{price(r.last_price)}</td>
                    <td className={tdNum}>
                      <Delta value={r.change_pct} />
                    </td>
                    <td className={td + " hidden md:table-cell max-w-[150px] truncate text-muted-foreground"} title={r.sector ?? undefined}>{r.sector ?? "—"}</td>
                    <td className={tdNum + " hidden md:table-cell text-muted-foreground"}>{r.segment === "index" ? "—" : volume(r.volume)}</td>
                    <td className={td + " hidden md:table-cell"}>
                      <RangeBar low={r.low_52w} high={r.high_52w} value={r.last_price} />
                      <span className="num mt-1 flex justify-between text-[10.5px] text-muted-foreground">
                        <span>{price(r.low_52w)}</span>
                        <span>{price(r.high_52w)}</span>
                      </span>
                    </td>
                    <td className={tdNum + " hidden md:table-cell"}>{r.rsi != null ? r.rsi.toFixed(1) : "—"}</td>
                    <td className={td}>
                      {r.last_signal ? (
                        <SignalBadge signal={r.last_signal} strategy={r.last_signal_strategy} />
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className={td + " hidden md:table-cell"}>
                      {r.setups?.length ? <SetupBadges tags={r.setups} /> : <span className="text-muted-foreground">—</span>}
                    </td>
                    <td className={td + " text-right"}>
                      <RadarToggle symbol={r.symbol} exchange={r.exchange} onRadar={onRadar.has(r.symbol)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
          </>
        )}
        <Pager path="/app/markets" params={params} page={page} pageSize={PAGE_SIZE} total={total} />
      </Panel>
    </div>
  );
}
