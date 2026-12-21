"""Read-only accuracy audit of the market data the app shows.

    python pipelines/eod/audit.py              # core list (2-year history) + 60 random others
    python pipelines/eod/audit.py --all        # every active symbol (~3,600; slow)
    python pipelines/eod/audit.py --symbols TCS,INFY

1. Stored candles vs a fresh Yahoo download (same rounding) — must match exactly.
2. Sanity: OHLC consistency, duplicates, gaps, one-day moves > 18 % without the volume of a
   real move, stale symbols. The hard checks cover indices and the 100 largest companies.
3. Every derived number recomputed independently in pandas and compared with
   what the app reads: market_snapshot (last, prev close, change, change %,
   52-week high/low, RSI), rsi_events (Wilder RSI 14), trading_signals
   (SMA 20/50 crosses and RSI reversals, each up to the day it was retired, ADR-036/037 — the other rules are
   checked by their own cross-checks in research/strategies/), 
   backtest_ledgers (monthly SIP).
Writes nothing. Exit code 1 if any check fails.

FAIL is a wrong number in the database. REVIEW is Yahoo being Yahoo, listed but not failing the run (each case was
seen on live data, Oct-Nov 2026): the newest session missing on one side (Yahoo publishes some tickers' bar late and
its copy flips between runs; the next run re-fetches ten days) — unless more than a tenth of the symbols lack it,
which fails: the site is a day old, a thinly traded fund's past day that Yahoo later
dropped, the newest session's volume revised after the close, an index Yahoo serves no daily history for, a
retired rule's signal computed on prices Yahoo revised afterwards, a SIP ledger computed before the nightly trim.
"""

from __future__ import annotations

import argparse
import random
from decimal import ROUND_HALF_UP, Decimal
import sys
import urllib.parse
from datetime import date, datetime, timedelta, timezone

import pandas as pd

from eod import CALENDAR_STOCKS, CALENDAR_SYMBOL, HISTORY_FROM, sessions, IST, Rest, chunks, fetch, last_settled_day, load_env, repair_series, to_candles, yahoo_ticker

TOL_PRICE = 0.005    # numeric(14,4) vs 2-dp floats
TOL_RSI = 0.011      # SQL rounds to 2 dp
TOL_PCT = 0.011      # change % rounded to 2 dp in SQL (half away from zero) and pandas (half to even)
TOL_SIP = 0.05       # SIP value: numeric units × close in SQL vs float in pandas
# RSI and the signals built on it depend on every earlier close; retention trims the oldest bars
# each night, so values from a stock's first sessions were computed with history no longer stored.
# Wilder RSI forgets a start-up difference by (13/14)^n — under the tolerance after ~120 sessions.
WARMUP = 120
# Signal rules this audit recomputes from the candles; the others have their own cross-checks.
RECOMPUTED = ("sma_20_50_cross", "rsi_reversal")
# Gaps checked by hand: the vendor has no bars for these days (the dates the gap ends on; see the note).
_SECTOR_GAP = "Yahoo stopped serving daily history for NSE sector indices around 1 Oct 2026; 1-7 Oct are missing"
REVIEWED_GAPS = {(s, "2026-10-08"): _SECTOR_GAP for s in ("NIFTYFINSERV", "NIFTYMEDIA", "NIFTYMIDCAP100", "NIFTYSMALLCAP100")}
# Big one-day moves checked by hand and found real (the date's price is right; see the note).
REVIEWED_MOVES = {
    ("IDEA", "2025-04-01"): "+19 % on the government's dues-to-equity conversion; Yahoo's volume for the day is wrong",
    # History the 500 largest gained in ADR-041 (checked 5 Nov 2026 against Yahoo's bars):
    ("IDEA", "2024-09-19"): "-19.5 % in the session (opened 12.99 on 12.90) after the Supreme Court dismissed the AGR plea",
    ("PAYTM", "2024-02-01"): "-20 % lower circuit at the open, the day after the RBI's curbs on Paytm Payments Bank",
}


class Report:
    def __init__(self):
        self.fails: list[str] = []
        self.warns: list[str] = []
        self.passes = 0

    def warn(self, ok: bool, label: str):
        if not ok:
            self.warns.append(label)

    def check(self, ok: bool, label: str):
        if ok:
            self.passes += 1
        else:
            self.fails.append(label)


