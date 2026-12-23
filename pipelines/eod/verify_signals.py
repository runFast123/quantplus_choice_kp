"""Independent signal checker: recompute the owner's rules from the stored candles with TradingView-equivalent
formulas and compare them with what the app stored.  READ-ONLY (REST GETs only); prints no keys.

    python pipelines/eod/verify_signals.py                       # top 40 companies, all rules, text report
    python pipelines/eod/verify_signals.py --symbols TCS,INFY --rule bedrock --since 2025-06-01 --json
    python pipelines/eod/verify_signals.py --sanity               # candle checks on the same symbols
    python pipelines/eod/verify_signals.py --symbols all --sanity # every symbol (slow: one request per symbol)

Rules (owner's spec; confirmed bars only, no look-ahead):
  bedrock    (stored: ma200_trend)          close > SMA200 and SMA200 flat/rising: the least-squares slope of its
                                            latest 20 values, the signal day included, is >= 0 (ADR-094);
                                            entry the bar both become true; exit: close below the latest confirmed
                                            swing low (pivot low, 2 bars each side) that existed at the signal.
                                            Every fresh transition is its own trade (several can be open at once,
                                            ADR-089); each exit names the day of the buy it closes.
  voyager    (stored: supertrend_breakout)  (close > SMA200 or SMA200 flat/rising, same slope) and Supertrend(ATR 21, factor 2, RMA ATR,
                                            = Pine ta.supertrend(2, 21)) turns bullish; exit: it turns bearish.
  phoenix    (stored: secular_trend)        Pring's Special K crosses above its 50-period SMA, both below -150.
                                            (--sk-passes 2 reproduces the app's SMA-of-SMA signal line.)
  structural (stored: sma_trend)            the 14-month average of monthly RSI(14) crosses above 50 (previous month
                                            <= 50, this month > 50), after the month closes (ADR-094).

Gate mode (ADR-087): no signal is shown to members or messaged until this recompute agrees with it.
    python pipelines/eod/verify_signals.py --gate                      # dry run: judge every unchecked signal, whatever its age
    python pipelines/eod/verify_signals.py --gate --write              # ... and store the verdicts (the nightly run)
    python pipelines/eod/verify_signals.py --gate --recheck --all --write   # judge every signal again, verdicts included
    python pipelines/eod/verify_signals.py --gate --symbols TCS,INFY --write # a stock's whole history again (verify_symbols)
    python pipelines/eod/verify_signals.py --gate --recheck --days 30  # judge the last 30 sessions' verdicts again
The EOD run (eod.py) calls verify_recent() after the signal checks and before research notes and the notifier. A verdict is
ok / mismatch / data_suspect (see "the gate" below); any error writes nothing and exits 1.

Each rule is recomputed three ways: `spec` (the owner's definition, TradingView formulas), `sql` (a Python port of the
app's SQL, migrations 41/55/62/69, to separate "the SQL differs from the spec" from "stored rows differ from today's
candles") and compared with `stored` (the rows in public.trading_signals).  Offsets are in sessions, stored minus spec.
Tie handling of pivot lows (equal lows) is strict on both sides; TradingView's tie rule was not verified.
"""

from __future__ import annotations

import argparse
import json
import math
import sys
import urllib.parse
from collections import Counter
from datetime import date, datetime, timedelta, timezone

sys.modules.setdefault("_wmi", None)   # Windows + Python 3.12+: platform.uname() asks WMI, which can hang pandas's import

import numpy as np
import pandas as pd

IST = timezone(timedelta(hours=5, minutes=30))
RULES = {  # name -> stored strategy key (None = no stored rule to compare)
    "bedrock": "ma200_trend",
    "voyager": "supertrend_breakout",
    "phoenix": "secular_trend",
    "structural": None,
}
DEFAULTS = dict(sma_len=200, slope_len=20, pivot=2, rsi_len=14, rsi_avg=14, st_atr=21, st_factor=2.0, sk_signal=50,
                sk_passes=1, sk_line=-150.0, tol=5)

# Pring's Special K: (ROC length, SMA length, weight) — the standard published set.
SK_SPEC = [(10, 10, 1), (15, 10, 2), (20, 10, 3), (30, 15, 4), (40, 50, 1), (65, 65, 2), (75, 75, 3), (100, 100, 4),
           (195, 130, 1), (265, 130, 2), (390, 130, 3), (530, 195, 4)]


# ------------------------------------------------------------------ TradingView-equivalent indicators
def sma(x, n: int) -> np.ndarray:
    """ta.sma: NaN until n values, NaN if any value in the window is NaN."""
    return pd.Series(np.asarray(x, float)).rolling(n).mean().to_numpy()


def slope_ok(s, n: int = 20) -> np.ndarray:
    """1.0 where the ordinary least-squares line through the latest n values of `s` (today included) is flat or rising,
    0.0 where it falls, NaN until n values exist. The sign of b in y = a + b x, x = 0..n-1; float noise counts as flat."""
    s = np.asarray(s, float)
    out = np.full(len(s), np.nan)
    if len(s) >= n:
        y = np.lib.stride_tricks.sliding_window_view(s, n)
        b = (y - y[:, :1]) @ (np.arange(n) - (n - 1) / 2)
        out[n - 1:] = np.where(np.isnan(y).any(axis=1), np.nan, b >= -1e-9 * np.abs(y[:, -1]))
    return out


def rma(x, n: int) -> np.ndarray:
    """ta.rma: seeded with the SMA of the first n valid values, then (x + (n-1)*prev)/n."""
    x = np.asarray(x, float)
    out = np.full(len(x), np.nan)
    ok = ~np.isnan(x)
    start = None
    for i in range(n - 1, len(x)):
        if ok[i - n + 1:i + 1].all():
            out[i] = x[i - n + 1:i + 1].mean()
            start = i
            break
    if start is None:
        return out
    for i in range(start + 1, len(x)):
        out[i] = (x[i] + (n - 1) * out[i - 1]) / n if ok[i] else np.nan
    return out


def true_range(h, l, c) -> np.ndarray:
    """ta.tr(true): first bar = high - low."""
    h, l, c = (np.asarray(a, float) for a in (h, l, c))
    tr = h - l
    if len(c) > 1:
        tr[1:] = np.maximum.reduce([h[1:] - l[1:], np.abs(h[1:] - c[:-1]), np.abs(l[1:] - c[:-1])])
    return tr


def atr(h, l, c, n: int) -> np.ndarray:
    """ta.atr = rma(tr, n)."""
    return rma(true_range(h, l, c), n)


def rsi(c, n: int = 14) -> np.ndarray:
    """ta.rsi: Wilder (RMA) of gains and losses; 100 if no losses, 0 if no gains."""
    c = np.asarray(c, float)
    d = np.diff(c, prepend=np.nan)
    up = np.where(np.isnan(d), np.nan, np.maximum(d, 0.0))
    dn = np.where(np.isnan(d), np.nan, np.maximum(-d, 0.0))
    u, v = rma(up, n), rma(dn, n)
    out = np.full(len(c), np.nan)
    for i in range(len(c)):
        if math.isnan(u[i]) or math.isnan(v[i]):
            continue
        out[i] = 100.0 if v[i] == 0 else 0.0 if u[i] == 0 else 100.0 - 100.0 / (1.0 + u[i] / v[i])
    return out


