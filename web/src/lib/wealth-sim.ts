// Wealth Creation simulator (owner's specification v1.1, 22 Dec 2026): a monthly SIP waits in a simulated reserve and buys
// stocks on BUY signals that come from outside. It holds no signal rule. Pure: no reads, no clock. Dates are YYYY-MM-DD.

export interface SimBar {
  date: string;
  /** Unadjusted prices: the only ones cash is spent or valued at. Null = no valid quote that session. */
  rawOpen: number | null;
  rawClose: number | null;
}

export interface SimAction {
  code: string;
  /** Ex-date. */
  date: string;
  kind: "bonus" | "split" | "dividend";
  /** Shares multiplier of a bonus (1 + a/b) or split (old face value / new face value). */
  factor?: number;
  /** Unadjusted dividend per share. */
  dps?: number;
}

export interface SimSignal {
  code: string;
  date: string;
}

export interface SimConfig {
  monthlySip: number;
  sipDay: number;
  /** Effective annual yield of the reserve, 0.04 = 4%. */
  reserveYield: number;
  reservePrice: number;
  creditEveryDays: number;
  /** One-way cost in basis points. */
  feeBps: number;
  reinvestDividends: boolean;
}

export const DEFAULT_SIM_CONFIG: SimConfig = {
  monthlySip: 10_000, sipDay: 1, reserveYield: 0.04, reservePrice: 1000, creditEveryDays: 7, feeBps: 0, reinvestDividends: true,
};

export type SimEventType =
  | "MONTHLY_SIP" | "RESERVE_BUY" | "RESERVE_SELL" | "RESERVE_ACCRUAL" | "RESERVE_CREDIT"
  | "SIGNAL_BUY" | "SIGNAL_SKIPPED" | "DIVIDEND" | "DIVIDEND_REINVEST" | "REINVEST_PENDING" | "SPLIT" | "BONUS";

export interface SimEvent {
  n: number;
  date: string;
  type: SimEventType;
  code: string | null;
  quantity: number;
  /** Execution price, share multiplier or dividend per share, by type. */
  price: number;
  /** Rupees moved, without fees; for reserve accruals and credits a bookkeeping value, never cash. */
  amount: number;
  fee: number;
  signalDate?: string;
  /** Equal budget of the stock on its execution day. */
  target?: number;
  sharesBefore?: number;
  sharesAfter?: number;
  note?: string;
  /** The corporate action's own ex-date (its event may fall on the next session). */
  exDate?: string;
  /** The dividend ex-dates that set off this reinvestment. */
  exDates?: string[];
  /** The stock's dividend cash not yet reinvested, after this event. */
  dividendsAfter?: number;
  cashAfter: number;
  reserveUnitsAfter: number;
  pendingUnitsAfter: number;
}

export interface SimDay {
  date: string;
  contributions: number;
  equity: number | null;
  reserve: number;
  cash: number;
  pendingDividends: number;
  /** Null when a held stock has never had a valid close: a missing mark is not replaced by a guess. */
  wealth: number | null;
  flow: number;
  stale: string[];
}

export interface SimHolding {
  code: string;
  shares: number;
  mark: number | null;
  markDate: string | null;
  stale: boolean;
  value: number | null;
  signalInvestment: number;
  dividendReinvestment: number;
  dividendsEarned: number;
  dividendsPending: number;
}

export interface SimResult {
  days: SimDay[];
  events: SimEvent[];
  holdings: SimHolding[];
  contributions: number;
  instalments: number;
  wealth: number | null;
  profit: number | null;
  xirr: number | null;
  maxDrawdown: number | null;
  deployedOnSignals: number;
  executedBuys: number;
  /** Whole reserve units at the unit price plus free cash, before costs. */
  deployable: number;
}

const DAY = 86_400_000;
const dayNo = (d: string) => Math.round(Date.parse(`${d}T00:00:00Z`) / DAY);
/** Floor that forgives binary rounding: 4000/40 may be stored as 99.99999999999999. */
const whole = (x: number) => Math.floor(x + 1e-9);
const valid = (x: number | null | undefined): x is number => typeof x === "number" && Number.isFinite(x) && x > 0;

/** Reserve units earned over `days` calendar days: units × ((1 + yearly yield)^(days/365) − 1). */
export function reserveAccrual(units: number, annualYield: number, days: number): number {
  return units * ((1 + annualYield) ** (days / 365) - 1);
}

