"""Turns the owner's Wealth Creation kit into the private files the page's server reads (ADR-096).

  python pipelines/wealth/load_kit.py KIT_FOLDER --out FOLDER     write the files to a folder (never inside this repo)
  python pipelines/wealth/load_kit.py KIT_FOLDER --upload         put them in the private Storage bucket (live change)

The kit is confidential: nothing of it goes into git, and this prints counts only. Each delivery is its own snapshot
folder; `current.json` is written last, so a half-finished upload is never used. Adjusted prices are not stored: the
signals' own results, computed from them by the kit, are. Needs duckdb >= 2 for the kit's database.
"""
import argparse
import csv
import gzip
import hashlib
import json
import math
import os
import re
import sys
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib import request
from urllib.parse import quote

ROOT = Path(__file__).resolve().parents[2]
SYMBOLS = ROOT / "research" / "strategies" / "data" / "accord_symbol_map_full.csv"
BUCKET = "wealth-data"
STATUS = {("COMPLETE", "AVAILABLE"): "complete", ("ONGOING", "AVAILABLE"): "open"}


def day(v):
    return None if v is None else str(v)[:10]


def num(v):
    if v is None or not math.isfinite(v):
        return None
    return int(v) if float(v).is_integer() else float(v)


def price(v):
    v = num(v)
    return v if v is not None and v > 0 else None


def align(calendar_index, rows):
    """rows (date, open, close), oldest first -> from, o, c with one place per session; a missing session is null."""
    at = {calendar_index[day(d)]: (price(o), price(c)) for d, o, c in rows}
    lo, hi = min(at), max(at)
    pairs = [at.get(i, (None, None)) for i in range(lo, hi + 1)]
    return lo, [p[0] for p in pairs], [p[1] for p in pairs]


def cycle(r):
    """One row of the kit's signals table -> the page's SignalCycle."""
    status = STATUS.get((r["cycle_status"], r["entry_status"]), "no_entry")
    known = status != "no_entry"
    if known and num(r["peak"]) is None:
        status, known = "unmeasurable", False
    g = lambda k: num(r[k]) if known else None
    d = lambda k: day(r[k]) if known else None
    return dict(signalDate=day(r["signal_date"]), entryDate=day(r["entry_date"]), entry=num(r["entry_adjusted"]) if status != "no_entry" else None,
                status=status, peak=g("peak"), peakDate=d("peak_date"), peakUpsidePct=g("peak_upside_pct"),
                daysToPeak=g("trading_days_to_peak"), downsidePct=g("downside_pct"), closeReturnPct=g("cycle_close_return_pct"), endDate=d("observed_until"))


def pack(obj):
    return gzip.compress(json.dumps(obj, separators=(",", ":"), ensure_ascii=False).encode(), 9, mtime=0)


