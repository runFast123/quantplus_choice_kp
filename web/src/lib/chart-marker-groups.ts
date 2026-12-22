// Pure helpers that keep a busy chart readable without hiding a single signal (ADR-089: Trend Strength trades overlap,
// so one close can open or close many at once, and a price hovering round its average signals again and again).
//
//   1. groupMarkers: every signal of one side on one bar becomes ONE arrow ("Bearish ×7").
//   2. labelRuns: arrows of one side that sit closer than a label is wide form a run; the run carries ONE text
//      ("Bullish ×12"), the others stay bare arrows. Zoom in and the runs fall apart into their own labels.
// Nothing here touches the chart: the caller feeds in bar positions and pixel widths, which makes it deterministic.

export interface MarkerGroup<T> {
  /** Index of the bar (in the visible candles) the arrow sits on. */
  bar: number;
  /** Bullish arrows point up, bearish arrows point down. */
  up: boolean;
  /** The signals behind the arrow, oldest first. */
  markers: T[];
}

export interface MarkerRun<T> {
  up: boolean;
  /** Arrows in the run, left to right. */
  groups: MarkerGroup<T>[];
  /** Signals in the run (the sum of every arrow's). */
  count: number;
  /** The arrow that carries the run's text: the biggest pile-up, else the middle one. */
  anchor: MarkerGroup<T>;
}

/** The arrow that carries a run's text: the one holding the most signals (a pile-up), else the middle one. */
function anchorOf<T>(groups: MarkerGroup<T>[]): MarkerGroup<T> {
  const middle = (groups.length - 1) / 2;
  return groups.reduce((best, g, i) => {
    const j = groups.indexOf(best);
    if (g.markers.length !== best.markers.length) return g.markers.length > best.markers.length ? g : best;
    return Math.abs(i - middle) < Math.abs(j - middle) ? g : best;
  });
}

/** One group per bar and side. `barOf` gives the bar a signal sits on (null: off screen, left out). */
export function groupMarkers<T>(markers: T[], barOf: (m: T) => number | null, isUp: (m: T) => boolean): MarkerGroup<T>[] {
  const byKey = new Map<string, MarkerGroup<T>>();
  for (const m of markers) {
    const bar = barOf(m);
    if (bar == null || bar < 0) continue;
    const up = isUp(m);
    const key = `${bar}|${up ? "u" : "d"}`;
    const hit = byKey.get(key);
    if (hit) hit.markers.push(m);
    else byKey.set(key, { bar, up, markers: [m] });
  }
  return [...byKey.values()].sort((a, b) => a.bar - b.bar || Number(b.up) - Number(a.up));
}

/**
 * Runs of arrows on one side. An arrow joins the run before it when it sits less than `minGapPx` from the previous
 * arrow (`pxPerBar` is the chart's current bar spacing), so two runs' texts are always at least `minGapPx` apart.
 */
export function labelRuns<T>(groups: MarkerGroup<T>[], pxPerBar: number, minGapPx: number): MarkerRun<T>[] {
  const runs: MarkerRun<T>[] = [];
  for (const up of [true, false]) {
    let current: MarkerGroup<T>[] = [];
    const flush = () => {
      if (!current.length) return;
      runs.push({
        up,
        groups: current,
        count: current.reduce((n, g) => n + g.markers.length, 0),
        anchor: anchorOf(current),
      });
      current = [];
    };
    for (const g of groups.filter((x) => x.up === up)) {
      const last = current[current.length - 1];
      if (last && (g.bar - last.bar) * Math.max(0, pxPerBar) >= minGapPx) flush();
      current.push(g);
    }
    flush();
  }
  return runs;
}

/** The text a run's anchor arrow carries: the bare word for one signal, "Bearish ×7" for more. */
export function runText(run: { count: number }, word: string): string {
  return run.count > 1 ? `${word} ×${run.count}` : word;
}

/** Room one text needs, in pixels (the widest is "Bullish ×123"), narrower on a phone. */
export const labelGapPx = (chartWidth: number) => (chartWidth < 520 ? 72 : 96);
