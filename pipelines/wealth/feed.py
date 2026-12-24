"""Keeps QuantGrowth's prices, dividends, splits and bonuses current after the owner's kit ends (ADR-099).

  python pipelines/wealth/feed.py --base FOLDER --out FOLDER [--signals FILE.csv]    files on this computer only
  python pipelines/wealth/feed.py --live [--signals FILE.csv] [--write]              the private bucket (a live change)

Prices, dividends, splits and bonuses come from Yahoo. NSE's daily files then settle every new open and close: Yahoo rewrites
earlier prices for a split the day it happens, and for a rights issue without saying so, and it has no special weekend sessions.
NSE's corporate actions list is the second opinion on the rest: a stock where the two disagree gets a note on the page and a line in this run's log. The kit's own days are never changed: every run starts
again from the kit's last day, so a figure Yahoo corrects later is corrected here too.

What it can't do: make signals. They come from the owner. `--signals` takes a file with the columns symbol,signal_date for
new ones; without it the index keeps saying the day the signals end, and the page shows it.

Not modelled, and noted on the stock instead: a demerger (the new company's shares are not counted) and a rights issue.
"""
import argparse
import csv
import gzip
import hashlib
import json
import re
import sys
import time
from bisect import bisect_right
from datetime import date, datetime, timedelta
from pathlib import Path
from urllib import request
from urllib.parse import quote

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "pipelines" / "eod"), str(Path(__file__).resolve().parent)]

from load_kit import BUCKET, env, num, pack, upload  # noqa: E402

NEAR_DAYS = 4          # the two sources may differ on the ex-date by a day or two
MOST = 0.8             # a session counts when this share of the stocks traded
OPENED_NEAR = 0.15     # ... unless the day opened near the last close: then it traded its way there (PB Fintech, 24 Sep 2026)
MAX_MOVE = 0.35        # a one-day move this big with no split, demerger or rights issue is noted


def amounts(text):
    """The rupees in a line of NSE's list ("Interim Dividend Rs - 26 Per Share/Special Rs 10 ..."), added up. None: no figure."""
    text = re.split(r"face value|rights|includ", text, flags=re.I)[0]
    got = [float(x.rstrip(".")) for x in re.findall(r"(?:rs|re|inr)[\s.\-:/]*(\d[\d.]*)", text, re.I) if x.count(".") <= 1 or x.endswith(".")]
    return round(sum(got), 4) if got else None


def nse_events(lines):
    """NSE's list -> {"dividend": {day: rupees or None}, "shares": {day: factor}, "other": {day: "demerger" | "rights"}}."""
    from nse_days import split_factor
    out, seen = {"dividend": {}, "shares": {}, "other": {}}, set()
    for a in lines:
        d, text = a["exDate"], str(a.get("purpose") or "")
        if (d, text) in seen:
            continue
        seen.add((d, text))
        if (f := split_factor(text)) != 1:
            out["shares"][d] = out["shares"].get(d, 1) * f
        if re.search(r"\bdiv", text, re.I):
            v, was = amounts(text), out["dividend"].get(d, 0)
            out["dividend"][d] = None if v is None or was is None else round(was + v, 4)
        if re.search("demerger|spin", text, re.I):
            out["other"][d] = "demerger"
        elif re.search(r"\brights?\b", text, re.I):
            out["other"].setdefault(d, "rights")
    return out


def disagreements(ours, theirs, since):
    """[(day, kind, our value or None, NSE's or None)] for the ex-dates from `since`. `ours`: the pack's actions."""
    mine = {"dividend": {}, "shares": {}}
    for a in ours:
        k = "dividend" if a["kind"] == "dividend" else "shares"
        mine[k][a["date"]] = mine[k].get(a["date"], 0) + a["value"] if k == "dividend" else mine[k].get(a["date"], 1) * a["value"]
    out = []
    for k in ("shares", "dividend"):
        left = {d: v for d, v in theirs[k].items() if d >= since}
        for d in sorted(x for x in mine[k] if x >= since):
            near = [x for x in left if _apart(x, d) <= NEAR_DAYS]
            if not near:
                out.append((d, k, mine[k][d], None))
                continue
            x = min(near, key=lambda y: _apart(y, d))
            v = left.pop(x)
            if v is not None and abs(v - mine[k][d]) > max(0.01 * v, 0.011):
                out.append((d, k, mine[k][d], v))
        out += [(d, k, None, v) for d, v in left.items() if v is not None]
    return sorted(out)


