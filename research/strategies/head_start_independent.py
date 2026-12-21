"""Head-start meter record for Trend Strength with every signal its own trade (ADR-089).

head_start.py measured Trend Strength as the old one-trade-at-a-time rule (1,355 closed). This script re-measures it on
the same footing as records_independent.py (owner's 20-year Accord data, point-in-time top 300, entry = signal close, exit
= first later close under that trade's safety level, 0.5 % round-trip cost, closed trades only) and writes the
`ma200_trend` entry of data/head_start.json in head_start.py's shape. Then run `python head_start.py --ts`.

    python research/strategies/head_start_independent.py
    python research/strategies/head_start.py --ts

Stage = close at the signal / lowest low of the 252 sessions up to and including it - 1 (200 sessions of history needed),
bands < 25 %, 25-50 %, 50-100 %, >= 100 %. Periods split at 2024-01-01 on the signal date; signals from 2019-07-01.
"""
import json
import sys

import numpy as np
import pandas as pd

import records_independent as R

V = R.V
START = pd.Timestamp("2019-07-01")
SPLIT = pd.Timestamp("2024-01-01")
BANDS = [("<25%", -np.inf, 0.25), ("25-50%", 0.25, 0.5), ("50-100%", 0.5, 1.0), (">=100%", 1.0, np.inf)]


def trades(a, pit):
    rows = []
    for sym, g in a.groupby("symbol"):
        g = g.reset_index(drop=True)
        days = [d.date() for d in g.date]
        o, h, l, c = (g[k].to_numpy(float) for k in ("open", "high", "low", "close"))
        lo = pd.Series(l).rolling(252, min_periods=200).min().to_numpy()
        spec = V.spec_bedrock(days, o, h, l, c, V.DEFAULTS)
        exit_of = {e["entry_idx"]: e["idx"] for e in spec if e["type"] == "exit"}
        for e in spec:
            if e["type"] != "buy" or "level" not in e:
                continue
            i = e["idx"]
            x = exit_of.get(i)
            d = pd.Timestamp(days[i])
            if x is None or d < START or (sym, d.year) not in pit or not lo[i] > 0:
                continue
            rows.append(dict(date=d, net=c[x] / c[i] - 1 - R.COST, run=c[i] / lo[i] - 1))
    return pd.DataFrame(rows)


def stats(g):
    return {"n": int(len(g)),
            "win": round(float((g.net > 0).mean()) * 100, 1) if len(g) else None,
            "median": round(float(g.net.median()) * 100, 2) if len(g) else None,
            "mean": round(float(g.net.mean()) * 100, 2) if len(g) else None}


def main():
    a = R.load()
    d = trades(a, R.pit_members(a))
    d["period"] = np.where(d.date < SPLIT, "2019-23", "2024-26")
    rec = {"all": stats(d), "period": {p: stats(d[d.period == p]) for p in ("2019-23", "2024-26")}, "run": {}}
    for name, lo, hi in BANDS:
        b = d[(d.run >= lo) & (d.run < hi)]
        rec["run"][name] = {"all": stats(b), **{p: stats(b[b.period == p]) for p in ("2019-23", "2024-26")}}
    path = R.DATA / "head_start.json"
    out = json.loads(path.read_text())
    out["ma200_trend"] = {**out.get("ma200_trend", {}), **rec}
    path.write_text(json.dumps(out, indent=1))
    print(json.dumps(rec, indent=1))


if __name__ == "__main__":
    sys.exit(main())
