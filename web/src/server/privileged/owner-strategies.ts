import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { unstable_cache } from "next/cache";

import {
  monthEndCloses,
  splitFactors,
  type BreakoutTrade,
  type CycleBuy,
  type CycleHolding,
  type LivePrice,
  type OwnerLive,
  type OwnerRecords,
  type OwnerStrategy,
} from "@/lib/owner-strategies";
import { getQuotes } from "../market-data";
import { chunks, pageAll } from "../rule-compare";
import { isPlatformAdmin } from "./admin";
import { PrivilegedError } from "./guards";
import { serviceRole } from "./service-role";

export const OWNER_STRATEGIES_TAG = "owner-strategies";

type ItemRow = { item_type: string; seq: number; data: unknown };

async function readRecords(): Promise<OwnerRecords> {
  const db = serviceRole();
  const { data: heads, error } = await db.from("owner_strategies").select("*");
  if (error) throw new Error(error.message);
  const items = async (key: string) =>
    pageAll<ItemRow>((a, b) =>
      db.from("owner_strategy_items").select("item_type, seq, data").eq("strategy_key", key).order("item_type").order("seq").range(a, b),
    );
  const head = (key: string) => (heads ?? []).find((h) => h.key === key) as OwnerStrategy | undefined;
  const mb = head("monthly_breakout");
  const ca = head("cycle_analysis");
  const [mbItems, caItems] = await Promise.all([mb ? items(mb.key) : [], ca ? items(ca.key) : []]);

  let cycle: OwnerRecords["cycle"] = null;
  if (ca) {
    const byDay = new Map<string, number>();
    const types: Record<string, number> = {};
    const typesByCode: Record<string, Record<string, number>> = {};
    for (const r of caItems) {
      if (r.item_type !== "buy") continue;
      const b = r.data as CycleBuy;
      byDay.set(b.date, (byDay.get(b.date) ?? 0) + b.amount);
      types[b.signal_type] = (types[b.signal_type] ?? 0) + 1;
      const t = (typesByCode[b.code] ??= {});
      t[b.signal_type] = (t[b.signal_type] ?? 0) + 1;
    }
    cycle = {
      meta: ca,
      holdings: caItems.filter((r) => r.item_type === "holding").map((r) => r.data as CycleHolding),
      flows: [...byDay].sort(([a], [b]) => a.localeCompare(b)).map(([date, amount]) => ({ date, amount })),
      types,
      typesByCode,
    };
  }
  return {
    breakout: mb ? { meta: mb, trades: mbItems.filter((r) => r.item_type === "trade").map((r) => r.data as BreakoutTrade) } : null,
    cycle,
  };
}

/** Changes only when research/strategies/load_owner_strategies.py runs; an hour, or `updateTag` after a load. */
const cachedRecords = unstable_cache(readRecords, ["owner-strategies-v1"], { revalidate: 3600, tags: [OWNER_STRATEGIES_TAG] });

/** The two records as stored. Platform admins only: the rows are the owner's, read with the service role. */
export async function getOwnerRecords(actorId: string): Promise<OwnerRecords> {
  if (!(await isPlatformAdmin(actorId))) throw new PrivilegedError("NOT_AUTHORIZED");
  return cachedRecords();
}

const istDay = (ts: string) => new Date(Date.parse(ts) + 330 * 60_000).toISOString().slice(0, 10);
const num = (v: unknown) => (v == null ? null : Number(v));

/**
 * Market data every member may read (RLS, the caller's own sign-in): quotes, corporate actions, and candles on the
 * month-end sessions after the file's date. A handful of requests, run side by side.
 */
export async function getOwnerLive(db: SupabaseClient, rec: OwnerRecords): Promise<OwnerLive> {
  const since = [rec.breakout?.meta.valuation_date, rec.cycle?.meta.valuation_date].filter(Boolean).sort()[0] ?? null;
  const held = (rec.breakout?.trades ?? []).filter((t) => !t.stop_date);
  const symbols = [
    ...new Set([...(rec.breakout?.trades ?? []).map((t) => t.sym), ...(rec.cycle?.holdings ?? []).flatMap((h) => (h.sym ? [h.sym] : []))]),
  ];
  const mbSince = rec.breakout?.meta.valuation_date ?? since;
  const [quoteMaps, actions, nifty] = await Promise.all([
    Promise.all(chunks(symbols, 150).map((group) => getQuotes(db, group))),
    since
      ? db.from("corporate_actions").select("symbol, ex_date, factor").eq("exchange", "NSE").gt("ex_date", since).limit(1000)
      : Promise.resolve({ data: [] as { symbol: string; ex_date: string; factor: unknown }[] }),
    mbSince
      ? db.from("market_candles").select("ts, close").eq("symbol", "NIFTY").eq("exchange", "NSE").eq("interval", "1d")
          .gt("ts", `${mbSince}T23:59:59+05:30`).order("ts").limit(1000)
      : Promise.resolve({ data: [] as { ts: string; close: unknown }[] }),
  ]);

  const sessions = (nifty.data ?? []).map((r) => ({ day: istDay(r.ts as string), ts: r.ts as string, close: Number(r.close) }));
  const today = istDay(new Date().toISOString());
  const endDays = new Set(monthEndCloses(sessions, today).map((s) => s.day));
  const endTs = sessions.filter((s) => endDays.has(s.day)).map((s) => s.ts);
  const needHighs = [...new Set(held.filter((t) => !t.success_date).map((t) => t.sym))];
  const heldSyms = [...new Set(held.map((t) => t.sym))];

  const [endRows, highRows] = await Promise.all([
    endTs.length
      ? Promise.all(
          chunks(heldSyms, 150).map((group) =>
            pageAll<{ symbol: string; ts: string; close: unknown }>((a, b) =>
              db.from("market_candles").select("symbol, ts, close").eq("exchange", "NSE").eq("interval", "1d")
                .in("symbol", group).in("ts", endTs).order("symbol").order("ts").range(a, b),
            ),
          ),
        ).then((x) => x.flat())
      : [],
    needHighs.length && mbSince
      ? pageAll<{ symbol: string; ts: string; high: unknown }>((a, b) =>
          db.from("market_candles").select("symbol, ts, high").eq("exchange", "NSE").eq("interval", "1d")
            .in("symbol", needHighs).gt("ts", `${mbSince}T23:59:59+05:30`).order("symbol").order("ts").range(a, b),
        )
      : [],
  ]);

  const factors = splitFactors(
    ((actions.data ?? []) as { symbol: string; ex_date: string; factor: unknown }[]).map((a) => ({
      symbol: a.symbol, ex_date: String(a.ex_date).slice(0, 10), factor: Number(a.factor),
    })),
    since ?? "9999-12-31",
  );
  const prices: Record<string, LivePrice> = {};
  let asOf: string | null = null;
  for (const m of quoteMaps)
    for (const [symbol, q] of m) {
      const lastDay = q.as_of ? String(q.as_of).slice(0, 10) : null;
      if (lastDay && (!asOf || lastDay > asOf)) asOf = lastDay;
      prices[symbol] = { last: num(q.last_price), lastDay, factor: factors.get(symbol) ?? 1 };
    }
  const monthEnds: OwnerLive["monthEnds"] = {};
  for (const r of endRows) (monthEnds[r.symbol] ??= []).push({ day: istDay(r.ts), close: Number(r.close) });
  const highs: OwnerLive["highs"] = {};
  for (const r of highRows) (highs[r.symbol] ??= []).push({ day: istDay(r.ts), high: Number(r.high) });
  return { asOf, prices, monthEnds, highs };
}
