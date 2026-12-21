// Unit tests for the landing page's trade field (ADR-080):  npm run test:unit
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { RULE_KEYS } from "./rules";
import { TRADE_FIELD } from "./trade-field-data";
import { CORNER_VIEWS, VIEW, VIEW_RANGE, edgeX, fieldBox, hangClearance, fieldRows, fieldTotals, fewRules, visibleField, publicField, EDGES, dayMonthYear, isWin, monthYear, prism, project, rangeShort, rangeText, share, viewAt } from "./trade-field";

test("the snapshot adds up: every row's ranges sum to its trades, and the rows plus the few make the total", () => {
  const { rows, few, total, wins, edges } = TRADE_FIELD;
  for (const r of rows) {
    assert.equal(r.counts.length, edges.length + 1, r.key);
    assert.equal(r.counts.reduce((a, b) => a + b, 0), r.n, r.key);
  }
  assert.equal(rows.reduce((a, r) => a + r.n, 0) + few.reduce((a, r) => a + r.n, 0), total);
  const rowWins = rows.reduce((a, r) => a + r.counts.reduce((s, c, i) => s + (isWin(i) ? c : 0), 0), 0);
  assert.ok(wins >= rowWins && wins <= rowWins + few.reduce((a, r) => a + r.n, 0));
});

test("the script draws the rules in use, no more and no fewer", () => {
  const script = readFileSync(new URL("../../../supabase/scripts/trade-field.mjs", import.meta.url), "utf8");
  const list = script.match(/const RULES = \[([^\]]+)\]/)?.[1] ?? "";
  const keys = [...list.matchAll(/"([a-z0-9_]+)"/g)].map((m) => m[1]);
  assert.deepEqual([...keys].sort(), [...RULE_KEYS].sort());
  const shown = [...TRADE_FIELD.rows.map((r) => r.key), ...TRADE_FIELD.few.map((r) => r.key)];
  for (const k of shown) assert.ok(RULE_KEYS.includes(k as (typeof RULE_KEYS)[number]), k);
});

test("ranges in words: losses left of 0, wins right, the ends open", () => {
  assert.equal(rangeText(0), "lost more than 20%");
  assert.equal(rangeText(1), "lost 10–20%");
  assert.equal(rangeText(3), "lost 0–5%");
  assert.equal(rangeText(4), "made 0–5%");
  assert.equal(rangeText(7), "made 20–50%");
  assert.equal(rangeText(8), "made more than 50%");
  assert.equal(rangeShort(0), "below −20%");
  assert.equal(rangeShort(2), "−10 to −5%");
  assert.equal(rangeShort(8), "above 50%");
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => isWin(i)), [false, false, false, false, true, true, true, true, true]);
});

test("rows run back to front with the rules' member names, and a one-trade rule is only counted", () => {
  const rows = fieldRows(TRADE_FIELD);
  assert.equal(rows[0].key, "rsi_dip");
  assert.equal(rows.at(-1)?.key, "strong_trend");
  assert.equal(rows.at(-1)?.name, "Apex");
  for (const r of rows) assert.ok(r.n >= 30 && !r.name.includes("_"), r.key);
  for (const f of fewRules(TRADE_FIELD)) assert.ok(f.n < 30 && !f.name.includes("_"));
});

test("a win's column rises from its tray and a loss's hangs from it, 1.55 units per percent", () => {
  const ys = (d: string) => [...d.matchAll(/[ML]([-\d.]+) ([-\d.]+)/g)].map((m) => Number(m[2]));
  const base = project(0, 0.15, 0)[1];
  const win = ys(prism(5, 0, 20, true).front);
  const loss = ys(prism(1, 0, 20, false).front);
  assert.ok(Math.abs(Math.max(...win) - base) < 0.1 && Math.abs(Math.min(...win) - (base - 31)) < 0.1, "win: base to 31 above");
  assert.ok(Math.abs(Math.min(...loss) - base) < 0.1 && Math.abs(Math.max(...loss) - (base + 31)) < 0.1, "loss: base to 31 below");
  assert.ok(Math.abs(prism(5, 0, 20, true).base - base) < 1e-9 && Math.abs(prism(1, 0, 20, false).base - base) < 1e-9, "both grow from the front edge on the tray");
  const half = ys(prism(5, 0, 20, true, 0.5).front);
  assert.ok(Math.min(...half) > Math.min(...win), "growing in starts lower");
});

