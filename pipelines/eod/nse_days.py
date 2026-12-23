"""NSE's own daily price file, for what Yahoo gets wrong (ADR-098): whole sessions Yahoo never has, and adjustments it misses.

    python pipelines/eod/nse_days.py --days 10                     # special sessions of the last 10 days (dry run)
    python pipelines/eod/nse_days.py --dates 2026-11-08,2026-02-01 # these sessions
    python pipelines/eod/nse_days.py --days 10 --write             # store them (eod.py does this every evening)
    python pipelines/eod/nse_days.py --rebuild ITC,VEDL --out fix.jsonl   # after a rights issue or demerger: the days that differ
    python pipelines/eod/nse_days.py --apply fix.jsonl --basis 2026-12-22 --backup old.jsonl [--write]
    python pipelines/eod/nse_days.py --confirm 2023-06-01 [--write]       # price-guard days NSE's file agrees with

NSE sometimes trades on a weekend: Diwali's Muhurat hour, a Budget Saturday, disaster-recovery drills. Yahoo has no bar for
those days, yet TradingView and every other chart do. One missing session shifts each average by a day, so a signal could
appear a day off, or not at all. NSE publishes every session as one file (one request, all stocks), and this module turns
it into bars in the prices we store: raw x the split and bonus factor our own neighbouring bars show.

Rights issues and demergers are adjusted as charting platforms do (checked against TradingView on ten stocks, 23 Dec 2026):
  rights    (held x previous close + new x price) / ((held + new) x previous close)
  demerger  NSE's opening price on the ex-date / previous close

The price guard (ADR-053) sets aside a high, low or open that looks impossible, and the rules then use the close. When NSE's
file shows the same price it was real, so the day is marked real here and the rules read it as every chart does.

Traps, each covered by a test: on a holiday NSE answers with the PREVIOUS session's file, so the date inside is checked; a
stock listed under another symbol that day is found through NSE's list of symbol changes; a bar whose neighbours disagree
about the factor is left out and named.

Bars go to public.candle_overrides (source 'nse'), so a later Yahoo re-fetch can't remove them, and to market_candles.
"""

from __future__ import annotations

import argparse
import csv
import io
import json
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from pathlib import Path

from eod import CANDLE_UTC, CALENDAR_STOCKS, IST, Candle, Rest, chunks, load_env

ARCHIVE = "https://archives.nseindia.com"
USER_AGENT = "QuantsPulseBot/1.0 (+https://quantplus-ten.vercel.app)"
SERIES = ("EQ", "BE", "BZ", "SM", "ST", "SZ", "IV", "RR")     # shares and funds; EQ wins when a symbol has two
AGREE = 0.01                                                   # the two neighbours' factors must agree this closely
MIN_STOCKS = 500                                               # a real file lists thousands


@dataclass(frozen=True)
class Raw:
    """One stock's line in NSE's file: prices as traded that day, never adjusted."""
    open: float
    high: float
    low: float
    close: float
    prev: float
    volume: int


def get(path: str, opener=urllib.request.urlopen, timeout: int = 40) -> str | None:
    """A file from NSE's archive; None when NSE has none (404)."""
    req = urllib.request.Request(ARCHIVE + path, headers={"User-Agent": USER_AGENT})
    try:
        with opener(req, timeout=timeout) as res:
            return res.read().decode("utf-8", errors="replace")
    except urllib.error.HTTPError as e:
        if e.code == 404:
            return None
        raise


