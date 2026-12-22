// The owner's acceptance table (specification v1.1, sections 5, 6, 11 and 14), then a second calculator that rebuilds every
// balance from the ledger alone over random portfolios. Prices here are invented, except the two Wipro closes the owner gave.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  cycleStats, flowAdjustedDrawdown, reserveAccrual, sameFlowsBenchmark, signalCycles, simulateWealth, sipDates, xirr,
  type SimAction, type SimBar, type SimConfig, type SimResult, type SimSignal,
} from "./wealth-sim";

const near = (a: number | null, b: number, eps = 1e-6) => assert.ok(a !== null && Math.abs(a - b) <= eps, `${a} is not ${b}`);
/** Weekdays from `from`, inclusive. */
function weekdays(from: string, to: string): string[] {
  const out: string[] = [];
  for (let t = Date.parse(from); t <= Date.parse(to); t += 86_400_000) {
    const d = new Date(t);
    if (d.getUTCDay() % 6) out.push(d.toISOString().slice(0, 10));
  }
  return out;
}
const flat = (days: string[], price: number): SimBar[] => days.map((date) => ({ date, rawOpen: price, rawClose: price }));
const of = (r: SimResult, type: string) => r.events.filter((e) => e.type === type);
const NO_YIELD: Partial<SimConfig> = { reserveYield: 0 };

test("SIP only: five instalments are 50,000 of contributions and nothing else; no opening lump sum", () => {
  const cal = weekdays("2026-01-01", "2026-05-29");
  const r = simulateWealth({ calendar: cal, bars: {}, actions: [], signals: [], codes: [], start: cal[0], end: cal.at(-1)!, config: NO_YIELD });
  assert.equal(r.contributions, 50_000);
  assert.equal(r.instalments, 5);
  assert.equal(r.wealth, 50_000);
  assert.deepEqual(r.events.slice(0, 2).map((e) => [e.type, e.amount]), [["MONTHLY_SIP", 10_000], ["RESERVE_BUY", 10_000]]);
  assert.equal(of(r, "SIGNAL_BUY").length, 0);
});

test("January 2008 to August 2026 is 224 instalments: 2,240,000 at 10,000 a month", () => {
  const cal = weekdays("2008-01-01", "2026-08-24");
  assert.equal(sipDates(cal, 1).length, 224);
  const r = simulateWealth({ calendar: cal, bars: {}, actions: [], signals: [], codes: [], start: "2008-01-01", end: "2026-08-24" });
  assert.equal(r.contributions, 2_240_000);
  assert.equal(simulateWealth({ calendar: cal, bars: {}, actions: [], signals: [], codes: [], start: "2008-01-01", end: "2026-08-24", config: { monthlySip: 20_000 } }).contributions, 4_480_000);
});

test("the instalment waits for the first session on or after its day, inside the month", () => {
  assert.deepEqual(sipDates(["2026-08-03", "2026-08-14", "2026-08-17", "2026-08-31", "2026-09-01", "2026-09-15"], 15), ["2026-08-17", "2026-09-15"]);
  assert.deepEqual(sipDates(["2026-02-26", "2026-02-27", "2026-03-31"], 31), ["2026-03-31"]);
});

test("reserve figures of section 14: 0.0021491956 units after a day, 0.015 credited on 8 Jan, 0.00004922 left", () => {
  const cal = ["2008-01-01", "2008-01-02", "2008-01-03", "2008-01-04", "2008-01-07", "2008-01-08"];
  const r = simulateWealth({ calendar: cal, bars: {}, actions: [], signals: [], codes: [], start: cal[0], end: cal.at(-1)!, config: { monthlySip: 20_000 } });
  near(of(r, "RESERVE_ACCRUAL")[0].quantity, 0.0021491956, 5e-11);
  const credit = of(r, "RESERVE_CREDIT")[0];
  assert.equal(credit.date, "2008-01-08");
  near(credit.quantity, 0.015, 1e-12);
  near(credit.reserveUnitsAfter, 20.015, 1e-12);
  near(credit.pendingUnitsAfter, 0.00004922, 5e-9);
  // The older screenshot's 25 units: 0.0026865 after a day, 0.0081 over three, 0.018 credited after seven.
  near(reserveAccrual(25, 0.04, 1), 0.0026865, 5e-8);
  near(reserveAccrual(25, 0.04, 3), 0.0081, 5e-5);
  assert.equal(Math.floor(reserveAccrual(25, 0.04, 7) * 1000) / 1000, 0.018);
});