test("the pointer turns the view within its range, and the box holds every view", () => {
  assert.deepEqual(viewAt(0.5, 0.5), VIEW);
  assert.deepEqual(viewAt(-1, 2), { dx: VIEW_RANGE.dx[0], dy: VIEW_RANGE.dy[0] });
  assert.deepEqual(viewAt(9, -9), { dx: VIEW_RANGE.dx[1], dy: VIEW_RANGE.dy[1] });
  const front = [...fieldRows(TRADE_FIELD)].reverse();
  const box = fieldBox(front);
  for (const v of [VIEW, viewAt(0, 0), viewAt(1, 0), viewAt(0, 1), viewAt(1, 1)]) {
    front.forEach((row, r) =>
      row.counts.forEach((_, c) => {
        const p = prism(c, r, share(row, c), isWin(c), 1, v);
        for (const m of p.outline.matchAll(/[ML]([-\d.]+) ([-\d.]+)/g)) {
          const [x, y] = [Number(m[1]), Number(m[2])];
          assert.ok(x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h, `${row.key} ${c} at ${x},${y}`);
        }
      }),
    );
  }
});

test("the summary reads the date without a time zone", () => {
  assert.equal(monthYear("2023-12-07"), "Dec 2023");
  assert.equal(monthYear("2026-01-31"), "Jan 2026");
  assert.equal(dayMonthYear("2026-12-11"), "11 Dec 2026");
  const t = fieldTotals(TRADE_FIELD);
  assert.equal(t.total, t.wins + t.rest);
  assert.equal(t.since, monthYear(TRADE_FIELD.since));
});

test("nothing hides a loss: from every view, each tray's deepest loss stays clear of the tray in front", () => {
  // The field visitors see: the live rules only (ADR-086). Hidden rules' trays are never drawn; re-check if one goes live.
  const front = [...fieldRows(visibleField(TRADE_FIELD, ["ma200_trend", "sma_trend", "supertrend_breakout", "secular_trend"]))].reverse();
  for (const v of [VIEW, ...CORNER_VIEWS])
    for (const { row, lowest, frontTrayBack } of hangClearance(front, v))
      assert.ok(lowest < frontTrayBack, `tray ${row} at ${JSON.stringify(v)}: ${lowest} vs ${frontTrayBack}`);
});

test("the scale: 0 % sits mid-aisle, the other edges between two ranges", () => {
  assert.equal(edgeX(3), 4.25);
  assert.equal(edgeX(2), 3);
  assert.equal(edgeX(4), 5.5);
});

test("a hidden rule is left out of the field: its row, its note, the total and its wins (ADR-086)", () => {
  const live = ["ma200_trend", "sma_trend", "supertrend_breakout", "secular_trend"];
  const f = visibleField(TRADE_FIELD, live);
  assert.deepEqual(f.rows.map((r) => r.key).sort(), ["ma200_trend", "supertrend_breakout"]);
  assert.deepEqual(f.few.map((r) => r.key), []);
  const withFew = {
    ...TRADE_FIELD,
    few: [{ key: "secular_trend", n: 4 }, { key: "strong_trend", n: 3 }],
    total: TRADE_FIELD.total + 7,
  };
  assert.deepEqual(visibleField(withFew, live).few.map((r) => r.key), ["secular_trend"]);
  assert.equal(f.total, f.rows.reduce((a, r) => a + r.n, 0) + f.few.reduce((a, r) => a + r.n, 0));
  const rowWins = f.rows.reduce((a, r) => a + r.counts.reduce((s, c, i) => s + (isWin(i) ? c : 0), 0), 0);
  assert.ok(f.wins >= rowWins && f.wins <= f.total);
  assert.ok(!fieldRows(f).some((r) => r.key === "strong_trend" || r.key === "rsi_dip" || r.key === "kk_dip"));
  assert.equal(visibleField(TRADE_FIELD, []).total, 0);
  assert.equal(visibleField(TRADE_FIELD, RULE_KEYS).total, TRADE_FIELD.total);
});

test("the browser gets live rules only, named and keyed by display slug: no internal rule key anywhere in what the page sends", () => {
  assert.deepEqual([...EDGES], [...TRADE_FIELD.edges]);
  const pub = publicField(TRADE_FIELD, ["ma200_trend", "supertrend_breakout"]);
  assert.deepEqual(pub.rows.map((r) => r.key).sort(), ["trend-acceleration", "trend-strength"]);
  assert.deepEqual(pub.rows.map((r) => r.name).sort(), ["Trend Acceleration", "Trend Strength"]);
  const json = JSON.stringify(pub);
  for (const k of RULE_KEYS) assert.ok(!json.includes(k), k);
  for (const hidden of ["Apex", "Recoil", "Springboard"]) assert.ok(!json.includes(hidden), hidden);
  assert.equal(publicField(TRADE_FIELD, []).rows.length, 0);
});