def parse_day(text: str | None, day: date) -> dict[str, Raw] | None:
    """The session's bars by symbol. None when NSE was closed: no file, or the previous session's file."""
    if not text:
        return None
    rows = [[x.strip() for x in r] for r in csv.reader(io.StringIO(text))]
    if not rows or rows[0][:3] != ["SYMBOL", "SERIES", "DATE1"]:
        raise ValueError(f"{day}: not NSE's daily file")
    out: dict[str, Raw] = {}
    for r in rows[1:]:
        if len(r) < 11 or r[1] not in SERIES:
            continue
        if datetime.strptime(r[2], "%d-%b-%Y").date() != day:
            return None
        try:
            bar = Raw(float(r[4]), float(r[5]), float(r[6]), float(r[8]), float(r[3]), int(float(r[10])))
        except ValueError:
            continue
        if not (0 < bar.low <= min(bar.open, bar.close) and bar.high >= max(bar.open, bar.close)):
            continue
        if r[0] not in out or r[1] == "EQ":
            out[r[0]] = bar
    if len(out) < MIN_STOCKS:
        raise ValueError(f"{day}: only {len(out)} stocks in NSE's file")
    return out


def fetch_day(day: date, opener=urllib.request.urlopen) -> dict[str, Raw] | None:
    return parse_day(get(f"/products/content/sec_bhavdata_full_{day:%d%m%Y}.csv", opener), day)


def symbol_changes(text: str | None) -> dict[str, list[tuple[date, str]]]:
    """New symbol -> [(first day under it, the symbol before)], from NSE's symbolchange.csv."""
    out: dict[str, list[tuple[date, str]]] = {}
    for r in csv.reader(io.StringIO(text or "")):
        try:
            old, new, day = r[-3].strip(), r[-2].strip(), datetime.strptime(r[-1].strip(), "%d-%b-%Y").date()
        except (ValueError, IndexError):
            continue
        out.setdefault(new, []).append((day, old))
    return out


def name_on(symbol: str, day: date, changes: dict[str, list[tuple[date, str]]]) -> str:
    """The symbol a stock traded under on `day`."""
    for _ in range(10):
        later = [(d, old) for d, old in changes.get(symbol, []) if d > day]
        if not later:
            return symbol
        symbol = max(later)[1]
    return symbol


def rights_factor(purpose: str, prev_close: float, face_value: float) -> float | None:
    """NSE's "Rights 3:25 @ Premium Rs 1799/-": 3 new shares for 25 held, at the premium plus the face value."""
    m = re.search(r"rights?\s*(\d+)\s*:\s*(\d+)\s*@?\s*(prem\w*)?\D*?([\d.]+)", purpose, re.I)
    if not m or prev_close <= 0:
        return None
    new, held = int(m[1]), int(m[2])
    price = float(m[4].rstrip(".")) + (face_value if m[3] else 0)
    return min(1.0, (held * prev_close + new * price) / ((held + new) * prev_close))


def demerger_factor(prev_close: float, ex_open: float) -> float:
    """What the parent opened at without the part that left it."""
    return min(1.0, ex_open / prev_close)


def split_factor(purpose: str) -> float:
    """New shares per old share in a line of NSE's list: a bonus, a face-value split, or both; 1 when it is neither.
    "Bonus NCRPS 4:1" hands out preference shares, not shares: the price is not adjusted for it."""
    if re.search(r"ncrps|preference|debenture|warrant", purpose, re.I):
        return 1.0
    f = 1.0
    m = re.search(r"bonus\D*(\d+)\s*:\s*(\d+)", purpose, re.I)
    if m:
        f *= (int(m[1]) + int(m[2])) / int(m[2])
    m = re.search(r"(?:split|sub-?division|spl)\D*?r[es]\D*([\d.]+)\D*?(?:to|-)\D*([\d.]+)", purpose, re.I)
    if m and float(m[2].rstrip(".")) > 0:
        f *= float(m[1].rstrip(".")) / float(m[2].rstrip("."))
    return f


def price_events(actions: list[dict], raw: dict[date, Raw], face_value: float) -> dict[date, float]:
    """Ex-date -> what every earlier price is multiplied by, from NSE's corporate actions. Two actions on one ex-date (CGCL,
    CUPID and NAZARA split and gave a bonus the same day) multiply; the same line listed twice counts once."""
    days, out, seen = sorted(raw), {}, set()
    for a in actions:
        ex, text = date.fromisoformat(a["exDate"]), str(a.get("purpose") or "")
        before = [d for d in days if d < ex]
        on = [d for d in days if d >= ex]
        if not before or not on or (ex, text) in seen:
            continue
        seen.add((ex, text))
        close = raw[before[-1]].close
        f = 1 / split_factor(text)
        if re.search(r"\brights?\b", text, re.I):
            f *= rights_factor(text, close, face_value) or 1
        if re.search("demerger", text, re.I):
            f *= demerger_factor(close, raw[on[0]].open)
        if f != 1:
            out[ex] = out.get(ex, 1.0) * f
    return out


