"""Same money, same years: our signals against the plain indicators every chart site shows (27 Nov 2026)

head_start_plain.py compared single trades, which is unfair when the yardsticks hold far longer (golden cross median
162 sessions, RSI-30 bounce 69, ours 10-60). This puts each signal set through one 10-slot portfolio, so time held is
paid for. Everything below was written down BEFORE the first run.

Simulator: portfolio.simulate exactly as stay_in.py uses it: ₹ in 10 equal slots, each day new signals take free
slots (strongest 6-month return first), one position per stock, daily marked to market, 0.5 % round-trip cost.
Periods 2019-07..2023-12 and 2024-01..2026-10. Stocks: each signal must be in that year's 300 most traded (point in
time, early_entry.PIT), for ours and for the plain indicators alike.
Ours, from the records (early_entry.rules() + head_start.supertrend_trades()), closed trades only, each rule's own
exit day and result (the exit price is set so the slot earns exactly the record's net result):
  trend   strong_trend, sma_trend, ma200_trend, secular_trend, supertrend_breakout
  dip     rsi_dip, kk_dip
  all7    all seven
Plain (textbook, no filters): golden = SMA 50 over SMA 200, out when it crosses back; cross2050 = SMA 20 over SMA 50,
out when it crosses back; rsi30 = RSI 14 back above 30, out when RSI 14 crosses above 70. Exit at that day's close.
Index: Nifty 50 (price index).
Decision per period, ours vs each plain yardstick: "ours better" if CAGR is higher and the worst fall is no more than
5 points deeper. The app may say a group beat a yardstick only where that holds in BOTH periods.

    python portfolio_plain.py   -> data/portfolio_plain.json
"""
import json

import numpy as np
import pandas as pd

import backtest as B
import early_entry as E
import head_start as HS
import portfolio as P

B.COST = 0.005
PERIODS = {"2019-23": (B.START, B.IS_END), "2024-26": (B.IS_END, pd.Timestamp("2027-01-01"))}
GROUPS = {"trend": ["strong_trend", "sma_trend", "ma200_trend", "secular_trend", "supertrend_breakout"],
          "dip": ["rsi_dip", "kk_dip"]}
GROUPS["all7"] = GROUPS["trend"] + GROUPS["dip"]
DD_SLACK = 5.0
POS = {s: pd.Series(np.arange(len(f)), index=pd.to_datetime(f.date).dt.tz_localize(None).to_numpy() if f.date.dt.tz is not None
                    else pd.to_datetime(f.date).to_numpy()) for s, f in B.stocks.items()}


def our_trades():
    """rule -> {(symbol, signal index in B.stocks): (exit index, net)} from the records, closed trades only."""
    rec = E.rules() | {"supertrend_breakout": HS.supertrend_trades()}
    out = {}
    for rule, t in rec.items():
        m = {}
        for r in t.itertuples():
            if pd.isna(r.net) or r.symbol not in POS:
                continue
            f = HS.frame(rule, r.symbol)
            k = getattr(r, "k", None)
            di = pd.Timestamp(f.date.iat[r.i]).tz_localize(None) if pd.Timestamp(f.date.iat[r.i]).tzinfo else pd.Timestamp(f.date.iat[r.i])
            if k is None or pd.isna(k):
                # SuperTrend rows carry no k: its exit is the open after the down-turn; find it from net (held unknown)
                continue
            dk = pd.Timestamp(f.date.iat[int(k)])
            dk = dk.tz_localize(None) if dk.tzinfo else dk
            p = POS[r.symbol]
            if di not in p.index or dk not in p.index:
                continue
            m[(r.symbol, int(p[di]))] = (int(p[dk]), float(r.net))
        out[rule] = m
    return out


