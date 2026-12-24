"""End-of-day market data: Yahoo Finance (yfinance) -> Supabase.

    python pipelines/eod/eod.py --sync-universe   # refresh the symbol list, then the daily load
    python pipelines/eod/eod.py                   # last 10 days for every active symbol
    python pipelines/eod/eod.py --days 760        # re-fetch ~2 years
    python pipelines/eod/eod.py --dry-run         # fetch + validate, write nothing
    python pipelines/eod/eod.py --symbols TCS,INFY
    python pipelines/eod/eod.py --splits-history  # one-off: every split/bonus Yahoo has, into corporate_actions

Covers every active row in public.market_symbols (~3,600: NSE main board +
SME, major ETFs, NSE indices — see universe.py). Symbols with no data yet get
their full `history_days`; the rest get the last `--days`. Then, in batches
small enough for PostgREST's 8 s statement limit:
svc_refresh_market_analytics -> svc_refresh_signal_checks -> the signal gate (verify_signals.verify_recent, ADR-087) ->
svc_refresh_research -> svc_run_eod_notifier. A signal reaches members, research notes and the notifier only once the gate has
confirmed it; if the gate fails the notifier is skipped and the run exits non-zero.

Needs SUPABASE_URL (or NEXT_PUBLIC_SUPABASE_URL) and SUPABASE_SERVICE_ROLE_KEY,
from the environment or web/.env.local. Secrets are never printed.

Data notes (see docs/DECISIONS.md ADR-026, ADR-027):
  * Prices are split-adjusted "Close", not dividend-adjusted ("Adj Close").
  * Candles are stamped at the session close, 15:30 IST = 10:00 UTC, which the
    notifier and research SQL assume.
  * Today's candle is skipped until 15:45 IST: before that Yahoo serves a
    partial, still-moving bar.
  * Yahoo's flat, zero-volume placeholder bars are not stored, and days repaired
    from another source (public.candle_overrides, ADR-066) keep the repaired
    values whatever Yahoo sends for them (a trigger in the database).
  * Yahoo's terms allow personal, non-commercial use. A licensed feed should
    replace this for a paid product; only fetch() and universe.py touch Yahoo.
"""

from __future__ import annotations

import argparse
import json
import math
import os
import sys
import time as _time
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta, timezone
from fractions import Fraction
from pathlib import Path

IST = timezone(timedelta(hours=5, minutes=30))
SESSION_SETTLED = time(15, 45)          # IST; after the 15:30 close + closing auction
MARKET_OPEN = time(9, 0)                # IST; the pre-open session starts
CANDLE_UTC = time(10, 0)                # 15:30 IST
BATCH = 1000                            # candle rows per upsert
FETCH_CHUNK = 100                       # tickers per Yahoo download
ANALYTICS_CHUNK = 20                    # symbols per analytics RPC (8 s statement limit: 50 took ~12 s once the top 500 kept 1,250 days, ADR-041)
RESEARCH_CHUNK = 100                    # symbols per research RPC (300 took 6.5 s on a cold cache, 4 Nov 2026)
MONTHLY_CHUNK = 250                     # stocks per svc_sync_monthly_history call (split further on a timeout)
SPECIAL_DAYS = 10                       # days back the run looks for sessions Yahoo does not have
RESCALED = 0.01                         # a stored close Yahoo now gives more than this differently: its history was rescaled
GATE_DAYS = 10                          # sessions back the signal gate looks for signals that have no verdict yet
ROOT = Path(__file__).resolve().parents[2]

# Ignore Yahoo history before these dates. Yahoo files pre-demerger Tata Motors
# prices under TMPV without adjusting for the CV spin-off (a -40% "move" on the
# 14 Oct 2025 ex-date), which would poison RSI, 52-week range and backtests.
HISTORY_FROM: dict[str, date] = {"TMPV": date(2025, 10, 14)}

# When Yahoo reports a split/bonus, it rescales that stock's entire history. The
# daily run only fetches a few days, so it re-fetches this much for that stock.
FULL_HISTORY_DAYS = 800


@dataclass(frozen=True)
class Candle:
    symbol: str
    day: date
    open: float
    high: float
    low: float
    close: float
    volume: int

    def row(self) -> dict:
        ts = datetime.combine(self.day, CANDLE_UTC, tzinfo=timezone.utc)
        return {
            "symbol": self.symbol, "exchange": "NSE", "interval": "1d", "ts": ts.isoformat(),
            "open": self.open, "high": self.high, "low": self.low, "close": self.close, "volume": self.volume,
        }


def yahoo_ticker(symbol: str, vendor_ticker: str | None = None) -> str:
    return vendor_ticker or f"{symbol}.NS"


def last_settled_day(now: datetime) -> date:
    """Latest trading date whose candle is final at `now`."""
    local = now.astimezone(IST)
    return local.date() if local.time() >= SESSION_SETTLED else local.date() - timedelta(days=1)


def in_session(now: datetime) -> bool:
    """A weekday between the 09:00 IST pre-open and the settled close: the market is open (holidays aside)."""
    local = now.astimezone(IST)
    return local.weekday() < 5 and MARKET_OPEN <= local.time() < SESSION_SETTLED


def counted_missing(missing_old: list[str], segment: dict[str, str | None], now: datetime) -> tuple[list[str], list[str]]:
    """(previously covered symbols whose silence counts against the run, SME stocks left to the evening run).

    While the market is open Yahoo answers SME stocks' history requests with nothing: every run GitHub started late, in
    market hours, from 1 to 11 Dec 2026 (5 of 5) got ~600 empty SME stocks and failed; after the close all 555 came
    back. Those runs still load the main board, so the SME silence is reported, not counted."""
    wait = [s for s in missing_old if segment.get(s) == "sme"] if in_session(now) else []
    held = set(wait)
    return [s for s in missing_old if s not in held], wait


def _num(v) -> float | None:
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    return None if math.isnan(f) or math.isinf(f) else f