const twoDays = ["2026-01-01", "2026-01-02"];
function split(n: number, price: number, sip: number, config: Partial<SimConfig> = {}, bars: Record<string, SimBar[]> = {}) {
  const codes = Array.from({ length: n }, (_, i) => `S${i}`);
  return simulateWealth({
    calendar: twoDays, codes, start: twoDays[0], end: twoDays[1], actions: [], signals: codes.map((code) => ({ code, date: twoDays[0] })),
    bars: { ...Object.fromEntries(codes.map((c) => [c, flat(twoDays, price)])), ...bars }, config: { ...NO_YIELD, monthlySip: sip, ...config },
  });
}

test("money is shared equally: 20,000 over five is 4,000, over three 6,666.67; 50,000 on one is all of it", () => {
  assert.deepEqual(of(split(5, 40, 20_000), "SIGNAL_BUY").map((e) => [e.target, e.quantity]), Array(5).fill([4000, 100]));
  const three = split(3, 100, 20_000);
  for (const e of of(three, "SIGNAL_BUY")) { near(e.target!, 6666.666667, 1e-5); assert.equal(e.quantity, 66); }
  assert.equal(three.days[1].cash, 200); // 20,000 − 3 × 6,600: too little for a reserve unit, so it stays as cash
  assert.equal(of(split(1, 100, 50_000), "SIGNAL_BUY")[0].quantity, 500);
});

test("a signal acts at the next session's open, never its own day, and once however often it is sent", () => {
  const cal = weekdays("2026-01-01", "2026-01-09");
  const bars = { A: cal.map((date, i) => ({ date, rawOpen: 100 + i, rawClose: 200 + i })) };
  const r = simulateWealth({ calendar: cal, bars, actions: [], codes: ["A", "A"], start: cal[0], end: cal.at(-1)!, config: NO_YIELD, signals: [{ code: "A", date: cal[1] }, { code: "A", date: cal[1] }] });
  assert.deepEqual(of(r, "SIGNAL_BUY").map((e) => [e.signalDate, e.date, e.price]), [[cal[1], cal[2], 102]]);
  assert.equal(r.holdings[0].value, r.holdings[0].shares * (200 + cal.length - 1));
});

test("a missing or invalid open is skipped and logged; the others share its money", () => {
  for (const bad of [null, 0, Number.NaN]) {
    const r = split(3, 100, 20_000, {}, { S1: [{ date: twoDays[1], rawOpen: bad, rawClose: 100 }] });
    assert.deepEqual(of(r, "SIGNAL_SKIPPED").map((e) => [e.code, e.note]), [["S1", "No valid opening price"]]);
    assert.deepEqual(of(r, "SIGNAL_BUY").map((e) => [e.code, e.quantity]), [["S0", 100], ["S2", 100]]);
  }
});

test("only whole reserve units are money: 1.2 units give one, 0.9 none", () => {
  const cal = weekdays("2026-01-01", "2030-12-31");
  // One instalment of one unit that earns a fraction: only the whole unit may be sold.
  const one = (units: number) => {
    const signalDay = cal.findIndex((d) => (Date.parse(d) - Date.parse(cal[0])) / 86_400_000 >= units);
    return simulateWealth({ calendar: [cal[0], cal[signalDay], cal[signalDay + 1]].filter((d, i, a) => a.indexOf(d) === i), bars: { A: flat(cal, 100) }, actions: [], signals: [{ code: "A", date: cal[signalDay] }], codes: ["A"], start: cal[0], end: cal.at(-1)!, config: { monthlySip: 1000, sipDay: 1, reserveYield: 0.2 } });
  };
  const r = one(27); // same month, so still one instalment: 1.013 units
  const sell = of(r, "RESERVE_SELL")[0];
  assert.equal(sell.quantity, 1);
  assert.ok(sell.reserveUnitsAfter > 0 && sell.reserveUnitsAfter < 1);
  assert.equal(of(r, "SIGNAL_BUY")[0].quantity, 10);
  // Below one unit nothing can be sold: 900 of cash stays 900.
  const small = split(1, 1000, 900);
  assert.equal(of(small, "RESERVE_SELL").length, 0);
  assert.equal(of(small, "SIGNAL_SKIPPED")[0].note, "Not enough for one share");
  assert.equal(small.wealth, 900);
});