def adjusted(symbol: str, raw: dict[date, Raw], events: dict[date, float]) -> list[Candle]:
    """The stock's whole history in today's prices."""
    out, f, left = [], 1.0, sorted(events)
    for d in sorted(raw, reverse=True):
        while left and d < left[-1]:
            f *= events[left.pop()]
        r = raw[d]
        out.append(Candle(symbol, d, *(round(x * f, 2) for x in (r.open, r.high, r.low, r.close)), int(round(r.volume / f))))
    return out[::-1]


def differences(ours: dict[date, tuple], right: list[Candle], tol: float = 0.0005) -> list[Candle]:
    """The bars to store: days we miss, and days whose open, high, low or close is off by more than `tol` (and 2 paise)."""
    def off(a, b):
        return any(abs(x - y) > max(tol * y, 0.021) for x, y in zip(a, b))
    return [c for c in right if c.day not in ours or off(ours[c.day], (c.open, c.high, c.low, c.close))]


def fit_bar(symbol: str, day: date, raw: Raw, before: tuple[float, Raw | None] | None,
            after: tuple[float, Raw | None] | None) -> tuple[Candle | None, str | None]:
    """The day's bar in the prices we store, or why it can't be made. `before` / `after`: the stored close of the session
    on that side and NSE's own bar for it; without NSE's bar, the previous close printed in `raw` stands in for `before`."""
    f_prev = before[0] / (before[1].close if before[1] else raw.prev) if before and (before[1] or raw.prev > 0) else None
    f_next = after[0] / after[1].close if after and after[1] else None
    if f_prev is None and f_next is None:
        return None, f"{symbol} {day}: no stored session next to it"
    if f_prev and f_next and abs(f_prev / f_next - 1) > AGREE:
        return None, f"{symbol} {day}: our prices change scale around it ({f_prev:.4f} before, {f_next:.4f} after)"
    f = f_prev or f_next
    if abs(f - 1) < 0.002:
        f = 1.0
    o, h, l, c = (round(x * f, 2) for x in (raw.open, raw.high, raw.low, raw.close))
    if l <= 0:
        return None, f"{symbol} {day}: price too small to store"
    return Candle(symbol, day, o, h, l, c, int(round(raw.volume / f))), None


def candidates(settled: date, days: int, traded: set[date]) -> list[date]:
    """The days of the last `days` we hold no session for: every one is asked about, since NSE decides, not the weekday."""
    return [d for d in (settled - timedelta(days=i) for i in range(days)) if d not in traded]


def fill(db: Rest, days: list[date], write: bool, fetch=fetch_day, changes=None, log=print) -> int:
    """Store the sessions among `days` that NSE held and we miss. Returns the number of bars. A stock that already has the
    day is left alone."""
    total = 0
    for day in sorted(days):
        rows = fetch(day)
        if rows is None:
            continue
        if changes is None:
            changes = symbol_changes(get("/content/equities/symbolchange.csv"))
        lo, hi = day - timedelta(days=12), day + timedelta(days=12)
        near = db.get_all("market_candles?select=symbol,ts,close&exchange=eq.NSE&interval=eq.1d"
                          f"&ts=gte.{lo.isoformat()}&ts=lte.{hi.isoformat()}T23:59:59Z&order=symbol,ts")
        by: dict[str, dict[date, float]] = {}
        for r in near:
            by.setdefault(r["symbol"], {})[date.fromisoformat(r["ts"][:10])] = float(r["close"])
        held = sorted({d for x in by.values() for d in x})
        prev_day = max((d for d in held if d < day), default=None)
        next_day = min((d for d in held if d > day), default=None)
        raw_prev = fetch(prev_day) if prev_day else None
        raw_next = fetch(next_day) if next_day else None
        bars, notes = [], []
        for s, x in by.items():
            if day in x:
                continue
            raw = rows.get(name_on(s, day, changes))
            if raw is None:
                continue
            side = lambda d, file: (x[d], (file or {}).get(name_on(s, d, changes))) if d and d in x else None   # noqa: E731
            bar, why = fit_bar(s, day, raw, side(prev_day, raw_prev), side(next_day, raw_next))
            bars.append(bar) if bar else notes.append(why)
        log(f"nse: {day:%a %d %b %Y} was a session: {len(bars)} bars Yahoo lacks" + (f", {len(notes)} left out" if notes else ""))
        for n in notes[:10]:
            log("  left out:", n)
        if write and bars:
            store(db, bars, basis=max(held + [day]))
        total += len(bars)
    return total