def supertrend(h, l, c, factor: float = 2.0, n: int = 21) -> tuple[np.ndarray, np.ndarray]:
    """Pine ta.supertrend(factor, n): returns (bullish[bool], line). Bands compare with the CURRENT band, as Pine does."""
    h, l, c = (np.asarray(a, float) for a in (h, l, c))
    a = atr(h, l, c, n)
    hl2 = (h + l) / 2
    ub, lb = hl2 + factor * a, hl2 - factor * a
    N = len(c)
    fub, flb = np.full(N, np.nan), np.full(N, np.nan)
    dirn = np.ones(N, int)                              # Pine: 1 = bearish, -1 = bullish
    for i in range(N):
        pu = 0.0 if i == 0 or math.isnan(fub[i - 1]) else fub[i - 1]
        pl = 0.0 if i == 0 or math.isnan(flb[i - 1]) else flb[i - 1]
        pc = c[i - 1] if i > 0 else math.nan
        flb[i] = lb[i] if (not math.isnan(lb[i]) and (lb[i] > pl or (i > 0 and pc < pl))) else pl
        fub[i] = ub[i] if ((not math.isnan(ub[i]) and ub[i] < pu) or (i > 0 and pc > pu)) else pu
        if i == 0 or math.isnan(a[i - 1]):
            dirn[i] = 1
        elif dirn[i - 1] == 1:                          # was on the upper band
            dirn[i] = -1 if c[i] > fub[i] else 1
        else:
            dirn[i] = 1 if c[i] < flb[i] else -1
    line = np.where(dirn == -1, flb, fub)
    line[np.isnan(a)] = np.nan
    return dirn == -1, line


def roc(c, n: int) -> np.ndarray:
    c = np.asarray(c, float)
    out = np.full(len(c), np.nan)
    if len(c) > n:
        out[n:] = 100.0 * (c[n:] - c[:-n]) / c[:-n]
    return out


def special_k(c) -> np.ndarray:
    """Pring's Special K = sum of weighted SMAs of ROCs (NaN until all twelve exist)."""
    total = np.zeros(len(c))
    for r, s, w in SK_SPEC:
        total = total + w * sma(roc(c, r), s)
    return total


def pivot_lows(low, left: int, right: int) -> list[int]:
    """Indices p whose low is strictly below the `left` lows before and the `right` lows after (ta.pivotlow)."""
    low = np.asarray(low, float)
    return [p for p in range(left, len(low) - right)
            if low[p] < low[p - left:p].min() and low[p] < low[p + 1:p + right + 1].min()]


def monthly_closes(days: list[date], close) -> list[dict]:
    """Calendar-month bars from daily closes. `complete` = the month is over: a later month exists, or the last session
    is the month's last weekday (exchange holidays can make that one day late)."""
    out: dict[tuple[int, int], dict] = {}
    for d, px in zip(days, close):
        out[(d.year, d.month)] = dict(ym=(d.year, d.month), last_day=d, close=float(px))
    bars = [out[k] for k in sorted(out)]
    last = days[-1] if days else None
    for b in bars:
        later = b["ym"] < (last.year, last.month)
        nxt = b["last_day"] + timedelta(days=1)
        while nxt.weekday() >= 5:
            nxt += timedelta(days=1)
        b["complete"] = later or nxt.month != b["last_day"].month
    return bars


# ------------------------------------------------------------------ rules per the owner's spec
def ev(kind: str, i: int, days: list[date], **extra) -> dict:
    return dict(type=kind, idx=i, day=days[i], **extra)


def spec_bedrock(days, o, h, l, c, p=DEFAULTS) -> list[dict]:
    s = sma(c, p["sma_len"])
    up = slope_ok(s, p["slope_len"])
    ok = np.where(np.isnan(up), np.nan, (np.asarray(c, float) > s) & (up == 1.0))
    piv = pivot_lows(l, p["pivot"], p["pivot"])
    out = []
    for i in range(1, len(c)):
        if ok[i] == 1.0 and ok[i - 1] == 0.0:
            out.append(ev("buy", i, days))
            confirmed = [q for q in piv if q + p["pivot"] <= i]
            if confirmed:
                lvl = float(l[confirmed[-1]])
                out[-1]["level"] = lvl
                j = next((j for j in range(i + 1, len(c)) if c[j] < lvl), None)
                if j is not None:
                    out.append(ev("exit", j, days, level=lvl, entry_idx=i))
    return out


def spec_voyager(days, o, h, l, c, p=DEFAULTS) -> list[dict]:
    s = sma(c, p["sma_len"])
    up = slope_ok(s, p["slope_len"])
    bull, _ = supertrend(h, l, c, p["st_factor"], p["st_atr"])
    a = atr(h, l, c, p["st_atr"])
    out = []
    for i in range(1, len(c)):
        if math.isnan(a[i - 1]) or math.isnan(up[i]):
            continue
        if bull[i] and not bull[i - 1] and (c[i] > s[i] or up[i] == 1.0):
            out.append(ev("buy", i, days))
        elif not bull[i] and bull[i - 1]:
            out.append(ev("exit", i, days))
    return out


def sk_signal(sk, p=DEFAULTS) -> np.ndarray:
    sig = np.asarray(sk, float)
    for _ in range(p["sk_passes"]):
        sig = sma(sig, p["sk_signal"])
    return sig


def spec_phoenix(days, o, h, l, c, p=DEFAULTS) -> list[dict]:
    sk = special_k(c)
    sig = sk_signal(sk, p)
    line = p["sk_line"]
    return [ev("buy", i, days, sk=float(sk[i]), signal=float(sig[i])) for i in range(1, len(c))
            if not (math.isnan(sk[i]) or math.isnan(sig[i]) or math.isnan(sk[i - 1]) or math.isnan(sig[i - 1]))
            and sk[i] > sig[i] and sk[i - 1] <= sig[i - 1] and sk[i] < line and sig[i] < line]


def spec_structural(days, o, h, l, c, p=DEFAULTS, monthly_history=None) -> list[dict]:
    bars = monthly_closes(days, c)
    done = [b for b in bars if b["complete"]]
    if not done:
        return []
    min_ym = done[0]["ym"]
    warmup = []
    for item in (monthly_history or []):
        raw_ym = item["ym"]
        ym = (raw_ym.year, raw_ym.month) if isinstance(raw_ym, date) else tuple(int(x) for x in str(raw_ym)[:7].split("-"))
        if ym < min_ym:
            warmup.append(dict(ym=ym, close=float(item["close"]), from_candles=False))
    warmup.sort(key=lambda w: w["ym"])
    series = warmup + [dict(b, from_candles=True) for b in done]
    r = sma(rsi([b["close"] for b in series], p["rsi_len"]), p["rsi_avg"])
    idx = {d: i for i, d in enumerate(days)}
    return [ev("buy", idx[series[m]["last_day"]], days, rsi=float(r[m]), month="%d-%02d" % series[m]["ym"])
            for m in range(1, len(series))
            if series[m]["from_candles"] and not (math.isnan(r[m]) or math.isnan(r[m - 1])) and r[m] > 50 >= r[m - 1]]


SPEC = dict(bedrock=spec_bedrock, voyager=spec_voyager, phoenix=spec_phoenix, structural=spec_structural)

# The parameters the app itself runs: the plain spec, except that Special K's signal line is the double 50-session average.
APP = dict(DEFAULTS, sk_passes=2)
STORED = dict(bedrock="ma200_trend", voyager="supertrend_breakout", phoenix="secular_trend", structural="sma_trend")


