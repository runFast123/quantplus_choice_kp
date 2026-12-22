import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import type { WealthIndex, WealthPack } from "../../src/lib/wealth-report";
import { signalCycles } from "../../src/lib/wealth-sim";

/**
 * Two made-up companies in the format Wealth Creation's server reads, so its tests need no private data. Prices are flat
 * lines with round numbers: every figure on the page can be worked out by hand (e2e/wealth.spec.ts does).
 */
export function wealthData(): { index: WealthIndex; packs: WealthPack[] } {
  const calendar: string[] = [];
  for (let t = Date.UTC(2014, 0, 1); t <= Date.UTC(2025, 11, 31); t += 86400000) {
    const d = new Date(t);
    if (d.getUTCDay() % 6) calendar.push(d.toJSON().slice(0, 10));
  }
  // ALPHA: ₹100 until 2020, ₹200 after. BETA: ₹50 always; no signal.
  const alpha = calendar.map((d) => (d < "2020-01-01" ? 100 : 200));
  const cycles = signalCycles(calendar, calendar.map((date, i) => ({ date, open: alpha[i], high: alpha[i], low: alpha[i], close: alpha[i] })), ["2016-03-31", "2018-05-31"]);
  const base = { v: 1 as const, from: 0, issues: [], ranks: { "2015": 1 } };
  const packs: WealthPack[] = [
    { ...base, symbol: "QPALPHA", code: 1, o: alpha, c: alpha, actions: [{ date: "2017-06-01", kind: "dividend", value: 2 }, { date: "2019-06-03", kind: "bonus", value: 2, added: true }], cycles, issues: [{ date: "2019-06-03", what: "added" }] },
    { ...base, symbol: "QPBETA", code: 2, o: calendar.map(() => 50), c: calendar.map(() => 50), actions: [], cycles: [], ranks: { "2015": 2 } },
  ];
  const span = { first: calendar[0], last: calendar[calendar.length - 1], missing: 0, unresolved: 0, toReview: 0 };
  const index: WealthIndex = {
    v: 1, snapshot: "made-up", first: span.first, asOf: span.last, calendar,
    stocks: [{ symbol: "QPALPHA", name: "Alpha Test Ltd.", code: 1, signals: 2, ...span }, { symbol: "QPBETA", name: "Beta Test Ltd.", code: 2, signals: 0, ...span }],
    coverage: [{ year: 2014, rows: 522, companies: 2 }],
    audit: { sourceRows: calendar.length * 2, usableRows: calendar.length * 2, addedActions: 1, unresolvedChanges: 0, actionsToReview: 0 },
  };
  return { index, packs };
}

export function writeWealthData(dir: string) {
  const { index, packs } = wealthData();
  const folder = join(dir, index.snapshot, "s");
  mkdirSync(folder, { recursive: true });
  const pack = (x: unknown) => gzipSync(JSON.stringify(x));
  for (const p of packs) writeFileSync(join(folder, `${p.symbol}.json.gz`), pack(p));
  writeFileSync(join(dir, index.snapshot, "index.json.gz"), pack(index));
  writeFileSync(join(dir, "current.json"), JSON.stringify({ snapshot: index.snapshot }));
}