def store(db: Rest, bars: list[Candle], basis: date) -> None:
    """Kept as overrides first (a re-fetch can't undo them), then as candles. `basis`: the day our split adjustment is of."""
    for part in chunks(bars, 500):
        db.upsert("candle_overrides", [{**b.row(), "basis_date": basis.isoformat(), "source": "nse", "reason": "manual"}
                                       for b in part], "symbol,exchange,interval,ts")
        db.upsert("market_candles", [b.row() for b in part], "symbol,exchange,interval,ts")


def confirmed(stored: dict, raw: Raw) -> bool:
    """Whether NSE's bar shows the prices the guard doubted, in our scale (the closes give it)."""
    if raw.close <= 0:
        return False
    f = float(stored["close"]) / raw.close
    return all(abs(float(stored[k]) - getattr(raw, k) * f) <= max(0.005 * getattr(raw, k) * f, 0.021)
               for k in ("open", "high", "low"))


def confirm(db: Rest, since: date, write: bool, fetch=fetch_day, changes=None, log=print) -> list[tuple[str, date]]:
    """Mark the guard's suspect days since `since` real when NSE's file agrees with them; the others stay set aside."""
    rows = db.get_all("candle_checks?select=symbol,ts,day,open,high,low,close&status=eq.suspect&exchange=eq.NSE"
                      f"&interval=eq.1d&day=gte.{since.isoformat()}&order=day,symbol")
    by: dict[date, list[dict]] = {}
    for r in rows:
        by.setdefault(date.fromisoformat(r["day"]), []).append(r)
    if by and changes is None:
        changes = symbol_changes(get("/content/equities/symbolchange.csv"))
    done = []
    for day, group in by.items():
        file = fetch(day) or {}
        good = [r for r in group if (raw := file.get(name_on(r["symbol"], day, changes))) and confirmed(r, raw)]
        done += [(r["symbol"], day) for r in good]
        for part in chunks(good, 50) if write else []:
            names = ",".join(urllib.parse.quote(f'"{r["symbol"]}"') for r in part)
            db.call("PATCH", f"candle_checks?status=eq.suspect&exchange=eq.NSE&interval=eq.1d&day=eq.{day}&symbol=in.({names})",
                    {"status": "real", "reviewed_at": datetime.now(IST).isoformat()}, prefer="return=minimal")
    if rows:
        log(f"nse: {len(done)} of {len(rows)} set-aside day(s) are real by NSE's file")
    return done