def expected_events(days, o, h, l, c, p=APP, monthly_history=None) -> list[dict]:
    """What the app's four rules store from these candles, as the rule text states it (migration 77): the spec events plus
    the two rules the plain spec does not spell out.
      Bedrock  every fresh transition is its own trade (ADR-089): several can be open at once, each with its own safety
               level and its own exit (entry_idx / entry_day name the buy it closes); no confirmed pivot low yet -> no signal.
      Voyager  a bearish flip with no open trade (its bullish flip was filtered out) is not an exit. Flips alternate, so a
               bullish flip never arrives while its own trade is open: "one trade at a time" removes nothing (ADR-089).
    Each event: rule (the stored key), type, idx, price (that session's close), stop (Bedrock buy: the safety level),
    pnl (an exit: percent, 2 dp), day; a Bedrock exit also entry_idx and entry_day (the buy it closes).
    Sorted by rule, session, type, entry."""
    out: list[dict] = []
    spec = spec_bedrock(days, o, h, l, c, p)
    exit_of = {e["entry_idx"]: e["idx"] for e in spec if e["type"] == "exit"}
    for e in sorted((e for e in spec if e["type"] == "buy"), key=lambda e: e["idx"]):
        if "level" not in e:                             # no confirmed pivot low yet: no signal
            continue
        out.append(dict(rule=STORED["bedrock"], type="buy", idx=e["idx"], price=float(c[e["idx"]]), stop=e["level"]))
        x = exit_of.get(e["idx"])
        if x is not None:                                # each trade ends on the first later close under its own level
            out.append(dict(rule=STORED["bedrock"], type="exit", idx=x, price=float(c[x]), entry_idx=e["idx"],
                            pnl=round((float(c[x]) / float(c[e["idx"]]) - 1) * 100, 2)))
    is_open, buy = False, None
    for e in spec_voyager(days, o, h, l, c, p):
        if e["type"] == "buy" and not is_open:
            is_open, buy = True, e
            out.append(dict(rule=STORED["voyager"], type="buy", idx=e["idx"], price=float(c[e["idx"]])))
        elif e["type"] == "exit" and is_open:
            is_open = False
            out.append(dict(rule=STORED["voyager"], type="exit", idx=e["idx"], price=float(c[e["idx"]]),
                            pnl=round((float(c[e["idx"]]) / float(c[buy["idx"]]) - 1) * 100, 2)))
    for e in spec_phoenix(days, o, h, l, c, p):
        out.append(dict(rule=STORED["phoenix"], type="buy", idx=e["idx"], price=float(c[e["idx"]])))
    for e in spec_structural(days, o, h, l, c, p, monthly_history=monthly_history):
        out.append(dict(rule=STORED["structural"], type="buy", idx=e["idx"], price=float(c[e["idx"]])))
    for e in out:
        e["day"] = days[e["idx"]]
        if "entry_idx" in e:
            e["entry_day"] = days[e["entry_idx"]]
    return sorted(out, key=lambda e: (e["rule"], e["idx"], e["type"], e.get("entry_idx", -1)))


# ------------------------------------------------------------------ the app's SQL, ported (what it does today)
def _stop_trade(i, n, o, l, c, stop, extra=None):
    """Shared exit of ma200_trend / secular_trend: next open, stop at 4 ATR (low <= stop) or 60-session review."""
    j = i + 1
    if j >= n:
        return None, n - 1
    for m in range(j, min(j + 60, n)):
        if l[m] <= stop:
            return ("STOP_HIT", m), m
    if j + 59 >= n:
        return None, n - 1
    return ("REVIEW_60", j + 59), j + 59


def _mean_tr(tr, i, w):
    lo = max(0, i - w + 1)
    return float(np.mean(tr[lo:i + 1])), i - lo + 1


def sql_ma200(days, o, h, l, c, p=DEFAULTS) -> tuple[list[dict], dict]:
    n = len(c)
    out, trades, diag = [], [], {}
    if n < 300:
        return out, dict(trades=trades, ok=None)
    s = sma(c, 200)
    k = np.arange(1, n + 1, dtype=float)
    slope = np.full(n, np.nan)
    r = np.full(n, np.nan)
    for i in range(n):
        if i >= 99 and not np.isnan(s[i - 99:i + 1]).any():
            slope[i] = 2000 * np.polyfit(k[i - 99:i + 1], s[i - 99:i + 1], 1)[0] / s[i]
        if i >= 99:
            r[i] = np.corrcoef(c[i - 99:i + 1], k[i - 99:i + 1])[0, 1]
    tr = true_range(h, l, c)
    ok = np.full(n, np.nan)
    for i in range(n):
        if not (np.isnan(s[i]) or np.isnan(slope[i]) or np.isnan(r[i])):
            ok[i] = float(c[i] > s[i] and slope[i] >= -0.25 and r[i] >= 0.5)
    busy = 0
    for i in range(n):
        if ok[i] == 1.0 and i > 0 and ok[i - 1] == 0.0 and i > busy:
            a, cnt = _mean_tr(tr, i, 14)
            stop = round(c[i] - 4 * a, 2)
            if cnt >= 14 and stop > 0:
                out.append(ev("buy", i, days, stop=stop))
                res, busy_to = _stop_trade(i, n, o, l, c, stop)
                if res:
                    out.append(ev("exit", res[1], days, result=res[0]))
                trades.append((i, busy_to))
                busy = busy_to
    return out, dict(trades=trades, ok=ok, slope=slope, r=r)


def sql_secular(days, o, h, l, c, p=DEFAULTS) -> tuple[list[dict], dict]:
    n = len(c)
    out, trades = [], []
    if n < 824:
        return out, dict(trades=trades, short=True)
    sk = special_k(c)
    sig = sma(sma(sk, 50), 50)
    tr = true_range(h, l, c)
    busy = 0
    for i in range(5, n):
        vals = (sk[i], sig[i], sk[i - 1], sig[i - 1], sk[i - 5])
        if any(np.isnan(v) for v in vals):
            continue
        if sk[i] > sig[i] and sk[i - 1] <= sig[i - 1] and sk[i] >= sk[i - 5] and sk[i] < -150 and i > busy:
            a, cnt = _mean_tr(tr, i, 14)
            stop = round(c[i] - 4 * a, 2)
            if cnt >= 14 and stop > 0:
                out.append(ev("buy", i, days, stop=stop))
                res, busy_to = _stop_trade(i, n, o, l, c, stop)
                if res:
                    out.append(ev("exit", res[1], days, result=res[0]))
                trades.append((i, busy_to))
                busy = busy_to
    return out, dict(trades=trades, sk=sk, sig=sig, short=False)


def sql_supertrend(days, o, h, l, c, p=DEFAULTS) -> tuple[list[dict], dict]:
    n = len(c)
    out = []
    if n < 221:
        return out, dict(short=True)
    s195 = sma(c, 195)
    slope = np.full(n, np.nan)
    x = np.arange(1, n + 1, dtype=float)
    for i in range(24, n):
        w = s195[i - 24:i + 1]
        if not np.isnan(w).any():
            slope[i] = np.polyfit(x[i - 24:i + 1], w, 1)[0]
    a = atr(h, l, c, 10)
    ub, lb = (h + l) / 2 + 3 * a, (h + l) / 2 - 3 * a
    uf, lf, d = ub.copy(), lb.copy(), np.zeros(n, int)
    for t in range(10, n):                              # 1 = bullish, -1 = bearish (the SQL's convention)
        uf[t] = ub[t] if (ub[t] < uf[t - 1] or c[t - 1] > uf[t - 1]) else uf[t - 1]
        lf[t] = lb[t] if (lb[t] > lf[t - 1] or c[t - 1] < lf[t - 1]) else lf[t - 1]
        d[t] = (1 if c[t] > uf[t - 1] else -1) if d[t - 1] <= 0 else (-1 if c[t] < lf[t - 1] else 1)
    waiting = rbuy = rsell = in_ = False
    setup = conf = xbar = entry = -1
    shigh = 0.0
    for i in range(1, n):
        sold = False
        if in_:
            if rsell and i > xbar:
                out.append(ev("exit", i, days, red_day=days[xbar]))
                in_ = rsell = False
                sold = True
            elif not rsell and d[i] == -1:
                rsell, xbar = True, i
        if not in_ and not sold:
            if rbuy and i > conf:
                in_, rbuy, entry = True, False, i
            valid = d[i] == 1 and d[i - 1] == -1 and (0 if np.isnan(slope[i]) else slope[i]) > 0
            if not in_ and valid:
                waiting, rbuy, setup, shigh = True, False, i, float(h[i])
            if waiting and d[i] != 1:
                waiting = False
            if waiting and i > setup and c[i] >= shigh + 0.05:
                rbuy, conf, waiting = True, i, False
                out.append(ev("buy", i, days, setup_day=days[setup], setup_idx=setup))
    return out, dict(short=False, d=d, slope=slope)


