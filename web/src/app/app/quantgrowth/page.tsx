import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { WealthStudio } from "@/components/wealth/wealth-studio";
import { Empty, PageHeader, Panel } from "@/components/ui/layout";
import { getWealthIndex, wealthAccess } from "@/server/privileged/wealth";
import { requireSession } from "@/server/session";

export const metadata: Metadata = { title: "QuantGrowth" };

/** QuantGrowth (ADR-096): a monthly amount that waits for bullish signals, replayed on past prices. */
export default async function QuantGrowthPage() {
  const s = await requireSession();
  const access = await wealthAccess(s.userId);
  if (!access) notFound();
  const index = await getWealthIndex();

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="QuantGrowth"
        description="Pick some stocks and a monthly amount. The money waits in a pretend cash reserve until a chosen stock has a bullish signal, then buys it. See how that would have gone on past prices."
      />
      {access === "preview" ? (
        <p className="rounded-md border border-border bg-muted/30 px-3 py-2 text-[13px] text-foreground">Only platform admins can see this page for now.</p>
      ) : null}
      {index ? (
        // Only these fields go to the browser: the calendar and per-stock internals stay on the server.
        <WealthStudio
          meta={{
            stocks: index.stocks.map(({ symbol, name, first, signals }) => ({ symbol, name, first, signals })),
            first: index.first,
            asOf: index.asOf,
            signalsTo: index.feed?.signalsTo ?? index.asOf,
            coverage: index.coverage,
            audit: index.audit,
          }}
        />
      ) : (
        <Panel>
          <Empty title="The price history isn't loaded yet">This page needs its past prices before it can run a plan. Check back later.</Empty>
        </Panel>
      )}
    </div>
  );
}