def scale_overrides(db: Rest, symbol: str, factor: float, last_day: date, basis: date) -> int:
    """Yahoo rescaled a stock's history for a rights issue or a demerger: the days repaired before it move with it, or they
    would stand out as a step. Safe to run twice: a moved day gets today's `basis`, and only older ones are moved. When the
    last stored day is itself a repaired one, Yahoo differs because we corrected it, not because it rescaled: nothing moves."""
    rows = db.get_all(f"candle_overrides?select=*&symbol=eq.{urllib.parse.quote(symbol)}&exchange=eq.NSE&interval=eq.1d&order=ts")
    if any(r["ts"][:10] == last_day.isoformat() for r in rows):
        return 0
    todo = {r["ts"][:10]: r for r in rows if r["ts"][:10] < last_day.isoformat() and r["basis_date"] <= last_day.isoformat()}
    if not todo:
        return 0
    now = db.rpc("svc_candle_overrides", {"p_symbols": [symbol], "p_since": None}) or []       # later splits applied
    for r in now:
        if o := todo.get(r["ts"][:10]):
            o.update({k: round(float(r[k]) * factor, 2) for k in ("open", "high", "low", "close")},
                     volume=int(r["volume"] or 0), basis_date=basis.isoformat())
    db.upsert("candle_overrides", list(todo.values()), "symbol,exchange,interval,ts")
    return len(todo)


def rebuild(db: Rest, symbols: list[str], since: date, until: date, cache: Path, actions, log=print) -> list[Candle]:
    """The stored days of `symbols` that differ from NSE's prices x its own corporate actions. `actions(symbol)` gives
    NSE's list. About 250 files a year of history: they are kept in `cache`."""
    changes = symbol_changes(get("/content/equities/symbolchange.csv"))
    faces = {r[0].strip(): float(r[7]) for r in csv.reader(io.StringIO(get("/content/equities/EQUITY_L.csv") or ""))
             if len(r) > 7 and r[7].strip().replace(".", "").isdigit()}
    cache.mkdir(parents=True, exist_ok=True)
    raw: dict[str, dict[date, Raw]] = {s: {} for s in symbols}
    for i in range((until - since).days + 1):
        day = since + timedelta(days=i)
        path = cache / f"{day:%d%m%Y}.csv"
        if not path.exists():
            text = get(f"/products/content/sec_bhavdata_full_{day:%d%m%Y}.csv")
            path.write_text(text or "", encoding="utf-8")
        rows = parse_day(path.read_text(encoding="utf-8"), day)
        for s in symbols if rows else []:
            if bar := rows.get(name_on(s, day, changes)):
                raw[s][day] = bar
    out = []
    for s in symbols:
        if not raw[s]:
            log(f"nse: no file rows for {s}")
            continue
        names = {s} | {name_on(s, d, changes) for d in (min(raw[s]), max(raw[s]))}
        events = price_events([a for n in sorted(names) for a in actions(n)], raw[s], faces.get(s, 10))
        ours = {date.fromisoformat(r["ts"][:10]): tuple(float(r[k]) for k in ("open", "high", "low", "close"))
                for r in db.get_all(f"market_candles?select=ts,open,high,low,close&symbol=eq.{urllib.parse.quote(s)}"
                                    f"&exchange=eq.NSE&interval=eq.1d&ts=gte.{since.isoformat()}&order=ts")}
        diff = differences(ours, adjusted(s, raw[s], events))
        log(f"nse: {s}: {len(diff)} of {len(raw[s])} days differ; "
            + (", ".join(f"{d} x{f:.4f}" for d, f in sorted(events.items())) or "no split, bonus, rights or demerger"))
        out += diff
    return out


def read_bars(lines: list[str]) -> list[Candle]:
    """The bars of a --rebuild file, checked: {"symbol", "day", "new": [open, high, low, close, volume]} a line."""
    out = []
    for x in lines:
        if x.strip():
            b = json.loads(x)
            o, h, l, c, v = b["new"]
            if not (0 < l <= min(o, c) and h >= max(o, c)) or v < 0:
                raise ValueError(f"{b['symbol']} {b['day']}: not a valid bar {b['new']}")
            out.append(Candle(b["symbol"], date.fromisoformat(b["day"]), o, h, l, c, int(v)))
    return out


def bar_lines(bars: list[Candle]) -> str:
    return "".join(json.dumps({"symbol": c.symbol, "day": c.day.isoformat(), "cls": "M",
                               "new": [c.open, c.high, c.low, c.close, c.volume]}) + "\n" for c in bars)