def true_split(frame, day, factor, traded):
    """The split Yahoo reports on `day`, or that times a second one the same day: it reports one action a day (5 for
    BOSCHLTD's split and bonus of 23 Dec 2026) but moves its prices by both (20). Measured on the last day before it, NSE's
    traded close over Yahoo's, less what later days are still divided by. `traded`: {day: (open, close)} from NSE."""
    from eod import second_split
    over = {}
    for ts, r in frame.iterrows():
        d, c = ts.date().isoformat(), num(r.get("Close"))
        if c and c > 0 and (traded.get(d) or (0, 0))[1]:
            over[d] = traded[d][1] / c
    before, on = max((d for d in over if d < day), default=None), min((d for d in over if d >= day), default=None)
    more = before and on and second_split(over[before] / over[on] / factor)
    return factor * more if more else factor


def as_traded(frame, after, until, traded=None):
    """Yahoo's rows of one stock -> ({day: (open, close)}, [(day, kind, value)]) as traded that day. Yahoo divides every
    earlier price and dividend by a later split; that is undone here, because the page spends real rupees."""
    rows, events = {}, []
    if frame is None or frame.empty:
        return rows, events
    splits = []
    for ts, r in frame.iterrows():
        d = ts.date().isoformat()
        f = num(r.get("Stock Splits")) or 0
        if f > 0 and f != 1:
            splits.append((d, true_split(frame, d, float(f), traded or {})))
    later = lambda d: _product(f for s, f in splits if s > d)                                   # noqa: E731
    for ts, r in frame.iterrows():
        d = ts.date().isoformat()
        if not after < d <= until:
            continue
        k, o, c = later(d), num(r.get("Open")), num(r.get("Close"))
        if c and c > 0 and (num(r.get("Volume")) or 0) > 0:
            rows[d] = (round(o * k, 2) if o and o > 0 else None, round(c * k, 2))
        v = num(r.get("Dividends")) or 0
        if v > 0:
            events.append((d, "dividend", num(round(v * k, 4))))
    events += [(d, "split", num(round(f, 6))) for d, f in splits if after < d <= until]
    return rows, sorted(events)


def _product(xs):
    p = 1.0
    for x in xs:
        p *= x
    return p


def _apart(a, b):
    return abs((date.fromisoformat(a) - date.fromisoformat(b)).days)


def new_sessions(rows, after):
    """The days most of the stocks traded."""
    count = {}
    for r in rows.values():
        for d in r:
            count[d] = count.get(d, 0) + 1
    most = max(count.values(), default=0)
    return sorted(d for d, n in count.items() if d > after and n >= MOST * most)


def read_signals(path, known):
    """symbol,signal_date rows from the owner -> {symbol: [days]}. A stock or a date we can't read stops the run."""
    out = {}
    with open(path, encoding="utf-8-sig", newline="") as f:
        for n, r in enumerate(csv.DictReader(f), 2):
            s, d = (r.get("symbol") or "").strip().upper(), (r.get("signal_date") or "").strip()
            if s not in known:
                raise SystemExit(f"signals file, line {n}: {s or 'no symbol'} is not one of the stocks")
            date.fromisoformat(d)
            out.setdefault(s, set()).add(d)
    return {s: sorted(v) for s, v in out.items()}


def renamed(symbol, day, changes):
    """The symbol a stock of the kit trades under on `day`: HEG became HEGAM, ICICIPRULI ICICILIFE (autumn 2026)."""
    for _ in range(10):
        new = [(d, n) for n, was in changes.items() for d, old in was if old == symbol and d <= day]
        if not new:
            break
        symbol = max(new)[1]
    return symbol