def st_trades():
    """SuperTrend breakout: head_start.supertrend_trades() rows have i, j and net; its exit is the open of k, which the
    rows do not keep, so rebuild k with the same functions (ab_check.trades_afl)."""
    import ab_check as AB
    m = {}
    for s, f in HS.ST_FR.items():
        if s not in POS:
            continue
        d = AB.st_dir_afl(f.high.to_numpy(), f.low.to_numpy(), f.close.to_numpy())
        for i, j, k in AB.trades_afl(f, d):
            if k is None or f.date.iat[i] < B.START or not f.pit.iat[i]:
                continue
            net = f.open.iat[k] / f.open.iat[j] - 1 - 0.005
            di, dk = (pd.Timestamp(f.date.iat[x]).tz_localize(None) if pd.Timestamp(f.date.iat[x]).tzinfo else pd.Timestamp(f.date.iat[x]) for x in (i, k))
            p = POS[s]
            if di in p.index and dk in p.index:
                m[(s, int(p[di]))] = (int(p[dk]), float(net))
    return m


def ours_fns(trades):
    by_sym = {}
    for (s, i), v in trades.items():
        by_sym.setdefault(s, {})[i] = v

    def entry(f):
        s = f.symbol.iat[0]
        x = np.zeros(len(f), dtype=bool)
        for i in by_sym.get(s, {}):
            x[i] = True
        return pd.Series(x, index=f.index)

    def exit_(f, j):
        s = f.symbol.iat[0]
        k, net = by_sym[s][j - 1]
        k = max(k, j)
        return k, f.open.iat[j] * (1 + net + B.COST)      # the slot earns the record's own net result
    return entry, exit_


def plain_fns(kind):
    def entry(f):
        if kind == "golden":
            e = B.e_golden(f)
        elif kind == "cross2050":
            e = B.e_sma_cross(f)
        else:
            e = B.e_rsi_rev(f)
        return e.fillna(False) & pd.Series(E.PIT[f.symbol.iat[0]], index=f.index)

    def exit_(f, j):
        if kind == "golden":
            a, b = f.sma50.to_numpy(), f.sma200.to_numpy()
        elif kind == "cross2050":
            a, b = f.sma20.to_numpy(), f.sma50.to_numpy()
        else:
            r = f.rsi14.to_numpy()
            for k in range(j, len(f)):
                if r[k] > 70 and r[k - 1] <= 70:
                    return k, f.close.iat[k]
            return len(f) - 1, f.close.iat[-1]
        for k in range(j, len(f)):
            if a[k] < b[k]:
                return k, f.close.iat[k]
        return len(f) - 1, f.close.iat[-1]
    return entry, exit_


def pstats(eq, n):
    yrs = (eq.index[-1] - eq.index[0]).days / 365.25
    return {"cagr": round(((eq.iloc[-1] / eq.iloc[0]) ** (1 / yrs) - 1) * 100, 2),
            "worst_fall": round(float((eq / eq.cummax() - 1).min()) * 100, 2),
            "total": round(float(eq.iloc[-1] / eq.iloc[0] - 1) * 100, 1), "trades": int(n)}


def main():
    E.K.attach()
    tr = our_trades()
    tr["supertrend_breakout"] = st_trades()
    print({k: len(v) for k, v in tr.items()}, flush=True)
    out = {"periods": {}, "decision": {}}
    for p, (lo, hi) in PERIODS.items():
        res = {"nifty50": pstats(P.index_eq("^NSEI", lo, hi), 0)}
        for g, rules in GROUPS.items():
            merged = {}
            for r in rules:
                merged.update(tr[r])
            eq, n = P.simulate(*ours_fns(merged), lo, hi)
            res[g] = pstats(eq, n)
        for k in ("golden", "cross2050", "rsi30"):
            eq, n = P.simulate(*plain_fns(k), lo, hi)
            res[k] = pstats(eq, n)
        out["periods"][p] = res
        print(p, json.dumps(res), flush=True)
    for g in GROUPS:
        for k in ("golden", "cross2050", "rsi30", "nifty50"):
            ok = all(out["periods"][p][g]["cagr"] > out["periods"][p][k]["cagr"]
                     and out["periods"][p][g]["worst_fall"] >= out["periods"][p][k]["worst_fall"] - DD_SLACK for p in PERIODS)
            out["decision"][f"{g}_vs_{k}"] = "ours better" if ok else "no claim"
    print(json.dumps(out["decision"], indent=1))
    (B.D / "portfolio_plain.json").write_text(json.dumps(out, indent=1))


if __name__ == "__main__":
    main()