const hold = (actions: SimAction[], bars: SimBar[], cal: string[], sip = 10_000, config: Partial<SimConfig> = {}) =>
  simulateWealth({ calendar: cal, bars: { A: bars }, actions, signals: [{ code: "A", date: cal[0] }], codes: ["A"], start: cal[0], end: cal.at(-1)!, config: { ...NO_YIELD, monthlySip: sip, ...config } });

test("a 1:1 bonus doubles 100 shares, a 10:2 split makes five of one; neither costs money", () => {
  const cal = weekdays("2026-01-01", "2026-01-07");
  const bonus = hold([{ code: "A", date: cal[2], kind: "bonus", factor: 2 }], cal.map((date, i) => ({ date, rawOpen: i < 2 ? 100 : 50, rawClose: i < 2 ? 100 : 50 })), cal);
  assert.equal(bonus.holdings[0].shares, 200);
  assert.equal(bonus.holdings[0].signalInvestment, 10_000);
  assert.ok(bonus.days.slice(1).every((d) => d.wealth === 10_000));
  assert.equal(hold([{ code: "A", date: cal[2], kind: "split", factor: 10 / 2 }], cal.map((date, i) => ({ date, rawOpen: i < 2 ? 100 : 20, rawClose: i < 2 ? 100 : 20 })), cal).holdings[0].shares, 500);
});

test("Wipro, 3 Dec 2024: 58,455 becomes 58,330 after the bonus (−0.21%), not half", () => {
  const cal = ["2024-11-29", "2024-12-02", "2024-12-03"];
  const r = hold([{ code: "A", date: cal[2], kind: "bonus", factor: 2 }], [
    { date: cal[1], rawOpen: 584.55, rawClose: 584.55 }, { date: cal[2], rawOpen: 291.65, rawClose: 291.65 }], cal, 58_455, { sipDay: 28 });
  assert.equal(of(r, "SIGNAL_BUY")[0].quantity, 100);
  near(r.days[1].equity, 58_455);
  near(r.days[2].equity, 58_330);
  near((r.days[2].equity! / r.days[1].equity! - 1) * 100, -0.21, 0.005);
});

test("a dividend of 5 on 100 shares is 500; the next open at 120 buys 4 and leaves 20", () => {
  const cal = weekdays("2026-01-01", "2026-01-08");
  const bars = cal.map((date, i) => ({ date, rawOpen: i < 3 ? 100 : 120, rawClose: 120 }));
  const r = hold([{ code: "A", date: cal[2], kind: "dividend", dps: 5 }], bars, cal);
  assert.deepEqual(of(r, "DIVIDEND").map((e) => [e.date, e.quantity, e.amount]), [[cal[2], 100, 500]]);
  assert.deepEqual(of(r, "DIVIDEND_REINVEST").map((e) => [e.date, e.quantity, e.price]), [[cal[3], 4, 120]]);
  const h = r.holdings[0];
  assert.deepEqual([h.shares, h.dividendsEarned, h.dividendReinvestment, h.dividendsPending], [104, 500, 480, 20]);
  assert.equal(r.contributions, 10_000); // dividends are never new contributions
});

test("dividend cash that cannot buy a share, or has no open, waits for the next dividend", () => {
  const cal = weekdays("2026-01-01", "2026-01-14");
  const bars = cal.map((date, i) => ({ date, rawOpen: i === 3 ? null : 100, rawClose: 100 }));
  const r = hold([{ code: "A", date: cal[2], kind: "dividend", dps: 3 }, { code: "A", date: cal[6], kind: "dividend", dps: 0.5 }], bars, cal);
  assert.deepEqual(of(r, "REINVEST_PENDING").map((e) => [e.date, e.note]), [[cal[3], "No valid opening price"]]);
  assert.deepEqual(of(r, "DIVIDEND_REINVEST").map((e) => [e.date, e.quantity]), [[cal[7], 3]]);
  assert.equal(r.holdings[0].dividendsPending, 50);
});