def apply(db: Rest, bars: list[Candle], basis: date, backup: Path, write: bool, log=print) -> None:
    """Store a repair file. What the days hold now goes to `backup` first, so it can be undone (overrides.py --remove, then
    the backup's own values)."""
    want: dict[str, set[date]] = {}
    for b in bars:
        want.setdefault(b.symbol, set()).add(b.day)
    old = []
    for s, days in want.items():
        for r in db.get_all("market_candles?select=ts,open,high,low,close,volume&exchange=eq.NSE&interval=eq.1d"
                            f"&symbol=eq.{urllib.parse.quote(s)}&ts=gte.{min(days)}&ts=lte.{max(days)}T23:59:59Z&order=ts"):
            d = date.fromisoformat(r["ts"][:10])
            if d in days:
                old.append(Candle(s, d, *(float(r[k]) for k in ("open", "high", "low", "close")), int(r["volume"] or 0)))
    log(f"nse: {len(bars)} bars in {len(want)} stocks: {len(old)} replace a stored bar, {len(bars) - len(old)} are new")
    if write:
        backup.write_text(bar_lines(old), encoding="utf-8")
        store(db, bars, basis)
        log(f"nse: stored; the replaced bars are in {backup}")


def traded_days(db: Rest, since: date) -> set[date]:
    """The sessions we hold: a day two of the calendar stocks have."""
    seen: dict[date, int] = {}
    for r in db.get_all(f"market_candles?select=symbol,ts&exchange=eq.NSE&interval=eq.1d&symbol=in.({','.join(CALENDAR_STOCKS)})"
                        f"&ts=gte.{since.isoformat()}&order=symbol,ts"):
        d = date.fromisoformat(r["ts"][:10])
        seen[d] = seen.get(d, 0) + 1
    return {d for d, n in seen.items() if n >= 2}


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--days", type=int, default=10)
    ap.add_argument("--dates", help="comma-separated days instead")
    ap.add_argument("--write", action="store_true")
    ap.add_argument("--rebuild", metavar="SYMBOLS", help="compare these stocks' whole history with NSE and write --out")
    ap.add_argument("--since", type=date.fromisoformat, default=date(2023, 6, 8))
    ap.add_argument("--out", type=Path, default=Path("nse_repair.jsonl"))
    ap.add_argument("--cache", type=Path, default=Path("nse_files"))
    ap.add_argument("--apply", type=Path, metavar="FILE", help="store a --rebuild file")
    ap.add_argument("--basis", type=date.fromisoformat, help="with --apply: the day its split adjustment is of")
    ap.add_argument("--backup", type=Path, help="with --apply: where the replaced bars go")
    ap.add_argument("--confirm", type=date.fromisoformat, metavar="SINCE", help="mark set-aside days NSE agrees with as real")
    args = ap.parse_args(argv)
    if args.apply and not (args.basis and args.backup):
        ap.error("--apply needs --basis and --backup")
    db = Rest(*load_env())
    today = datetime.now(IST).date()
    if args.apply:
        apply(db, read_bars(args.apply.read_text(encoding="utf-8").splitlines()), args.basis, args.backup, args.write)
        return 0
    if args.confirm:
        confirm(db, args.confirm, args.write)
        return 0
    if args.rebuild:
        from nse_check import NseMcp
        nse = NseMcp()
        ask = lambda s: nse.call("get_corporate_actions", {"symbol": s, "fromDate": args.since.isoformat(),      # noqa: E731
                                                           "toDate": today.isoformat()}).get("actions") or []
        bars = rebuild(db, args.rebuild.split(","), args.since, today - timedelta(days=1), args.cache, ask)
        args.out.write_text(bar_lines(bars), encoding="utf-8")
        print(f"nse: {len(bars)} bars in {args.out}; check them, then --apply")
        return 0
    if args.dates:
        days = [date.fromisoformat(d) for d in args.dates.split(",")]
    else:
        days = candidates(today - timedelta(days=1), args.days, traded_days(db, today - timedelta(days=args.days + 5)))
    n = fill(db, days, args.write)
    print(f"nse: {n} bars {'stored' if args.write else 'would be stored (dry run)'}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