# ------------------------------------------------------------------ matching
def match(a: list[dict], b: list[dict], tol: int) -> dict:
    """Pair events of `a` (stored) with `b` (recomputed) by nearest session, exact first, then within `tol`.
    Offsets are a.idx - b.idx (positive = a is later)."""
    used_a, used_b, pairs = set(), set(), []
    for pass_tol in (0, tol):
        for ia, x in enumerate(a):
            if ia in used_a:
                continue
            best = min(((abs(x["idx"] - y["idx"]), ib) for ib, y in enumerate(b) if ib not in used_b
                        and abs(x["idx"] - y["idx"]) <= pass_tol), default=None)
            if best:
                used_a.add(ia)
                used_b.add(best[1])
                pairs.append((ia, best[1]))
    return dict(pairs=[(a[i], b[j], a[i]["idx"] - b[j]["idx"]) for i, j in sorted(pairs)],
                only_a=[x for i, x in enumerate(a) if i not in used_a],
                only_b=[y for j, y in enumerate(b) if j not in used_b])


def next_exit(events: list[dict], idx: int, day: date | None = None) -> dict | None:
    """The exit that closes buy `idx`: the one that names it (a spec exit's entry_idx, a stored exit's payload.entry_day
    equal to `day`), else, for exits with no link, the first exit after it and before the next buy."""
    def names(e):
        return e.get("entry_idx") is not None or bool((e.get("payload") or {}).get("entry_day"))
    linked = sorted((e for e in events if e["type"] == "exit" and names(e)), key=lambda e: e["idx"])
    if linked:
        return next((e for e in linked if e.get("entry_idx") == idx
                     or (day is not None and (e.get("payload") or {}).get("entry_day") == str(day))), None)
    nxt_buy = min((e["idx"] for e in events if e["type"] == "buy" and e["idx"] > idx), default=10 ** 9)
    return next((e for e in sorted(events, key=lambda e: e["idx"]) if e["type"] == "exit" and idx < e["idx"] < nxt_buy), None)


# ------------------------------------------------------------------ data access (REST, GET only)
def get_client():
    sys.path.insert(0, str(__import__("pathlib").Path(__file__).parent))
    from eod import Rest, load_env      # imported late: unit tests need no network, no yfinance
    return Rest(*load_env())


def q(s: str) -> str:
    return urllib.parse.quote(s, safe="")


def to_day(iso: str) -> date:
    return datetime.fromisoformat(iso.replace("Z", "+00:00")).astimezone(IST).date()


def apply_checks(rows: list[dict], flags: dict[str, dict]) -> tuple[list[dict], int]:
    """What private.trusted_candles does (migration 58): a flagged day's bad open/high/low is replaced by the close."""
    out, n = [], 0
    for r in rows:
        f = flags.get(r["ts"])
        o, h, l, c = float(r["open"]), float(r["high"]), float(r["low"]), float(r["close"])
        if f and f["status"] not in ("real", "market"):
            n += 1
            if f["bad_open"]:
                o = c
            if f["bad_high"]:
                h = max(o, c)
            if f["bad_low"]:
                l = min(o, c)
        out.append(dict(ts=r["ts"], open=o, high=h, low=l, close=c))
    return out, n


def load_symbol(db, sym: str, raw: bool) -> dict:
    s = q(sym)
    rows = db.get_all(f"market_candles?select=ts,open,high,low,close&symbol=eq.{s}&exchange=eq.NSE&interval=eq.1d&order=ts")
    flags = {}
    if not raw:
        flags = {r["ts"]: r for r in db.get_all(
            f"candle_checks?select=ts,status,bad_open,bad_high,bad_low&symbol=eq.{s}&exchange=eq.NSE&order=ts")}
    rows, n_sub = apply_checks(rows, flags)
    hist_rows = db.rpc("svc_get_monthly_history", {"p_symbol": sym, "p_exchange": "NSE"}) if hasattr(db, "rpc") else []
    monthly_history = [dict(ym=date.fromisoformat(r["ym"]), close=float(r["close"])) for r in (hist_rows or [])]
    return dict(symbol=sym, days=[to_day(r["ts"]) for r in rows], o=np.array([r["open"] for r in rows]),
                h=np.array([r["high"] for r in rows]), l=np.array([r["low"] for r in rows]),
                c=np.array([r["close"] for r in rows]), monthly_history=monthly_history,
                substituted=n_sub, flagged=len(flags))


def load_stored(db, sym: str, strategy: str, days: list[date]) -> list[dict]:
    idx = {d: i for i, d in enumerate(days)}
    rows = db.get_all(f"trading_signals?select=signal_type,generated_at,payload&symbol=eq.{q(sym)}&exchange=eq.NSE"
                      f"&strategy=eq.{strategy}&order=generated_at")
    out = []
    for r in rows:
        d = to_day(r["generated_at"])
        pay = r.get("payload") or {}
        if d in idx:
            out.append(dict(type=r["signal_type"], idx=idx[d], day=d, payload=pay))
    return out


def live_start(db, strategy: str) -> date | None:
    r = db.call("GET", f"trading_signals?select=generated_at&strategy=eq.{strategy}&order=generated_at.asc&limit=1")
    return to_day(r[0]["generated_at"]) if r else None


def top_symbols(db, n: int) -> list[str]:
    rows = db.call("GET", f"market_symbols?select=symbol,mcap_rank&segment=eq.equity&exchange=eq.NSE&is_active=is.true"
                          f"&mcap_rank=not.is.null&order=mcap_rank,symbol&limit={n}")
    return [r["symbol"] for r in rows]


# ------------------------------------------------------------------ diagnosis of unmatched events
def why_missing(rule: str, e: dict, sqlev: list[dict], aux: dict, n: int) -> str:
    """A spec event the app did not store: which part of the app's definition kept it out."""
    near = any(x["type"] == "buy" and abs(x["idx"] - e["idx"]) <= DEFAULTS["tol"] for x in sqlev)
    if near:
        return "stored_differs_from_sql_port (data/state)"
    i = e["idx"]
    if rule == "bedrock":
        ok = aux.get("ok")
        if ok is None:
            return "sql_skips_stock (<300 bars)"
        if any(a < i <= b for a, b in aux["trades"]):
            return "sql_open_trade_suppresses"
        if ok[i] == 1.0 and i > 0 and ok[i - 1] == 1.0:
            return "sql_condition_already_true"
        return "sql_trend_filter (slope>=-0.25%/20d and corr(price,time)>=0.5 fail)"
    if rule == "phoenix":
        if aux.get("short"):
            return "sql_needs_824_bars"
        if any(a < i <= b for a, b in aux["trades"]):
            return "sql_open_trade_suppresses"
        return "sql_signal_line_or_rising_filter (SMA of SMA(50); SK>=SK 5 sessions ago)"
    if rule == "voyager":
        if aux.get("short"):
            return "sql_needs_221_bars"
        d = aux["d"]
        flip = any(d[j] == 1 and d[j - 1] == -1 for j in range(max(1, i - 5), min(len(d), i + 6)))
        return "sql_needs_breakout_confirmation_or_slope" if flip else "supertrend_params_differ (ATR10 x3 vs ATR21 x2)"
    return "no_stored_rule"


def why_extra(rule: str, e: dict, spec_state: dict) -> str:
    """A stored event with no spec event nearby: what the owner's definition says on that day."""
    i = e["idx"]
    if rule == "bedrock":
        st = spec_state.get("ok")
        if st is None or math.isnan(st[i]):
            return "spec_not_computable"
        return "spec_condition_true_but_not_fresh" if st[i] == 1.0 else "spec_condition_false (close<=SMA200 or SMA200 falling)"
    if rule == "phoenix":
        sk, sg = spec_state["sk"][i], spec_state["sig"][i]
        if math.isnan(sk) or math.isnan(sg):
            return "spec_not_computable"
        return "spec_no_cross_of_single_sma50"
    if rule == "voyager":
        return "spec_supertrend_21x2_no_flip_here"
    return "n/a"


