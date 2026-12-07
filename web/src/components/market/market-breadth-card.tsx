import Link from "next/link";
import { ArrowUpRightIcon, TrendDownIcon, TrendUpIcon } from "@phosphor-icons/react/ssr";
import { Delta } from "@/components/ui/data";
import { Panel } from "@/components/ui/layout";
import { date, price } from "@/lib/format";
import type { Quote } from "@/lib/types";

export interface MarketBreadthData {
  up: number;
  down: number;
  total: number;
  leaders: Quote[];
  laggards: Quote[];
  asOf: string | null;
}

/** How the market moved on the last close (ADR-075): how many NSE stocks rose and fell, in words and a bar, and the
 *  NSE 500's biggest risers and fallers. */
export function MarketBreadthCard({ breadth }: { breadth: MarketBreadthData }) {
  const { up, down, total, leaders, laggards, asOf } = breadth;
  const counted = up + down;
  const upPct = counted > 0 ? (up / counted) * 100 : 50;
  const downPct = 100 - upPct;
  const day = asOf ? `on ${date(asOf)}` : "at the last close";

  const verdict =
    upPct >= 58
      ? { text: "More stocks rose than fell", tone: "gain" as const, glyph: "▲" }
      : downPct >= 58
        ? { text: "More stocks fell than rose", tone: "loss" as const, glyph: "▼" }
        : { text: "About as many rose as fell", tone: "neutral" as const, glyph: "■" };

  return (
    <Panel
      title="How the market moved"
      meta={asOf ? date(asOf) : undefined}
      info="Every NSE stock that closed up or down on the last trading day. When most stocks move the same way, the move is broad, not just a few big names."
      actions={
        <Link prefetch={false} href="/app/markets" className="inline-flex items-center gap-1 text-[12px] text-muted-foreground transition-colors hover:text-foreground">
          All {total > 0 ? total.toLocaleString("en-IN") : ""} stocks <ArrowUpRightIcon size={12} aria-hidden />
        </Link>
      }
    >
      <div data-testid="market-breadth" className="flex flex-col gap-5">
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <p className="text-[14px] leading-6">
              <span className="num">{up.toLocaleString("en-IN")}</span> NSE stocks rose and{" "}
              <span className="num">{down.toLocaleString("en-IN")}</span> fell {day}.
            </p>
            <span
              className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[12px] font-medium ${
                verdict.tone === "gain" ? "bg-gain-soft text-gain" : verdict.tone === "loss" ? "bg-loss-soft text-loss" : "bg-muted text-foreground"
              }`}
            >
              <span aria-hidden>{verdict.glyph}</span>
              {verdict.text}
            </span>
          </div>
          <div
            className="flex h-2.5 w-full gap-[2px] overflow-hidden rounded-full"
            role="img"
            aria-label={`${Math.round(upPct)}% of stocks rose, ${Math.round(downPct)}% fell`}
          >
            <div style={{ width: `${upPct}%` }} className="rounded-l-full bg-gain" />
            <div style={{ width: `${downPct}%` }} className="rounded-r-full bg-loss" />
          </div>
          <div className="flex justify-between text-[12px]">
            <span className="num text-gain">▲ {Math.round(upPct)}% rose</span>
            <span className="num text-loss">▼ {Math.round(downPct)}% fell</span>
          </div>
        </div>

        {leaders.length > 0 || laggards.length > 0 ? (
          <div className="grid gap-4 md:grid-cols-2">
            <Movers title="Biggest risers in the NSE 500" icon="up" rows={leaders} />
            <Movers title="Biggest fallers in the NSE 500" icon="down" rows={laggards} />
          </div>
        ) : null}
      </div>
    </Panel>
  );
}

function Movers({ title, icon, rows }: { title: string; icon: "up" | "down"; rows: Quote[] }) {
  const Icon = icon === "up" ? TrendUpIcon : TrendDownIcon;
  return (
    <div className="rounded-lg border border-border bg-card p-3.5">
      <h3 className="flex items-center gap-1.5 border-b border-border/70 pb-2 text-[13px] font-medium">
        <Icon size={14} aria-hidden className={icon === "up" ? "text-gain" : "text-loss"} />
        {title}
      </h3>
      <ul className="flex flex-col divide-y divide-border/60">
        {rows.map((q) => (
          <li key={q.symbol}>
            <Link
              prefetch={false}
              href={`/app/markets/${encodeURIComponent(q.symbol)}`}
              className="group flex items-center justify-between gap-3 rounded px-1 py-2 transition-colors hover:bg-foreground/[0.03]"
            >
              <span className="min-w-0">
                <span className="num block text-[13px] font-medium text-foreground group-hover:underline">{q.symbol}</span>
                <span className="block truncate text-[11px] text-muted-foreground">{q.name}</span>
              </span>
              <span className="flex shrink-0 flex-col items-end">
                <span className="num text-[12.5px]">{price(q.last_price)}</span>
                <Delta value={q.change_pct} className="text-[11.5px]" />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
