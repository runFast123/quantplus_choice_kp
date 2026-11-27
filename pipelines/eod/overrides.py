"""Repaired daily bars -> public.candle_overrides (migration 65, ADR-066). Service role from web/.env.local, as eod.py.

    python pipelines/eod/overrides.py FILE --source choice --basis 2026-11-27 [--dry-run]
    python pipelines/eod/overrides.py FILE --remove [--dry-run]       # before rolling the repair back

FILE: one JSON object per line, {"symbol", "day": "YYYY-MM-DD", "cls": "A"|"B"|"E", "new": [open, high, low, close,
volume]} (the backup.jsonl a repair writes). The database stores an override's values whatever later writes that day
(Yahoo's copy included), rescaled by a split or bonus recorded after `--basis`, the day the prices' adjustment matches.
Removing them first matters for a rollback: otherwise the trigger puts the repaired values back.
"""

from __future__ import annotations

import argparse
import json
import sys
import urllib.parse
from datetime import date, datetime, timezone
from pathlib import Path

from eod import CANDLE_UTC, Rest, chunks, load_env

REASONS = {"A": "placeholder", "B": "short_run", "E": "ohlc"}


def override_rows(lines: list[dict], basis: date, source: str) -> list[dict]:
    """The candle_overrides rows for repaired bars, stamped at the session close like market_candles."""
    out = []
    for b in lines:
        o, h, l, c, v = b["new"]
        if not (0 < l <= min(o, c) and h >= max(o, c)) or v < 0:
            raise ValueError(f"{b['symbol']} {b['day']}: not a valid bar {b['new']}")
        ts = datetime.combine(date.fromisoformat(b["day"]), CANDLE_UTC, tzinfo=timezone.utc)
        out.append({"symbol": b["symbol"], "exchange": "NSE", "interval": "1d", "ts": ts.isoformat(),
                    "open": o, "high": h, "low": l, "close": c, "volume": int(v), "basis_date": basis.isoformat(),
                    "source": source, "reason": REASONS.get(b.get("cls"), "manual")})
    return out


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("file")
    ap.add_argument("--source", default="choice")
    ap.add_argument("--basis", type=date.fromisoformat)
    ap.add_argument("--remove", action="store_true", help="delete these days' overrides instead")
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args(argv)
    lines = [json.loads(x) for x in Path(args.file).read_text(encoding="utf-8").splitlines() if x.strip()]
    if args.remove:
        rows = override_rows(lines, date.today(), args.source)
        print(f"overrides: {len(rows)} to remove in {len({r['symbol'] for r in rows})} symbols")
        if args.dry_run:
            return 0
        db = Rest(*load_env())
        for r in rows:
            db.call("DELETE", f"candle_overrides?symbol=eq.{urllib.parse.quote(r['symbol'])}&exchange=eq.NSE&interval=eq.1d"
                              f"&ts=eq.{urllib.parse.quote(r['ts'])}", prefer="return=minimal")
        print("overrides: removed")
        return 0
    if not args.basis:
        ap.error("--basis is needed: the day the prices' split adjustment matches the stored history")
    rows = override_rows(lines, args.basis, args.source)
    print(f"overrides: {len(rows)} in {len({r['symbol'] for r in rows})} symbols, basis {args.basis}, source {args.source}")
    if args.dry_run:
        return 0
    db = Rest(*load_env())
    for part in chunks(rows, 500):
        db.upsert("candle_overrides", part, "symbol,exchange,interval,ts")
    print("overrides: stored")
    return 0


if __name__ == "__main__":
    sys.exit(main())