# ------------------------------------------------------------------ the comparison for one stock and rule
def compare_symbol(db, data: dict, rule: str, since: date | None, p=DEFAULTS, stored_cache=None) -> dict:
    days, o, h, l, c = data["days"], data["o"], data["h"], data["l"], data["c"]
    spec = spec_structural(days, o, h, l, c, p, monthly_history=data.get("monthly_history")) if rule == "structural" else SPEC[rule](days, o, h, l, c, p)
    res = dict(symbol=data["symbol"], bars=len(days), spec_buys=sum(e["type"] == "buy" for e in spec))
    key = RULES[rule]
    if key is None or db is None:
        res["events"] = [dict(day=str(e["day"]), **{k: v for k, v in e.items() if k in ("rsi", "month")}) for e in spec]
        return res
    stored = load_stored(db, data["symbol"], key, days)
    sqlev, aux = ({"bedrock": sql_ma200, "phoenix": sql_secular, "voyager": sql_supertrend}[rule])(days, o, h, l, c, p)
    lag: list[int] = []
    if rule == "voyager":      # the app's buy is a CONFIRMATION of the day SuperTrend turned up (its setup day): compare that day
        idx = {d: i for i, d in enumerate(days)}
        for e in stored:
            sd = (e.get("payload") or {}).get("setup_day")
            if e["type"] == "buy" and sd and date.fromisoformat(sd) in idx:
                lag.append(e["idx"] - idx[date.fromisoformat(sd)])
                e["idx"], e["day"] = idx[date.fromisoformat(sd)], date.fromisoformat(sd)
        for e in sqlev:
            if e["type"] == "buy":
                e["idx"], e["day"] = e["setup_idx"], days[e["setup_idx"]]
    start = (since or date.min)
    inw = lambda e: e["day"] >= start
    s_buy = [e for e in stored if e["type"] == "buy" and inw(e)]
    r_buy = [e for e in spec if e["type"] == "buy" and inw(e)]
    m_buy = [e for e in sqlev if e["type"] == "buy" and inw(e)]
    mt = match(s_buy, r_buy, p["tol"])
    spec_state = dict(ok=None)
    if rule == "bedrock":
        sm = sma(c, p["sma_len"])
        up = slope_ok(sm, p["slope_len"])
        ok = np.where(np.isnan(up), np.nan, (np.asarray(c, float) > sm) & (up == 1.0))
        spec_state = dict(ok=ok)
    elif rule == "phoenix":
        sk = special_k(c)
        spec_state = dict(sk=sk, sig=sk_signal(sk, p))
    res["matched"] = [dict(day=str(a["day"]), spec_day=str(b["day"]), offset=off) for a, b, off in mt["pairs"]]
    res["extra"] = [dict(day=str(e["day"]), why=why_extra(rule, e, spec_state)) for e in mt["only_a"]]
    res["missing"] = [dict(day=str(e["day"]), why=why_missing(rule, e, sqlev, aux, len(days))) for e in mt["only_b"]]
    ms = match(s_buy, m_buy, p["tol"])               # stored vs the SQL port: is the stored row reproducible today?
    res["stored_not_reproducible"] = [str(e["day"]) for e in ms["only_a"]]
    res["sql_port_missing_from_stored"] = [str(e["day"]) for e in ms["only_b"]]
    res["sql_port_buys"] = len(m_buy)
    res["stored_buys"] = len(s_buy)
    # exits of matched buys: stored exit day vs spec exit day
    ex = []
    for a, b, off in mt["pairs"]:
        se, re_ = next_exit(stored, a["idx"], a["day"]), next_exit(spec, b["idx"], b["day"])
        if rule == "voyager" and se is not None and "red_day" in (se.get("payload") or {}):
            red = date.fromisoformat(se["payload"]["red_day"])
            se = dict(se, idx=days.index(red) if red in days else se["idx"])    # the red bar, not the day it was sold
        ex.append("both_open" if se is None and re_ is None else "stored_only" if re_ is None else "spec_only" if se is None
                  else se["idx"] - re_["idx"])
    res["exit_offsets"] = ex
    res["confirmation_lag_sessions"] = lag
    res["spec_buys"] = len(mt["pairs"]) + len(mt["only_b"])          # in the compared window
    return res


# ------------------------------------------------------------------ sanity of the candles
def sanity(db, data: dict, calendar: list[date], split_days: set[date]) -> dict:
    days, o, h, l, c = data["days"], data["o"], data["h"], data["l"], data["c"]
    out = dict(symbol=data["symbol"], bars=len(days))
    out["high_below_open_close"] = int((h < np.maximum(o, c) - 1e-4).sum())
    out["low_above_open_close"] = int((l > np.minimum(o, c) + 1e-4).sum())
    out["non_positive"] = int(((o <= 0) | (h <= 0) | (l <= 0) | (c <= 0)).sum())
    out["duplicate_days"] = len(days) - len(set(days))
    have = set(days)
    out["missing_sessions"] = sorted(str(d) for d in calendar if days and days[0] <= d <= days[-1] and d not in have)
    jumps = []
    for i in range(1, len(c)):
        r = c[i] / c[i - 1]
        if (r > 1.25 or r < 0.75) and not any(abs((days[i] - s).days) <= 3 for s in split_days):
            jumps.append(dict(day=str(days[i]), ratio=round(float(r), 3)))
    out["jumps_over_25pct_no_split"] = jumps
    out["stale"] = bool(calendar and days and days[-1] < calendar[-1])
    out["flagged_days"] = data["flagged"]
    out["substituted_days"] = data["substituted"]
    return out


# ------------------------------------------------------------------ the gate (ADR-087)
# No signal is shown to members or messaged until this recompute agrees with it. Verdicts per stored signal:
#   ok            the recompute has the same rule, type and day, the same price (within 0.01 %), and the candles behind it
#                 pass the data checks
#   mismatch      the recompute does not have it (or has it at another price)
#   data_suspect  the candles the rule rested on failed a check, so neither side can be trusted
# Fail closed: any error while reading or recomputing writes nothing and returns not-ok; a signal with no verdict stays hidden.
GATED = tuple(STORED.values())                       # the rules this module can recompute
NEED = dict(ma200_trend=240, supertrend_breakout=240, secular_trend=830, sma_trend=600)   # sessions of candles a signal rests on
PRICE_TOL = 1e-4                                     # 0.01 %
JUMP = 0.25                                          # a one-day move beyond this needs a recorded split or bonus
SHIFT = 5                                            # sessions: "the same signal, a few days off" is named in the note
WRITE_BATCH = 200
RESEARCH_CHUNK = 100


def candle_problems(days, o, h, l, c, lo: int, hi: int, calendar, split_days) -> list[str]:
    """Data checks on bars lo..hi (inclusive): OHLC consistency, no zero or negative price, no duplicate day, no missing
    session against the trading calendar, no one-day move over 25 % without a recorded split or bonus."""
    out: list[str] = []
    if not len(days):
        return ["no candles stored"]
    lo, hi = max(lo, 0), min(hi, len(days) - 1)
    seg = slice(lo, hi + 1)
    d, oo, hh, ll, cc = days[seg], np.asarray(o[seg], float), np.asarray(h[seg], float), np.asarray(l[seg], float), np.asarray(c[seg], float)
    allp = np.concatenate([oo, hh, ll, cc])
    if np.isnan(allp).any() or (allp <= 0).any():
        out.append("a price is zero, negative or missing")
    tol = np.maximum(0.011, 0.0005 * np.nan_to_num(cc))        # prices are stored to the paisa; Yahoo rounds a little
    if ((hh < np.maximum(oo, cc) - tol) | (ll > np.minimum(oo, cc) + tol) | (hh < ll - tol)).any():
        out.append("a day's high or low does not contain its open and close")
    if len(set(d)) != len(d):
        out.append("a day appears twice")
    have = set(d)
    gaps = [x for x in calendar if d[0] <= x <= d[-1] and x not in have]
    if gaps:
        out.append(f"{len(gaps)} trading session(s) missing (first {gaps[0]})")
    for i in range(1, len(cc)):
        if cc[i - 1] > 0 and (cc[i] / cc[i - 1] > 1 + JUMP or cc[i] / cc[i - 1] < 1 - JUMP) \
                and not any(abs((d[i] - s).days) <= 3 for s in split_days):
            out.append(f"a one-day move of {cc[i] / cc[i - 1] - 1:+.0%} on {d[i]} with no split or bonus on record")
            break
    return out