test("dividends on back-to-back days: the first still buys the next day, without the second's cash", () => {
  const cal = weekdays("2026-01-01", "2026-01-09");
  const r = hold([{ code: "A", date: cal[2], kind: "dividend", dps: 5 }, { code: "A", date: cal[3], kind: "dividend", dps: 5 }], flat(cal, 100), cal);
  assert.deepEqual(of(r, "DIVIDEND_REINVEST").map((e) => [e.date, e.quantity]), [[cal[3], 5], [cal[4], 5]]);
});

test("same day dividend, split and bonus: the dividend counts the old shares, then split before bonus", () => {
  const cal = weekdays("2026-01-01", "2026-01-07");
  const r = hold([{ code: "A", date: cal[2], kind: "bonus", factor: 2 }, { code: "A", date: cal[2], kind: "split", factor: 5 }, { code: "A", date: cal[2], kind: "dividend", dps: 5 }],
    cal.map((date, i) => ({ date, rawOpen: i < 2 ? 100 : 10, rawClose: i < 2 ? 100 : 10 })), cal);
  assert.deepEqual(r.events.filter((e) => ["DIVIDEND", "SPLIT", "BONUS"].includes(e.type)).map((e) => [e.type, e.quantity]), [["DIVIDEND", 100], ["SPLIT", 400], ["BONUS", 500]]);
});

test("shares bought on the ex-date get neither its dividend nor its bonus", () => {
  const cal = weekdays("2026-01-01", "2026-01-07");
  const r = hold([{ code: "A", date: cal[1], kind: "bonus", factor: 2 }, { code: "A", date: cal[1], kind: "dividend", dps: 5 }], flat(cal, 100), cal);
  assert.equal(r.holdings[0].shares, 100);
  assert.equal(r.holdings[0].dividendsEarned, 0);
});

test("no close: the last mark is kept and flagged; with none at all the value is unavailable, never the buying price", () => {
  const cal = weekdays("2026-01-01", "2026-01-06");
  const r = hold([], [{ date: cal[1], rawOpen: 100, rawClose: 110 }], cal);
  assert.deepEqual([r.holdings[0].value, r.holdings[0].stale, r.holdings[0].markDate, r.days.at(-1)!.stale], [11_000, true, cal[1], ["A"]]);
  const none = hold([], [{ date: cal[1], rawOpen: 100, rawClose: null }], cal);
  assert.deepEqual([none.wealth, none.profit, none.xirr], [null, null, null]);
});

test("wrong inputs stop the run", () => {
  const run = (config: Partial<SimConfig>, start = "2026-01-01") => simulateWealth({ calendar: twoDays, bars: {}, actions: [], signals: [], codes: [], start, end: "2026-01-02", config });
  assert.throws(() => run({}, "2026-02-01"), /after the end date/);
  assert.throws(() => run({ monthlySip: 0 }), /more than zero/);
  assert.throws(() => run({ feeBps: -1 }), /out of range/);
});

test("XIRR and drawdown: known answers, and fresh money is not a gain", () => {
  near(xirr([{ date: "2025-01-01", amount: -1000 }, { date: "2026-01-01", amount: 1100 }]), 0.1, 1e-9);
  near(xirr([{ date: "2025-01-01", amount: -1000 }, { date: "2026-01-01", amount: 500 }]), -0.5, 1e-9);
  assert.equal(xirr([{ date: "2025-01-01", amount: -1000 }]), null);
  near(flowAdjustedDrawdown([{ wealth: 100, flow: 100 }, { wealth: 220, flow: 100 }, { wealth: 165, flow: 0 }, { wealth: 265, flow: 100 }]), -0.25, 1e-12);
});

test("benchmark: the same instalments on the same days; a missing level is named, not filled", () => {
  const sip = [{ date: "2025-01-01", amount: 1000 }, { date: "2025-02-03", amount: 1000 }];
  const ok = sameFlowsBenchmark(sip, { "2025-01-01": 100, "2025-02-03": 125, "2026-01-01": 150 }, "2026-01-01");
  assert.ok(ok.ok);
  assert.equal(ok.wealth, 2700);
  assert.deepEqual(sameFlowsBenchmark(sip, { "2025-01-01": 100, "2026-01-01": 150 }, "2026-01-01"), { ok: false, missing: ["2025-02-03"] });
});

