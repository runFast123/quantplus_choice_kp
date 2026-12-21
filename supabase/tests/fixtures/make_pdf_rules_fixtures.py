"""Writes supabase/tests/fixtures/42_pdf_rules.json: made-up daily candles for a few stocks and the signals the
independent checker (pipelines/eod/verify_signals.py, the owner's spec) expects from them.  Deterministic (fixed seed).
The PGlite test supabase/tests/42_pdf_rules.sql loads this file and requires the SQL rules to match it exactly.

    python supabase/tests/fixtures/make_pdf_rules_fixtures.py [--report]

Rules the checker does not state on its own, applied here exactly as the app's rule text says:
  Bedrock    every fresh transition is its own trade (ADR-089): several can be open at once, each with its own safety level
             and its own exit, which names the buy it closes (entry_day); no confirmed pivot low yet -> no signal.
  Voyager    a bearish flip with no open trade is not an exit (flips alternate, so no bullish flip is ever dropped).
  Phoenix    the app's double 50/50 signal line (sk_passes = 2).
"""
import json
import sys
sys.modules["_wmi"] = None  # Python 3.12+ on Windows: platform.uname() asks WMI, which can hang; skip it
import sys
from datetime import date, timedelta
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[2] / "pipelines" / "eod"))
import verify_signals as V  # noqa: E402

P = dict(V.DEFAULTS, sk_passes=2)
RULE_KEY = dict(bedrock="ma200_trend", voyager="supertrend_breakout", phoenix="secular_trend", structural="sma_trend")


def sessions(start: date, n: int, rng) -> list[date]:
    out, d = [], start
    while len(out) < n:
        if d.weekday() < 5 and rng.random() > 0.025:      # a few exchange holidays
            out.append(d)
        d += timedelta(days=1)
    return out


def candles(plan, seed: int):
    """plan = [(sessions, drift per session, noise)] -> o, h, l, c rounded to 2 places."""
    rng = np.random.default_rng(seed)
    px, c = 500.0, []
    for n, drift, noise in plan:
        for _ in range(n):
            px = max(px * (1 + drift + noise * rng.standard_normal()), 5.0)
            c.append(px)
    c = np.round(np.array(c), 2)
    o = np.round(np.concatenate([[c[0]], c[:-1]]) * (1 + 0.004 * rng.standard_normal(len(c))), 2)
    h = np.round(np.maximum(o, c) * (1 + np.abs(0.006 * rng.standard_normal(len(c)))), 2)
    l = np.round(np.minimum(o, c) * (1 - np.abs(0.006 * rng.standard_normal(len(c)))), 2)
    return o, h, l, c


def expected(days, o, h, l, c):
    """The owner's rules with the app's no-pivot-no-signal and independent Trend Strength trades: pipelines/eod/verify_signals.py itself."""
    out = V.expected_events(days, o, h, l, c, P)
    for e in out:
        e["day"] = str(e["day"])
        if "entry_day" in e:
            e["entry_day"] = str(e["entry_day"])
    return out