def _stored_price(r: dict) -> float | None:
    pay = r.get("payload") or {}
    for k in ("close", "exit_price"):
        try:
            v = float(pay[k])
            if v > 0:
                return v
        except (KeyError, TypeError, ValueError):
            pass
    return None


REAL_OPEN = 0.15             # a session that opened this near the last close traded its way to the rest of the move


def real_moves(sym: str, days, c, split_days, fetch, changes) -> set:
    """The 25 %+ days NSE's own file shows as traded: same move, opened near the last close (RECLTD on 4 Jun 2024). A split
    we missed shows the same move too, but it opens at the new price, so it stays a problem (ADR-098)."""
    from nse_days import name_on
    out = set()
    for i in range(1, len(c)):
        if not (c[i - 1] > 0 and abs(c[i] / c[i - 1] - 1) > JUMP) or any(abs((days[i] - s).days) <= 3 for s in split_days):
            continue
        raw = (fetch(days[i]) or {}).get(name_on(sym, days[i], changes))
        if raw and raw.prev > 0 and abs(raw.open / raw.prev - 1) <= REAL_OPEN \
                and abs((raw.close / raw.prev) / (c[i] / c[i - 1]) - 1) <= 0.01:
            out.add(days[i])
    return out


def judge_symbol(rows: list[dict], data: dict, calendar: list, split_days: set, nse: str | None = None,
                 p: dict = APP) -> dict[int, tuple[str, str | None]]:
    """The verdict for each stored signal of one stock. `rows`: id, rule (stored key), type ('buy'/'exit'), day, payload —
    every stored signal of the stock's gated rules (an exit is judged with the buy it closes). `data`: the stock's trusted
    candles (days, o, h, l, c). `nse`: 'review' when the newest stored bar differs from NSE's published one (None = not
    asked / not available). Returns {id: (status, note)}; the note is None for ok."""
    days, o, h, l, c = data["days"], data["o"], data["h"], data["l"], data["c"]
    idx = {d: i for i, d in enumerate(days)}
    exp = {(e["rule"], e["type"], e["day"], e.get("entry_day")): e
           for e in expected_events(days, o, h, l, c, p, monthly_history=data.get("monthly_history"))} if len(days) else {}
    exp_days: dict[tuple[str, str], list] = {}
    for (rule, typ, day, _link) in exp:
        exp_days.setdefault((rule, typ), []).append(day)
    verdict: dict[int, tuple[str, str | None]] = {}
    buy_verdict: dict[tuple[str, date], tuple[str, str | None]] = {}   # (rule, day) -> the verdict of that stored buy
    last_buy: dict[str, tuple[str, str | None]] = {}          # per rule: the verdict of the latest stored buy before this row
    for r in sorted(rows, key=lambda r: (r["rule"], r["day"], r["type"] != "buy")):
        rule, typ, day = r["rule"], r["type"], r["day"]
        link = _link_day(rule, typ, r.get("payload"))
        v: tuple[str, str | None]
        i = idx.get(day)
        if i is None:
            v = ("data_suspect", f"no candle is stored for {day}")
        else:
            bad = candle_problems(days, o, h, l, c, i - NEED.get(rule, 600), i, calendar, split_days)
            if i == len(days) - 1 and nse == "review":
                bad.append("the newest price differs from NSE's published close")
            e = exp.get((rule, typ, day, link))
            if bad:
                v = ("data_suspect", bad[0] + (f" (+{len(bad) - 1} more)" if len(bad) > 1 else ""))
            elif e is None:
                near = [d for d in exp_days.get((rule, typ), []) if abs((d - day).days) <= SHIFT + 2]
                if typ == "exit" and rule == STORED["bedrock"] and link is None:
                    v = ("mismatch", "the exit does not name the buy it closes (replay the rule)")
                elif typ == "exit" and rule == STORED["bedrock"] and (rule, "exit", day) in {k[:3] for k in exp}:
                    v = ("mismatch", f"the recompute has a {rule} exit on {day}, but not one closing the buy of {link}")
                else:
                    v = ("mismatch", f"the recompute has no {rule} {typ} on {day}"
                                     + (f"; it has one on {min(near, key=lambda d: abs((d - day).days))}" if near else ""))
            else:
                sp = _stored_price(r)
                pay = r.get("payload") or {}
                if sp is None:
                    v = ("mismatch", "no price stored on the signal")
                elif abs(sp - e["price"]) > PRICE_TOL * e["price"]:
                    v = ("mismatch", f"price {sp:.2f} stored, {e['price']:.2f} recomputed")
                elif typ == "buy" and "stop" in e and _num(pay.get("stop")) is not None \
                        and abs(_num(pay["stop"]) - e["stop"]) > PRICE_TOL * e["stop"]:
                    v = ("mismatch", f"safety level {_num(pay['stop']):.2f} stored, {e['stop']:.2f} recomputed")
                elif typ == "exit" and "pnl" in e and _num(pay.get("pnl_pct")) is not None \
                        and abs(_num(pay["pnl_pct"]) - e["pnl"]) > 0.02:
                    v = ("mismatch", f"result {_num(pay['pnl_pct']):.2f} % stored, {e['pnl']:.2f} % recomputed")
                else:
                    v = ("ok", None)
        if typ == "exit" and rule in ("ma200_trend", "supertrend_breakout") and v[0] == "ok":
            # an exit is shown only with the buy it closes: the one it names (Trend Strength), else the one before it
            b = buy_verdict.get((rule, link)) if link is not None else last_buy.get(rule)
            if b is None:
                v = ("mismatch", "no stored buy for this exit")
            elif b[0] != "ok":
                v = (b[0], "the buy it closes is withheld")
        if typ == "buy":
            last_buy[rule] = v
            buy_verdict[(rule, day)] = v
        verdict[r["id"]] = v
    return verdict


def _link_day(rule: str, typ: str, payload) -> date | None:
    """The buy day a stored Trend Strength exit names (payload.entry_day); None for every other signal."""
    if typ != "exit" or rule != STORED["bedrock"]:
        return None
    try:
        return date.fromisoformat(str((payload or {}).get("entry_day"))[:10])
    except ValueError:
        return None


def _num(x) -> float | None:
    try:
        v = float(x)
        return v if math.isfinite(v) else None
    except (TypeError, ValueError):
        return None


def live_gated_rules(db) -> tuple[list[str], list[str]]:
    """(live rules this module recomputes, live rules it cannot: their signals stay hidden)."""
    live = [r["key"] for r in db.get_all("rule_settings?select=key&status=eq.live&order=key")]
    return [k for k in live if k in GATED], [k for k in live if k not in GATED]


def confirmed_moves(loaded: dict, fetch=None, changes=None, log=print) -> dict[str, set]:
    """`real_moves` for every loaded stock, one file per day. NSE out of reach: none is confirmed, those signals stay withheld."""
    from functools import lru_cache
    from nse_days import fetch_day, get, symbol_changes
    out: dict[str, set] = {}
    try:
        file = lru_cache(maxsize=None)(fetch or fetch_day)
        jumps = {s for s, (d, _sp, _r) in loaded.items() if any(a > 0 and abs(b / a - 1) > JUMP for a, b in zip(d["c"], d["c"][1:]))}
        if jumps and changes is None:
            changes = symbol_changes(get("/content/equities/symbolchange.csv"))
        for s in sorted(jumps):
            d, sp, _rows = loaded[s]
            if got := real_moves(s, d["days"], d["c"], sp, file, changes):
                out[s] = got
        if out:
            log("gate: big moves NSE confirms: " + ", ".join(f"{s} {min(x)}" for s, x in out.items()))
    except Exception as e:                                   # noqa: BLE001 — a second opinion, never a reason to stop
        log(f"gate: NSE's files not reachable for the big moves ({str(e)[:120]})")
    return out


