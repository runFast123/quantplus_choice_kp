import { RULES } from "@/lib/rules";
import { getRuleOverview, getSignalCheckOverview } from "@/server/privileged/rules";
import { getPageSettings } from "@/server/privileged/wealth";
import { PagesPanel } from "./pages-panel";
import { RulesPanel, type RuleRow } from "./rules-panel";
import { SignalCheckPanel } from "./signal-check-panel";

/**
 * Admin → Strategies (ADR-086): every signal rule with its Live / Hidden switch, its last signal and how many it gave in
 * the last 90 days. A hidden rule keeps running and is counted here as before; members just do not see it. Under it, the
 * signal check (ADR-087): what the independent recompute confirmed, and the signals it held back.
 */
export async function RulesTab({ userId }: { userId: string }) {
  const [overview, check, pages] = await Promise.all([getRuleOverview(userId), getSignalCheckOverview(userId), getPageSettings(userId)]);
  const byKey = new Map(overview.map((r) => [r.key, r]));
  // The catalog's order first (lib/rules.ts), then any key that has a row but no catalog entry yet.
  const rows: RuleRow[] = [
    ...RULES.map((r) => ({ key: r.key as string, name: r.name, kind: r.kind as string, why: r.why as string })),
    ...overview.filter((o) => !RULES.some((r) => r.key === o.key)).map((o) => ({ key: o.key, name: o.key, kind: "", why: "" })),
  ].map((r) => {
    const o = byKey.get(r.key);
    return { ...r, status: o?.status ?? null, lastSignalAt: o?.lastSignalAt ?? null, signals90: o?.signals90 ?? 0, updatedAt: o?.updatedAt ?? null };
  });
  return (
    <div className="flex flex-col gap-6">
      <RulesPanel rows={rows} />
      <PagesPanel rows={pages} />
      <SignalCheckPanel overview={check} />
    </div>
  );
}
