import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { supabaseServer } from "@/lib/supabase/server";
import { istDay } from "@/lib/trade-log";
import { wealthPrices } from "@/lib/wealth-prices";
import { getCandles } from "@/server/market-data";
import { allowWealthRun, getWealthIndex, getWealthPacks, wealthAccess } from "@/server/privileged/wealth";
import { getSession } from "@/server/session";

/**
 * One chosen stock's prices between the plan's dates, for QuantGrowth's signal chart: POST /api/wealth/chart → WealthPrices
 * (ADR-100). POST like the run itself, so the choice stays out of addresses and logs. Its own limit per member.
 */
export const dynamic = "force-dynamic";

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const body = z.object({ symbol: z.string().trim().toUpperCase().regex(/^[A-Z0-9&_.-]{1,24}$/), start: day, end: day });
const headers = { "cache-control": "no-store" };
const fail = (status: number, error: string) => NextResponse.json({ error }, { status, headers });

export async function POST(req: NextRequest) {
  const s = await getSession();
  if (!s || !s.deviceActive) return fail(401, "Sign in again to see the chart.");
  if (!(await wealthAccess(s.userId))) return fail(404, "Not found.");
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success || parsed.data.start > parsed.data.end) return fail(400, "One of the settings is out of range.");
  const { symbol, start, end } = parsed.data;
  if (!(await allowWealthRun(s.userId, "chart"))) return fail(429, "That's a lot of charts in a short time. Wait a few minutes, then try again.");

  const index = await getWealthIndex();
  if (!index) return fail(503, "The price history isn't loaded yet.");
  if (!index.stocks.some((x) => x.symbol === symbol)) return fail(400, `${symbol} isn't in this price history.`);
  try {
    const [[pack], candles] = await Promise.all([
      getWealthPacks(index, [symbol]),
      // Without candles the closing prices still draw the chart.
      supabaseServer().then((db) => getCandles(db, symbol)).catch((e: Error) => {
        console.error("wealth chart: candles unreadable:", e.message);
        return [];
      }),
    ]);
    const days = candles.map((c) => ({ d: istDay(c.ts), o: c.open, h: c.high, l: c.low, c: c.close }));
    return NextResponse.json(wealthPrices(index.calendar, pack, days, start, end < index.asOf ? end : index.asOf), { headers });
  } catch (e) {
    console.error("wealth chart failed:", (e as Error).message);
    return fail(500, "The chart didn't load. Try again.");
  }
}
