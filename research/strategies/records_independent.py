"""Trend Strength (ma200_trend) and Trend Acceleration (supertrend_breakout) records on the owner's 20-year Accord
data, with and without "one trade at a time" (ADR-089: the owner removed it from Trend Strength).

    python research/strategies/records_independent.py            # prints both records and the web/src/lib/strong-trend.ts numbers

Data: research/strategies/data/accord_20yr_raw.parquet (500 surviving companies, 2006 - Aug 2026, split-adjusted OHLC),
symbols from accord_symbol_map_full.csv, the 2010-02-06 Saturday spike dropped (as pipelines/eod/load_monthly_history.py).
Universe: point-in-time top 300 by market cap at the previous year's last session (no look-ahead); a trade belongs to the
year of its signal; signals from 2007. Rules: pipelines/eod/verify_signals.py (the independent checker, owner's spec).
Entry = the signal session's close, exit = the close of the first later session under THAT trade's safety level (the latest
confirmed 2/2 pivot low at its signal); 0.5 % round-trip cost; a trade with no exit yet is open (priced at the last close,
never counted among closed results). Forward returns: close 21/63/126/252 sessions after the signal, over all signals.
Reproduction note: the published one-trade-at-a-time record (1,355 closed / 316 open) came from a script that was never
committed; run with --old this script gets 1,424 / 324 (same 3.4 % positive, same median -8.2 %, same 27-session median
hold) on a slightly wider universe, so old and new below are compared on the same footing.
"""
import json
import sys
from pathlib import Path

sys.modules["_wmi"] = None
import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "pipelines" / "eod"))
import verify_signals as V  # noqa: E402

DATA = ROOT / "research" / "strategies" / "data"
COST = 0.005
OUT = DATA / "records_independent.json"


def load():
    a = pd.read_parquet(DATA / "accord_20yr_raw.parquet")
    m = pd.read_csv(DATA / "accord_symbol_map_full.csv")
    a = a.merge(m[["accord_code", "symbol"]], on="accord_code")
    a["date"] = pd.to_datetime(a["date"])
    a = a[a.date != "2010-02-06"].sort_values(["symbol", "date"])
    a["year"] = a.date.dt.year
    return a


def pit_members(a, n=300):
    out = set()
    for y in sorted(a.year.unique()):
        prev = a[a.year == y - 1]
        if prev.empty:
            continue
        top = prev.groupby("symbol").tail(1).sort_values("mcap_cr", ascending=False).head(n).symbol
        out |= {(s, y) for s in top}
    return out


def bedrock_trades(sym, g, overlap):
    days = [d.date() for d in g.date]
    o, h, l, c = (g[k].to_numpy(float) for k in ("open", "high", "low", "close"))
    spec = V.spec_bedrock(days, o, h, l, c, V.DEFAULTS)
    exit_of = {e["entry_idx"]: e["idx"] for e in spec if e["type"] == "exit"}
    out, busy = [], -1
    for e in sorted((e for e in spec if e["type"] == "buy"), key=lambda e: e["idx"]):
        if "level" not in e:                                   # no confirmed pivot low yet: no signal
            continue
        i = e["idx"]
        if not overlap and i <= busy:                          # the old rule: skip while the previous trade is open
            continue
        x = exit_of.get(i)
        busy = 10 ** 9 if x is None else x
        end = len(c) - 1 if x is None else x
        fwd = lambda k: c[i + k] / c[i] - 1 if i + k < len(c) else np.nan
        out.append(dict(symbol=sym, year=days[i].year, closed=x is not None, net=c[end] / c[i] - 1 - COST,
                        gross=c[end] / c[i] - 1, sessions=end - i, peak=(h[i + 1:end + 1].max() / c[i] - 1) if end > i else 0.0,
                        f21=fwd(21), f63=fwd(63), f126=fwd(126), f252=fwd(252)))
    return out


def voyager_trades(sym, g, one_at_a_time):
    days = [d.date() for d in g.date]
    o, h, l, c = (g[k].to_numpy(float) for k in ("open", "high", "low", "close"))
    out, buy = [], None
    for e in V.spec_voyager(days, o, h, l, c, V.DEFAULTS):
        if e["type"] == "buy" and (buy is None or not one_at_a_time):
            buy = e if buy is None else buy
            if not one_at_a_time and buy is not e:
                out.append(("dropped_if_one_at_a_time", e["idx"]))
            continue
        if e["type"] == "exit" and buy is not None:
            out.append(("trade", buy["idx"], e["idx"], c[e["idx"]] / c[buy["idx"]] - 1 - COST))
            buy = None
    return out


def summarise(rows, pit):
    d = pd.DataFrame(rows)
    d = d[[(s, y) in pit and y >= 2007 for s, y in zip(d.symbol, d.year)]]
    cl, op = d[d.closed], d[~d.closed]
    r = cl[cl.year >= 2024]
    f = lambda x, k=2: round(float(x), k)
    return dict(
        signals=len(d), closedTrades=len(cl), openTrades=len(op), openPositivePct=f((op.gross > 0).mean() * 100, 1),
        madeMoneyPct=f((cl.net > 0).mean() * 100, 1), avgClosedPct=f(cl.net.mean() * 100), medianClosedPct=f(cl.net.median() * 100),
        avgWinPct=f(cl.net[cl.net > 0].mean() * 100, 1), avgLossPct=f(cl.net[cl.net <= 0].mean() * 100, 1),
        medianHoldSessions=int(cl.sessions.median()), avgPeakGainPct=f(cl.peak.mean() * 100, 1),
        forward=dict(m1AvgPct=f(d.f21.mean() * 100), m3AvgPct=f(d.f63.mean() * 100), m6AvgPct=f(d.f126.mean() * 100),
                     y1AvgPct=f(d.f252.mean() * 100), y1MedianPct=f(d.f252.median() * 100)),
        recentClosed=dict(period="2024-26", trades=len(r), madeMoneyPct=f((r.net > 0).mean() * 100, 1), avgClosedPct=f(r.net.mean() * 100)),
    )


def main():
    a = load()
    pit = pit_members(a)
    rows = {True: [], False: []}
    drops = 0
    st_trades = 0
    for sym, g in a.groupby("symbol"):
        g = g.reset_index(drop=True)
        for ov in (False, True):
            rows[ov] += bedrock_trades(sym, g, ov)
        ev = voyager_trades(sym, g, one_at_a_time=False)
        drops += sum(1 for x in ev if x[0] == "dropped_if_one_at_a_time")
        st_trades += sum(1 for x in ev if x[0] == "trade")
    res = dict(trend_strength_one_at_a_time=summarise(rows[False], pit), trend_strength_independent=summarise(rows[True], pit),
               trend_acceleration=dict(closed_trades_all_500=st_trades, bullish_flips_dropped_by_one_trade_at_a_time=drops))
    OUT.write_text(json.dumps(res, indent=1))
    print(json.dumps(res, indent=1))


if __name__ == "__main__":
    main()
