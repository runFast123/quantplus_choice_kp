// Unit tests for chart signal actions, trade pairing and explanations: npm run test:unit
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { explainMarker, isWinningExit, plainLabel, signalAction, tradeFor } from "./signal-trade";
import type { RawChartMarker } from "./trade-plan";

const m = (o: Partial<RawChartMarker> & Pick<RawChartMarker, "ts" | "kind">): RawChartMarker => ({ label: "", ...o });

describe("signalAction", () => {
  test("reads the stored action, and labels for older rows", () => {
    assert.equal(signalAction(m({ ts: "2026-01-01", kind: "exit", action: "sell", label: "KK 20d Breakdown Sell" })), "sell");
    assert.equal(signalAction(m({ ts: "2026-01-01", kind: "exit", action: "cover", label: "KK Cover" })), "cover");
    assert.equal(signalAction(m({ ts: "2026-01-01", kind: "buy", label: "SMA Golden Cross" })), "buy");
    assert.equal(signalAction(m({ ts: "2026-01-01", kind: "exit", label: "KK T1 Cover + Time Exit" })), "cover");
    assert.equal(signalAction(m({ ts: "2026-01-01", kind: "exit", label: "SMA Death Cross" })), "exit");
  });

  test("a winning exit is one that made R or hit a target", () => {
    assert.ok(isWinningExit(m({ ts: "x", kind: "exit", realizedR: 0.69 })));
    assert.ok(isWinningExit(m({ ts: "x", kind: "exit", resultType: "TARGET_2_HIT" })));
    assert.ok(!isWinningExit(m({ ts: "x", kind: "exit", realizedR: -1 })));
  });
});