def main():
    rng = np.random.default_rng(7)
    start = date(2018, 1, 1)
    long_days = sessions(start, 1700, rng)
    A = candles([(300, 0.0025, 0.012), (110, -0.0085, 0.014)] * 3 + [(300, 0.0025, 0.012)], 11)
    B = candles([(250, 0.0006, 0.010), (780, -0.0024, 0.011), (150, 0.0035, 0.015), (200, 0.0012, 0.012), (320, 0.0004, 0.013)], 21)
    C = candles([(120, 0.0030, 0.011), (120, -0.0032, 0.011)] * 6 + [(120, 0.0030, 0.011)], 31)
    stocks = {}

    def add(sym, ohlc, rank, upto=None, cut=None, note=""):
        n = min(len(ohlc[3]), len(long_days)) if upto is None else upto
        days = long_days[:n]
        o, h, l, c = (a[:n] for a in ohlc)
        stocks[sym] = dict(rank=rank, note=note, cut=cut, days=[str(d) for d in days], o=o.tolist(), h=h.tolist(),
                           l=l.tolist(), c=c.tolist(), expected=expected(days, o, h, l, c))

    add("PDFA", A, 1, note="trend and swing cycles: Bedrock, Voyager")
    add("PDFB", B, 2, note="long slump then recovery: Phoenix, Voyager, Bedrock")
    add("PDFC", C, 3, note="slow cycles: Structural, Bedrock, Voyager")
    # PDFD / PDFE: the same prices ending on a month's last session / in the middle of that month (the month counts only
    # once its last session is stored).
    full = stocks["PDFC"]
    cross = [e for e in full["expected"] if e["rule"] == "sma_trend"]
    def last_weekday(d: date) -> bool:
        n = d + timedelta(days=1)
        while n.weekday() >= 5:
            n += timedelta(days=1)
        return n.month != d.month

    month_end = next(e for e in cross if date.fromisoformat(e["day"]) >= date(2020, 1, 1)
                     and last_weekday(date.fromisoformat(e["day"])))
    mi = month_end["idx"]
    add("PDFD", C, 4, upto=mi + 1, note="ends on the month's last session: its cross is stamped")
    add("PDFE", C, 5, upto=mi - 8, note="ends in the middle of that month: no cross yet")
    add("PDFF", A, 900, note="same prices as PDFA, small company: no signals")
    # incremental: PDFA loaded up to an open Bedrock trade, run, then the rest and run again
    bed = [e for e in stocks["PDFA"]["expected"] if e["rule"] == "ma200_trend"]
    buys_at = {e["idx"]: e for e in bed if e["type"] == "buy"}
    trades = [(buys_at[x["entry_idx"]], x) for x in bed if x["type"] == "exit" and x["idx"] - x["entry_idx"] > 6]
    # prefer a cut inside two overlapping trades (a second buy made while the first is still open)
    pair = next((t for t in trades if any(t[0]["idx"] + 3 <= b["idx"] <= t[1]["idx"] - 2 for b in buys_at.values())), trades[0])
    add("PDFG", A, 6, cut=pair[0]["idx"] + 3, note="PDFA in two nightly runs: cut inside an open Bedrock trade")
    cutb = next(e for e in stocks["PDFB"]["expected"] if e["rule"] == "secular_trend")
    add("PDFH", B, 7, cut=cutb["idx"] - 5, note="PDFB in two runs: cut just before a Phoenix cross")
    stocks["PDFF"]["expected"] = []
    # outside the 500: PDFA again in two runs, but the stock slips out of the 500 largest between them. The open trade
    # of the short-term rules is followed to its exit and no new buy is made; the long-term rules read nothing more.
    def slips_out(sym, ohlc, rank, cut, full, note):
        """`ohlc` in two runs, rank 900 after the first: the expected signals are the first run's, plus the exit of every
        trade it left open (each Bedrock trade to its own exit); no later buy."""
        add(sym, ohlc, rank, cut=cut, note=note)
        first = expected(long_days[:cut], *(a[:cut] for a in ohlc))
        keep = list(first)
        closed = {e["entry_idx"] for e in first if e["rule"] == "ma200_trend" and e["type"] == "exit"}
        for bx in (e for e in first if e["rule"] == "ma200_trend" and e["type"] == "buy" and e["idx"] not in closed):
            nxt = next((e for e in full if e["rule"] == "ma200_trend" and e["type"] == "exit" and e.get("entry_idx") == bx["idx"]), None)
            if nxt:
                keep.append(nxt)
        mine = [e for e in first if e["rule"] == "supertrend_breakout"]
        if mine and mine[-1]["type"] == "buy":
            nxt = next((e for e in full if e["rule"] == "supertrend_breakout" and e["type"] == "exit" and e["idx"] > mine[-1]["idx"]), None)
            if nxt:
                keep.append(nxt)
        stocks[sym]["expected"] = sorted(keep, key=lambda e: (e["rule"], e["idx"], e["type"], e.get("entry_idx", -1)))
        stocks[sym]["rank_after"] = 900

    slips_out("PDFI", A, 8, stocks["PDFG"]["cut"], stocks["PDFA"]["expected"],
              "PDFA in two runs, rank 900 after the first: only the open trade is followed")
    # PDFB has many Trend Strength trades open at once, two of them ending on the same close: two nightly runs through
    # the middle of that, and the same with the stock leaving the 500 between them.
    two = [i for i, n in __import__("collections").Counter(e["idx"] for e in stocks["PDFB"]["expected"]
                                                           if e["rule"] == "ma200_trend" and e["type"] == "exit").items() if n > 1]
    add("PDFJ", B, 9, cut=min(two) - 6, note="PDFB in two runs, cut inside several open Bedrock trades (two end on one close)")
    slips_out("PDFK", B, 10, min(two) - 6, stocks["PDFB"]["expected"],
              "PDFB in two runs, rank 900 after the first: every open Bedrock trade is followed to its own exit")
    fx = dict(stocks=stocks)
    (HERE / "42_pdf_rules.json").write_text(json.dumps(fx, separators=(",", ":")))
    if "--report" in sys.argv:
        for s, d in stocks.items():
            by = {}
            for e in d["expected"]:
                by[(e["rule"], e["type"])] = by.get((e["rule"], e["type"]), 0) + 1
            print(s, len(d["days"]), d["cut"], by)


if __name__ == "__main__":
    main()