def official(symbols, after, until, fetch=None, changes=None, cache=None):
    """NSE's own files -> {day: {symbol: (open, close)}} for the sessions after `after`, prices as traded."""
    from concurrent.futures import ThreadPoolExecutor
    from nse_days import fetch_day, get, name_on, parse_day, symbol_changes
    if changes is None:
        changes = symbol_changes(get("/content/equities/symbolchange.csv"))

    def load(d):
        if fetch or not cache:
            return (fetch or fetch_day)(d)
        p = cache / f"{d:%d%m%Y}.csv"
        if p.exists() and (p.stat().st_size or d < last - timedelta(days=7)):
            return parse_day(p.read_text(encoding="utf8"), d)
        text = get(f"/products/content/sec_bhavdata_full_{d:%d%m%Y}.csv") or ""
        cache.mkdir(parents=True, exist_ok=True)
        p.write_text(text, encoding="utf8")       # empty: no session, or a file not published yet, asked for again for a week
        return parse_day(text, d)

    first = date.fromisoformat(after)
    last = date.fromisoformat(until)
    days = [first + timedelta(days=i) for i in range(1, (last - first).days + 1)]
    with ThreadPoolExecutor(2) as pool:
        files = list(pool.map(load, days))
    now = {s: renamed(s, last, changes) for s in symbols}
    return {d.isoformat(): {s: (b.open, b.close) for s in symbols if (b := f.get(name_on(now[s], d, changes)) or f.get(name_on(s, d, changes)))}
            for d, f in zip(days, files) if f}


def patiently(ask, log=print, sleep=time.sleep):
    """ask(), again after each wait when NSE's archive refuses or can't be reached; None when it never answers. With a day
    cache a second try only asks for what is still missing."""
    for wait in (*WAITS, None):
        try:
            return ask()
        except (OSError, ValueError) as e:
            log(f"feed: NSE's daily files not reachable ({str(e)[:120]})" + (f"; asking again in {wait // 60} minutes" if wait else ""))
            if wait:
                sleep(wait)
    return None


def settle(got, prices, tol=0.0005):
    """Puts NSE's open and close in Yahoo's rows, in place -> (closes changed, closes added)."""
    changed = added = 0
    for d, day in prices.items():
        for s, bar in day.items():
            old = got[s][0].get(d)
            added += old is None
            changed += old is not None and abs(old[1] - bar[1]) > max(tol * bar[1], 0.011)
            got[s][0][d] = bar
    return changed, added


