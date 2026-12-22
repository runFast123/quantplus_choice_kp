"""Load stitched 20-year pre-candle monthly closes into private.market_monthly_history (ADR-088).

Live `market_candles` only hold ~860 sessions (~42 months) for top-500 stocks, which is too short to warm up Wilder's
Monthly RSI(14) for `Structural Momentum` (`sma_trend`). This one-off/refill loader extracts month-end closes from
`research/strategies/data/accord_20yr_raw.parquet` for months strictly prior to each active top-500 equity's earliest
live candle month, rescales cleanly at the stitch month when splits/demergers caused post-2023 adjustment differences
(e.g. TECHM, SIEMENS, RELIANCE, ITC), and uploads them via `svc_put_monthly_history`.

It needs the data file, which is on the owner's machine only. Nothing scheduled runs it: from then on the evening run
keeps the rows in step with the candles by itself, splits included (`svc_sync_monthly_history`, ADR-091).

Usage:
  python pipelines/eod/load_monthly_history.py --dry-run
  python pipelines/eod/load_monthly_history.py [--symbols ADANIPOWER,SIEMENS]
"""

from __future__ import annotations

import argparse
from datetime import datetime
from pathlib import Path
import sys
import urllib.parse
from zoneinfo import ZoneInfo

sys.modules.setdefault("_wmi", None)

ROOT = Path(__file__).resolve().parents[2]
PARQUET_PATH = ROOT / "research" / "strategies" / "data" / "accord_20yr_raw.parquet"
MAP_PATH = ROOT / "research" / "strategies" / "data" / "accord_symbol_map_full.csv"
IST = ZoneInfo("Asia/Kolkata")
SATURDAY_GLITCH_DATE = "2010-02-06"
BATCH_SYMBOLS = 20


def ym_months_between(older_ym: str, newer_ym: str) -> int:
    """Whole calendar months between two 'YYYY-MM' strings."""
    y1, m1 = (int(x) for x in older_ym.split("-"))
    y2, m2 = (int(x) for x in newer_ym.split("-"))
    return (y2 - y1) * 12 + (m2 - m1)


def prepare_symbol_monthly_rows(
    symbol: str,
    accord_monthly: dict[str, float],
    live_monthly: dict[str, float],
    *,
    exchange: str = "NSE",
    source: str = "accord_20y",
    max_gap_months: int = 2,
) -> list[dict]:
    """Return scaled pre-candle monthly close rows for `symbol` (`ym < min(live_monthly)`).

    Rescales the Accord series by `live_monthly[anchor] / accord_monthly[anchor]` at `anchor = min(live_monthly)`
    so split/bonus/demerger adjustment differences between Yahoo and Accord never create a phantom jump at the seam.
    Returns [] if no pre-candle history exists, if the stitch anchor month is missing from Accord, or if the gap
    between the latest pre-candle Accord month and `min(live_monthly)` exceeds `max_gap_months`.
    """
    if not accord_monthly or not live_monthly:
        return []
    live_min_ym = min(live_monthly)
    anchor_live = live_monthly.get(live_min_ym)
    anchor_accord = accord_monthly.get(live_min_ym)
    if not anchor_live or not anchor_accord or anchor_live <= 0 or anchor_accord <= 0:
        return []

    pre_yms = sorted(ym for ym, px in accord_monthly.items() if ym < live_min_ym and px and px > 0)
    if not pre_yms:
        return []
    if ym_months_between(pre_yms[-1], live_min_ym) > max_gap_months:
        return []

    raw_ratio = float(anchor_live) / float(anchor_accord)
    scale = 1.0 if abs(raw_ratio - 1.0) <= 1e-6 else raw_ratio

    # Late-starting live series (e.g. post-demerger TMPV 2025-10, VEDL 2026-04) can share the anchor month with Accord
    # after the break, making scale ~1.0 while leaving a phantom drop between pre_yms[-1] and live_min_ym.
    if live_min_ym > "2023-06":
        prev_scaled = float(accord_monthly[pre_yms[-1]]) * scale
        seam_return = float(anchor_live) / prev_scaled - 1.0
        if seam_return <= -0.30 or seam_return >= 0.50:
            return []

    return [
        {
            "symbol": symbol,
            "exchange": exchange,
            "ym": f"{ym}-01",
            "close": round(float(accord_monthly[ym]) * scale, 4),
            "source": source,
        }
        for ym in pre_yms
    ]


