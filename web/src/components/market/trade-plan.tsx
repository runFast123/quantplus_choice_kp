"use client";

import { useMemo, useState } from "react";
import clsx from "clsx";
import {
  BellIcon,
  CalculatorIcon,
  CheckIcon,
  CrosshairIcon,
  ShieldCheckIcon,
  TargetIcon,
  TrendUpIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react";
import { quickArmAlert } from "@/app/app/alerts/actions";
import { price } from "@/lib/format";
import {
  calculatePositionSize,
  calculateTradePlan,
  evaluateSentiment,
} from "@/lib/trade-plan";
import { PULSE_LEVELS } from "@/lib/signal-words";

export interface TradePlanProps {
  symbol?: string;
  lastPrice: number;
  rsi?: number | null;
  sma20?: number | null;
  sma50?: number | null;
  signalEntry?: number | null;
  signalStop?: number | null;
  /** What the three levels are called (ADR-082: a rule's milestones, or the Pulse levels; never "targets"). */
  levelNames?: readonly [string, string, string];
  /** Show the "Alert" buttons on each level (off while the Alerts page is hidden). */
  alerts?: boolean;
}

export function TradePlan({
  symbol,
  lastPrice,
  rsi,
  sma20,
  sma50,
  signalEntry,
  signalStop,
  levelNames = PULSE_LEVELS,
  alerts = false,
}: TradePlanProps) {
  // Determine baseline entry and stop reference
  const baseEntry = signalEntry ?? lastPrice;
  const defaultStop =
    signalStop ??
    (sma20 && sma20 < baseEntry
      ? sma20
      : sma50 && sma50 < baseEntry
        ? sma50
        : Number((baseEntry * 0.95).toFixed(2)));

  const [capital, setCapital] = useState<number>(100000);
  const [riskPct, setRiskPct] = useState<number>(1.0);
  const [customEntry, setCustomEntry] = useState<number>(baseEntry);
  const [customStop, setCustomStop] = useState<number>(defaultStop);
  const [isCalculatorOpen, setIsCalculatorOpen] = useState(false);
  const [prevSymbol, setPrevSymbol] = useState(symbol);

  // Sync state if symbol changes
  if (symbol !== prevSymbol) {
    setPrevSymbol(symbol);
    setCustomEntry(baseEntry);
    setCustomStop(defaultStop);
  }

  const [alertStatus, setAlertStatus] = useState<
    Record<string, { loading?: boolean; ok?: boolean; msg?: string }>
  >({});

  const handleArmAlert = async (key: string, condition: "above" | "below", targetPrice: number) => {
    if (!symbol) return;
    setAlertStatus((prev) => ({ ...prev, [key]: { loading: true } }));
    try {
      const res = await quickArmAlert(symbol, condition, targetPrice);
      if (res?.ok) {
        setAlertStatus((prev) => ({
          ...prev,
          [key]: { loading: false, ok: true, msg: "Armed" },
        }));
        setTimeout(() => {
          setAlertStatus((prev) => {
            const next = { ...prev };
            delete next[key];
            return next;
          });
        }, 3000);
      } else {
        setAlertStatus((prev) => ({
          ...prev,
          [key]: { loading: false, ok: false, msg: res?.error || "Failed" },
        }));
        setTimeout(() => {
          setAlertStatus((prev) => {
            const next = { ...prev };
            delete next[key];
            return next;
          });
        }, 4000);
      }
    } catch {
      setAlertStatus((prev) => ({
        ...prev,
        [key]: { loading: false, ok: false, msg: "Failed" },
      }));
      setTimeout(() => {
        setAlertStatus((prev) => {
          const next = { ...prev };
          delete next[key];
          return next;
        });
      }, 3000);
    }
  };

  // Trade Plan Mathematical Calculations (PDF §5: 0.75R, 2.0R, 3.0R)
  const plan = useMemo(
    () =>
      calculateTradePlan({
        entry: Number(customEntry) || lastPrice,
        stop: Number(customStop) || (Number(customEntry) || lastPrice) * 0.95,
        lastPrice,
      }),
    [customEntry, customStop, lastPrice],
  );

  // Position Sizing with Strict Capital Ceiling (Fixes PDF §13 Issue #6)
  const sizing = useMemo(
    () =>
      calculatePositionSize({
        capital: Math.max(1000, Number(capital) || 100000),
        riskPct: Math.max(0.1, Math.min(10, Number(riskPct) || 1.0)),
        entry: plan.entry,
        stop: plan.stop,
      }),
    [capital, riskPct, plan.entry, plan.stop],
  );

  // Sentiment Exhaustion Stage (PDF §6: Quantum Audit / Sentiment Exhaustion Nodes)
  const sentiment = useMemo(() => evaluateSentiment(rsi), [rsi]);

  return (
    <div className="flex flex-col gap-4">
      {/* The stop and the three levels */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <div
          className={clsx(
            "rounded-md border p-3 transition-colors",
            lastPrice <= plan.stop ? "border-loss/60 bg-loss-soft/30" : "border-border bg-card",
          )}
        >
          <div className="flex items-center justify-between gap-2 whitespace-nowrap">
            <div className="flex items-center gap-1.5 text-loss">
              <WarningCircleIcon size={14} aria-hidden />
              <span className="eyebrow text-loss">Stop loss</span>
            </div>
            <div className="flex items-center gap-1.5">
              {lastPrice <= plan.stop && (
                <span className="rounded bg-loss-soft px-1.5 py-0.5 text-[10px] font-semibold text-loss uppercase">
                  Breached
                </span>
              )}
              {alerts && symbol && (
                <button
                  type="button"
                  disabled={alertStatus["stop"]?.loading}
                  onClick={() => handleArmAlert("stop", "below", plan.stop)}
                  title={alertStatus["stop"]?.msg || `Set price alert below ₹${price(plan.stop)}`}
                  className={clsx(
                    "inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] font-medium transition-colors",
                    alertStatus["stop"]?.ok
                      ? "bg-gain-soft text-gain"
                      : alertStatus["stop"]?.msg
                        ? "bg-loss-soft text-loss"
                        : "text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground",
                  )}
                >
                  {alertStatus["stop"]?.ok ? (
                    <>
                      <CheckIcon size={12} weight="bold" aria-hidden />
                      <span>Armed</span>
                    </>
                  ) : alertStatus["stop"]?.msg ? (
                    <span className="truncate max-w-[70px]">{alertStatus["stop"].msg}</span>
                  ) : (
                    <>
                      <BellIcon size={12} aria-hidden />
                      <span>Alert</span>
                    </>
                  )}
                </button>
              )}
            </div>
          </div>
          <p className="num mt-1 text-[16px] font-medium text-foreground">
            ₹{price(plan.stop)}
          </p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            −{plan.riskPercent.toFixed(1)}%
          </p>
        </div>

        <div
          className={clsx(
            "rounded-md border p-3 transition-colors",
            lastPrice >= plan.t1 ? "border-gain/60 bg-gain-soft/30" : "border-border bg-card",
          )}
        >
          <div className="flex items-center justify-between gap-2 whitespace-nowrap">
            <div className="flex items-center gap-1.5 text-muted-foreground">
              <CrosshairIcon size={14} aria-hidden />
              <span className="eyebrow">{levelNames[0]}</span>
            </div>
            <div className="flex items-center gap-1.5">
              {lastPrice >= plan.t1 && (
                <span className="rounded bg-gain-soft px-1.5 py-0.5 text-[10px] font-semibold text-gain uppercase">
                  Hit
                </span>
              )}
              {alerts && symbol && (
                <button
                  type="button"
                  disabled={alertStatus["t1"]?.loading}
                  onClick={() => handleArmAlert("t1", "above", plan.t1)}
                  title={alertStatus["t1"]?.msg || `Set price alert above ₹${price(plan.t1)}`}
                  className={clsx(
                    "inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] font-medium transition-colors",
                    alertStatus["t1"]?.ok
                      ? "bg-gain-soft text-gain"
                      : alertStatus["t1"]?.msg
                        ? "bg-loss-soft text-loss"
                        : "text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground",
                  )}
                >
                  {alertStatus["t1"]?.ok ? (
                    <>
                      <CheckIcon size={12} weight="bold" aria-hidden />
                      <span>Armed</span>
                    </>
                  ) : alertStatus["t1"]?.msg ? (
                    <span className="truncate max-w-[70px]">{alertStatus["t1"].msg}</span>
                  ) : (
                    <>
                      <BellIcon size={12} aria-hidden />
                      <span>Alert</span>
                    </>
                  )}
                </button>
              )}
            </div>
          </div>
          <p className="num mt-1 text-[16px] font-medium text-foreground">
            ₹{price(plan.t1)}
          </p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            +{(plan.riskPercent * 0.75).toFixed(1)}%
          </p>
        </div>

        <div
          className={clsx(
            "rounded-md border p-3 transition-colors",
            lastPrice >= plan.t2 ? "border-gain/60 bg-gain-soft/30" : "border-border bg-card",
          )}
        >
          <div className="flex items-center justify-between gap-2 whitespace-nowrap">
            <div className="flex items-center gap-1.5 text-gain">
              <TargetIcon size={14} aria-hidden />
              <span className="eyebrow text-gain">{levelNames[1]}</span>
            </div>
            <div className="flex items-center gap-1.5">
              {lastPrice >= plan.t2 && (
                <span className="rounded bg-gain-soft px-1.5 py-0.5 text-[10px] font-semibold text-gain uppercase">
                  Hit
                </span>
              )}
              {alerts && symbol && (
                <button
                  type="button"
                  disabled={alertStatus["t2"]?.loading}
                  onClick={() => handleArmAlert("t2", "above", plan.t2)}
                  title={alertStatus["t2"]?.msg || `Set price alert above ₹${price(plan.t2)}`}
                  className={clsx(
                    "inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] font-medium transition-colors",
                    alertStatus["t2"]?.ok
                      ? "bg-gain-soft text-gain"
                      : alertStatus["t2"]?.msg
                        ? "bg-loss-soft text-loss"
                        : "text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground",
                  )}
                >
                  {alertStatus["t2"]?.ok ? (
                    <>
                      <CheckIcon size={12} weight="bold" aria-hidden />
                      <span>Armed</span>
                    </>
                  ) : alertStatus["t2"]?.msg ? (
                    <span className="truncate max-w-[70px]">{alertStatus["t2"].msg}</span>
                  ) : (
                    <>
                      <BellIcon size={12} aria-hidden />
                      <span>Alert</span>
                    </>
                  )}
                </button>
              )}
            </div>
          </div>
          <p className="num mt-1 text-[16px] font-medium text-gain">
            ₹{price(plan.t2)}
          </p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            +{(plan.riskPercent * 2.0).toFixed(1)}%
          </p>
        </div>

        <div
          className={clsx(
            "rounded-md border p-3 transition-colors",
            lastPrice >= plan.t3 ? "border-gain/60 bg-gain-soft/30" : "border-border bg-card",
          )}
        >
          <div className="flex items-center justify-between gap-2 whitespace-nowrap">
            <div className="flex items-center gap-1.5 text-gain">
              <TrendUpIcon size={14} aria-hidden />
              <span className="eyebrow text-gain">{levelNames[2]}</span>
            </div>
            <div className="flex items-center gap-1.5">
              {lastPrice >= plan.t3 && (
                <span className="rounded bg-gain-soft px-1.5 py-0.5 text-[10px] font-semibold text-gain uppercase">
                  Hit
                </span>
              )}
              {alerts && symbol && (
                <button
                  type="button"
                  disabled={alertStatus["t3"]?.loading}
                  onClick={() => handleArmAlert("t3", "above", plan.t3)}
                  title={alertStatus["t3"]?.msg || `Set price alert above ₹${price(plan.t3)}`}
                  className={clsx(
                    "inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] font-medium transition-colors",
                    alertStatus["t3"]?.ok
                      ? "bg-gain-soft text-gain"
                      : alertStatus["t3"]?.msg
                        ? "bg-loss-soft text-loss"
                        : "text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground",
                  )}
                >
                  {alertStatus["t3"]?.ok ? (
                    <>
                      <CheckIcon size={12} weight="bold" aria-hidden />
                      <span>Armed</span>
                    </>
                  ) : alertStatus["t3"]?.msg ? (
                    <span className="truncate max-w-[70px]">{alertStatus["t3"].msg}</span>
                  ) : (
                    <>
                      <BellIcon size={12} aria-hidden />
                      <span>Alert</span>
                    </>
                  )}
                </button>
              )}
            </div>
          </div>
          <p className="num mt-1 text-[16px] font-medium text-gain">
            ₹{price(plan.t3)}
          </p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            +{(plan.riskPercent * 3.0).toFixed(1)}%
          </p>
        </div>
      </div>

      {/* How stretched the price is (RSI zone, in plain words) */}
      {sentiment && (
        <div className="flex flex-col gap-1.5 rounded-md border border-border bg-card/60 p-3">
          <div className="flex items-center justify-between text-[12px]">
            <div className="flex items-center gap-2">
              <span className="eyebrow">Price mood</span>
              <span
                className={clsx(
                  "rounded px-1.5 py-0.5 text-[11px] font-medium uppercase",
                  sentiment.tone === "gain"
                    ? "bg-gain-soft text-gain"
                    : sentiment.tone === "loss"
                      ? "bg-loss-soft text-loss"
                      : "bg-muted text-foreground",
                )}
              >
                {sentiment.label}
              </span>
            </div>
            {rsi != null && (
              <span className="num text-muted-foreground">
                RSI 14: <strong className="text-foreground">{rsi.toFixed(1)}</strong>
              </span>
            )}
          </div>
          <p className="text-[12px] text-muted-foreground">{sentiment.sub}</p>
        </div>
      )}

      {/* Toggle Position Calculator */}
      <div className="rounded-md border border-border bg-card">
        <button
          type="button"
          onClick={() => setIsCalculatorOpen(!isCalculatorOpen)}
          className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-[13px] font-medium transition-colors hover:bg-foreground/[0.03]"
        >
          <span className="flex items-center gap-2 text-foreground">
            <CalculatorIcon size={16} className="text-muted-foreground" aria-hidden />
            Position sizing calculator {symbol ? `· ${symbol}` : ""}
          </span>
          <span className="text-[12px] text-muted-foreground">
            {isCalculatorOpen ? "Hide" : "Calculate sizing"}
          </span>
        </button>

        {isCalculatorOpen && (
          <div className="border-t border-border p-3.5 animate-fadeIn space-y-4">
            {/* Quick Capital & Risk Presets */}
            <div className="flex flex-wrap items-center justify-between gap-3 bg-muted/20 p-2.5 rounded-md border border-border/70">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="eyebrow mr-1">Capital:</span>
                {[25000, 50000, 100000, 250000, 500000].map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setCapital(c)}
                    className={clsx(
                      "num rounded px-2 py-0.5 text-[11px] font-medium transition-colors",
                      capital === c
                        ? "bg-foreground text-background"
                        : "bg-card border border-border text-muted-foreground hover:text-foreground hover:border-foreground/40",
                    )}
                  >
                    ₹{(c / 1000).toFixed(0)}k
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <span className="eyebrow mr-1">Risk:</span>
                {[0.5, 1.0, 1.5, 2.0].map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setRiskPct(r)}
                    className={clsx(
                      "num rounded px-2 py-0.5 text-[11px] font-medium transition-colors",
                      riskPct === r
                        ? "bg-foreground text-background"
                        : "bg-card border border-border text-muted-foreground hover:text-foreground hover:border-foreground/40",
                    )}
                  >
                    {r.toFixed(1)}%
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    setCustomEntry(baseEntry);
                    setCustomStop(defaultStop);
                    setCapital(100000);
                    setRiskPct(1.0);
                  }}
                  className="text-[11px] text-muted-foreground underline underline-offset-2 ml-1 hover:text-foreground"
                >
                  Reset
                </button>
              </div>
            </div>

            {/* Inputs Grid */}
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <label className="flex flex-col gap-1">
                <span className="eyebrow">Account Capital (₹)</span>
                <input
                  type="number"
                  min="1000"
                  step="5000"
                  value={capital}
                  onChange={(e) => setCapital(Number(e.target.value) || 0)}
                  className="num h-9 w-full rounded-md border border-input bg-card px-2.5 text-[13px] text-foreground focus:border-foreground focus:outline-none"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="eyebrow">Risk Per Trade (%)</span>
                <input
                  type="number"
                  min="0.1"
                  max="10"
                  step="0.5"
                  value={riskPct}
                  onChange={(e) => setRiskPct(Number(e.target.value) || 0)}
                  className="num h-9 w-full rounded-md border border-input bg-card px-2.5 text-[13px] text-foreground focus:border-foreground focus:outline-none"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="eyebrow">Entry Price (₹)</span>
                <input
                  type="number"
                  step="0.05"
                  value={customEntry}
                  onChange={(e) => setCustomEntry(Number(e.target.value) || 0)}
                  className="num h-9 w-full rounded-md border border-input bg-card px-2.5 text-[13px] text-foreground focus:border-foreground focus:outline-none"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="eyebrow">Stop Loss (₹)</span>
                <input
                  type="number"
                  step="0.05"
                  value={customStop}
                  onChange={(e) => setCustomStop(Number(e.target.value) || 0)}
                  className="num h-9 w-full rounded-md border border-input bg-card px-2.5 text-[13px] text-foreground focus:border-foreground focus:outline-none"
                />
              </label>
            </div>

            {/* Validation Feedback */}
            {!plan.isValid && (
              <div className="flex items-center gap-2 rounded-md border border-loss/30 bg-loss-soft/30 p-2.5 text-[12px] text-loss">
                <WarningCircleIcon size={16} className="shrink-0" aria-hidden />
                <span>
                  Stop loss must be lower than entry price (₹{price(Number(customEntry) || lastPrice)}).
                </span>
              </div>
            )}

            {/* Sizing Results */}
            <div className="grid grid-cols-2 gap-2.5 border-t border-border pt-3 sm:grid-cols-4">
              <div className="rounded border border-border/70 p-2.5 bg-card">
                <span className="eyebrow">Position size</span>
                <p className="num mt-0.5 text-[15px] font-semibold text-foreground">
                  {sizing.units.toLocaleString("en-IN")} units
                </p>
                <p className="text-[11px] text-muted-foreground">
                  ₹{price(sizing.exposure)} outlay ({sizing.exposurePct.toFixed(1)}% capital)
                </p>
              </div>

              <div className="rounded border border-border/70 p-2.5 bg-card">
                <span className="eyebrow">Loss at stop</span>
                <p className="num mt-0.5 text-[15px] font-semibold text-loss">
                  −₹{price(sizing.maxLoss)}
                </p>
                <p className="text-[11px] text-muted-foreground">
                  Risk budget: ₹{price(sizing.riskBudget)}
                </p>
              </div>

              <div className="rounded border border-border/70 p-2.5 bg-card">
                <span className="eyebrow">Gain at {levelNames[1]}</span>
                <p className="num mt-0.5 text-[15px] font-semibold text-gain">
                  +₹{price(sizing.gainT2)}
                </p>
                <p className="text-[11px] text-muted-foreground">
                  {levelNames[1]}: ₹{price(plan.t2)}
                </p>
              </div>

              <div className="rounded border border-border/70 p-2.5 bg-card">
                <span className="eyebrow">Gain at {levelNames[2]}</span>
                <p className="num mt-0.5 text-[15px] font-semibold text-gain">
                  +₹{price(sizing.gainT3)}
                </p>
                <p className="text-[11px] text-muted-foreground">
                  {levelNames[2]}: ₹{price(plan.t3)}
                </p>
              </div>
            </div>

            {/* Asymmetrical Payoff Spectrum */}
            <div className="rounded border border-border/70 bg-card p-3">
              <div className="flex items-center justify-between text-[11px] text-muted-foreground pb-2">
                <span className="eyebrow">Payoff</span>
                <span className="num">Risk ₹{price(sizing.maxLoss)} to make ₹{price(sizing.gainT2)}</span>
              </div>
              <div className="grid grid-cols-4 gap-2 text-center text-[11px]">
                <div className="rounded bg-loss-soft/40 p-1.5 border border-loss/20">
                  <span className="block text-[10px] text-muted-foreground uppercase">Stop</span>
                  <span className="num font-semibold text-loss">−₹{price(sizing.maxLoss)}</span>
                </div>
                <div className="rounded bg-gain-soft/30 p-1.5 border border-gain/20">
                  <span className="block text-[10px] text-muted-foreground uppercase">{levelNames[0]}</span>
                  <span className="num font-semibold text-gain">+₹{price(sizing.gainT1)}</span>
                </div>
                <div className="rounded bg-gain-soft/50 p-1.5 border border-gain/30">
                  <span className="block text-[10px] text-muted-foreground uppercase">{levelNames[1]}</span>
                  <span className="num font-semibold text-gain">+₹{price(sizing.gainT2)}</span>
                </div>
                <div className="rounded bg-gain-soft/70 p-1.5 border border-gain/40">
                  <span className="block text-[10px] text-muted-foreground uppercase">{levelNames[2]}</span>
                  <span className="num font-semibold text-gain">+₹{price(sizing.gainT3)}</span>
                </div>
              </div>
            </div>

            {sizing.isCappedByCash && (
              <div className="flex items-start gap-2 rounded border border-border bg-muted/40 p-2.5 text-[12px] text-muted-foreground">
                <ShieldCheckIcon size={16} className="mt-0.5 shrink-0 text-foreground" aria-hidden />
                <span>
                  Capped at your capital ({sizing.units} shares): this stop is tight.
                </span>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