def to_candles(symbol: str, frame, settled: date) -> tuple[list[Candle], list[str]]:
    """Validate one ticker's yfinance frame. Returns (candles, problems)."""
    out: list[Candle] = []
    problems: list[str] = []
    if frame is None or len(frame) == 0:
        return out, [f"{symbol}: no rows"]
    for idx, r in frame.iterrows():
        day = idx.date() if hasattr(idx, "date") else idx
        if day > settled:
            continue                                   # partial bar for a session still in progress
        if symbol in HISTORY_FROM and day < HISTORY_FROM[symbol]:
            continue
        o, h, l, c = (_num(r.get(k)) for k in ("Open", "High", "Low", "Close"))
        if None in (o, h, l, c):
            continue                                   # holiday / suspended: Yahoo leaves NaNs
        if min(o, h, l, c) > 0 and l <= c <= h and not l <= o <= h:
            # Thin stocks: Yahoo sometimes carries a stale open outside the day's range while
            # high/low/close agree. Keep the day (dropping it would fake the next day's change)
            # and pull the open into the range.
            o = min(max(o, l), h)
        if min(o, h, l, c) <= 0 or h < max(o, c, l) or l > min(o, c, h):
            problems.append(f"{symbol} {day}: inconsistent OHLC {o}/{h}/{l}/{c}")
            continue
        vol = _num(r.get("Volume")) or 0
        if vol == 0 and o == h == l == c:
            # Yahoo's placeholder: a flat, zero-volume copy of the last price, for a day the stock did not trade or
            # Yahoo has no bar for (18 Mar 2025: 467 of 488 stored bars, real sessions; ADR-066). Not a price: never
            # stored, so it can't overwrite a real stored bar. eod-sync.ts drops the same bars.
            continue
        out.append(Candle(symbol, day, round(o, 2), round(h, 2), round(l, 2), round(c, 2), int(vol)))
    return out, problems