def extend(index, packs, frames, nse, until, signals=None, prices=None, log=print):
    """-> (new index, {symbol: new pack}, flags). `index` / `packs`: any snapshot, fed or not; `nse`: {symbol: NSE's lines},
    a stock left out was not answered for; `prices`: official()'s. Nothing here talks to a network."""
    kit_end = (index.get("feed") or {}).get("kitAsOf") or index["asOf"]
    calendar = index["calendar"][:bisect_right(index["calendar"], kit_end)]
    traded = {s: {d: day[s] for d, day in (prices or {}).items() if s in day} for s in packs}
    got = {s: as_traded(frames.get(s), kit_end, until, traded[s]) for s in packs}
    if prices:
        changed, added = settle(got, {d: v for d, v in prices.items() if kit_end < d <= until})
        log(f"feed: NSE's files changed {changed} of Yahoo's closes and added {added}")
    calendar = calendar + new_sessions({s: g[0] for s, g in got.items()}, kit_end)
    signals, flags, out, stocks = signals or {}, [], {}, []
    for st in index["stocks"]:
        s = st["symbol"]
        p = {**packs[s]}
        keep = bisect_right(index["calendar"], kit_end) - p["from"]
        p["o"], p["c"] = p["o"][:keep], p["c"][:keep]
        p["actions"] = [a for a in p["actions"] if not a.get("feed")]
        before = [i for i in p["issues"] if i.get("feed") and i["what"] != "unresolved"]
        p["issues"] = [i for i in p["issues"] if not i.get("feed")]
        p["cycles"] = [c for c in p["cycles"] if not c.get("supplied")]
        rows, events = got[s]
        theirs = nse_events(nse[s]) if s in nse else None
        shares = {d for d, k, _v in events if k == "split"} | set(theirs["other"] if theirs else ())
        note = lambda d, what: p["issues"].append(dict(date=d, what=what, feed=True))            # noqa: E731
        last, held = next((c for c in reversed(p["c"]) if c), None), None
        for d in calendar[p["from"] + len(p["c"]):]:
            o, c = rows.get(d, (None, None))
            if c and last and d not in shares and abs(c / last - 1) > MAX_MOVE and abs((o or c) / last - 1) > OPENED_NEAR and held is None:
                held = d
                flags.append(dict(symbol=s, date=d, kind="price", ours=c, nse=None, why=f"moved from {last:g} with no split or bonus"))
                note(d, "unresolved")
            p["o"].append(o)
            p["c"].append(c)
            last, held = (c or last), (None if c else held)
        for d, k, v in events:             # the kit already lists some ex-dates announced for after its last day: never pay twice
            if not any((a["kind"] == "dividend") == (k == "dividend") and _apart(a["date"], d) <= NEAR_DAYS for a in packs[s]["actions"] if not a.get("feed")):
                p["actions"].append(dict(date=d, kind=k, value=v, feed=True))
        p["actions"].sort(key=lambda a: (a["date"], a["kind"]))
        if theirs:
            for d, k, a, b in disagreements(p["actions"], theirs, max(st["first"], "2015-01-01")):
                if d > until:
                    continue
                flags.append(dict(symbol=s, date=d, kind="split or bonus" if k == "shares" else "dividend", ours=a, nse=b,
                                  why="only in NSE's list" if a is None else "not in NSE's list" if b is None else "the figures differ"))
                if not any(i["date"] == d for i in p["issues"]):
                    note(d, "review")
            for d, what in theirs["other"].items():
                if st["first"] < d <= until:
                    note(d, what)
        else:                              # no answer tonight: what NSE's list said last time still holds
            p["issues"] += before
        if not theirs and events:
            flags.append(dict(symbol=s, date=events[-1][0], kind="any", ours=None, nse=None, why="NSE's list did not answer"))
        known = {c["signalDate"] for c in p["cycles"]}
        for d in signals.get(s, []):
            if d not in known:
                after = calendar[bisect_right(calendar, d):]
                p["cycles"] = p["cycles"] + [dict(signalDate=d, entryDate=after[0] if after else None, entry=None, status="unmeasurable", peak=None,
                                                  peakDate=None, peakUpsidePct=None, daysToPeak=None, downsidePct=None, closeReturnPct=None,
                                                  endDate=None, supplied=True)]
        p["issues"].sort(key=lambda i: i["date"])
        out[s] = p
        seen = [i for i, c in enumerate(p["c"]) if c]
        stocks.append({**st, "last": calendar[p["from"] + seen[-1]] if seen else st["last"], "signals": len(p["cycles"]),
                       "missing": st["missing"] if len(p["c"]) == keep else (st.get("kitMissing", st["missing"]) + sum(c is None for c in p["c"][keep:])),
                       "kitMissing": st.get("kitMissing", st["missing"])})
    supplied = [d for v in signals.values() for d in v]
    new = {**index, "asOf": calendar[-1], "calendar": calendar, "stocks": stocks,
           "feed": dict(kitAsOf=kit_end, signalsTo=max([kit_end, *supplied]), toCheck=len({f["symbol"] for f in flags}))}
    return new, out, flags


def snapshot(index, packs):
    """The files of a snapshot, named by their content: the same data always gets the same name."""
    files = {f"s/{s}.json.gz": pack(p) for s, p in packs.items()}
    digest = hashlib.sha256()
    for path in sorted(files):
        digest.update(files[path])
    body = {**index, "snapshot": None}
    digest.update(pack(body))
    name = f"{index['asOf']}-{digest.hexdigest()[:10]}"
    files["index.json.gz"] = pack({**index, "snapshot": name})
    return name, files