def live_monthly_closes(candle_rows: list[dict]) -> dict[str, float]:
    """Last daily close in each IST calendar month from `market_candles` rows."""
    by_day: list[tuple[str, float]] = []
    for r in candle_rows:
        close = float(r["close"])
        if close <= 0:
            continue
        day_s = datetime.fromisoformat(r["ts"]).astimezone(IST).date().isoformat()
        by_day.append((day_s, close))
    by_day.sort(key=lambda x: x[0])
    out: dict[str, float] = {}
    for day_s, close in by_day:
        out[day_s[:7]] = close
    return out


def build_accord_monthly(df, sym_map_df) -> dict[str, dict[str, float]]:
    """Aggregate daily Accord closes (dropping 2010-02-06 spike) into `{symbol: {'YYYY-MM': close}}`."""
    clean = df[df["date"] != SATURDAY_GLITCH_DATE].copy()
    clean["ym"] = clean["date"].str[:7]
    clean = clean.sort_values("date")
    mon = clean.groupby(["accord_code", "ym"], as_index=False)["close"].last()
    code_to_sym = dict(zip(sym_map_df["accord_code"], sym_map_df["symbol"]))
    out: dict[str, dict[str, float]] = {}
    for code, grp in mon.groupby("accord_code"):
        sym = code_to_sym.get(code)
        if not sym:
            continue
        out[sym] = {ym: float(c) for ym, c in zip(grp["ym"], grp["close"]) if float(c) > 0}
    return out


def run(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--dry-run", action="store_true", help="Compute rows and report without writing to Supabase")
    ap.add_argument("--symbols", help="Comma-separated NSE symbols (default: all active mcap_rank <= 500 equities)")
    args = ap.parse_args(argv)

    import pandas as pd
    import eod

    if not PARQUET_PATH.exists() or not MAP_PATH.exists():
        raise SystemExit(f"Missing Accord data files under {PARQUET_PATH.parent}")

    print(f"loading Accord 20y parquet ({PARQUET_PATH.name})...")
    df = pd.read_parquet(PARQUET_PATH, columns=["accord_code", "date", "close"])
    sym_map = pd.read_csv(MAP_PATH)
    accord_by_sym = build_accord_monthly(df, sym_map)

    url, key = eod.load_env()
    db = eod.Rest(url, key)
    wanted = {s.strip() for s in args.symbols.split(",") if s.strip()} if args.symbols else None
    targets = sorted({
        r["symbol"]
        for r in db.symbols()
        if r["segment"] == "equity"
        and r["mcap_rank"]
        and int(r["mcap_rank"]) <= 500
        and (wanted is None or r["symbol"] in wanted)
    })
    print(f"target active top-500 symbols: {len(targets)} ({sum(s in accord_by_sym for s in targets)} matched in Accord)")

    all_batches: list[list[dict]] = []
    cur_rows: list[dict] = []
    cur_syms = 0
    total_rows = 0
    loaded_syms = 0
    rescaled: list[tuple[str, float]] = []

    for sym in targets:
        acc_m = accord_by_sym.get(sym)
        if not acc_m:
            continue
        candles = db.get_all(
            f"market_candles?select=ts,close&symbol=eq.{urllib.parse.quote(sym)}&exchange=eq.NSE&interval=eq.1d&order=ts"
        )
        live_m = live_monthly_closes(candles)
        rows = prepare_symbol_monthly_rows(sym, acc_m, live_m)
        if not rows:
            continue
        min_ym = min(live_m)
        ratio = live_m[min_ym] / acc_m[min_ym]
        if abs(ratio - 1.0) > 0.02:
            rescaled.append((sym, round(ratio, 4)))
        loaded_syms += 1
        total_rows += len(rows)
        cur_rows.extend(rows)
        cur_syms += 1
        if cur_syms >= BATCH_SYMBOLS:
            all_batches.append(cur_rows)
            cur_rows = []
            cur_syms = 0
    if cur_rows:
        all_batches.append(cur_rows)

    print(f"prepared {total_rows} monthly rows across {loaded_syms} symbols; rescaled (>2%): {rescaled}")
    if args.dry_run:
        print("dry-run: nothing written to Supabase.")
        return 0

    written = 0
    for idx, batch in enumerate(all_batches, 1):
        cnt = db.rpc("svc_put_monthly_history", {"p_rows": batch, "p_replace": True}) or 0
        written += int(cnt)
        print(f"batch {idx}/{len(all_batches)}: upserted {cnt} rows (running total {written})")
    # The load replaced the copies of the first candle months too: take them again, or the next split has no yardstick.
    synced = db.rpc("svc_sync_monthly_history", {"p_symbols": targets}) or {}
    print(f"done: {written} rows stored across {loaded_syms} symbols; first candle months copied: {synced.get('copied')}.")
    return 0


if __name__ == "__main__":
    raise SystemExit(run())
