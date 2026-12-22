// Unit tests for the chart's arrow grouping and label runs: npm run test:unit
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { groupMarkers, labelGapPx, labelRuns, runText } from "./chart-marker-groups";

type M = { id: string; bar: number; up: boolean };
const m = (id: string, bar: number, up = true): M => ({ id, bar, up });
const group = (list: M[]) => groupMarkers(list, (x) => x.bar, (x) => x.up);

describe("groupMarkers", () => {
  test("one arrow per bar and side, every signal kept", () => {
    const g = group([m("a", 5, false), m("b", 5, false), m("c", 5, false), m("d", 5, true), m("e", 2, true)]);
    assert.deepEqual(g.map((x) => [x.bar, x.up, x.markers.length]), [[2, true, 1], [5, true, 1], [5, false, 3]]);
    assert.deepEqual(g.find((x) => !x.up)!.markers.map((x) => x.id), ["a", "b", "c"]);
  });

  test("signals that are off screen are left out", () => {
    const g = groupMarkers([m("a", 1), m("b", 9)], (x) => (x.bar > 5 ? x.bar : null), (x) => x.up);
    assert.equal(g.length, 1);
    assert.equal(g[0].markers[0].id, "b");
  });
});

describe("labelRuns", () => {
  test("close arrows of one side share one label; far ones keep their own", () => {
    // 4 px per bar, 96 px needed: bars closer than 24 apart join.
    const g = group([m("a", 0), m("b", 10), m("c", 20), m("d", 100), m("e", 130)]);
    const runs = labelRuns(g, 4, 96);
    assert.deepEqual(runs.map((r) => r.groups.length), [3, 1, 1]);
    assert.deepEqual(runs.map((r) => r.count), [3, 1, 1]);
    assert.equal(runs[0].anchor.bar, 10);
  });

  test("the text sits on the biggest pile-up in the run", () => {
    const g = group([m("a", 0), m("b", 10), m("c", 10), m("d", 10), m("e", 20), m("f", 22)]);
    const [run] = labelRuns(g, 4, 96);
    assert.equal(run.anchor.bar, 10);
    assert.equal(run.count, 6);
  });

  test("zooming in splits a run, zooming out merges it", () => {
    const g = group([m("a", 0), m("b", 10), m("c", 20)]);
    assert.equal(labelRuns(g, 1, 96).length, 1);
    assert.equal(labelRuns(g, 20, 96).length, 3);
  });

  test("the two sides never share a run, and counts add up the signals", () => {
    const g = group([m("a", 3), m("b", 3, false), m("c", 3, false), m("d", 4, false)]);
    const runs = labelRuns(g, 10, 96);
    assert.equal(runs.length, 2);
    assert.deepEqual(runs.map((r) => [r.up, r.count]), [[true, 1], [false, 3]]);
    const total = runs.reduce((n, r) => n + r.count, 0);
    assert.equal(total, 4);
  });

  test("two runs' labels are always at least the gap apart", () => {
    const bars = [0, 3, 7, 12, 30, 31, 70, 90, 91, 200];
    const px = 3;
    const runs = labelRuns(group(bars.map((b, i) => m(String(i), b))), px, 96);
    for (let i = 1; i < runs.length; i++) {
      const prevLast = runs[i - 1].groups[runs[i - 1].groups.length - 1].bar;
      assert.ok((runs[i].groups[0].bar - prevLast) * px >= 96);
    }
  });

  test("nothing in, nothing out", () => assert.deepEqual(labelRuns([], 5, 96), []));
});

describe("runText", () => {
  test("the bare word for one signal, a count for more", () => {
    assert.equal(runText({ count: 1 }, "Bullish"), "Bullish");
    assert.equal(runText({ count: 7 }, "Bearish"), "Bearish ×7");
  });
  test("a phone gets a narrower gap", () => assert.ok(labelGapPx(375) < labelGapPx(1440)));
});
