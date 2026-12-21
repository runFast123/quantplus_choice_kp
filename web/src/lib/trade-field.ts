import { RULES, slugOf } from "./rules";

/**
 * "Every closed trade" on the landing page (ADR-080): the rules' closed trades as a 3D field. Ranges of result run
 * left to right (bigger losses left, bigger wins right), one row per rule recedes up and to the right, and each
 * column's height is that rule's share of its trades in that range: wins rise above the floor, losses hang below it.
 * Pure: the projection and the words, so the drawing and the table agree and both can be tested.
 */

/**
 * The result ranges (%), the same as the snapshot's `edges` (a test checks). Kept here so the client bundle does not
 * pull in the snapshot, which holds every rule's row under its internal key.
 */
export const EDGES: readonly number[] = [-20, -10, -5, 0, 5, 10, 20, 50];

export type FieldData = {
  asOf: string;
  since: string;
  edges: readonly number[];
  rows: readonly { key: string; n: number; counts: readonly number[] }[];
  few: readonly { key: string; n: number }[];
  total: number;
  wins: number;
};

/** Back rows are drawn first. The dip rules have the tallest columns, so they stand at the back where nothing hides them. */
const BACK_TO_FRONT = ["rsi_dip", "kk_dip", "supertrend_breakout", "ma200_trend", "sma_trend", "strong_trend"];

export type FieldRow = { key: string; name: string; n: number; counts: readonly number[] };

const nameOf = (key: string): string => RULES.find((r) => r.key === key)?.name ?? key;

/** Rows from the back of the field to the front. A rule missing from the order goes to the front. */
export function fieldRows(field: FieldData): FieldRow[] {
  const rank = (k: string) => {
    const i = BACK_TO_FRONT.indexOf(k);
    return i === -1 ? BACK_TO_FRONT.length : i;
  };
  return [...field.rows]
    .sort((a, b) => rank(a.key) - rank(b.key))
    .map((r) => ({ key: r.key, name: nameOf(r.key), n: r.n, counts: r.counts }));
}

/** Rules with too few closed trades for a row, by name. */
export function fewRules(field: FieldData): { name: string; n: number }[] {
  return field.few.map((r) => ({ name: nameOf(r.key), n: r.n }));
}

/** Range i in plain words: 0 = "lost more than 20%", the last = "made more than 50%". */
export function rangeText(i: number, edges: readonly number[] = EDGES): string {
  const lo = i === 0 ? null : edges[i - 1];
  const hi = i >= edges.length ? null : edges[i];
  if (lo === null) return `lost more than ${Math.abs(hi as number)}%`;
  if (hi === null) return `made more than ${lo}%`;
  if (hi <= 0) return `lost ${Math.abs(hi)}–${Math.abs(lo)}%`;
  return `made ${lo}–${hi}%`;
}

/** Range i as a short table heading: "below −20%", "−20 to −10%", …, "above 50%". */
export function rangeShort(i: number, edges: readonly number[] = EDGES): string {
  const s = (v: number) => (v < 0 ? `−${Math.abs(v)}` : `${v}`);
  if (i === 0) return `below ${s(edges[0])}%`;
  if (i >= edges.length) return `above ${s(edges[edges.length - 1])}%`;
  return `${s(edges[i - 1])} to ${s(edges[i])}%`;
}

/** Whether range i holds trades that made money (above 0 %). */
export function isWin(i: number, edges: readonly number[] = EDGES): boolean {
  return i > edges.indexOf(0);
}

