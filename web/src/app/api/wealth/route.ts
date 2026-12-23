import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { MAX_WEALTH_STOCKS, WEALTH_FILES, runWealth, wealthCsv } from "@/lib/wealth-report";
import { allowWealthRun, getWealthIndex, getWealthPacks, wealthAccess } from "@/server/privileged/wealth";
import { getSession } from "@/server/session";

/**
 * Runs one QuantGrowth plan: POST /api/wealth → WealthView, or with `file` one CSV download (ADR-096).
 * The owner's prices and signals are read and used here; only the results leave. Nothing is stored about the run.
 */
export const dynamic = "force-dynamic";

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((d) => new Date(`${d}T00:00:00Z`).toJSON()?.slice(0, 10) === d);
const body = z.object({
  symbols: z.array(z.string().trim().toUpperCase().regex(/^[A-Z0-9&_.-]{1,24}$/)).min(1, "Choose at least one stock.").max(MAX_WEALTH_STOCKS, `Choose up to ${MAX_WEALTH_STOCKS} stocks.`),
  start: day,
  end: day,
  monthlySip: z.number().min(100, "The monthly amount must be ₹100 or more.").max(10_000_000, "The monthly amount can be up to ₹1 crore."),
  sipDay: z.number().int().min(1).max(28),
  reserveYield: z.number().min(0).max(0.2),
  reservePrice: z.number().min(1).max(100_000),
  creditEveryDays: z.number().int().min(1).max(366),
  feeBps: z.number().min(0).max(500),
  reinvestDividends: z.boolean(),
  file: z.enum(WEALTH_FILES).optional(),
});

const fail = (status: number, error: string) => NextResponse.json({ error }, { status, headers: { "cache-control": "no-store" } });

export async function POST(req: NextRequest) {
  const s = await getSession();
  if (!s || !s.deviceActive) return fail(401, "Sign in again to run this.");
  if (!(await wealthAccess(s.userId))) return fail(404, "Not found.");

  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    return fail(400, first?.message.startsWith("Choose") || first?.message.startsWith("The monthly") ? first.message : "One of the settings is out of range.");
  }
  const { file, ...inputs } = parsed.data;
  inputs.symbols = [...new Set(inputs.symbols)];
  if (inputs.start > inputs.end) return fail(400, "The start date is after the end date.");
  if (!(await allowWealthRun(s.userId))) return fail(429, "That's a lot of runs in a short time. Wait a few minutes, then try again.");

  const index = await getWealthIndex();
  if (!index) return fail(503, "The price history isn't loaded yet.");
  const known = new Set(index.stocks.map((x) => x.symbol));
  const unknown = inputs.symbols.find((x) => !known.has(x));
  if (unknown) return fail(400, `${unknown} isn't in this price history.`);

  try {
    const run = runWealth(index, await getWealthPacks(index, inputs.symbols), inputs);
    if (!file) return NextResponse.json(run.view, { headers: { "cache-control": "no-store" } });
    // The byte-order mark makes Excel read the rupee sign correctly.
    return new NextResponse(`\uFEFF${wealthCsv(run, file)}`, {
      headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="quantgrowth-${file}.csv"`, "cache-control": "no-store" },
    });
  } catch (e) {
    const m = (e as Error).message;
    if (m.startsWith("There is no trading day")) return fail(400, m);
    console.error("wealth run failed:", m);
    return fail(500, "The run didn't finish. Try again.");
  }
}