def nse_latest(db, symbols: list[str], nse=None, log=print) -> dict[str, str]:
    """{symbol: 'review'} for stocks whose newest stored bar differs from NSE's published price (nse_check.py's comparison).
    NSE's figures are never stored. Not reachable / out of budget: {} and a log line — never an error."""
    if not symbols:
        return {}
    try:
        import nse_check as N
        from eod import Candle
        nse = nse or N.NseMcp(max_calls=40, max_seconds=90)
        nse.connect()
        out: dict[str, str] = {}
        for part in N.chunks(sorted(symbols), N.BULK):
            ours = {}
            for s in part:
                r = db.call("GET", f"market_candles?select=ts,open,high,low,close,volume&symbol=eq.{q(s)}&exchange=eq.NSE"
                                   f"&interval=eq.1d&order=ts.desc&limit=1") or []
                if r:
                    ours[s] = Candle(s, to_day(r[0]["ts"]), float(r[0]["open"]), float(r[0]["high"]), float(r[0]["low"]),
                                     float(r[0]["close"]), int(r[0]["volume"] or 0))
            doc = nse.call("get_bulk_quote", {"symbols": list(ours)})
            quotes = {str(x.get("symbol")): x for x in doc.get("quotes") or [] if isinstance(x, dict)}
            for s, cd in ours.items():
                vd = N.compare_quote(cd, quotes.get(s))
                if vd.status == "review" and any(" volume: ours" not in ln for ln in vd.lines):
                    out[s] = "review"
        return out
    except Exception as e:                                   # noqa: BLE001 — NSE is a second opinion, never a dependency
        log(f"gate: NSE latest-bar check skipped ({str(e)[:120]})")
        return {}


def verify_recent(db, days: int = 10, recheck: bool = False, write: bool = True, everything: bool = False,
                  use_nse: bool = True, log=print, nse=None, symbols: list[str] | None = None) -> dict:
    """Recompute and judge every signal of the live gated rules that has no verdict yet, whatever its age (a stock that
    only just entered the top 500 has years of unchecked signals; none may stay unchecked), and store the verdicts through
    svc_set_signal_verification. `recheck` judges signals that already have a verdict again: the last `days` sessions of
    them, or all of them with `everything`. `symbols` limits the run to those stocks. Returns {ok, counts, withheld,
    errors, written, symbols}. Fail closed: if anything goes wrong while reading or recomputing, nothing is written,
    `ok` is False, `errors` says why."""
    res: dict = dict(ok=False, counts=Counter(), withheld=[], errors=[], written=0, symbols=0)
    try:
        rules, unchecked_rules = live_gated_rules(db)
        for k in unchecked_rules:
            log(f"gate: rule {k} is live but has no recompute: its signals stay hidden from members")
        if not rules:
            res["ok"] = True
            log("gate: no live rule to check")
            return res
        cal = sorted({to_day(r["ts"]) for r in db.get_all(
            "market_candles?select=ts&symbol=eq.NIFTY&exchange=eq.NSE&interval=eq.1d&order=ts")})
        if not cal:
            raise RuntimeError("no trading calendar (NIFTY candles) to check against")
        flt = f"&strategy=in.({','.join(rules)})&exchange=eq.NSE"
        if not recheck:
            flt += "&verify_status=is.null"                        # every unchecked signal, of any age
        elif not everything:
            since = datetime.combine(cal[-days] if len(cal) >= days else cal[0], datetime.min.time(), tzinfo=IST)
            flt += "&generated_at=gte." + q(since.isoformat())
        recent_from = datetime.combine(cal[-days] if len(cal) >= days else cal[0], datetime.min.time(), tzinfo=IST)
        todo: list[dict] = []
        for part in ([None] if symbols is None else [[s] for s in sorted(set(symbols))]):
            sf = "" if part is None else f"&symbol=eq.{q(part[0])}"
            todo += db.get_all("trading_signals?select=id,symbol,generated_at&order=symbol,generated_at" + flt + sf)
        targets: dict[str, set[int]] = {}
        for r in todo:
            targets.setdefault(r["symbol"], set()).add(r["id"])
        # signals older than the nightly window were made before their verdicts could exist (a replay, a new top-500 stock,
        # a fixed candle): their research notes are rebuilt too
        backfill = everything or any(datetime.fromisoformat(r["generated_at"].replace("Z", "+00:00")) < recent_from for r in todo)
        res["symbols"] = len(targets)
        log(f"gate: {len(todo)} signal(s) to check on {len(targets)} stock(s), rules {', '.join(rules)}"
            f"{' (re-check of every verdict)' if recheck else ''}")
        if not todo:
            res["ok"] = True
            return res
        loaded: dict[str, tuple[dict, set, list[dict]]] = {}
        for sym in sorted(targets):
            data = load_symbol(db, sym, raw=False)
            splits = {date.fromisoformat(x["ex_date"][:10]) for x in db.get_all(
                f"corporate_actions?select=ex_date&symbol=eq.{q(sym)}&order=ex_date")}
            stored = []
            for r in db.get_all(f"trading_signals?select=id,strategy,signal_type,generated_at,payload&symbol=eq.{q(sym)}"
                                f"&exchange=eq.NSE&strategy=in.({','.join(rules)})&order=generated_at"):
                stored.append(dict(id=r["id"], rule=r["strategy"], type=r["signal_type"], day=to_day(r["generated_at"]),
                                   payload=r.get("payload") or {}))
            loaded[sym] = (data, splits, stored)
        newest = {s: loaded[s][0]["days"][-1] for s in loaded if loaded[s][0]["days"]}
        on_newest = [s for s in loaded if s in newest and any(r["day"] == newest[s] and r["id"] in targets[s] for r in loaded[s][2])]
        flagged = nse_latest(db, on_newest, nse=nse, log=log) if (use_nse and on_newest) else {}
        moves = confirmed_moves(loaded, log=log) if use_nse else {}
        out_rows: list[dict] = []
        for sym, (data, splits, stored) in loaded.items():
            splits = splits | moves.get(sym, set())
            verdicts = judge_symbol(stored, data, cal, splits, flagged.get(sym))
            for rid in sorted(targets[sym]):
                status, note = verdicts[rid]
                res["counts"][status] += 1
                out_rows.append(dict(id=rid, status=status, note=note))
                if status != "ok":
                    r = next(x for x in stored if x["id"] == rid)
                    res["withheld"].append(dict(symbol=sym, rule=r["rule"], type=r["type"], day=str(r["day"]), status=status, note=note))
    except Exception as e:                                   # noqa: BLE001 — fail closed: nothing is marked ok
        res["errors"].append(str(e)[:300])
        log(f"gate: FAILED, nothing was marked ok ({str(e)[:300]})")
        return res
    log(f"gate: {dict(res['counts'])}")
    for w in res["withheld"][:40]:
        log(f"gate:   withheld {w['status']:<12} {w['symbol']} {w['rule']} {w['type']} {w['day']}: {w['note']}")
    if len(res["withheld"]) > 40:
        log(f"gate:   ... and {len(res['withheld']) - 40} more")
    if not write:
        log("gate: dry run, nothing written")
        res["ok"] = True
        return res
    try:
        for i in range(0, len(out_rows), WRITE_BATCH):
            part = out_rows[i:i + WRITE_BATCH]
            db.rpc("svc_set_signal_verification", {"p_rows": part})
            res["written"] += len(part)
        db.rpc("svc_refresh_record_summaries")
        if backfill:                         # old signals: their notes were built before the verdicts existed
            from eod import run_split
            syms = sorted(targets)
            for i in range(0, len(syms), RESEARCH_CHUNK):
                run_split(db, "svc_refresh_research", syms[i:i + RESEARCH_CHUNK], {}, lambda n: None)
    except Exception as e:                                   # noqa: BLE001
        res["errors"].append(str(e)[:300])
        log(f"gate: FAILED while writing verdicts ({str(e)[:300]}); {res['written']} written, the rest stay unchecked (hidden)")
        return res
    res["ok"] = True
    log(f"gate: {res['written']} verdict(s) written")
    return res