def wilder_rsi(close: pd.Series, n: int = 14) -> pd.Series:
    d = close.diff()
    gain, loss = d.clip(lower=0), (-d).clip(lower=0)
    ag, al = [float("nan")] * len(close), [float("nan")] * len(close)
    if len(close) > n:
        g, l = gain.iloc[1:n + 1].mean(), loss.iloc[1:n + 1].mean()
        ag[n], al[n] = g, l
        for i in range(n + 1, len(close)):
            g = (g * (n - 1) + gain.iloc[i]) / n
            l = (l * (n - 1) + loss.iloc[i]) / n
            ag[i], al[i] = g, l
    ag, al = pd.Series(ag, index=close.index), pd.Series(al, index=close.index)
    rsi = 100 - 100 / (1 + ag / al)
    return rsi.where(al != 0, 100.0).where(ag.notna())


def exact_sma(closes: list[Decimal], n: int) -> list[Decimal]:
    """Running mean over the last n closes (fewer at the start), in exact decimals like the SQL."""
    out, total = [], Decimal(0)
    for i, c in enumerate(closes):
        total += c
        if i >= n:
            total -= closes[i - n]
        out.append(total / min(i + 1, n))
    return out


def vendor_has_history(fresh_days: int, stored_days: int) -> bool:
    """False when Yahoo returns (almost) nothing for a window the database has filled: no vendor copy to compare
    with (NSE sector indices since Oct 2026 return only the live bar)."""
    return fresh_days > 2 or stored_days <= 2 * fresh_days


def overrides_by_day(rows: list[dict]) -> dict:
    """svc_candle_overrides rows -> {(symbol, IST day): row}: the repaired days (migration 65, ADR-066)."""
    return {(o["symbol"], pd.Timestamp(o["ts"]).tz_convert(IST).date()): o for o in rows or []}


# Days after a repaired day in which a retired rule's frozen signals may differ from today's prices: RSI 14 carries a
# changed close for about WARMUP sessions (LT's 3 Jun 2025 RSI exit moved with the 18 Mar 2025 repair, 77 days later).
REPAIR_SHADOW = 180


def near_repair(day, repaired_days) -> bool:
    """A retired rule's signal on `day` was computed on prices repaired since (ADR-066): its stored history can't match
    a recomputation on the repaired prices (RSI and SMA crossings move for a while after a changed close)."""
    return any(r <= day <= r + timedelta(days=REPAIR_SHADOW) for r in repaired_days)


def matches_override(stored: dict, override: dict) -> bool:
    """A repaired day is right when it holds its override (the database writes it whatever Yahoo sends)."""
    return all(abs(float(stored[k]) - float(override[k])) <= TOL_PRICE for k in ("open", "high", "low", "close")) \
        and int(stored["volume"]) == int(override["volume"])


def split_extra(extra: list, newest_stored, strict: bool) -> tuple[list, list]:
    """Stored days Yahoo's fresh copy lacks -> (fail, review). The newest stored session is often not on Yahoo yet
    (it publishes some tickers late and its copy flips between runs); thinly traded funds lose past days on Yahoo.
    A past day missing for an index or a top-100 company is a real difference."""
    if not strict:
        return [], list(extra)
    return [d for d in extra if d != newest_stored], [d for d in extra if d == newest_stored]


def sessions_behind(day, newest, calendar: list) -> int:
    """How many trading sessions after `day`, up to and including `newest`, the calendar has."""
    if day is None:
        return 10**6
    return sum(1 for d in calendar if day < d <= newest)