def build(kit):
    """-> (snapshot name, {path: bytes}) for a kit folder."""
    import duckdb
    con = duckdb.connect(str(kit / "data" / "quantpulse.duckdb"), read_only=True)

    def rows(sql):
        cur = con.execute(sql)
        names = [c[0] for c in cur.description]
        return [dict(zip(names, r)) for r in cur.fetchall()]

    with open(SYMBOLS, encoding="utf8") as f:
        symbol = {int(r["accord_code"]): r["symbol"] for r in csv.DictReader(f)}
    calendar = [day(r["date"]) for r in rows("select date from trading_calendar order by date")]
    at = {d: i for i, d in enumerate(calendar)}
    master = rows("select code, name, first_date, last_date from security_master order by code")
    lost = [m["code"] for m in master if not symbol.get(m["code"])]
    if lost or len({symbol[m["code"]] for m in master}) != len(master):
        raise SystemExit(f"every company needs its own NSE symbol; without one: {len(lost)}")
    missing = {r["code"]: r["missing_sessions"] for r in rows("select code, missing_sessions from v3_stock_validation")}

    actions, cycles, ranks, issues = (defaultdict(list), defaultdict(list), defaultdict(dict), defaultdict(list))
    for r in rows("select code, date, kind, factor from v35_verified_actions order by date"):
        issues[r["code"]].append(dict(date=day(r["date"]), what="added"))
    added = {(c, i["date"]) for c, l in issues.items() for i in l}
    for r in rows("select code, date from v35_adjustment_review where review_status = 'UNRESOLVED' order by date"):
        issues[r["code"]].append(dict(date=day(r["date"]), what="unresolved"))
    for r in rows("select code, date from v35_recorded_action_review order by date"):
        issues[r["code"]].append(dict(date=day(r["date"]), what="review"))
    for r in rows("select code, date, kind, factor, dps from actions order by date, code, kind"):
        value = num(r["dps"] if r["kind"] == "dividend" else r["factor"])
        if value is None or value <= 0:
            continue
        a = dict(date=day(r["date"]), kind=r["kind"], value=value)
        if r["kind"] != "dividend" and (r["code"], a["date"]) in added:
            a["added"] = True
        actions[r["code"]].append(a)
    for r in rows("select * from signals order by code, signal_date"):
        cycles[r["code"]].append(cycle(r))
    for r in rows("select u.code, year(u.date) y, u.market_cap_rank r from universe u where u.date in (select min(date) from trading_calendar group by year(date)) order by u.code, u.date"):
        if r["r"] is not None:
            ranks[r["code"]][str(r["y"])] = int(r["r"])

    files, stocks, digest = {}, [], hashlib.sha256()
    for m in master:
        code, sym = m["code"], symbol[m["code"]]
        lo, o, c = align(at, con.execute("select date, raw_open, raw_close from prices where code = ? order by date", [code]).fetchall())
        data = pack(dict(v=1, symbol=sym, code=code, **{"from": lo}, o=o, c=c, actions=actions[code], cycles=cycles[code], ranks=ranks[code], issues=sorted(issues[code], key=lambda i: i["date"])))
        files[f"s/{sym}.json.gz"] = data
        digest.update(data)
        count = lambda w: sum(i["what"] == w for i in issues[code])
        stocks.append(dict(symbol=sym, name=m["name"], code=code, first=day(m["first_date"]), last=day(m["last_date"]), signals=len(cycles[code]),
                           missing=int(missing.get(code) or 0), unresolved=count("unresolved"), toReview=count("review")))
    audit = json.loads((kit / "data" / "audit.json").read_text(encoding="utf8"))
    snapshot = f"{calendar[-1]}-{digest.hexdigest()[:10]}"
    index = dict(v=1, snapshot=snapshot, first=calendar[0], asOf=calendar[-1], calendar=calendar, stocks=sorted(stocks, key=lambda s: s["name"].lower()),
                 coverage=[dict(year=y, rows=n, companies=k) for y, n, k in audit["yearly_coverage"]],
                 audit=dict(sourceRows=audit["raw_rows"], usableRows=audit["clean_rows"], addedActions=audit["v35"]["verified_added_rows"],
                            unresolvedChanges=audit["v35"]["scan_counts"]["UNRESOLVED"], actionsToReview=audit["v35"]["unresolved_recorded_actions"]))
    files["index.json.gz"] = pack(index)
    return snapshot, files, dict(stocks=len(stocks), signals=sum(s["signals"] for s in stocks), bytes=sum(map(len, files.values())))


def env(name):
    if os.environ.get(name):
        return os.environ[name]
    m = re.search(rf"^{name}=(.+)$", (ROOT / "web" / ".env.local").read_text(encoding="utf8"), re.M)
    if not m:
        raise SystemExit(f"{name} is not set")
    return m.group(1).strip().strip('"')


def upload(snapshot, files):
    base, key = env("NEXT_PUBLIC_SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY")

    def put(path, data, kind):
        req = request.Request(f"{base}/storage/v1/object/{BUCKET}/{quote(path, safe='/')}", data=data, method="POST",
                              headers={"Authorization": f"Bearer {key}", "apikey": key, "Content-Type": kind, "x-upsert": "true"})
        with request.urlopen(req, timeout=60) as r:
            r.read()

    with ThreadPoolExecutor(8) as pool:
        list(pool.map(lambda kv: put(f"{snapshot}/{kv[0]}", kv[1], "application/gzip"), files.items()))
    put("current.json", json.dumps(dict(snapshot=snapshot)).encode(), "application/json")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("kit", type=Path)
    where = ap.add_mutually_exclusive_group(required=True)
    where.add_argument("--out", type=Path)
    where.add_argument("--upload", action="store_true")
    a = ap.parse_args()
    if a.out and ROOT in a.out.resolve().parents:
        raise SystemExit("the kit is confidential and this repo is public: choose a folder outside it")
    snapshot, files, counts = build(a.kit)
    if a.upload:
        upload(snapshot, files)
    else:
        for path, data in files.items():
            p = a.out / snapshot / path
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_bytes(data)
        (a.out / "current.json").write_text(json.dumps(dict(snapshot=snapshot)), encoding="utf8")
    print(f"{'uploaded' if a.upload else 'wrote'} {snapshot}: {counts['stocks']} stocks, {counts['signals']} signals, {counts['bytes'] / 1e6:.1f} MB")


if __name__ == "__main__":
    if sys.platform == "win32":
        sys.modules["_wmi"] = None
    main()