def verify_symbols(db, symbols: list[str], write: bool = True, use_nse: bool = False, log=print, nse=None) -> dict:
    """Re-check the WHOLE history of these stocks: every stored signal of the live gated rules, checked or not, is
    recomputed from the stock's candles as they are now and judged again; the verdicts are stored and the research notes
    rebuilt. Used after a candle fix (a split or bonus adjusted by eod.py) and after a replay of a rule. Same result shape
    and fail-closed behaviour as verify_recent."""
    return verify_recent(db, recheck=True, everything=True, write=write, use_nse=use_nse, log=log, nse=nse,
                         symbols=list(symbols))


# ------------------------------------------------------------------ report
def summarise(rule: str, per: list[dict]) -> dict:
    s = dict(rule=rule, stocks=len(per))
    if not per or "matched" not in per[0]:
        s["events_per_stock"] = {r["symbol"]: len(r.get("events", [])) for r in per}
        s["signals"] = sum(s["events_per_stock"].values())
        return s
    s["spec_buys_in_window"] = sum(r["spec_buys"] for r in per)
    offs = Counter(m["offset"] for r in per for m in r["matched"])
    s["stored_buys"] = sum(r["stored_buys"] for r in per)
    s["sql_port_buys"] = sum(r["sql_port_buys"] for r in per)
    s["matched_exact"] = offs.get(0, 0)
    s["matched_with_offset"] = sum(v for k, v in offs.items() if k != 0)
    s["offset_histogram_sessions"] = dict(sorted(offs.items()))
    s["extra_stored"] = sum(len(r["extra"]) for r in per)
    s["missing_from_stored"] = sum(len(r["missing"]) for r in per)
    s["extra_by_cause"] = dict(Counter(x["why"] for r in per for x in r["extra"]))
    s["missing_by_cause"] = dict(Counter(x["why"] for r in per for x in r["missing"]))
    s["stored_not_reproducible_from_todays_candles"] = sum(len(r["stored_not_reproducible"]) for r in per)
    s["exit_offsets"] = dict(Counter(str(x) for r in per for x in r["exit_offsets"]))
    if any(r.get("confirmation_lag_sessions") for r in per):
        s["buy_lag_after_supertrend_flip_sessions"] = dict(sorted(Counter(x for r in per for x in r["confirmation_lag_sessions"]).items()))
    return s


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--symbols", help="comma list, 'all', or omit for the top --top by market cap")
    ap.add_argument("--top", type=int, default=40)
    ap.add_argument("--rule", default="all", help="bedrock|voyager|phoenix|structural|all (or the stored key)")
    ap.add_argument("--since", help="only compare signals on/after this date (default: the rule's first stored signal)")
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--sanity", action="store_true", help="candle checks instead of signal comparison")
    ap.add_argument("--raw", action="store_true", help="raw candles instead of the trusted view (price-guard flags applied)")
    ap.add_argument("--tol", type=int, default=DEFAULTS["tol"], help="sessions within which two signals are the same")
    ap.add_argument("--sma-len", type=int, default=DEFAULTS["sma_len"])
    ap.add_argument("--slope-len", type=int, default=DEFAULTS["slope_len"], help="SMA200 values the least-squares slope is fitted to")
    ap.add_argument("--pivot", type=int, default=DEFAULTS["pivot"], help="pivot-low bars each side")
    ap.add_argument("--rsi-len", type=int, default=DEFAULTS["rsi_len"])
    ap.add_argument("--st-atr", type=int, default=DEFAULTS["st_atr"])
    ap.add_argument("--st-factor", type=float, default=DEFAULTS["st_factor"])
    ap.add_argument("--sk-passes", type=int, default=1, help="SMA passes for the Special K signal line (2 = the app's)")
    ap.add_argument("--gate", action="store_true", help="the signal gate: judge signals with no verdict yet (see below)")
    ap.add_argument("--days", type=int, default=10, help="--gate --recheck: sessions back to judge again (default 10)")
    ap.add_argument("--all", action="store_true", help="--gate --recheck: every signal ever, not only the last --days (a plain --gate always sweeps every unchecked signal, of any age)")
    ap.add_argument("--recheck", action="store_true", help="--gate: judge signals that already have a verdict again")
    ap.add_argument("--write", action="store_true", help="--gate: store the verdicts (default: a dry run that prints only)")
    ap.add_argument("--dry-run", action="store_true", help="--gate: print only (the default; wins over --write)")
    ap.add_argument("--no-nse", action="store_true", help="--gate: skip the newest-bar check against NSE")
    a = ap.parse_args(argv)
    if a.gate:
        write = a.write and not a.dry_run
        if a.symbols and a.symbols != "all":                       # whole history of these stocks
            res = verify_symbols(get_client(), [x.strip() for x in a.symbols.split(",") if x.strip()], write=write,
                                 use_nse=not a.no_nse)
        else:
            res = verify_recent(get_client(), days=a.days, recheck=a.recheck, write=write, everything=a.all, use_nse=not a.no_nse)
        return 0 if res["ok"] else 1
    p = dict(DEFAULTS, tol=a.tol, sma_len=a.sma_len, slope_len=a.slope_len, pivot=a.pivot, rsi_len=a.rsi_len,
             st_atr=a.st_atr, st_factor=a.st_factor, sk_passes=a.sk_passes)
    db = get_client()
    if a.symbols == "all":
        syms = [r["symbol"] for r in db.get_all("market_symbols?select=symbol&exchange=eq.NSE&is_active=is.true&order=symbol")]
    elif a.symbols:
        syms = [s.strip() for s in a.symbols.split(",") if s.strip()]
    else:
        syms = top_symbols(db, a.top)
    since = date.fromisoformat(a.since) if a.since else None
    data = {s: load_symbol(db, s, a.raw) for s in syms}
    report: dict = {"symbols": len(syms), "parameters": p}
    if a.sanity:
        cal = sorted({to_day(r["ts"]) for r in db.get_all("market_candles?select=ts&symbol=eq.NIFTY&exchange=eq.NSE&interval=eq.1d&order=ts")})
        rows = [sanity(db, d, cal, set(to_day(x["ex_date"] + "T10:00:00+00:00") for x in db.get_all(
            f"corporate_actions?select=ex_date&symbol=eq.{q(s)}&order=ex_date"))) for s, d in data.items()]
        report["sanity"] = rows
    else:
        names = list(RULES) if a.rule == "all" else [next(k for k, v in RULES.items() if a.rule in (k, v))]
        report["rules"] = {}
        for rule in names:
            key = RULES[rule]
            st = since or (live_start(db, key) if key else None)
            per = [compare_symbol(db, d, rule, st, p) for d in data.values() if len(d["days"]) > 0]
            report["rules"][rule] = dict(summary=summarise(rule, per), since=str(st) if st else None, per_stock=per)
    if a.json:
        print(json.dumps(report, indent=1, default=str))
        return 0
    if a.sanity:
        bad = [r for r in report["sanity"] if r["high_below_open_close"] or r["low_above_open_close"] or r["non_positive"]
               or r["duplicate_days"] or r["missing_sessions"] or r["jumps_over_25pct_no_split"] or r["stale"]]
        print(f"sanity: {len(report['sanity'])} symbols, {len(bad)} with findings")
        for r in bad:
            print(" ", r["symbol"], {k: v for k, v in r.items() if v and k not in ("symbol", "bars", "flagged_days", "substituted_days")})
        return 1 if bad else 0
    for rule, r in report["rules"].items():
        print(f"== {rule}  (compare from {r['since']})")
        print(json.dumps(r["summary"], indent=1, default=str))
    return 0


if __name__ == "__main__":
    sys.exit(main())