REFUSED = 5          # refusals in a row that mean the list is closed to us for now, not that one stock is odd
WAITS = (600, 900)   # seconds to leave it alone each time before asking again


def ask_nse(symbols, since, until, make=None, log=print, sleep=time.sleep):
    """{symbol: NSE's lines}; one it doesn't answer for is left out, never read as "no actions". When it refuses several in
    a row (every request of 23 Dec 2026's first scheduled run: HTTP 403, and an hour later it answered), it is left alone
    for some minutes and asked again from the first one refused."""
    from nse_check import NseError, NseMcp, NseUnreachable, OutOfBudget
    make = make or (lambda: NseMcp(max_calls=900, max_seconds=1200))
    client, out, waits, streak, i = make(), {}, list(WAITS), 0, -1
    while (i := i + 1) < len(symbols):
        s = symbols[i]
        try:
            got = client.call("get_corporate_actions", {"symbol": s, "fromDate": since, "toDate": until})
            if isinstance(got.get("actions"), list) and got["actions"]:
                out[s] = got["actions"]
            streak = 0
        except OutOfBudget:
            log("feed: NSE's list: out of time, the rest is checked tomorrow")
            break
        except NseError as e:
            log(f"feed: NSE's list did not answer for {s}: {str(e)[:80]}")
            streak = streak + 1 if isinstance(e, NseUnreachable) else 0
            if streak < REFUSED:
                continue
            if not waits:
                log("feed: NSE's list keeps refusing; the rest is checked tomorrow")
                break
            wait = waits.pop(0)
            log(f"feed: NSE's list refused {streak} in a row; asking again in {wait // 60} minutes")
            sleep(wait)
            client, i, streak = make(), i - streak, 0
    return out


def bucket(path):
    key = env("SUPABASE_SERVICE_ROLE_KEY")
    req = request.Request(f"{env('NEXT_PUBLIC_SUPABASE_URL')}/storage/v1/object/{BUCKET}/{quote(path, safe='/')}",
                          headers={"Authorization": f"Bearer {key}", "apikey": key})
    with request.urlopen(req, timeout=60) as r:
        return r.read()