/** Share of a row's trades in range i, in whole percent (the tooltip and the table round the same way). */
export function share(row: Pick<FieldRow, "n" | "counts">, i: number): number {
  return row.n ? Math.round((row.counts[i] / row.n) * 100) : 0;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2023-12-07" → "Dec 2023", read from the string so the server and the browser agree whatever their time zone. */
export function monthYear(iso: string): string {
  const [y, m] = iso.split("-").map(Number);
  return `${MONTHS[m - 1]} ${y}`;
}

/** "2026-12-11" → "11 Dec 2026", the same way. */
export function dayMonthYear(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

// ---------------- the drawing ----------------

/**
 * One range is CX wide and one percent of a rule's trades is CZ tall. Each rule stands on its own tray, one unit deep;
 * trays sit SPACING units apart, far enough that a loss hanging below one tray never reaches the tray in front (a
 * unit test holds this for every view). Columns fill 1 − 2·GAP of a cell and DEPTH of a tray; an AISLE of half a cell
 * marks 0 % between the losses and the wins.
 */
export const GEOM = { CX: 40, CZ: 1.55, GAP: 0.16, DEPTH: 0.7, SPACING: 3, AISLE: 0.5 } as const;

/** Where the viewer stands: one unit of depth shifts dx right and dy up. The pointer moves it within VIEW_RANGE. */
export type View = { dx: number; dy: number };
export const VIEW: View = { dx: 10, dy: 26 };
export const VIEW_RANGE = { dx: [6, 14], dy: [24, 28] } as const;

/** The view for a pointer at (px, py), each 0–1 across the figure: right shows more of the sides, up more of the tops. */
export function viewAt(px: number, py: number): View {
  const c = (v: number) => Math.min(1, Math.max(0, v));
  const [dx0, dx1] = VIEW_RANGE.dx;
  const [dy0, dy1] = VIEW_RANGE.dy;
  return { dx: dx0 + (dx1 - dx0) * c(px), dy: dy1 - (dy1 - dy0) * c(py) };
}

export type Point = readonly [number, number];

/** Position x (in cells), depth y, height z (in %) → screen point; the front-left corner of the front tray is 0,0. */
export function project(x: number, y: number, z: number, v: View = VIEW): Point {
  return [x * GEOM.CX + y * v.dx, -y * v.dy - z * GEOM.CZ];
}

/** Where range c starts across the tray: the wins sit an aisle to the right of the losses. */
export function colX(c: number, edges: readonly number[] = EDGES): number {
  return c + (c > edges.indexOf(0) ? GEOM.AISLE : 0);
}

/** Where edge i of the scale sits across the front tray: between two ranges, or mid-aisle for 0 %. */
export function edgeX(i: number, edges: readonly number[] = EDGES): number {
  return i === edges.indexOf(0) ? colX(i, edges) + 1 + GEOM.AISLE / 2 : colX(i, edges) + 1;
}

/** Depth where row `row` (0 = front) begins. */
const trayY = (row: number) => row * GEOM.SPACING;

const path = (pts: Point[]) => `M${pts.map(([a, b]) => `${a.toFixed(1)} ${b.toFixed(1)}`).join("L")}Z`;

/**
 * The three faces a viewer sees of one column (its front, its top and its right side) and its outline, for hovering.
 * `row` counts from the front (0). `pct` is the column's share; `t` (0–1) grows it in. Losses hang below the tray,
 * so their top is the cap on the tray.
 */
export function prism(col: number, row: number, pct: number, win: boolean, t = 1, v: View = VIEW) {
  const h = pct * t;
  const [zb, zt] = win ? [0, h] : [-h, 0];
  const x0 = colX(col) + GEOM.GAP;
  const x1 = colX(col) + 1 - GEOM.GAP;
  const y0 = trayY(row) + (1 - GEOM.DEPTH) / 2;
  const y1 = y0 + GEOM.DEPTH;
  const P = (x: number, y: number, z: number) => project(x, y, z, v);
  return {
    front: path([P(x0, y0, zb), P(x1, y0, zb), P(x1, y0, zt), P(x0, y0, zt)]),
    top: path([P(x0, y0, zt), P(x1, y0, zt), P(x1, y1, zt), P(x0, y1, zt)]),
    side: path([P(x1, y0, zb), P(x1, y1, zb), P(x1, y1, zt), P(x1, y0, zt)]),
    outline: path([P(x0, y0, zb), P(x1, y0, zb), P(x1, y1, zb), P(x1, y1, zt), P(x0, y1, zt), P(x0, y0, zt)]),
    /** The middle of the column's top (wins) or of its cap on the tray (losses): where its note points. */
    tip: P(colX(col) + 0.5, trayY(row) + 0.5, Math.max(zt, 0)),
    /** The screen height of the column's front edge on the tray: it grows in from this line. */
    base: P(x0, y0, 0)[1],
  };
}

/** One tray: an outline per cell, so it reads as a grid even where a range is empty. */
export function trayCells(row: number, cols: number, v: View = VIEW): string {
  const out: string[] = [];
  const y = trayY(row);
  for (let c = 0; c < cols; c++) {
    const x = colX(c);
    out.push(path([project(x, y, 0, v), project(x + 1, y, 0, v), project(x + 1, y + 1, 0, v), project(x, y + 1, 0, v)]));
  }
  return out.join("");
}

/** The right end of a tray, where its rule's name goes. */
export function trayEnd(row: number, cols: number, v: View = VIEW): Point {
  return project(colX(cols - 1) + 1, trayY(row) + 0.5, 0, v);
}

/** The views at the corners of VIEW_RANGE: the extremes any pointer can reach. */
export const CORNER_VIEWS: View[] = VIEW_RANGE.dx.flatMap((dx) => VIEW_RANGE.dy.map((dy) => ({ dx, dy })));

/**
 * One box that holds the field from every view in VIEW_RANGE, so the figure never jumps as it turns. `rows` from the
 * front; room is left on the right for the rules' names and below for the scale.
 */
export function fieldBox(rows: Pick<FieldRow, "n" | "counts">[], edges: readonly number[] = EDGES) {
  const zero = edges.indexOf(0);
  let [minX, maxX, minY, maxY] = [0, 0, 0, 0];
  for (const v of CORNER_VIEWS)
    rows.forEach((r, i) =>
      r.counts.forEach((_, c) => {
        const ys = [-share(r, c), 0, share(r, c)];
        for (const [x, y] of [
          ...ys.map((z) => project(colX(c), trayY(i), c > zero ? Math.max(z, 0) : Math.min(z, 0), v)),
          ...ys.map((z) => project(colX(c) + 1, trayY(i) + 1, c > zero ? Math.max(z, 0) : Math.min(z, 0), v)),
        ]) {
          [minX, maxX, minY, maxY] = [Math.min(minX, x), Math.max(maxX, x), Math.min(minY, y), Math.max(maxY, y)];
        }
      }),
    );
  const pad = { left: 6, right: 165, top: 10, bottom: 30 };
  return { x: minX - pad.left, y: minY - pad.top, w: maxX - minX + pad.left + pad.right, h: maxY - minY + pad.top + pad.bottom, floorBottom: maxY };
}

/**
 * The lowest point of a row's losses and the back edge of the tray in front of it, in screen units, for a view: the
 * drawing keeps every loss in view when the first is above the second (a larger y is lower on screen).
 */
export function hangClearance(rows: Pick<FieldRow, "n" | "counts">[], v: View, edges: readonly number[] = EDGES) {
  const zero = edges.indexOf(0);
  return rows.slice(1).map((r, k) => {
    const row = k + 1;
    const deepest = Math.max(0, ...r.counts.map((_, c) => (c <= zero ? share(r, c) : 0)));
    const lowest = project(0, trayY(row) + (1 - GEOM.DEPTH) / 2, -deepest, v)[1];
    const frontTrayBack = project(0, trayY(row - 1) + 1, 0, v)[1];
    return { row, lowest, frontTrayBack };
  });
}

/**
 * The field narrowed to the live rules (ADR-086): a hidden rule's row, its few-trades note and its trades in the totals
 * are left out. A hidden rule that was too few to draw takes its count out of the total but cannot take its wins (the
 * snapshot keeps a count only), so the wins are held at or under the total.
 */
export function visibleField(field: FieldData, liveKeys: readonly string[]): FieldData {
  const live = new Set(liveKeys);
  const rows = field.rows.filter((r) => live.has(r.key));
  const few = field.few.filter((r) => live.has(r.key));
  const winsOf = (r: { counts: readonly number[] }) => r.counts.reduce((a, c, i) => a + (isWin(i, field.edges) ? c : 0), 0);
  const hiddenWins = field.rows.filter((r) => !live.has(r.key)).reduce((a, r) => a + winsOf(r), 0);
  const total = rows.reduce((a, r) => a + r.n, 0) + few.reduce((a, r) => a + r.n, 0);
  return { ...field, rows, few, total, wins: Math.min(total, Math.max(0, field.wins - hiddenWins)) };
}

/** The summary sentence's numbers. */
export function fieldTotals(field: Pick<FieldData, "total" | "wins" | "since" | "asOf">) {
  return { total: field.total, wins: field.wins, rest: field.total - field.wins, since: monthYear(field.since), asOf: dayMonthYear(field.asOf) };
}

/**
 * What the landing page sends to the browser: only the live rules, already ranked and named, each row keyed by its
 * display slug (never an internal rule key), so the page source says nothing about how a rule is built (ADR-085).
 */
export type PublicField = {
  asOf: string;
  since: string;
  edges: readonly number[];
  total: number;
  wins: number;
  rows: FieldRow[];
  few: { name: string; n: number }[];
};

export function publicField(field: FieldData, liveKeys: readonly string[]): PublicField {
  const v = visibleField(field, liveKeys);
  return {
    asOf: v.asOf,
    since: v.since,
    edges: v.edges,
    total: v.total,
    wins: v.wins,
    rows: fieldRows(v).map((r) => ({ ...r, key: slugOf(r.key) })),
    few: fewRules(v),
  };
}