def widespread(n: int, of: int) -> bool:
    """More than a tenth (and more than a handful) of the symbols share a vendor lag: a stale site, not one late ticker."""
    return n > max(5, of // 10)


def revised_since(stored_rsi, recomputed_rsi) -> bool:
    """A stored signal's own RSI no longer matches today's prices: they were revised after it was written."""
    try:
        return abs(float(stored_rsi) - float(recomputed_rsi)) > TOL_RSI
    except (TypeError, ValueError):
        return False


def repeats_side(signal: tuple, stored: set) -> bool:
    """A crossing rule's stored signal on the same side as the one before it (two exits in a row): impossible on one
    price history, so a price was revised between the two writes. The retired SMA 20/50 rule never rewrites a stored
    signal, so both stay as history (INTERNET, 7 and 8 Oct 2026)."""
    before = [s for s in stored if s[0] == signal[0] and s[2] < signal[2]]
    return bool(before) and max(before, key=lambda s: s[2])[1] == signal[1]


SPIKE = 0.12


def spike_days(c: pd.DataFrame) -> list[str]:
    """The price guard's rule (migration 57, ADR-053): a day whose open, low or high is more than 12 % away from both
    the close before and its own close. `c` is indexed by timestamp with float open/high/low/close; IST days."""
    pc = c.close.shift()
    # The database compares exact decimals (a low exactly 12 % under the close is not a spike); floats make 14.25 * 0.88
    # a hair above 12.54 and would flag it (INDIAVIX 15 Dec 2026), so the limits get a relative margin far below a price tick.
    lo = pd.concat([pc, c.close], axis=1).min(axis=1) * (1 - SPIKE) * (1 - 1e-9)
    hi = pd.concat([pc, c.close], axis=1).max(axis=1) * (1 + SPIKE) * (1 + 1e-9)
    bad = pc.notna() & (pc > 0) & ((c.open < lo) | (c.open > hi) | (c.high > hi) | (c.low < lo))
    return [str(t.tz_convert(IST).date()) for t in c.index[bad]]


def get(db: Rest, table: str, query: str) -> pd.DataFrame:
    return pd.DataFrame(db.call("GET", f"{table}?{query}"))


def main(argv=None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--symbols")
    ap.add_argument("--days", type=int, default=30, help="window for the Yahoo re-download comparison")
    ap.add_argument("--all", action="store_true", help="every active symbol instead of a sample")
    ap.add_argument("--sample", type=int, default=60, help="random non-core symbols to include (default 60)")
    args = ap.parse_args(argv)

    db = Rest(*load_env())
    settled = last_settled_day(datetime.now(timezone.utc))
    meta = {m["symbol"]: m for m in db.symbols()}
    core = {s for s, m in meta.items() if m["history_days"] >= 760}
    # Blue chips and indices get the hard staleness / gap / big-move checks; mid caps hit 20 % bands.
    strict = {s for s, m in meta.items() if m["segment"] == "index" or (m.get("mcap_rank") or 10**9) <= 100}
    if args.symbols:
        symbols = [s for s in args.symbols.split(",") if s in meta]
    elif args.all:
        symbols = sorted(meta)
    else:
        rest = sorted(set(meta) - core)
        symbols = sorted(core) + random.Random(settled.toordinal()).sample(rest, min(args.sample, len(rest)))
    symbols += [x for x in (CALENDAR_SYMBOL, *CALENDAR_STOCKS) if x in meta and x not in symbols]
    r = Report()

    # ---- 1. stored vs fresh Yahoo
    frames = fetch({s: yahoo_ticker(s, meta[s].get("vendor_ticker")) for s in symbols},
                   settled - timedelta(days=args.days), settled + timedelta(days=1))
    # Same trading calendar as the pipeline: Yahoo's flat holiday bars aren't sessions.
    calendar = sessions({c.day for c in to_candles(CALENDAR_SYMBOL, frames.get(CALENDAR_SYMBOL), settled)[0]},
                        {x: {c.day for c in to_candles(x, frames.get(x), settled)[0] if c.volume > 0} for x in CALENDAR_STOCKS})
    latest_dates = {}
    late = []                                           # Yahoo has a newer session than the DB
    # Days repaired from another source (ADR-066) are checked against their override, not against Yahoo's copy.
    try:
        rows, off = [], 0
        while True:                                     # every repaired day of these symbols, past PostgREST's 1,000 rows
            part = db.call("POST", f"rpc/svc_candle_overrides?order=symbol,ts&limit=1000&offset={off}",
                           {"p_symbols": symbols, "p_since": None}) or []
            rows += part
            if len(part) < 1000:
                break
            off += 1000
        all_overrides = overrides_by_day(rows)
        window_start = settled - timedelta(days=args.days)
        overrides = {k: v for k, v in all_overrides.items() if k[1] >= window_start}
    except RuntimeError as e:
        all_overrides = {}
        overrides = {}
        r.warn(False, f"repaired bars: candle_overrides not readable ({str(e)[:80]})")
    for s in symbols:
        fresh, _ = to_candles(s, frames.get(s), settled)
        if calendar:
            fresh = [c for c in fresh if c.day in calendar]
        if meta[s].get("segment") != "index":           # the pipeline stores Yahoo's history after this repair
            fresh, _ = repair_series(fresh)
        q = urllib.parse.quote(s)
        stored = get(db, "market_candles", f"select=ts,open,high,low,close,volume&symbol=eq.{q}&exchange=eq.NSE&interval=eq.1d"
                                           f"&ts=gte.{(settled - timedelta(days=args.days)).isoformat()}&order=ts")
        st = {pd.Timestamp(x["ts"]).tz_convert(IST).date(): x for x in stored.to_dict("records")} if len(stored) else {}
        latest_dates[s] = max(st) if st else None
        fresh_days = {c.day for c in fresh}
        if not vendor_has_history(len(fresh_days), len(st)):
            r.warn(False, f"{s}: Yahoo returns {len(fresh_days)} bar(s) for the last {args.days} days, the DB has {len(st)}; not cross-checked")
            continue
        repaired = {d for (x, d) in overrides if x == s}
        for d in sorted(repaired & set(st)):
            r.check(matches_override(st[d], overrides[(s, d)]),
                    f"{s} {d}: repaired day differs from its override: DB {st[d]['close']} v{st[d]['volume']}, "
                    f"override {overrides[(s, d)]['close']} v{overrides[(s, d)]['volume']}")
        for c in fresh:
            if c.day in repaired:
                continue
            row = st.get(c.day)
            if row is None:
                # Yahoo has a newer session than the DB: published after the load; the next run stores it.
                newer = bool(st) and c.day > max(st)
                if newer:
                    late.append(s)
                (r.warn if newer else r.check)(False, f"{s} {c.day}: on Yahoo, missing in DB")
                continue
            ohlc = all(abs(float(row[k]) - getattr(c, k)) <= TOL_PRICE for k in ("open", "high", "low", "close"))
            label = (f"{s} {c.day}: DB {row['open']}/{row['high']}/{row['low']}/{row['close']} v{row['volume']} "
                     f"!= Yahoo {c.open}/{c.high}/{c.low}/{c.close} v{c.volume}")
            if ohlc and int(row["volume"]) != c.volume and c.day == max(st):
                r.warn(False, label + " (the newest session's volume, revised by Yahoo after the close)")
            else:
                r.check(ohlc and int(row["volume"]) == c.volume, label)
        hard, soft = split_extra(sorted(set(st) - fresh_days - repaired), latest_dates[s], s in strict)
        r.check(not hard, f"{s}: DB has days Yahoo doesn't: {hard}")
        r.warn(not soft, f"{s}: DB has days Yahoo's copy lacks today (not published yet, or dropped for a thin day): {soft}")

    # Illiquid names legitimately skip sessions (Yahoo has no bar either — checked above);
    # the core list must all be on the latest session.
    newest = max(d for d in latest_dates.values() if d)
    cal = sorted(calendar | {newest})
    one_behind = []
    for s, d in latest_dates.items():
        if s in strict:
            behind = sessions_behind(d, newest, cal)
            # One session behind: Yahoo had not published it at load time (the next run re-fetches ten days).
            if behind == 1:
                one_behind.append(s)
            (r.warn if behind == 1 else r.check)(behind == 0, f"{s}: latest candle {d}, others have {newest} ({behind} session(s) behind)")
    # A few late tickers are Yahoo's lag; most of the market a session old is a stale site (2 Nov 2026: 2,928 symbols).
    late = sorted(set(late))
    r.check(not widespread(len(late), len(symbols)),
            f"{len(late)} of {len(symbols)} symbols lack a session Yahoo now has (the site shows older prices): {late[:8]}")
    strict_here = [s for s in latest_dates if s in strict]
    r.check(not widespread(len(one_behind), len(strict_here)),
            f"{len(one_behind)} of {len(strict_here)} indices and large companies are a session behind: {one_behind[:8]}")

    # Both rules were retired (ADR-036, ADR-037): stored signals are history up to each rule's last day, none after.
    def last_day(strategy, order="desc"):
        last = get(db, "trading_signals", f"select=generated_at&strategy=eq.{strategy}&order=generated_at.{order}&limit=1")
        return pd.Timestamp(last.generated_at.iloc[0]).tz_convert("UTC").date() if len(last) else None
    rsi_until, sma_until = last_day("rsi_reversal"), last_day("sma_20_50_cross")
    # ...and from the first day they ran: the history the 500 largest gained afterwards (ADR-041, back to mid 2023)
    # never had them. RSI reversals also skip the warm-up after that day (the history then began a few days earlier).
    rsi_first, sma_first = last_day("rsi_reversal", "asc"), last_day("sma_20_50_cross", "asc")

    snap = pd.concat([
        get(db, "market_snapshot", f"select=*&symbol=in.({urllib.parse.quote(','.join(f'\"{x}\"' for x in part))})")
        for part in chunks(symbols, 100)
    ]).set_index("symbol")
    # The price guard's flags (ADR-053), checked against the rule below; a missing table means migration 57 isn't applied.
    flagged: dict[str, dict[str, str]] | None = {}
    try:
        for part in chunks(symbols, 100):
            names = urllib.parse.quote(",".join(f'"{x}"' for x in part))
            for x in get(db, "candle_checks", f"select=symbol,day,status&exchange=eq.NSE&symbol=in.({names})").to_dict("records"):
                flagged.setdefault(x["symbol"], {})[x["day"]] = x["status"]
    except Exception as e:                              # noqa: BLE001 — reported, not fatal
        flagged = None
        r.warn(False, f"price guard: candle_checks not readable ({str(e)[:80]})")

    for s in symbols:
        q = urllib.parse.quote(s)
        c = get(db, "market_candles", f"select=ts,open,high,low,close,volume&symbol=eq.{q}&exchange=eq.NSE&interval=eq.1d&order=ts")
        if c.empty:
            r.check(False, f"{s}: no candles")
            continue
        c["ts"] = pd.to_datetime(c["ts"], utc=True)
        for k in ("open", "high", "low", "close"):
            c[k] = c[k].astype(float)
        c = c.set_index("ts")

        # ---- 2. sanity
        r.check(c.index.is_unique, f"{s}: duplicate candles")
        bad = c[(c.high < c[["open", "close", "low"]].max(axis=1)) | (c.low > c[["open", "close", "high"]].min(axis=1)) | (c.low <= 0)]
        r.check(bad.empty, f"{s}: {len(bad)} inconsistent OHLC rows")
        # Splits/bonuses Yahoo didn't adjust and demergers show up as huge one-day moves.
        # Blue chips: over 18 % without real-move volume (1.5× the 20-day median) — a crash or a
        # rally trades heavily, a data break doesn't; small caps can genuinely move 20 % (price bands).
        # Volatility indices and commodity ETFs move more than stocks; small caps are reported
        # for review (a demerger Yahoo didn't adjust needs a HISTORY_FROM cut-off).
        seg = meta[s].get("segment")
        mv = c.close.pct_change().abs()
        if s != "INDIAVIX":
            hard = s in strict and seg in ("equity", "index")
            limit = 0.18 if hard else 0.35
            big = mv > limit
            if hard and seg == "equity":
                vol = c.volume.astype(float)
                heavy = vol >= 1.5 * vol.rolling(20, min_periods=5).median().shift()
                big &= ~heavy
            days = [str(t.tz_convert(IST).date()) for t in mv[big].index]
            days = [d for d in days if (s, d) not in REVIEWED_MOVES]
            (r.check if hard else r.warn)(not days, f"{s}: one-day moves > {limit:.0%} on {days}")
        if s in strict:
            gaps = c.index.to_series().diff().dt.days
            ends = [str(t.date()) for t in gaps[gaps > 6].index]
            r.check(not [d for d in ends if (s, d) not in REVIEWED_GAPS], f"{s}: gaps over 6 days at {ends}")
        if s in HISTORY_FROM:
            r.check(c.index.min().tz_convert(IST).date() >= HISTORY_FROM[s], f"{s}: history before {HISTORY_FROM[s]}")
        # The database flags exactly the days the guard's rule finds; days nobody has reviewed are listed.
        if flagged is not None:
            want, got = set(spike_days(c)), flagged.get(s, {})
            r.check(want == set(got), f"{s}: price flags differ from the rule — missing {sorted(want - set(got))[:3]}, "
                                      f"unexpected {sorted(set(got) - want)[:3]}")
            waiting = sorted(d for d, st in got.items() if st == "suspect")
            r.warn(not waiting, f"{s}: price set aside, waiting for a review on {waiting}")

        # ---- 3a. snapshot
        if len(c) < 2:
            continue
        last, prev = c.iloc[-1], c.iloc[-2]
        yr = c[c.index > c.index[-1] - pd.Timedelta(days=365)]
        rsi = wilder_rsi(c.close).round(2)
        if s not in snap.index:
            r.check(False, f"{s}: not in market_snapshot")
            continue
        sn = snap.loc[s]
        expect = {
            "last_price": last.close, "prev_close": prev.close, "change": last.close - prev.close,
            "change_pct": round((last.close - prev.close) / prev.close * 100, 2),
            "high_52w": yr.high.max(), "low_52w": yr.low.min(), "rsi": rsi.iloc[-1],
        }
        for k, v in expect.items():
            tol = TOL_RSI if k == "rsi" else TOL_PCT if k == "change_pct" else TOL_PRICE
            if pd.isna(sn[k]) and pd.isna(v):          # too new for RSI (under 15 sessions): blank in both
                r.check(True, "")
                continue
            r.check(abs(float(sn[k]) - float(v)) <= tol, f"{s}: snapshot {k} {sn[k]} != expected {v:.4f}")

        # ---- 3b. RSI history
        ev = get(db, "rsi_events", f"select=ts,rsi&symbol=eq.{q}&exchange=eq.NSE&order=ts")
        if len(ev):
            ev["ts"] = pd.to_datetime(ev["ts"], utc=True)
            ev = ev.set_index("ts").rsi.astype(float)
            ev = ev[ev.index >= c.index[min(WARMUP, len(c) - 1)]]
            diff = (ev - rsi.reindex(ev.index)).abs()
            r.check((diff > TOL_RSI).sum() == 0, f"{s}: {int((diff > TOL_RSI).sum())} RSI values off (max {diff.max():.3f})")

        # ---- 3c. signals
        dec = [Decimal(str(x)) for x in c.close]
        s20, s50 = exact_sma(dec, 20), exact_sma(dec, 50)
        prsi = rsi.shift()
        exp = set()
        for i in range(50, len(dec)):
            if sma_until and c.index[i].date() <= sma_until and (
                    (s20[i] > s50[i] and s20[i - 1] <= s50[i - 1]) or (s20[i] < s50[i] and s20[i - 1] >= s50[i - 1])):
                exp.add(("sma_20_50_cross", "buy" if s20[i] > s50[i] else "exit", c.index[i].date()))
        for t in c.index[((prsi < 30) & (rsi >= 30)) | ((prsi > 70) & (rsi <= 70))]:
            if rsi_until and t.date() <= rsi_until:          # the rule stopped producing signals after this day
                exp.add(("rsi_reversal", "buy" if prsi[t] < 30 else "exit", t.date()))
        sg = get(db, "trading_signals", f"select=strategy,signal_type,generated_at,payload&symbol=eq.{q}&exchange=eq.NSE")
        sg = sg[sg.strategy.isin(RECOMPUTED)] if len(sg) else sg
        key = lambda x: (x["strategy"], x["signal_type"], pd.Timestamp(x["generated_at"]).tz_convert("UTC").date())
        stored_rsi = {key(x): (x.get("payload") or {}).get("rsi") for x in sg.to_dict("records")} if len(sg) else {}
        got = set(stored_rsi)
        settled_from = c.index[min(WARMUP, len(c) - 1)].date()
        days = [t.date() for t in c.index]
        # A retired rule is compared from WARMUP sessions after its first stored signal: the history it ran on then
        # began a little earlier (RSI needs the warm-up; SMA 50 needs 50 sessions, which the warm-up covers).
        after = lambda first: max(settled_from, days[min(sum(d < first for d in days) + WARMUP, len(days) - 1)]) if first else settled_from
        # ...from this stock's own first stored signal of the rule (many of the 500 largest got their history later),
        # and not at all when none is stored (a price repair deletes a retired rule's signals: they can't be rebuilt).
        own = {k: min((x[2] for x in got if x[0] == k), default=None) for k in RECOMPUTED}
        start = {"sma_20_50_cross": sma_first, "rsi_reversal": rsi_first}
        ran_from = {k: after(max(d for d in (start[k], own[k]) if d)) if own[k] else date.max for k in RECOMPUTED}
        exp = {x for x in exp if x[2] >= ran_from[x[0]]}
        got = {x for x in got if x[2] >= ran_from[x[0]]}
        # The retired rules never rewrite a stored signal; one written before Yahoo revised a price stays as history.
        rsi_on = {t.date(): v for t, v in rsi.items()}
        revised = {x for x in got - exp if x[0] == "rsi_reversal" and revised_since(stored_rsi[x], rsi_on.get(x[2]))}
        revised |= {x for x in got - exp if x[0] == "sma_20_50_cross" and repeats_side(x, got)}
        # Days repaired after the rules retired (ADR-066): their frozen signals around those days stay as history.
        fixed = [d for (x, d) in all_overrides if x == s]
        shadow = {x for x in exp ^ got if near_repair(x[2], fixed)}
        r.warn(not shadow, f"{s}: retired-rule signals near a repaired price (kept as history): {sorted(shadow)[:3]}")
        exp, got = exp - shadow, got - shadow
        r.check(exp <= got and not (got - exp - revised), f"{s}: signals differ — missing {sorted(exp - got)[:3]}, unexpected {sorted(got - exp - revised)[:3]}")
        r.warn(not revised, f"{s}: retired-rule signals written before Yahoo revised a price (kept as history): {sorted(revised)[:3]}")

        # ---- 3d. SIP backtest
        led = get(db, "backtest_ledgers", f"select=ledger,roi_pct&symbol=eq.{q}&exchange=eq.NSE")
        if len(led):
            month = c.index.tz_convert(IST).tz_localize(None).to_period("M")
            firsts = c.groupby(month).head(1)
            # Exact decimals rounded half away from zero, as SQL's numeric round() does (floats rounded half to even
            # once put STARHEALTH's value 5 paise off, 3 Nov 2026).
            units = sum((Decimal(10000) / Decimal(str(x))).quantize(Decimal("0.0001"), ROUND_HALF_UP) for x in firsts.close)
            last = Decimal(str(c.close.iloc[-1]))
            invested = 10000 * len(firsts)
            final = float((units * last).quantize(Decimal("0.01"), ROUND_HALF_UP))
            roi = float(((units * last - invested) / invested * 100).quantize(Decimal("0.0001"), ROUND_HALF_UP))
            L = led.iloc[0]
            ok = (int(L.ledger["invested"]) == invested and abs(float(L.ledger["final_value"]) - final) <= TOL_SIP
                  and abs(float(L.roi_pct) - roi) <= 0.0002)
            label = f"{s}: backtest invested/final/roi {L.ledger['invested']}/{L.ledger['final_value']}/{L.roi_pct} != {invested}/{final}/{roi}"
            # The nightly retention job trims the oldest candles after the evening's analytics: until the next run the
            # ledger still starts on a day no longer stored.
            entries = L.ledger.get("entries") or []
            trimmed = bool(entries) and entries[0]["date"] < str(c.index.min().tz_convert(IST).date())
            (r.warn if trimmed and not ok else r.check)(ok, label + (" (computed before the nightly trim)" if trimmed else ""))

    print(f"audit: {len(symbols)} symbols, latest session {newest}; {r.passes} checks passed, {len(r.fails)} failed, {len(r.warns)} to review")
    for w in r.warns:
        print("  REVIEW", w)
    for f in r.fails:
        print("  FAIL", f)
    return 1 if r.fails else 0


if __name__ == "__main__":
    sys.exit(main())