def prune(keep, call=request.urlopen, log=print):
    """Each night stores a whole snapshot (8 MB): drop the older ones, keeping `keep` (the new one and the one before it)."""
    key, base = env("SUPABASE_SERVICE_ROLE_KEY"), f"{env('NEXT_PUBLIC_SUPABASE_URL')}/storage/v1/object"
    head = {"Authorization": f"Bearer {key}", "apikey": key, "Content-Type": "application/json"}

    def ask(path, body, method="POST"):
        with call(request.Request(base + path, data=json.dumps(body).encode(), method=method, headers=head), timeout=60) as r:
            return json.loads(r.read() or b"null")

    names = [x["name"] for x in ask(f"/list/{BUCKET}", dict(prefix="", limit=1000)) if re.fullmatch(r"\d{4}-\d\d-\d\d-[0-9a-f]{10}", x["name"])]
    for old in sorted(set(names) - set(keep)):
        paths = [f"{old}/index.json.gz"] + [f"{old}/s/{x['name']}" for x in ask(f"/list/{BUCKET}", dict(prefix=f"{old}/s", limit=2000))]
        ask(f"/{BUCKET}", dict(prefixes=paths), "DELETE")
        log(f"feed: removed the older snapshot {old}")


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    where = ap.add_mutually_exclusive_group(required=True)
    where.add_argument("--base", type=Path, help="a folder load_kit.py or this wrote")
    where.add_argument("--live", action="store_true")
    ap.add_argument("--out", type=Path)
    ap.add_argument("--write", action="store_true", help="with --live: store the new snapshot")
    ap.add_argument("--signals", type=Path)
    ap.add_argument("--nse-cache", type=Path, help="NSE's lists from an earlier run (json), to save asking again")
    ap.add_argument("--day-cache", type=Path, help="a folder that keeps NSE's daily files between runs")
    a = ap.parse_args(argv)
    if a.base and not a.out:
        ap.error("--base needs --out")
    if a.out and ROOT in a.out.resolve().parents:
        raise SystemExit("the kit is confidential and this repo is public: choose a folder outside it")
    from concurrent.futures import ThreadPoolExecutor
    from eod import IST, fetch, last_settled_day, yahoo_ticker
    read = bucket if a.live else (lambda p: (a.base / p).read_bytes())
    was = json.loads(read("current.json"))["snapshot"]
    load = lambda p: json.loads(gzip.decompress(read(f"{was}/{p}")))                             # noqa: E731
    index = load("index.json.gz")
    names = [s["symbol"] for s in index["stocks"]]
    with ThreadPoolExecutor(8) as pool:
        packs = dict(zip(names, pool.map(lambda s: load(f"s/{s}.json.gz"), names)))
    until = last_settled_day(datetime.now(IST)).isoformat()
    kit_end = (index.get("feed") or {}).get("kitAsOf") or index["asOf"]
    frames = fetch({s: yahoo_ticker(s) for s in names}, date.fromisoformat(kit_end) + timedelta(days=1), datetime.now(IST).date() + timedelta(days=1))   # to today: a split of today has already rewritten the days before
    empty = [s for s in names if frames.get(s) is None or frames[s].empty]
    print(f"feed: {len(names) - len(empty)} of {len(names)} stocks have prices after {kit_end}" + (f"; none for {', '.join(empty[:20])}" if empty else ""))
    if len(empty) > len(names) // 10:
        print("feed: too many are missing (Yahoo busy?); nothing written")
        return 2
    from nse_days import get, symbol_changes
    changes = patiently(lambda: symbol_changes(get("/content/equities/symbolchange.csv")))
    if changes is None:
        print("feed: NSE's archive not reachable; nothing written")
        return 2
    if a.nse_cache and a.nse_cache.exists():
        nse = {s: v for s, v in json.loads(a.nse_cache.read_text(encoding="utf8")).items() if v}
    else:
        now = {renamed(s, date.fromisoformat(until), changes): s for s in names}
        nse = {now[s]: v for s, v in ask_nse(list(now), "2005-01-01", until).items()}
    if len(nse) < len(names) // 2:
        print(f"feed: NSE's list answered for {len(nse)} stocks only; nothing written")
        return 2
    prices = patiently(lambda: official(names, kit_end, until, changes=changes, cache=a.day_cache))
    if prices is None:
        print("feed: NSE's daily files not reachable; nothing written")
        return 2
    signals = read_signals(a.signals, set(names)) if a.signals else {}
    index, packs, flags = extend(index, packs, frames, nse, until, signals, prices)
    name, files = snapshot(index, packs)
    fresh = [f for f in flags if f["date"] > kit_end]
    print(f"feed: prices to {index['asOf']}, signals to {index['feed']['signalsTo']}; NSE answered for {len(nse)} stocks; "
          f"{len(flags)} differences in {index['feed']['toCheck']} stocks, {len(fresh)} of them after the kit")
    for f in fresh[:60]:
        print(f"  check {f['symbol']} {f['date']} {f['kind']}: ours {f['ours']}, NSE {f['nse']}; {f['why']}")
    if a.live:
        if name == was or not a.write:
            print("feed: nothing new" if name == was else f"feed: dry run, {name} not stored")
            return 0
        upload(name, files)
        try:
            prune({name, was})
        except OSError as e:
            print(f"feed: older snapshots not removed: {str(e)[:120]}")
    else:
        for path, data in files.items():
            p = a.out / name / path
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_bytes(data)
        (a.out / "current.json").write_text(json.dumps(dict(snapshot=name)), encoding="utf8")
        (a.out / "flags.json").write_text(json.dumps(flags, indent=1), encoding="utf8")
    print(f"feed: {'stored' if a.live else 'wrote'} {name}")
    return 0


if __name__ == "__main__":
    if sys.platform == "win32":
        sys.modules["_wmi"] = None
    sys.exit(main())