/** The session of each month's instalment: the first on or after `sipDay`, inside the month and the sessions given. */
export function sipDates(sessions: string[], sipDay: number): string[] {
  const out: string[] = [];
  for (const d of sessions) {
    if (Number(d.slice(8)) >= sipDay && out[out.length - 1]?.slice(0, 7) !== d.slice(0, 7)) out.push(d);
  }
  return out;
}

/**
 * Runs the plan from `start` to `end` inclusive. `calendar` = every market session, oldest first; `bars` = each stock's
 * quotes by code. A signal is acted on at the next session's open only; with no valid open it is skipped and logged.
 */
export function simulateWealth(input: {
  calendar: string[];
  bars: Record<string, SimBar[]>;
  actions: SimAction[];
  signals: SimSignal[];
  codes: string[];
  start: string;
  end: string;
  config?: Partial<SimConfig>;
}): SimResult {
  const cfg = { ...DEFAULT_SIM_CONFIG, ...input.config };
  if (input.start > input.end) throw new Error("The start date is after the end date.");
  if (!(cfg.monthlySip > 0)) throw new Error("The monthly SIP must be more than zero.");
  if (!(cfg.sipDay >= 1 && cfg.sipDay <= 31) || !(cfg.reservePrice > 0) || !(cfg.creditEveryDays >= 1) || !(cfg.feeBps >= 0) || !(cfg.reserveYield >= 0))
    throw new Error("A setting is out of range.");
  const fee = cfg.feeBps / 10_000;
  const codes = [...new Set(input.codes)];
  const picked = new Set(codes);
  const sessions = input.calendar.filter((d) => d >= input.start && d <= input.end);
  const sip = new Set(sipDates(sessions, cfg.sipDay));

  const quotes = new Map(codes.map((c) => [c, new Map((input.bars[c] ?? []).map((b) => [b.date, b]))]));
  // Next-session execution. A Map keeps one BUY per stock per day however often the feed repeats it.
  const buys = new Map<string, Map<string, string>>();
  for (const s of [...input.signals].sort((a, b) => a.date.localeCompare(b.date))) {
    if (!picked.has(s.code) || s.date < input.start) continue;
    const next = sessions.find((d) => d > s.date);
    if (!next) continue;
    if (!buys.has(next)) buys.set(next, new Map());
    if (!buys.get(next)!.has(s.code)) buys.get(next)!.set(s.code, s.date);
  }
  // Dividends use the shares held before any same-day change; a split comes before a bonus.
  const rank = { dividend: 0, split: 1, bonus: 2 } as const;
  const actions = input.actions
    .filter((a) => picked.has(a.code) && a.date >= input.start && a.date <= input.end)
    .sort((a, b) => a.date.localeCompare(b.date) || rank[a.kind] - rank[b.kind]);

  let cash = 0;
  let held = 0;
  let pendingUnits = 0;
  let contributions = 0;
  let lastDay: number | null = null;
  let lastCredit: number | null = null;
  let nextAction = 0;
  const events: SimEvent[] = [];
  const days: SimDay[] = [];
  const flows: { date: string; amount: number }[] = [];
  type Pos = SimHolding & { reinvestDue: string[] };
  const pos = new Map<string, Pos>();
  const position = (code: string): Pos => {
    let p = pos.get(code);
    if (!p) {
      p = { code, shares: 0, mark: null, markDate: null, stale: false, value: null, signalInvestment: 0, dividendReinvestment: 0, dividendsEarned: 0, dividendsPending: 0, reinvestDue: [] };
      pos.set(code, p);
    }
    return p;
  };

  for (const date of sessions) {
    const log = (type: SimEventType, e: Partial<SimEvent>) =>
      events.push({ n: events.length + 1, date, type, code: null, quantity: 0, price: 0, amount: 0, fee: 0, ...e, cashAfter: cash, reserveUnitsAfter: held, pendingUnitsAfter: pendingUnits });
    const park = () => {
      const units = whole(cash / (cfg.reservePrice * (1 + fee)));
      if (units < 1) return;
      const amount = units * cfg.reservePrice;
      cash = Math.max(0, cash - amount * (1 + fee));
      held += units;
      log("RESERVE_BUY", { quantity: units, price: cfg.reservePrice, amount, fee: amount * fee });
    };
    const today = dayNo(date);

    // 1. Reserve yield, then the credit when its interval has passed.
    if (lastDay !== null && held + pendingUnits > 0) {
      const units = reserveAccrual(held + pendingUnits, cfg.reserveYield, today - lastDay);
      pendingUnits += units;
      if (units > 0) log("RESERVE_ACCRUAL", { quantity: units, price: cfg.reservePrice, amount: units * cfg.reservePrice });
    }
    lastDay = today;
    lastCredit ??= today;
    if (today - lastCredit >= cfg.creditEveryDays) {
      const units = whole(pendingUnits * 1000) / 1000;
      if (units > 0) {
        pendingUnits = Math.max(0, pendingUnits - units);
        held += units;
        log("RESERVE_CREDIT", { quantity: units, price: cfg.reservePrice, amount: units * cfg.reservePrice });
      }
      lastCredit = today;
    }

    // 2. Corporate actions, before anything is bought today. An ex-date without a session is handled at the next one.
    const creditedToday = new Map<string, number>();
    let exDate = "";
    let before = new Map<string, number>();
    for (; nextAction < actions.length && actions[nextAction].date <= date; nextAction++) {
      const a = actions[nextAction];
      if (a.date !== exDate) {
        exDate = a.date;
        before = new Map([...pos].map(([c, p]) => [c, p.shares]));
      }
      const p = pos.get(a.code);
      if (!p || p.shares <= 0) continue;
      if (a.kind === "dividend") {
        if (!valid(a.dps)) throw new Error(`Dividend of ${a.code} on ${a.date} has no amount.`);
        const eligible = before.get(a.code) ?? 0;
        const credit = eligible * a.dps;
        p.dividendsEarned += credit;
        p.dividendsPending += credit;
        // "The next session after the ex-date": today already is that session when the ex-date had none.
        if (cfg.reinvestDividends && !p.reinvestDue.includes(a.date)) p.reinvestDue.push(a.date);
        if (a.date === date) creditedToday.set(a.code, (creditedToday.get(a.code) ?? 0) + credit);
        log("DIVIDEND", { code: a.code, quantity: eligible, price: a.dps, amount: credit, sharesBefore: p.shares, sharesAfter: p.shares, exDate: a.date, dividendsAfter: p.dividendsPending });
      } else {
        if (!valid(a.factor)) throw new Error(`${a.kind} of ${a.code} on ${a.date} has no factor.`);
        const was = p.shares;
        p.shares = was * a.factor;
        if (p.mark !== null) p.mark /= a.factor; // an old mark must not value the new number of shares
        log(a.kind === "split" ? "SPLIT" : "BONUS", { code: a.code, quantity: p.shares - was, price: a.factor, sharesBefore: was, sharesAfter: p.shares, exDate: a.date, dividendsAfter: p.dividendsPending });
      }
    }

    // 3. The month's instalment, parked at once; then dividends of earlier sessions buy their own stock.
    let flow = 0;
    if (sip.has(date)) {
      flow = cfg.monthlySip;
      cash += flow;
      contributions += flow;
      flows.push({ date, amount: -flow });
      log("MONTHLY_SIP", { amount: flow });
      park();
    }
    for (const p of pos.values()) {
      const exDates = p.reinvestDue.filter((d) => d < date);
      if (!exDates.length) continue;
      p.reinvestDue = p.reinvestDue.filter((d) => d >= date); // one attempt; what is left waits for the next dividend
      const usable = p.dividendsPending - (creditedToday.get(p.code) ?? 0);
      const open = quotes.get(p.code)!.get(date)?.rawOpen;
      const qty = valid(open) ? whole(usable / (open * (1 + fee))) : 0;
      if (!valid(open) || qty < 1) {
        log("REINVEST_PENDING", { code: p.code, amount: usable, sharesBefore: p.shares, sharesAfter: p.shares, exDates, dividendsAfter: p.dividendsPending, note: valid(open) ? "Not enough for one share" : "No valid opening price" });
        continue;
      }
      const was = p.shares;
      const amount = qty * open;
      p.shares += qty;
      p.dividendsPending = Math.max(0, p.dividendsPending - amount * (1 + fee));
      p.dividendReinvestment += amount * (1 + fee);
      log("DIVIDEND_REINVEST", { code: p.code, quantity: qty, price: open, amount, fee: amount * fee, sharesBefore: was, sharesAfter: p.shares, exDates, dividendsAfter: p.dividendsPending });
    }

    // 4. Signals: every executable one gets the same share of all the money that can be used.
    const ready: { code: string; signalDate: string; open: number }[] = [];
    for (const [code, signalDate] of buys.get(date) ?? []) {
      const open = quotes.get(code)!.get(date)?.rawOpen;
      if (valid(open)) ready.push({ code, signalDate, open });
      else log("SIGNAL_SKIPPED", { code, signalDate, note: "No valid opening price" });
    }
    if (ready.length) {
      const units = whole(held);
      if (units > 0) {
        const amount = units * cfg.reservePrice;
        held = Math.max(0, held - units);
        cash += amount * (1 - fee);
        log("RESERVE_SELL", { quantity: units, price: cfg.reservePrice, amount, fee: amount * fee });
      }
      const target = cash / ready.length;
      for (const { code, signalDate, open } of ready) {
        const qty = whole(target / (open * (1 + fee)));
        if (qty < 1) {
          log("SIGNAL_SKIPPED", { code, signalDate, target, price: open, note: "Not enough for one share" });
          continue;
        }
        const p = position(code);
        const was = p.shares;
        const amount = qty * open;
        cash = Math.max(0, cash - amount * (1 + fee));
        p.shares += qty;
        p.signalInvestment += amount * (1 + fee);
        log("SIGNAL_BUY", { code, signalDate, target, quantity: qty, price: open, amount, fee: amount * fee, sharesBefore: was, sharesAfter: p.shares, dividendsAfter: p.dividendsPending });
      }
      park();
    }

    // 5. Value everything at the unadjusted close.
    let equity: number | null = 0;
    const stale: string[] = [];
    for (const p of pos.values()) {
      const close = quotes.get(p.code)!.get(date)?.rawClose;
      p.stale = !valid(close);
      if (valid(close)) {
        p.mark = close;
        p.markDate = date;
      } else if (p.shares > 0) stale.push(p.code);
      p.value = p.shares === 0 ? 0 : p.mark === null ? null : p.shares * p.mark;
      equity = equity === null || p.value === null ? null : equity + p.value;
    }
    const reserve = (held + pendingUnits) * cfg.reservePrice;
    const pendingDividends = [...pos.values()].reduce((a, p) => a + p.dividendsPending, 0);
    days.push({ date, contributions, equity, reserve, cash, pendingDividends, wealth: equity === null ? null : equity + reserve + cash + pendingDividends, flow, stale });
  }

  const last = days[days.length - 1];
  const wealth = last?.wealth ?? null;
  const holdings = [...pos.values()].map((p): SimHolding => ({
    code: p.code, shares: p.shares, mark: p.mark, markDate: p.markDate, stale: p.stale, value: p.value, signalInvestment: p.signalInvestment,
    dividendReinvestment: p.dividendReinvestment, dividendsEarned: p.dividendsEarned, dividendsPending: p.dividendsPending,
  }));
  return {
    days, events, holdings, contributions, instalments: flows.length, wealth,
    profit: wealth === null ? null : wealth - contributions,
    xirr: wealth === null ? null : xirr([...flows, { date: last.date, amount: wealth }]),
    maxDrawdown: flowAdjustedDrawdown(days),
    deployedOnSignals: holdings.reduce((a, h) => a + h.signalInvestment, 0),
    executedBuys: events.filter((e) => e.type === "SIGNAL_BUY").length,
    deployable: whole(held) * cfg.reservePrice + cash,
  };
}