def fetch(symbols, start: date, end_exclusive: date, download=None, pause: float = 1.0) -> dict:
    """{symbol: DataFrame} from Yahoo, in chunks. `symbols` is a list of NSE symbols
    or a {symbol: yahoo ticker} map. The only function tied to the data vendor (`download` is for tests)."""
    if download is None:
        import yfinance as yf
        download = yf.download

    tickers = symbols if isinstance(symbols, dict) else {s: yahoo_ticker(s) for s in symbols}
    by_ticker = {t: s for s, t in tickers.items()}
    frames: dict = {}
    items = list(by_ticker.items())
    chunks_ = [dict(items[i:i + FETCH_CHUNK]) for i in range(0, len(items), FETCH_CHUNK)]

    def get(chunk: dict, threads: bool = True) -> None:
        data = download(
            list(chunk), start=start.isoformat(), end=end_exclusive.isoformat(), interval="1d",
            auto_adjust=False, actions=True, group_by="ticker", threads=threads, progress=False,
        )
        for t, s in chunk.items():
            frames[s] = _pick(data, t)

    for n, chunk in enumerate(chunks_):
        get(chunk)
        if n + 1 < len(chunks_):
            _time.sleep(pause)
    # A whole request can come back empty while Yahoo is busy (in market hours: 6 or 7 of 37 on 1, 2 and 4 Dec 2026,
    # ~640 stocks, which failed the run). Ask again once for each such request, after a pause, unless most failed.
    dead = [c for c in chunks_ if all(frames.get(s) is None or frames[s].empty for s in c.values())]
    if dead and len(dead) <= len(chunks_) // 2:
        _time.sleep(5 * pause)
        for chunk in dead:
            get(chunk)
            _time.sleep(pause)
    # The threaded download occasionally drops a ticker ("database is locked" in yfinance's
    # timezone cache). Retry those one at a time before calling them missing — but not
    # when most of a big run is empty (an outage: retrying thousands would only crawl).
    empty = [s for s in tickers if frames.get(s) is None or frames[s].empty]
    if len(empty) <= max(25, len(tickers) // 20):
        for s in empty:
            one = download(
                tickers[s], start=start.isoformat(), end=end_exclusive.isoformat(), interval="1d",
                auto_adjust=False, actions=True, group_by="ticker", threads=False, progress=False,
            )
            frames[s] = _pick(one, tickers[s])
    return frames


def _pick(data, ticker: str):
    # group_by="ticker" gives (ticker, field) columns, even for one ticker in yfinance 1.x
    has = getattr(data.columns, "nlevels", 1) > 1 and ticker in data.columns.get_level_values(0)
    return data[ticker].dropna(how="all") if has else None


def split_events(frames: dict, settled: date | None = None) -> list[dict]:
    """Every split or bonus in the frames as a public.corporate_actions row (Yahoo's "Stock Splits" ratio is new shares
    per old share: 2 for a 1:2 split or a 1:1 bonus, 1.5 for a 1:2 bonus, 0 = none). The notifier rescales holdings
    entered before the ex-date with them (migration 50)."""
    out = []
    for s, f in frames.items():
        if f is None or "Stock Splits" not in f.columns:
            continue
        ratio = f["Stock Splits"].fillna(0)
        for ts, r in ratio[(ratio > 0) & (ratio != 1)].items():
            day = ts.date() if hasattr(ts, "date") else ts
            if settled is None or day <= settled:
                out.append({"symbol": s, "exchange": "NSE", "ex_date": day.isoformat(), "factor": round(float(r), 6)})
    return out


def second_split(extra: float) -> float | None:
    """What the prices moved by beyond the split Yahoo reported, when only a second split or bonus that day explains it (a
    ratio of small whole numbers, 4 for a 3:1 bonus); None for anything else, such as a demerger or a rights issue."""
    ratio = Fraction(extra).limit_denominator(10)
    return float(ratio) if extra > 1.05 and ratio > 1 and abs(extra / float(ratio) - 1) <= 0.003 else None


def measured_factors(actions: list[dict], per: dict, have: dict) -> list[str]:
    """Correct, in place, a split whose factor is not the step Yahoo's own prices took; returns a line per correction.
    Yahoo reports one action a day: for BOSCHLTD's split (x5) and bonus (x4) of 23 Dec 2026 it sent 5 and rescaled by 20,
    so holdings and the days repaired earlier would have followed the wrong number. Only the first action after the last
    stored day can be measured, and only a second whole-number split or bonus explains a difference: anything else (a
    demerger the same day, prices Yahoo has not rescaled yet) leaves Yahoo's factor."""
    notes = []
    for a in actions:
        close, day = have.get(a["symbol"], (None, None))
        ex = date.fromisoformat(a["ex_date"])
        now = next((c.close for c in per.get(a["symbol"], []) if c.day == day), None) if close else None
        if not now or ex <= day or sum(b["symbol"] == a["symbol"] and date.fromisoformat(b["ex_date"]) > day for b in actions) != 1:
            continue
        if more := second_split(close / now / a["factor"]):
            true = round(a["factor"] * more, 6)
            notes.append(f"{a['symbol']} {a['ex_date']}: Yahoo reports x{a['factor']:g} but rescaled by x{true:g}; stored x{true:g}")
            a["factor"] = true
    return notes


def split_symbols(frames: dict) -> list[str]:
    """Symbols whose frame shows a split or bonus."""
    return sorted({e["symbol"] for e in split_events(frames)})


def split_history(tickers: dict[str, str], fetch_one=None, workers: int = 4) -> tuple[list[dict], list[str]]:
    """Every split and bonus Yahoo has for each stock, as corporate_actions rows (one-off backfill: an imported
    tradebook reaches back years, and the daily run only sees the last few days). `fetch_one(ticker)` returns Yahoo's
    "Stock Splits" series; the default asks yfinance. Returns (rows, symbols that failed)."""
    from concurrent.futures import ThreadPoolExecutor

    if fetch_one is None:
        import yfinance as yf

        def fetch_one(t):  # one HTTP request per stock, a few at a time
            return yf.Ticker(t).splits

    def one(item):
        s, t = item
        try:
            return s, fetch_one(t)
        except Exception:  # a stock Yahoo has no page for: report it, keep going
            return s, None

    rows, failed = [], []
    with ThreadPoolExecutor(max_workers=workers) as ex:
        for s, series in ex.map(one, tickers.items()):
            if series is None:
                failed.append(s)
            elif len(series):
                rows += split_events({s: series.to_frame("Stock Splits")})
    return rows, sorted(failed)


# NSE was open on a date if NIFTY 50 has a bar for it, or if at least two of these large
# caps traded (volume > 0). Yahoo's NIFTY series itself skips the odd session (14 Sep 2026),
# and its holiday bars are flat with zero volume, so neither source alone is enough.
CALENDAR_SYMBOL = "NIFTY"
CALENDAR_STOCKS = ("RELIANCE", "HDFCBANK", "TCS", "INFY", "ICICIBANK")


def sessions(index_days: set[date], stock_days: dict[str, set[date]]) -> set[date]:
    """Trading days from the index's bars and the large caps' traded days."""
    counts: dict[date, int] = {}
    for days in stock_days.values():
        for d in days:
            counts[d] = counts.get(d, 0) + 1
    return set(index_days) | {d for d, n in counts.items() if n >= 2}


def on_trading_days(rows: list[dict], calendar: set[date], trust_after: date) -> tuple[list[dict], int]:
    """Drop rows dated on days the exchange was closed. Yahoo sometimes emits a flat,
    zero-volume bar for a holiday (2 Oct 2026: 209 symbols, mostly ETFs). Dates after
    `trust_after` are kept unjudged (the calendar can't speak for them)."""
    if not calendar:
        return rows, 0
    kept = [r for r in rows if (d := date.fromisoformat(r["ts"][:10])) in calendar or d > trust_after]
    return kept, len(rows) - len(kept)


BREAK = 0.35                 # a one-day move this large is a data break, not trading …
OPEN_GAP = 0.10              # … unless the session opened near the previous close (it traded there)
SPLIT_FACTORS = (2, 3, 4, 5, 10, 20, 25, 50, 100)
# 1:2 and 1:3 bonus issues move the price by a third or a quarter — inside the break threshold.
# They're recognised by the open landing on the exact ratio (a real fall opens anywhere),
# beyond the 20 % price band. TRENT, 1 Jan 2026: opened at 2/3 of the prior close to the paisa.
BONUS_FACTORS = (1.5, 4 / 3)
BONUS_OPEN_TOL = 0.005


def bonus_gap(prev_close: float, cur: Candle) -> float | None:
    """The bonus factor when this bar looks like an unadjusted 1:2 / 1:3 bonus, else None."""
    if prev_close <= 0 or abs(cur.close / prev_close - 1) <= 0.20:
        return None
    return next((f for f in BONUS_FACTORS if abs(cur.open / prev_close * f - 1) <= BONUS_OPEN_TOL), None)


def is_break(prev: Candle | float, cur: Candle) -> bool:
    """A data break gaps at the open; a real crash or rally (PB Fintech, 24 Sep 2026: opened
    -6 %, closed -33 % on 11x volume) happens during the session."""
    pc = prev.close if isinstance(prev, Candle) else prev
    if bonus_gap(pc, cur) is not None:
        return True
    if pc <= 0 or abs(cur.close / pc - 1) <= BREAK:
        return False
    return abs(cur.open / pc - 1) > OPEN_GAP


def repair_series(candles: list[Candle]) -> tuple[list[Candle], list[str]]:
    """Fix price breaks Yahoo left in a symbol's history.

    * A one-day ratio within 3 % of a standard split/bonus/consolidation factor
      (1:2 … 1:100 either way) is an unadjusted split: every earlier bar is scaled by
      that factor (volume inversely) — what Yahoo should have done.
    * Any other move over 35 % (demergers, bad vendor history) cuts the history to
      start at the break, so indicators only ever see one consistent price level.
    """
    out = list(candles)
    notes: list[str] = []
    i = 1
    while i < len(out):
        if not is_break(out[i - 1], out[i]):
            i += 1
            continue
        r = out[i].close / out[i - 1].close
        bonus = bonus_gap(out[i - 1].close, out[i])
        factor = 1 / bonus if bonus else next((f for f in (*SPLIT_FACTORS, *(1 / k for k in SPLIT_FACTORS)) if abs(r / f - 1) <= 0.03), None)
        if factor is not None:
            out[:i] = [Candle(c.symbol, c.day, round(c.open * factor, 2), round(c.high * factor, 2), round(c.low * factor, 2),
                              round(c.close * factor, 2), int(round(c.volume / factor))) for c in out[:i]]
            notes.append(f"{out[i].day}: unadjusted split ×{factor:g} applied to earlier history")
            i += 1
        else:
            notes.append(f"{out[i].day}: {r - 1:+.0%} break — history before it dropped")
            out = out[i:]
            i = 1
    return out, notes


def has_break(candles: list[Candle], last_close: float | None, last_day: date | None) -> bool:
    """Daily run: a break inside the new bars, or between the stored close and the first new bar."""
    seq = [c for c in candles if last_day is None or c.day > last_day]
    prevs: list[Candle | float] = [last_close, *seq[:-1]] if last_close else seq[:-1]
    cur = seq if last_close else seq[1:]
    return any(is_break(p, c) for p, c in zip(prevs, cur))


def rescaled(candles: list[Candle], last_close: float | None, last_day: date | None) -> bool:
    """Daily run: Yahoo now gives the last stored day another price, so it has rescaled the stock's whole history (a rights
    issue or a demerger; it sends no split for either). Only the last ten days would be rewritten, on another scale than
    the rest: that left a ten-day step in 11 stocks (NACLIND, SICALLOG …, ADR-098). The full history is fetched again."""
    now = next((c.close for c in candles if c.day == last_day), None) if last_close else None
    return now is not None and abs(now / last_close - 1) > RESCALED


def whole_history_moved(candles: list[Candle], stored: dict[date, float], last_day: date) -> bool:
    """Whether the days before the last stored one moved by the same step. When only that day differs, Yahoo revised one
    close (SANGANI, 22 Dec 2026: 56.05 on NSE, then 57.00 on Yahoo), and the days repaired earlier must not follow it."""
    step = {c.day: c.close / stored[c.day] for c in candles if c.day in stored and stored[c.day] > 0}
    if last_day not in step:
        return False
    before = [abs(r / step[last_day] - 1) <= RESCALED / 2 for d, r in step.items() if d < last_day]
    return len(before) >= 2 and sum(before) * 2 > len(before)


def chunks(xs: list, n: int):
    for i in range(0, len(xs), n):
        yield xs[i:i + n]


def run_split(db, fn: str, part: list, extra: dict, add) -> None:
    """One batched RPC over `part`, its result passed to `add`. A batch that hits the 8 s statement limit (SQLSTATE
    57014; the call is one transaction, so nothing of it was kept) is split in half and run again, down to one symbol,
    which raises."""
    try:
        out = db.rpc(fn, {**extra, "p_symbols": part})
    except RuntimeError as e:
        if "57014" not in str(e) or len(part) <= 1:
            raise
        print(f"eod: a {fn} batch of {len(part)} hit the statement limit; running it in two halves")
        half = len(part) // 2
        run_split(db, fn, part[:half], extra, add)
        run_split(db, fn, part[half:], extra, add)
        return
    add(out)


def run_analytics(db, part: list, days: int, totals: dict) -> None:
    """The analytics for a batch of symbols, totals summed into `totals`."""
    def add(out):
        for k, v in (out or {}).items():
            totals[k] = totals.get(k, 0) + v
    run_split(db, "svc_refresh_market_analytics", part, {"p_days": days}, add)


# ---------------------------------------------------------------- Supabase
def load_env() -> tuple[str, str]:
    env = dict(os.environ)
    local = ROOT / "web" / ".env.local"
    if local.exists():
        for line in local.read_text(encoding="utf-8").splitlines():
            if "=" in line and not line.lstrip().startswith("#"):
                k, v = line.split("=", 1)
                env.setdefault(k.strip(), v.strip().strip('"'))
    url = env.get("SUPABASE_URL") or env.get("NEXT_PUBLIC_SUPABASE_URL")
    key = env.get("SUPABASE_SERVICE_ROLE_KEY")
    if not url or not key:
        sys.exit("SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY not set (environment or web/.env.local).")
    return url.rstrip("/"), key


class Rest:
    def __init__(self, url: str, key: str):
        self.url, self.key = url, key

    def call(self, method: str, path: str, body=None, prefer: str | None = None, retries: int = 2):
        headers = {"apikey": self.key, "Authorization": f"Bearer {self.key}", "Content-Type": "application/json"}
        if prefer:
            headers["Prefer"] = prefer
        data = None if body is None else json.dumps(body).encode()
        for attempt in range(retries + 1):
            req = urllib.request.Request(f"{self.url}/rest/v1/{path}", data=data, method=method, headers=headers)
            try:
                with urllib.request.urlopen(req, timeout=120) as res:
                    raw = res.read()
                return json.loads(raw) if raw else None
            except urllib.error.HTTPError as e:
                msg = e.read()[:300].decode(errors="replace")
                if e.code >= 500 and attempt < retries:
                    _time.sleep(2 * (attempt + 1))
                    continue
                raise RuntimeError(f"{method} {path.split('?')[0]} -> {e.code}: {msg}") from None
            except (urllib.error.URLError, TimeoutError) as e:
                if attempt < retries:
                    _time.sleep(2 * (attempt + 1))
                    continue
                raise RuntimeError(f"{method} {path.split('?')[0]} -> {e}") from None

    def get_all(self, path: str) -> list[dict]:
        """GET past PostgREST's 1,000-row cap (path must include an order=)."""
        out, offset = [], 0
        while True:
            rows = self.call("GET", f"{path}&limit=1000&offset={offset}") or []
            out += rows
            if len(rows) < 1000:
                return out
            offset += 1000

    def symbols(self) -> list[dict]:
        return self.get_all("market_symbols?select=symbol,vendor_ticker,history_days,segment,mcap_rank"
                            "&exchange=eq.NSE&is_active=is.true&order=symbol")

    def quoted(self) -> dict[str, tuple[float, date]]:
        """Symbols that have data -> (last close, its session date)."""
        return {r["symbol"]: (float(r["last_price"]), date.fromisoformat(r["as_of"][:10]))
                for r in self.get_all("market_quotes?select=symbol,last_price,as_of&exchange=eq.NSE&order=symbol")}

    def replace_history(self, symbol: str) -> None:
        """Delete a symbol's candles and everything derived from them (before a repaired reload).
        KK Breakout signals are kept: they're imported (scripts/ingest_kk_signals.py), not rebuilt here."""
        sym = urllib.parse.quote(symbol)
        for table in ("market_candles", "rsi_events", "trading_signals"):
            only = "&strategy=in.(sma_20_50_cross,rsi_reversal)" if table == "trading_signals" else ""
            self.call("DELETE", f"{table}?symbol=eq.{sym}&exchange=eq.NSE{only}", prefer="return=minimal")

    def upsert(self, table: str, rows: list[dict], on_conflict: str, ignore: bool = False, batch: int = BATCH) -> None:
        how = "ignore-duplicates" if ignore else "merge-duplicates"
        for part in chunks(rows, batch):
            self._upsert_part(table, part, on_conflict, how)

    def _upsert_part(self, table: str, part: list[dict], on_conflict: str, how: str) -> None:
        """One batch. One that still hits the 8 s statement limit after the retries (57014; nothing of it was kept) goes in
        two halves, like run_split: on 22 Dec 2026 a busy database stopped the whole run at one batch of prices."""
        try:
            self.call("POST", f"{table}?on_conflict={on_conflict}", part, prefer=f"resolution={how},return=minimal")
        except RuntimeError as e:
            if "57014" not in str(e) or len(part) <= 1:
                raise
            print(f"eod: a {table} batch of {len(part)} hit the statement limit; sending it in two halves")
            half = len(part) // 2
            self._upsert_part(table, part[:half], on_conflict, how)
            self._upsert_part(table, part[half:], on_conflict, how)

    def prune_before(self, symbol: str, day: date) -> None:
        """Remove rows older than HISTORY_FROM (idempotent; cheap when nothing matches)."""
        cut = datetime.combine(day, time(0), tzinfo=IST).isoformat().replace("+", "%2B")
        sym = urllib.parse.quote(symbol)
        for table, col in (("market_candles", "ts"), ("rsi_events", "ts"), ("trading_signals", "generated_at")):
            self.call("DELETE", f"{table}?symbol=eq.{sym}&exchange=eq.NSE&{col}=lt.{cut}", prefer="return=minimal")

    def rpc(self, fn: str, args: dict | None = None):
        return self.call("POST", f"rpc/{fn}", args or {})


# The trend and RSI checks inside svc_refresh_signal_checks (migrations 39, 40) serve only these two rules, both hidden
# now. The call also runs the breadth, the conditions and the rule health, which the database cron repeats after every
# load (migration 49), and it has been timing out (57014) at the API's 8 s limit every evening.
SIGNAL_CHECK_RULES = frozenset({"strong_trend", "rsi_dip"})
TOP_RULE_SYMBOLS = 500                  # rules are built for the largest companies only (market_symbols.mcap_rank)


def live_rule_keys(db) -> set[str] | None:
    """Keys of the rules switched on (public.rule_settings, ADR-086); None when they cannot be read."""
    try:
        return {r["key"] for r in (db.call("GET", "rule_settings?select=key&status=eq.live") or [])}
    except RuntimeError as e:
        print("eod: rule settings not readable:", str(e)[:120])
        return None


def signal_checks_wanted(live: set[str] | None) -> bool:
    """False only when the settings were read and neither Strong trend nor RSI dip is live. An unreadable setting runs them."""
    return live is None or bool(live & SIGNAL_CHECK_RULES)


def restate_repaired_days(db, symbols) -> int:
    """After a stock's history moved to a new scale: write its repaired days again. The database gives them the new scale as
    they are written, but Yahoo sends no bar for a session it never had (Muhurat, a Budget weekend), so those days would keep
    the old prices: seven of BOSCHLTD's days after its split of 23 Dec 2026. Only days inside the stored history."""
    n = 0
    for s in sorted(symbols):
        first = db.call("GET", f"market_candles?select=ts&symbol=eq.{urllib.parse.quote(s)}&exchange=eq.NSE&interval=eq.1d&order=ts&limit=1") or []
        days = db.rpc("svc_candle_overrides", {"p_symbols": [s], "p_since": first[0]["ts"]}) or [] if first else []
        if days:
            db.upsert("market_candles", [{**{k: d[k] for k in ("symbol", "exchange", "ts", "open", "high", "low", "close", "volume")},
                                          "interval": "1d"} for d in days], "symbol,exchange,interval,ts")
        n += len(days)
    return n


def split_rule_symbols(symbols, meta: dict) -> list[str]:
    """The stocks among `symbols` that carry rules: active equities in the top 500 by market cap."""
    return sorted(s for s in symbols
                  if meta.get(s, {}).get("segment") == "equity" and (meta[s].get("mcap_rank") or 10**9) <= TOP_RULE_SYMBOLS)


def sync_monthly_history(db, symbols: list[str]) -> bool:
    """Keep the pre-candle monthly history (Structural Momentum's RSI warm-up) in step with the stored candles
    (svc_sync_monthly_history, migration 82, ADR-091): it takes the ratio of a split from the candles themselves, so it
    needs no data file and can run every night, and it keeps the closes of the months the retention trims next. Before
    the analytics, which read it. A failure is a ::warning:: and fails the run; the rest of the night goes on."""
    done: dict = {"rescaled": {}, "copied": 0}

    def add(out) -> None:
        done["rescaled"].update((out or {}).get("rescaled") or {})
        done["copied"] += (out or {}).get("copied") or 0

    try:
        for part in chunks(symbols, MONTHLY_CHUNK):
            run_split(db, "svc_sync_monthly_history", part, {}, add)
    except Exception as e:                # noqa: BLE001
        print(f"::warning::monthly history not in step with the candles: {str(e)[:300]}")
        return False
    print("eod: monthly history", done)
    return True


def refresh_after_split(db, symbols: list[str], live: set[str] | None, *, rebuild=None, verify=None) -> bool:
    """A split or bonus rescales a stock's whole history, so what was derived from the old prices is wrong: the stored
    signals of the live rules and the verdicts on them (sync_monthly_history has rescaled the monthly history by now). For
    each such top-500 stock, in this order: rebuild the live rules' signals (private.rebuild_rule_signals through
    svc_rebuild_rule_signals), and check them again against
    the independent recompute (verify_signals.verify_symbols, written to the database). True when every step worked;
    a step that fails is a ::warning:: and fails the run, never a crash: the rest of the night goes on. The steps are
    injected by the tests."""
    if not symbols:
        return True
    print(f"eod: split/bonus in {', '.join(symbols)} — rebuilding the live rules, checking them again")
    ok = True

    def step(name: str, fn) -> bool:
        try:
            res = fn()
        except Exception as e:                      # noqa: BLE001
            print(f"::warning::split refresh: {name} failed for {', '.join(symbols)}: {str(e)[:300]}")
            return False
        if isinstance(res, dict) and res.get("ok") is False:
            print(f"::warning::split refresh: {name} reported errors for {', '.join(symbols)}: {'; '.join(res.get('errors') or [])[:300]}")
            return False
        return True

    if rebuild is None:
        def rebuild(syms):
            strategies = sorted(live) if live is not None else None
            run_split(db, "svc_rebuild_rule_signals", syms, {"p_strategies": strategies}, lambda out: print("eod: rebuilt", out))
    if verify is None:
        def verify(syms):
            from verify_signals import verify_symbols
            return verify_symbols(db, syms, write=True)

    # The check runs even when the rebuild failed: it must look at whatever is stored now.
    for name, fn in (("rule rebuild", rebuild), ("signal check", verify)):
        ok = step(name, lambda fn=fn: fn(symbols)) and ok
    return ok


def run_signal_gate(db, days: int = GATE_DAYS, gate=None) -> bool:
    """The signal sanity gate (ADR-087): an independent recompute (verify_signals.py) must agree with each new signal on
    rule, type, day and price, and the candles behind it must pass data checks, before a member sees it or a message goes
    out. Verdicts are stored in the database. True when the gate ran cleanly (withheld signals are normal verdicts, listed
    in the log); False on any error: nothing was marked ok, so every new signal stays hidden, and the caller skips the
    notifier and fails the run. `gate` is injected by the tests."""
    try:
        if gate is None:
            from verify_signals import verify_recent as gate
        res = gate(db, days=days)
    except Exception as e:                # noqa: BLE001 — fail closed, whatever went wrong
        print("eod: signal gate FAILED, nothing was marked ok:", str(e)[:300])
        return False
    if not res.get("ok"):
        print("eod: signal gate FAILED, nothing was marked ok:", "; ".join(res.get("errors") or ["unknown error"])[:300])
        return False
    counts = dict(res.get("counts") or {})
    print("eod: signal gate", counts or "nothing to check")
    held = counts.get("mismatch", 0) + counts.get("data_suspect", 0)
    if held:
        print(f"::warning::signal gate withheld {held} signal(s) (mismatch {counts.get('mismatch', 0)}, "
              f"data suspect {counts.get('data_suspect', 0)}); members do not see them (Strategies tab of the admin console)")
    return True


def sync_universe(db: Rest, fetch_universe=None, tries: int = 2, pause: float = 10.0) -> bool:
    """Refresh market_symbols from Yahoo's screener. Optional for a day: when the screener fails (it timed out after
    30 s with 0 bytes and stopped 6 runs before any price was loaded, 28 Nov - 12 Dec 2026), the stored list is used and
    the price load goes on. Returns whether the list was refreshed."""
    import universe

    fetch_universe = fetch_universe or universe.fetch_universe
    fresh = None
    for attempt in range(tries):
        try:
            fresh = fetch_universe()
            break
        except Exception as e:  # noqa: BLE001 — any Yahoo failure (timeout, rate limit, bad answer)
            print(f"eod: Yahoo's screener failed ({type(e).__name__})"
                  + (f"; asking again in {pause:.0f} s" if attempt + 1 < tries else "; using the stored symbol list"))
            if attempt + 1 < tries:
                _time.sleep(pause)
    if fresh is None:
        return False
    existing = db.get_all("market_symbols?select=symbol,name,sector,segment,history_days,is_active,status_note,mcap_rank"
                          "&exchange=eq.NSE&order=symbol")
    rows, gone = universe.merge(fresh, existing)
    db.upsert("market_symbols", rows, "symbol,exchange", batch=500)
    active = sum(1 for r in existing if r["is_active"] and r["segment"] in ("equity", "sme"))
    listed = sum(1 for r in fresh if r["segment"] in ("equity", "sme"))
    if gone and universe.retire_allowed(listed, active):
        for part in chunks(gone, 100):
            ids = ",".join(json.dumps(s) for s in part)
            db.call("PATCH", f"market_symbols?exchange=eq.NSE&symbol=in.({urllib.parse.quote(ids)})",
                    {"is_active": False}, prefer="return=minimal")
    # Per-company news search: the 300 largest (plus anything watched/held — DB trigger).
    top = [{"symbol": r["symbol"], "exchange": "NSE"} for r in fresh
           if r["segment"] == "equity" and r.get("mcap_rank") and r["mcap_rank"] <= 300]
    db.upsert("news_search_cursor", top, "symbol,exchange", ignore=True)
    print(f"universe: {len(fresh)} listed ({listed} equities), {len(rows)} upserted, "
          f"{len(gone)} missing{' → retired' if gone and universe.retire_allowed(listed, active) else ' (kept: screener looked partial)' if gone else ''}")
    return True


# ---------------------------------------------------------------- main
def main(argv: list[str] | None = None) -> int:
    # Progress lines use "→" / "—"; a Windows console (cp1252) would raise mid-run, after writes.
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(errors="replace")
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--days", type=int, default=10, help="calendar days to (re)fetch for symbols that have data (default 10)")
    ap.add_argument("--dry-run", action="store_true", help="fetch and validate only")
    ap.add_argument("--symbols", help="comma-separated subset (default: every active symbol)")
    ap.add_argument("--sync-universe", action="store_true", help="refresh market_symbols from Yahoo's NSE screener first")
    ap.add_argument("--repair", action="store_true", help="re-fetch the full history of --symbols and repair price breaks")
    ap.add_argument("--live", action="store_true", help="include today's live/active trading bar even before session settlement")
    ap.add_argument("--splits-history", action="store_true",
                    help="store every split/bonus Yahoo has for each stock in corporate_actions (one-off backfill), then stop")
    args = ap.parse_args(argv)

    if args.repair and not args.symbols:
        ap.error("--repair needs --symbols (a full re-fetch of every symbol is a backfill, not a repair)")
    db = Rest(*load_env())
    if args.sync_universe and not args.dry_run:
        sync_universe(db)          # never fatal: the stored list is used when Yahoo's screener fails

    meta = {r["symbol"]: r for r in db.symbols()}
    if args.symbols:
        meta = {s: meta[s] for s in args.symbols.split(",") if s in meta}
    tick = {s: yahoo_ticker(s, r.get("vendor_ticker")) for s, r in meta.items()}
    if args.splits_history:
        stocks = {s: tick[s] for s in meta if meta[s]["segment"] != "index"}
        rows, failed = split_history(stocks)
        print(f"eod: {len(rows)} split/bonus records for {len({r['symbol'] for r in rows})} of {len(stocks)} stocks"
              f" ({len(failed)} had no Yahoo page{': ' + ', '.join(failed[:20]) if failed else ''})")
        if rows and not args.dry_run:
            db.upsert("corporate_actions", rows, "symbol,exchange,ex_date", ignore=True)
            print("eod: stored (existing records kept); the evening job applies them to portfolios")
        return 0
    have = db.quoted()
    now_utc = datetime.now(timezone.utc)
    settled = now_utc.astimezone(IST).date() if args.live else last_settled_day(now_utc)

    old = [s for s in meta if s in have]
    new = [s for s in meta if s not in have]
    print(f"eod: {len(meta)} symbols ({len(old)} with data, {len(new)} new), settled {settled}")

    frames = fetch({s: tick[s] for s in old}, settled - timedelta(days=args.days), settled + timedelta(days=1)) if old else {}
    resync = set() if args.days >= FULL_HISTORY_DAYS else set(split_symbols(frames))
    if resync:
        print(f"eod: split/bonus for {', '.join(sorted(resync))} — re-fetching their full history (Yahoo rescales it)")
    # A price break against the stored history (an unadjusted split, a demerger) needs the
    # whole series re-fetched and repaired; --repair forces that for the listed symbols.
    breaks = {s for s in old if meta[s]["segment"] != "index"
              and has_break(to_candles(s, frames.get(s), settled)[0], *have[s])}
    moved = {s for s in old if meta[s]["segment"] != "index" and s not in resync and s not in breaks
             and rescaled(to_candles(s, frames.get(s), settled)[0], *have[s])}
    for s in sorted(moved) if len(moved) <= max(50, len(old) // 20) else []:
        stored = {date.fromisoformat(r["ts"][:10]): float(r["close"]) for r in db.get_all(
            f"market_candles?select=ts,close&symbol=eq.{urllib.parse.quote(s)}&exchange=eq.NSE&interval=eq.1d"
            f"&ts=gte.{(have[s][1] - timedelta(days=args.days)).isoformat()}&order=ts")}
        if not whole_history_moved(to_candles(s, frames.get(s), settled)[0], stored, have[s][1]):
            moved.discard(s)
    if len(moved) > max(50, len(old) // 20):
        print(f"eod: {len(moved)} stocks' last close differs from Yahoo's; too many to be rescaled histories, left as they are")
        moved = set()
    elif moved:
        print(f"eod: Yahoo rescaled {', '.join(sorted(moved))} — re-fetching their full history")
    repair = (set(meta) if args.repair else set()) | breaks | moved
    if breaks:
        print(f"eod: price break for {', '.join(sorted(breaks))} — re-fetching and repairing their history")
    full = sorted(set(new) | resync | repair)
    for days in sorted({meta[s]["history_days"] for s in full}):
        group = [s for s in full if meta[s]["history_days"] == days]
        frames.update(fetch({s: tick[s] for s in group}, settled - timedelta(days=days), settled + timedelta(days=1)))

    per: dict[str, list[Candle]] = {}
    problems, missing, replaced = [], [], []
    for s in meta:
        candles, issues = to_candles(s, frames.get(s), settled)
        problems += [p for p in issues if not p.endswith("no rows")]
        # A long backfill re-fetches every series too: repair it like a full re-fetch, or Yahoo's unadjusted prices
        # overwrite a repaired history (ADR-041's 1,300-day load did that to TRENT, CGCL, GPIL, MOTILALOFS: ADR-043).
        if (s in full or args.days >= FULL_HISTORY_DAYS) and meta[s]["segment"] != "index":
            candles, notes = repair_series(candles)
            problems += [f"{s} {n}" for n in notes]
            if s in have and (notes or args.repair):     # --repair restores the full re-fetched series
                replaced.append(s)
        if not candles:
            missing.append(s)
        per[s] = candles
    rows = [c.row() for cs in per.values() for c in cs]
    for p in problems[:40]:
        print("  warn:", p)
    # Trading calendar from this run's bars and what's stored (see `sessions`). If this run
    # produced a calendar it speaks for every day up to `settled`; otherwise only for the
    # days already stored.
    oldest = min((date.fromisoformat(r["ts"][:10]) for r in rows), default=settled)
    index_days = {c.day for c in to_candles(CALENDAR_SYMBOL, frames.get(CALENDAR_SYMBOL), settled)[0]}
    stock_days: dict[str, set[date]] = {s: {c.day for c in to_candles(s, frames.get(s), settled)[0] if c.volume > 0}
                                        for s in CALENDAR_STOCKS}
    fresh_cal = sessions(index_days, stock_days)
    names = ",".join([CALENDAR_SYMBOL, *CALENDAR_STOCKS])
    for r in db.get_all(f"market_candles?select=symbol,ts,volume&exchange=eq.NSE&interval=eq.1d&symbol=in.({names})"
                        f"&ts=gte.{oldest.isoformat()}&order=symbol,ts"):
        d = date.fromisoformat(r["ts"][:10])
        if r["symbol"] == CALENDAR_SYMBOL:
            index_days.add(d)
        elif r["volume"]:
            stock_days[r["symbol"]].add(d)
    calendar = sessions(index_days, stock_days)
    rows, dropped = on_trading_days(rows, calendar, settled if fresh_cal else max(calendar, default=settled))
    if dropped:
        print(f"eod: dropped {dropped} bars dated on exchange holidays")
    missing_old = [s for s in missing if s in have]
    print(f"eod: {len(rows)} candles; no data for {len(missing)} "
          f"({len(missing_old)} previously covered{': ' + ', '.join(missing_old[:20]) if missing_old else ''})")

    if args.dry_run:
        return 0
    if old and len(missing_old) > len(old) // 2:
        print("eod: more than half the covered symbols returned nothing — not writing (Yahoo outage or block?)")
        return 2

    for s in replaced:                    # repaired series replace what's stored, derived rows too
        db.replace_history(s)
    if replaced:
        print(f"eod: replaced the history of {len(replaced)} repaired symbol(s)")
    for s in sorted(moved):               # days repaired on the old scale go first: the database stores them over Yahoo's
        from nse_days import scale_overrides
        now = next((c.close for c in per[s] if c.day == have[s][1]), None)
        if now and scale_overrides(db, s, now / have[s][0], have[s][1], settled):
            print(f"eod: {s}: its repaired days moved to Yahoo's new scale; check them with nse_days.py --rebuild {s}")
    # Before the prices: the database divides a repaired day by the splits recorded since its repair as the day is written
    # (migration 65), so a split stored afterwards left BOSCHLTD's eight repaired days 20 times too high (23 Dec 2026).
    # Also before the notifier, which rescales holdings entered before a split or bonus (migration 50).
    actions = [a for a in split_events(frames, settled) if a["symbol"] in meta and meta[a["symbol"]]["segment"] != "index"]
    if actions:
        for line in measured_factors(actions, per, have):
            print("eod:", line)
        db.upsert("corporate_actions", actions, "symbol,exchange,ex_date", ignore=True)
        print(f"eod: {len(actions)} split/bonus record(s) stored")
    db.upsert("market_candles", rows, "symbol,exchange,interval,ts")
    # Repaired bars (migration 65, ADR-066): the database stores them in place of whatever was sent for those days; a
    # replaced history has none for the days whose Yahoo copy was a placeholder (dropped above), so put them back.
    if replaced:
        print(f"eod: {db.rpc('svc_restore_candle_overrides', {'p_symbols': sorted(replaced)})} repaired bar(s) restored")
    if resync | moved:
        print(f"eod: {restate_repaired_days(db, resync | moved)} repaired day(s) written again on the new scale")
    # A session Yahoo never has (Muhurat, a Budget weekend) comes from NSE's own file, before anything reads the prices
    # (ADR-098). Not fatal: a day NSE can't be asked about is asked again tomorrow.
    if not args.symbols:
        try:
            from nse_days import candidates, confirm, fill, traded_days
            days = candidates(settled, SPECIAL_DAYS, traded_days(db, settled - timedelta(days=SPECIAL_DAYS + 5)))
            fill(db, [d for d in days if d < settled], write=True)
            confirm(db, settled - timedelta(days=SPECIAL_DAYS), write=True)
        except Exception as e:            # noqa: BLE001
            print("eod: NSE's special sessions not checked:", str(e)[:160])
    # The price guard (migration 57, ADR-053) flags days that look wrong as the candles are written; list the recent
    # ones still waiting for a review, so the run log shows them.
    try:
        since = (settled - timedelta(days=args.days + 5)).isoformat()
        waiting = db.call("GET", f"candle_checks?select=symbol,day&status=eq.suspect&day=gte.{since}&order=day.desc&limit=50") or []
        if waiting:
            print(f"eod: {len(waiting)} recent price(s) set aside until reviewed (the rules use the close): "
                  + ", ".join(f"{x['symbol']} {x['day']}" for x in waiting[:15]))
    except Exception as e:                # noqa: BLE001 — a log line only
        print("eod: price guard not readable:", str(e)[:120])
    for s, day in HISTORY_FROM.items():
        if s in meta:
            db.prune_before(s, day)

    touched = [s for s in meta if s not in missing]
    monthly_ok = sync_monthly_history(db, split_rule_symbols(meta, meta))
    totals: dict[str, int] = {}
    for group, days in (([s for s in touched if s not in full], args.days + 5), ([s for s in touched if s in full], FULL_HISTORY_DAYS)):
        for part in chunks(group, ANALYTICS_CHUNK if days < 100 else ANALYTICS_CHUNK // 2):
            run_analytics(db, part, days, totals)
    print("eod: analytics", totals)
    # A split or bonus rescaled these stocks' history: their rules and verdicts follow (before the checks and the gate).
    live = live_rule_keys(db)
    split_ok = refresh_after_split(db, split_rule_symbols([s for s in resync if s in touched], meta), live)
    # After every batch: the checks need the whole day's signals (ADR-038). Not fatal: the database cron runs them
    # after every load (migration 49; they outgrew the API's 8 s limit), and research notes and alerts must not wait.
    # Skipped while neither rule they cover is live (SIGNAL_CHECK_RULES): the call timed out every evening for nothing.
    if signal_checks_wanted(live):
        try:
            print("eod: signal checks", db.rpc("svc_refresh_signal_checks"))
        except RuntimeError as e:
            print("eod: signal checks failed (the database cron runs them):", e)
    else:
        print("eod: signal checks skipped: neither Strong trend nor RSI dip is live (the database cron still runs the breadth and rule health)")
    # The signal gate (ADR-087): after the checks, before research notes and the notifier, which read confirmed signals only.
    # Fail closed: a gate that did not run cleanly leaves every new signal unchecked (hidden), skips the notifier and fails the run.
    gate_ok = run_signal_gate(db)
    # Not fatal either: a failed research batch stopped the run before the alerts (4 Nov 2026); the cron rebuilds notes.
    notes: list[int] = []
    try:
        for part in chunks(touched, RESEARCH_CHUNK):
            run_split(db, "svc_refresh_research", part, {}, lambda n: notes.append(n or 0))
        print("eod: research notes", sum(notes))
    except RuntimeError as e:
        print(f"eod: research notes stopped after {sum(notes)} (the database cron rebuilds them):", e)
    if gate_ok:
        print("eod: notifier", db.rpc("svc_run_eod_notifier"))
    else:
        print("eod: notifier SKIPPED: the signal gate did not run cleanly, so no new signal is confirmed; they stay hidden and unsent")
    # A handful of suspended / illiquid names always come back empty; flag the run only
    # when more than 2 % of previously covered symbols are missing (SME stocks don't count in market hours).
    counted, sme_wait = counted_missing(missing_old, {s: meta[s].get("segment") for s in meta}, now_utc)
    if sme_wait:
        print(f"eod: {len(sme_wait)} SME stock(s) returned nothing: Yahoo serves no SME history while the market is open;"
              " the evening run loads them")
    return 1 if (not gate_ok or not split_ok or not monthly_ok or len(counted) > max(5, len(old) // 50)) else 0


if __name__ == "__main__":
    sys.exit(main())