describe("tradeFor", () => {
  const buy = m({ ts: "2026-08-21", kind: "buy", action: "buy", strategy: "kk_breakout", label: "KK 20d Breakout Buy", price: 100, stop: 96, target1: 103, target2: 108 });
  const exit = m({ ts: "2026-08-27", kind: "exit", action: "exit", strategy: "kk_breakout", label: "KK Exit", price: 103 });
  const sma = m({ ts: "2026-08-25", kind: "exit", action: "exit", strategy: "sma_20_50_cross", label: "SMA Death Cross", price: 99 });
  const all = [exit, sma, buy];

  test("an entry pairs with the next exit of the same strategy, with plain target labels", () => {
    const t = tradeFor(buy, all)!;
    assert.equal(t.direction, "long");
    assert.equal(t.exit, exit);
    assert.equal(t.stop, 96);
    assert.equal(t.risk, 4);
    assert.deepEqual(t.targets, [{ label: "Pulse 1", price: 103 }, { label: "Pulse 2", price: 108 }]);
  });

  test("an exit finds the entry before it; another strategy's exit is ignored", () => {
    assert.equal(tradeFor(exit, all)!.entry, buy);
    assert.equal(tradeFor(sma, all), null);
  });

  test("a short has its stop above entry and targets below", () => {
    const sell = m({ ts: "2026-09-01", kind: "exit", action: "sell", strategy: "kk_breakout", label: "KK 20d Breakdown Sell", price: 200, stop: 208, target1: 194, target2: 184 });
    const t = tradeFor(sell, [sell])!;
    assert.equal(t.direction, "short");
    assert.equal(t.exit, null);
    assert.equal(t.risk, 8);
    assert.deepEqual(t.targets.map((x) => x.label), ["Pulse 1", "Pulse 2"]);
  });

  test("a stop on the wrong side of entry is dropped rather than drawn", () => {
    const bad = m({ ts: "2026-09-01", kind: "buy", action: "buy", strategy: "rsi_reversal", price: 100, stop: 104, target1: 110 });
    const t = tradeFor(bad, [bad])!;
    assert.equal(t.stop, null);
    assert.deepEqual(t.targets, [{ label: "Pulse 1", price: 110 }]);
  });

  test("an unclosed entry does not pair across a later entry of the same rule (RECLTD pattern)", () => {
    const b1 = m({ ts: "2024-05-24", kind: "buy", action: "buy", strategy: "ma200_trend", price: 500 });
    const b2 = m({ ts: "2026-07-27", kind: "buy", action: "buy", strategy: "ma200_trend", price: 550 });
    const e2 = m({ ts: "2026-09-01", kind: "exit", action: "exit", strategy: "ma200_trend", price: 520 });
    const seq = [b1, b2, e2];
    assert.equal(tradeFor(b1, seq)!.exit, null);
    assert.equal(tradeFor(b2, seq)!.exit, e2);
    assert.equal(tradeFor(e2, seq)!.entry, b2);
  });

  describe("Trend Strength trades overlap (ADR-089)", () => {
    const base = { kind: "buy" as const, action: "buy" as const, strategy: "ma200_trend" };
    const x = { kind: "exit" as const, action: "exit" as const, strategy: "ma200_trend" };
    const b1 = m({ ...base, ts: "2026-02-01T18:45:00.000Z", price: 50, stop: 47 }); // IST 2 Feb
    const b2 = m({ ...base, ts: "2026-02-15T18:45:00.000Z", price: 52, stop: 50 }); // IST 16 Feb
    const b3 = m({ ...base, ts: "2026-03-01T18:45:00.000Z", price: 55, stop: 51 }); // IST 2 Mar
    // b2 ends first (20 Feb), b1 and b3 end on the same close (10 Mar, a second apart), b1's exit is stored after b2's
    const e2 = m({ ...x, ts: "2026-02-19T18:45:00.000Z", price: 49, entryDay: "2026-02-16" });
    const e1 = m({ ...x, ts: "2026-03-09T18:45:00.000Z", price: 46, entryDay: "2026-02-02" });
    const e3 = m({ ...x, ts: "2026-03-09T18:45:01.000Z", price: 46, entryDay: "2026-03-02" });
    const b4 = m({ ...base, ts: "2026-03-31T18:45:00.000Z", price: 60, stop: 56 }); // still open
    const seq = [b1, b2, e2, b3, e1, e3, b4];

    test("each entry pairs with the exit that names it, over the entries in between", () => {
      assert.equal(tradeFor(b1, seq)!.exit, e1);
      assert.equal(tradeFor(b2, seq)!.exit, e2);
      assert.equal(tradeFor(b3, seq)!.exit, e3);
    });

    test("an exit finds the entry it names, never the entry before it", () => {
      assert.equal(tradeFor(e1, seq)!.entry, b1);
      assert.equal(tradeFor(e2, seq)!.entry, b2);
      assert.equal(tradeFor(e3, seq)!.entry, b3);
    });

    test("an entry no exit names is open, and takes no other trade's exit", () => {
      assert.equal(tradeFor(b4, seq)!.exit, null);
      assert.equal(tradeFor(b4, [b1, e1, b4])!.exit, null);
    });

    test("an exit naming an entry that is not there pairs with nothing", () => {
      const orphan = m({ ...x, ts: "2026-03-09T18:45:00.000Z", price: 46, entryDay: "2025-01-01" });
      assert.equal(tradeFor(orphan, [b1, b2, orphan]), null);
    });

    test("exits stored before the link existed still pair by position", () => {
      const old = m({ ...x, ts: "2026-02-19T18:45:00.000Z", price: 49 });
      assert.equal(tradeFor(b2, [b1, b2, old])!.exit, old);
      assert.equal(tradeFor(old, [b1, b2, old])!.entry, b2);
      assert.equal(tradeFor(b1, [b1, b2, old])!.exit, null);
    });
  });
});

describe("plainLabel", () => {
  test("stored labels lose the R maths", () => {
    assert.equal(plainLabel("KK T1 (+0.75R) + Time Exit"), "Classic Pulse 1 + Time Exit");
    assert.equal(plainLabel("KK Stop Loss (-1.0R)"), "Classic Stop Loss");
    assert.equal(plainLabel("KK T1 (+0.75R) + SL Hit"), "Classic Pulse 1 + Stop");
    assert.equal(plainLabel("KK Target 2 (+2.0R)"), "Classic Pulse 2");
    assert.equal(plainLabel("RSI Oversold Bounce"), "RSI Oversold Bounce");
  });
});

describe("explainMarker", () => {
  test("says what the rule saw and how a closed trade ended", () => {
    assert.match(explainMarker(m({ ts: "x", kind: "buy", strategy: "rsi_reversal", label: "RSI" })), /earlier rule/);
    assert.equal(
      explainMarker(m({ ts: "x", kind: "exit", action: "cover", strategy: "kk_breakout", label: "KK Cover", resultType: "SL_HIT", realizedR: -1, pnlPct: -4 })),
      "The earlier rule's short trade closed. The stop was hit. Result −4.00%.",
    );
  });
});