/** Yearly rate that brings dated flows to zero (days/365), or null when no rate does. */
export function xirr(flows: { date: string; amount: number }[]): number | null {
  if (!flows.some((f) => f.amount > 0) || !flows.some((f) => f.amount < 0)) return null;
  const t0 = Math.min(...flows.map((f) => dayNo(f.date)));
  if (flows.every((f) => dayNo(f.date) === t0)) return null;
  const npv = (r: number) => flows.reduce((a, f) => a + f.amount / (1 + r) ** ((dayNo(f.date) - t0) / 365), 0);
  let lo = -0.9999;
  let hi = 1;
  while (npv(lo) > 0 === npv(hi) > 0) if ((hi *= 2) > 1e6) return null;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    if (npv(lo) > 0 === npv(mid) > 0) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/** Worst fall from a peak of the chained daily returns, each without that day's fresh money. Negative or 0. */
export function flowAdjustedDrawdown(days: Pick<SimDay, "wealth" | "flow">[]): number | null {
  if (!days.length || days.some((d) => d.wealth === null)) return null;
  let level = 1;
  let peak = 1;
  let worst = 0;
  for (let i = 1; i < days.length; i++) {
    const prior = days[i - 1].wealth!;
    if (prior > 0) level *= (days[i].wealth! - days[i].flow) / prior;
    peak = Math.max(peak, level);
    worst = Math.min(worst, level / peak - 1);
  }
  return worst;
}

/** The same instalments in a total-return index or fund. A missing level is an error, never filled in. */
export function sameFlowsBenchmark(instalments: { date: string; amount: number }[], levels: Record<string, number>, end: string) {
  const missing = [...instalments.map((f) => f.date), end].filter((d) => !valid(levels[d]));
  if (missing.length) return { ok: false as const, missing };
  const wealth = instalments.reduce((a, f) => a + f.amount / levels[f.date], 0) * levels[end];
  return { ok: true as const, wealth, xirr: xirr([...instalments.map((f) => ({ date: f.date, amount: -f.amount })), { date: end, amount: wealth }]) };
}

export interface AdjustedBar {
  date: string;
  open: number | null;
  high: number;
  low: number;
  close: number;
}

export interface SignalCycle {
  signalDate: string;
  entryDate: string | null;
  entry: number | null;
  /** complete = ended by the next BUY; open = the last, still running; the others cannot be measured. */
  status: "complete" | "open" | "no_entry" | "unmeasurable";
  peak: number | null;
  peakDate: string | null;
  peakUpsidePct: number | null;
  /** Sessions the stock itself traded after the entry session (a peak on the entry day = 0); a day it did not trade is not counted. */
  daysToPeak: number | null;
  downsidePct: number | null;
  closeReturnPct: number | null;
  endDate: string | null;
}

/** What followed each BUY of one stock, on adjusted prices: next session's open to the last session before the next BUY. */
export function signalCycles(calendar: string[], bars: AdjustedBar[], signalDates: string[]): SignalCycle[] {
  const byDate = new Map(bars.map((b) => [b.date, b]));
  const dates = [...new Set(signalDates)].sort();
  return dates.map((signalDate, i): SignalCycle => {
    const next = dates[i + 1];
    const entryDate = calendar.find((d) => d > signalDate) ?? null;
    const entry = entryDate ? (byDate.get(entryDate)?.open ?? null) : null;
    const none = { peak: null, peakDate: null, peakUpsidePct: null, daysToPeak: null, downsidePct: null, closeReturnPct: null, endDate: null };
    if (!entryDate || !valid(entry)) return { signalDate, entryDate, entry: null, status: "no_entry", ...none };
    const span = calendar.filter((d) => d >= entryDate && (next === undefined || d < next));
    const seen = span.map((d) => byDate.get(d)).filter((b): b is AdjustedBar => b !== undefined);
    if (!seen.length) return { signalDate, entryDate, entry, status: "unmeasurable", ...none };
    const top = seen.reduce((a, b) => (b.high > a.high ? b : a));
    const last = seen[seen.length - 1];
    const pct = (x: number) => (x / entry - 1) * 100;
    return {
      signalDate, entryDate, entry, status: next === undefined ? "open" : "complete", peak: top.high, peakDate: top.date, peakUpsidePct: pct(top.high),
      daysToPeak: seen.indexOf(top), downsidePct: pct(Math.min(...seen.map((b) => b.low))), closeReturnPct: pct(last.close), endDate: last.date,
    };
  });
}

export const CYCLE_TARGETS = [5, 10, 20, 30, 50, 100] as const;

/** Completed, measurable cycles only: how many there are, their median peak and the share that reached each target. */
export function cycleStats(cycles: SignalCycle[]) {
  const peaks = cycles.filter((c) => c.status === "complete").map((c) => c.peakUpsidePct!).sort((a, b) => a - b);
  const n = peaks.length;
  return {
    completed: n,
    medianPeakPct: n ? (peaks[(n - 1) >> 1] + peaks[n >> 1]) / 2 : null,
    reached: CYCLE_TARGETS.map((target) => ({ target, pct: n ? (peaks.filter((p) => p >= target - 1e-9).length / n) * 100 : null })),
  };
}