test("signal cycles: entry at the next open, peak before the next BUY, the last one left out of the figures", () => {
  const cal = weekdays("2026-01-01", "2026-01-14");
  const bars = cal.map((date, i) => ({ date, open: 100, high: [101, 105, 130, 110, 108, 500, 104, 103, 102, 101][i], low: 90, close: 104 }));
  const c = signalCycles(cal, bars, [cal[5], cal[0], cal[0]]);
  assert.equal(c.length, 2);
  assert.deepEqual([c[0].entryDate, c[0].status, c[0].peak, c[0].peakDate, c[0].daysToPeak, c[0].endDate], [cal[1], "complete", 130, cal[2], 1, cal[4]]);
  near(c[0].peakUpsidePct, 30); near(c[0].downsidePct, -10); near(c[0].closeReturnPct, 4);
  assert.equal(c[1].status, "open");
  const s = cycleStats(c);
  assert.equal(s.completed, 1);
  near(s.medianPeakPct, 30);
  assert.deepEqual(s.reached.map((x) => x.pct), [100, 100, 100, 100, 0, 0]);
  assert.equal(signalCycles(cal, bars, [cal[0], cal[1]])[0].status, "unmeasurable"); // the next BUY comes before any session is seen
  // a day the stock did not trade is not counted on the way to its peak
  assert.equal(signalCycles(cal, bars.filter((b) => b.date !== cal[3]), [cal[0]])[0].daysToPeak, 3);
});

/** A second calculator: takes nothing from the engine but its ledger, and works out each line again from the inputs. */
function audit(r: SimResult, bars: Record<string, SimBar[]>, cfg: SimConfig, signals: SimSignal[], calendar: string[]) {
  const fee = cfg.feeBps / 1e4;
  const px = (c: string, d: string) => bars[c].find((b) => b.date === d);
  let cash = 0, units = 0, pending = 0, sip = 0;
  let accruedTo = calendar[0];
  const shares: Record<string, number> = {}, div: Record<string, number> = {}, mark: Record<string, number> = {};
  const eq = (a: number, b: number, what: string) => assert.ok(Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(b)), `${what}: ${a} vs ${b}`);
  let i = 0;
  for (const day of r.days) {
    const gap = (Date.parse(day.date) - Date.parse(accruedTo)) / 86_400_000;
    accruedTo = day.date;
    for (; i < r.events.length && r.events[i].date === day.date; i++) {
      const e = r.events[i], c = e.code ?? "";
      assert.equal(e.n, i + 1);
      switch (e.type) {
        case "MONTHLY_SIP": cash += e.amount; sip += e.amount; break;
        case "RESERVE_BUY": assert.ok(Number.isInteger(e.quantity)); cash -= e.quantity * cfg.reservePrice * (1 + fee); units += e.quantity; break;
        case "RESERVE_SELL": assert.equal(e.quantity, Math.floor(units + 1e-9)); cash += e.quantity * cfg.reservePrice * (1 - fee); units -= e.quantity; break;
        case "RESERVE_ACCRUAL": eq(e.quantity, (units + pending) * (Math.exp((gap / 365) * Math.log(1 + cfg.reserveYield)) - 1), "accrual"); pending += e.quantity; break;
        case "RESERVE_CREDIT": assert.ok(pending - e.quantity < 0.001 + 1e-9 && pending - e.quantity > -1e-9); units += e.quantity; pending -= e.quantity; break;
        case "SIGNAL_BUY": {
          assert.ok(signals.some((s) => s.code === c && s.date === e.signalDate));
          assert.equal(calendar[calendar.indexOf(e.signalDate!) + 1], e.date);
          const cost = px(c, e.date)!.rawOpen! * (1 + fee);
          assert.ok(Number.isInteger(e.quantity) && e.quantity * cost <= e.target! + 1e-6 && (e.quantity + 1) * cost > e.target! - 1e-6, "not the most shares the budget buys");
          cash -= e.quantity * cost; shares[c] = (shares[c] ?? 0) + e.quantity; break;
        }
        case "DIVIDEND": div[c] = (div[c] ?? 0) + e.quantity * e.price; break;
        case "DIVIDEND_REINVEST": { const cost = px(c, e.date)!.rawOpen! * (1 + fee); div[c] -= e.quantity * cost; shares[c] += e.quantity; break; }
        case "SPLIT": case "BONUS": shares[c] *= e.price; if (mark[c]) mark[c] /= e.price; break;
      }
      assert.ok(cash > -1e-6 && units > -1e-9, "negative money");
      eq(e.cashAfter, cash, "cash"); eq(e.reserveUnitsAfter, units, "units"); eq(e.pendingUnitsAfter, pending, "pending units");
      if (e.sharesAfter !== undefined) eq(e.sharesAfter, shares[c], "shares");
    }
    let equity = 0;
    for (const c in shares) { const close = px(c, day.date)?.rawClose; if (close) mark[c] = close; equity += shares[c] * mark[c]; }
    if (day.wealth !== null) eq(day.wealth, equity + (units + pending) * cfg.reservePrice + cash + Object.values(div).reduce((a, b) => a + b, 0), `wealth ${day.date}`);
    eq(day.contributions, sip, "contributions");
  }
  assert.equal(i, r.events.length);
  for (const h of r.holdings) { eq(h.dividendsEarned - h.dividendReinvestment, h.dividendsPending, "dividend cash"); eq(h.shares, shares[h.code] ?? 0, "final shares"); }
}

