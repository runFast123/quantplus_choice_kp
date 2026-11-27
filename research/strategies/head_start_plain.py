"""Am I too late? — our signals against the plain indicators every chart site shows, at the same stage (27 Nov 2026)

The owner's question: the meter should show why a QuantsPulse signal is worth more than a normal indicator on another
platform, for a stock at the stage it is at today. head_start.py compares each rule only with itself; this adds the
plain yardsticks. Everything below was written down BEFORE the first run.

Ours: the seven live rules' closed trades exactly as head_start.py builds them (early_entry.rules() + SuperTrend
breakout), each rule's own plan, 0.5 % round-trip cost. Pooled in two groups:
  trend   strong_trend, sma_trend, ma200_trend, secular_trend, supertrend_breakout
  dip     rsi_dip, kk_dip
Plain indicators, bought and sold the textbook way, no filters (what a chart site's default shows):
  golden     SMA 50 crosses above SMA 200; sold when it crosses back below          (trend yardstick)
  cross2050  SMA 20 crosses above SMA 50; sold when it crosses back below           (trend yardstick)
  rsi30      RSI 14 crosses back above 30; sold when RSI 14 crosses above 70        (dip yardstick)
  Each: entry at the next open after the signal close, exit at the next open after the exit close, 0.5 % round-trip
  cost, one trade per stock at a time, only signals in that year's 300 most traded stocks (point in time, as the
  records), 2019-07..2026-10. Trades still open at the end are left out (closed trades only, as ours).
Stage at the signal close: head_start.stage_rows (how far above the 1-year low: <25 %, 25-50 %, 50-100 %, >=100 %).
Measured per group x band x period (all, 2019-23, 2024-26): n, made money (net > 0), median, mean, median sessions held.
Decision (written before the run), per band and period, ours vs the group's yardstick (trend vs golden + cross2050
pooled; dip vs rsi30):
  "ours better"   both sides n >= 30, and ours is higher on BOTH made-money share and mean result
  "ours worse"    both sides n >= 30, and ours is lower on both
  "mixed"         otherwise with n >= 30 on both sides; "too few" below that.
The app may only say a group did better than the plain indicators in a band where the verdict is "ours better" in
BOTH periods; elsewhere it shows the numbers as they are, without a claim. Nothing is tuned after the first run.

    python head_start_plain.py   -> data/head_start_plain.json
"""
import json

import numpy as np
import pandas as pd

import backtest as B
import early_entry as E
import head_start as HS

COST = 0.005
MIN_N = 30
GROUPS = {
    "trend": ["strong_trend", "sma_trend", "ma200_trend", "secular_trend", "supertrend_breakout"],
    "dip": ["rsi_dip", "kk_dip"],
}
YARDSTICK = {"trend": ["golden", "cross2050"], "dip": ["rsi30"]}
PERIODS = ("all", "2019-23", "2024-26")


def cross_up(a, b):
    return (a > b) & (np.roll(a, 1) <= np.roll(b, 1))


def plain_trades(kind):
    rows = []
    for s, f in E.F.ALL.items():
        g = f.reset_index(drop=True)
        o = g.open.to_numpy()
        if kind == "golden":
            a, b = g.sma50.to_numpy(), g.sma200.to_numpy()
            enter, leave = cross_up(a, b), cross_up(b, a)
        elif kind == "cross2050":
            a, b = g.sma20.to_numpy(), g.sma50.to_numpy()
            enter, leave = cross_up(a, b), cross_up(b, a)
        else:
            r = g.rsi14.to_numpy()
            enter, leave = cross_up(r, np.full_like(r, 30.0)), cross_up(r, np.full_like(r, 70.0))
        enter[0] = leave[0] = False
        pit = E.PIT[s]
        n, i = len(g), 0
        while i < n - 1:
            if not (enter[i] and pit[i]) or np.isnan(o[i + 1]):
                i += 1
                continue
            j = i + 1
            x = next((t for t in range(j, n - 1) if leave[t]), None)
            if x is None:
                break                                   # still open at the end: left out
            k = x + 1
            rows.append({"symbol": s, "i": i, "j": j, "entry": float(o[j]), "net": o[k] / o[j] - 1 - COST, "held": k - j})
            i = k
    return pd.DataFrame(rows)


def stats(g):
    return {"n": int(len(g)),
            "win": round(float((g.net > 0).mean()) * 100, 1) if len(g) else None,
            "median": round(float(g.net.median()) * 100, 2) if len(g) else None,
            "mean": round(float(g.net.mean()) * 100, 2) if len(g) else None}


def verdict(o, y):
    if o["n"] < MIN_N or y["n"] < MIN_N:
        return "too few"
    if o["win"] > y["win"] and o["mean"] > y["mean"]:
        return "ours better"
    if o["win"] < y["win"] and o["mean"] < y["mean"]:
        return "ours worse"
    return "mixed"


def main():
    E.K.attach()
    ours = E.rules() | {"supertrend_breakout": HS.supertrend_trades()}
    plain = {k: plain_trades(k) for k in ("golden", "cross2050", "rsi30")}
    for k, t in plain.items():
        print(f"{k}: {len(t)} closed trades, median held {t.held.median() if len(t) else None} sessions")
    df = HS.stage_rows({**ours, **{k: v.drop(columns="held") for k, v in plain.items()}})
    pick = lambda d, p: d if p == "all" else d[d.period == p]
    out = {}
    for grp, rules in GROUPS.items():
        o_all, y_all = df[df.rule.isin(rules)], df[df.rule.isin(YARDSTICK[grp])]
        res = {"ours": {p: stats(pick(o_all, p)) for p in PERIODS}, "plain": {p: stats(pick(y_all, p)) for p in PERIODS},
               "bands": {}}
        for b in HS.RUN_NAMES:
            ob, yb = o_all[o_all.run_b == b], y_all[y_all.run_b == b]
            cell = {p: {"ours": stats(pick(ob, p)), "plain": stats(pick(yb, p))} for p in PERIODS}
            for p in PERIODS:
                cell[p]["verdict"] = verdict(cell[p]["ours"], cell[p]["plain"])
            cell["claim"] = cell["2019-23"]["verdict"] == "ours better" and cell["2024-26"]["verdict"] == "ours better"
            res["bands"][b] = cell
        res["per_yardstick"] = {k: {p: stats(pick(df[df.rule == k], p)) for p in PERIODS} for k in YARDSTICK[grp]}
        out[grp] = res
        print(f"\n== {grp}: ours {res['ours']['all']} | plain {res['plain']['all']}")
        for b, c in res["bands"].items():
            print(f"  {b:8s} claim={c['claim']}  " + "  ".join(
                f"{p}: ours {c[p]['ours']['win']}%/{c[p]['ours']['mean']} n{c[p]['ours']['n']} vs {c[p]['plain']['win']}%/{c[p]['plain']['mean']} n{c[p]['plain']['n']} [{c[p]['verdict']}]"
                for p in ("2019-23", "2024-26")))
    (B.D / "head_start_plain.json").write_text(json.dumps(out, indent=1))


if __name__ == "__main__":
    main()