test("300 random portfolios: every rupee and share agrees with the second calculator", () => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  let buys = 0, dividends = 0, changes = 0, skipped = 0;
  for (let run = 0; run < 300; run++) {
    const calendar = weekdays("2024-01-01", "2024-12-31").filter(() => rnd() > 0.04);
    const codes = ["A", "B", "C", "D"].slice(0, 1 + Math.floor(rnd() * 4));
    const cfg: SimConfig = { monthlySip: 1000 + Math.floor(rnd() * 40_000), sipDay: 1 + Math.floor(rnd() * 28), reserveYield: rnd() * 0.08, reservePrice: 1000, creditEveryDays: 7, feeBps: rnd() < 0.5 ? 0 : Math.floor(rnd() * 50), reinvestDividends: true };
    const bars: Record<string, SimBar[]> = {}, actions: SimAction[] = [], signals: SimSignal[] = [];
    for (const code of codes) {
      let p = 20 + rnd() * 2000;
      bars[code] = calendar.map((date, i) => {
        if (i > 5 && rnd() < 0.006) { const factor = [2, 5, 1.5][Math.floor(rnd() * 3)]; actions.push({ code, date, kind: rnd() < 0.5 ? "split" : "bonus", factor }); p /= factor; }
        if (rnd() < 0.02) actions.push({ code, date, kind: "dividend", dps: p * rnd() * 0.05 });
        if (rnd() < 0.04) signals.push({ code, date });
        const open = p * (0.98 + rnd() * 0.04); p *= 0.97 + rnd() * 0.062;
        return { date, rawOpen: rnd() < 0.03 ? null : Math.round(open * 100) / 100, rawClose: rnd() < 0.02 ? null : Math.round(p * 100) / 100 };
      });
    }
    const input = { calendar, bars, actions, signals, codes, start: calendar[0], end: calendar.at(-1)!, config: cfg };
    const r = simulateWealth(input);
    audit(r, bars, cfg, signals, calendar);
    assert.deepEqual(simulateWealth({ ...input, signals: [...signals].reverse().concat(signals), actions: [...actions].reverse() }).wealth?.toFixed(4), r.wealth?.toFixed(4)); // order and repeats of the feed change nothing
    buys += r.executedBuys; dividends += of(r, "DIVIDEND_REINVEST").length; changes += of(r, "SPLIT").length + of(r, "BONUS").length; skipped += of(r, "SIGNAL_SKIPPED").length;
  }
  assert.ok(buys > 1000 && dividends > 100 && changes > 100 && skipped > 20, `too little was exercised: ${[buys, dividends, changes, skipped]}`);
});
