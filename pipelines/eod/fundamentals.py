"""Yearly company financials from Yahoo Finance (yfinance) -> public.company_financials (ADR-070).

The Pulse Value check (a value-investing view: what the business is worth against its price, and how strong it is)
reads these rows. Weekly is enough: results change once a quarter. Per stock: the annual income statement, balance
sheet and cash flow (about 4 fiscal years), mapped to one row per fiscal year. Yahoo gives no EPS for NSE stocks, so
EPS = net income / shares and book value per share = equity / shares. A company that reports in another currency
(Infosys, Wipro: USD) is converted at that year-end's exchange rate. Yahoo's terms are personal / non-commercial, as
for prices (ADR-026); the figures are today's restated numbers, not what was known at the time, so nothing built on
them is a tested signal.

    python fundamentals.py [--symbols TCS,ITC] [--dry-run] [--workers 4]

Reads SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY like eod.py. Secrets are never printed.
"""
from __future__ import annotations

import argparse
import math
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timezone

from eod import Rest, load_env, yahoo_ticker

# Yahoo row names, first match wins.
ROWS = {
    "revenue": ("income_stmt", ["Total Revenue", "Operating Revenue"]),
    "net_income": ("income_stmt", ["Net Income Common Stockholders", "Net Income"]),
    "equity": ("balance_sheet", ["Stockholders Equity", "Common Stock Equity"]),
    "shares": ("balance_sheet", ["Ordinary Shares Number", "Share Issued"]),
    "total_debt": ("balance_sheet", ["Total Debt"]),
    "current_assets": ("balance_sheet", ["Current Assets"]),
    "current_liabilities": ("balance_sheet", ["Current Liabilities"]),
    "operating_cf": ("cashflow", ["Operating Cash Flow"]),
    "capex": ("cashflow", ["Capital Expenditure"]),
    "dividends_paid": ("cashflow", ["Cash Dividends Paid"]),
}
MONEY = ["revenue", "net_income", "equity", "total_debt", "current_assets", "current_liabilities", "operating_cf", "capex", "dividends_paid"]
SHARE_DRIFT = 3.0  # the statement's share count and Yahoo's current count may differ (buybacks, bonuses), not by 3x
BOOK_DRIFT = 0.25  # the latest year's book value per share against Yahoo's own (latest quarter): growth, not 25 %+
EPS_DRIFT = 0.5    # the latest year's EPS against Yahoo's trailing twelve months


def _num(v) -> float | None:
    try:
        x = float(v)
    except (TypeError, ValueError):
        return None
    return None if math.isnan(x) or math.isinf(x) else x


def _pick(frames: dict, statement: str, names: list[str], col) -> float | None:
    df = frames.get(statement)
    if df is None or getattr(df, "empty", True) or col not in df.columns:
        return None
    for n in names:
        if n in df.index:
            v = _num(df.at[n, col])
            if v is not None:
                return v
    return None


def year_rows(symbol: str, frames: dict, fx: dict[int, float] | None = None, shares_now: float | None = None) -> tuple[list[dict], list[str]]:
    """Statements -> one row per fiscal year (money in INR, per-share in INR). Returns (rows, skipped reasons)."""
    ends = set()
    for st in ("income_stmt", "balance_sheet", "cashflow"):
        df = frames.get(st)
        if df is not None and not getattr(df, "empty", True):
            ends |= set(df.columns)
    rows, skipped = [], []
    for col in sorted(ends):
        end = col.date() if hasattr(col, "date") else date.fromisoformat(str(col)[:10])
        v = {k: _pick(frames, st, names, col) for k, (st, names) in ROWS.items()}
        if v["net_income"] is None or v["equity"] is None or v["shares"] is None:
            skipped.append(f"{end}: missing profit, equity or shares")
            continue
        if v["shares"] <= 0:
            skipped.append(f"{end}: share count {v['shares']}")
            continue
        if shares_now and not (1 / SHARE_DRIFT <= v["shares"] / shares_now <= SHARE_DRIFT):
            skipped.append(f"{end}: share count {v['shares']:.0f} far from today's {shares_now:.0f}")
            continue
        rate = 1.0
        if fx is not None:
            rate = fx.get(end.year) or 0.0
            if not rate:
                skipped.append(f"{end}: no exchange rate")
                continue
        for k in MONEY:
            if v[k] is not None:
                v[k] = v[k] * rate
        if v["capex"] is not None:
            v["capex"] = abs(v["capex"])  # Yahoo reports spending as a negative number
        if v["dividends_paid"] is not None:
            v["dividends_paid"] = abs(v["dividends_paid"])
        rows.append({
            "symbol": symbol, "exchange": "NSE", "fiscal_year_end": end.isoformat(),
            **{k: round(v[k], 2) if v[k] is not None else None for k in MONEY},
            "shares": round(v["shares"]),
            "eps": round(v["net_income"] / v["shares"], 4),
            "book_value_per_share": round(v["equity"] / v["shares"], 4),
            "source": "yahoo" if fx is None else "yahoo (converted to INR at the year-end rate)",
        })
    return rows, skipped


def inconsistent(rows: list[dict], book_now: float | None, eps_now: float | None) -> str | None:
    """Why the statements can't be trusted, or None. Yahoo's yearly rows are sometimes wrong (HDFC Bank's FY2026 equity
    was a third too high in Dec 2026); its own book value and trailing EPS are a second opinion on the latest year."""
    last = rows[-1]
    if book_now and book_now > 0 and last["book_value_per_share"] > 0:
        if abs(last["book_value_per_share"] / book_now - 1) > BOOK_DRIFT:
            return f"book value/share {last['book_value_per_share']:.2f} vs Yahoo's {book_now:.2f}"
    if eps_now and eps_now > 0 and last["eps"] > 0:
        if abs(last["eps"] / eps_now - 1) > EPS_DRIFT:
            return f"EPS {last['eps']:.2f} vs Yahoo's trailing {eps_now:.2f}"
    return None


def fx_by_year(currency: str) -> dict[int, float]:
    """Year-end (31 Mar, the Indian fiscal year end, or the last close before it) {currency}INR rate per year."""
    import yfinance as yf

    h = yf.Ticker(f"{currency}INR=X").history(period="10y", interval="1mo", auto_adjust=False)
    out: dict[int, float] = {}
    for ts, row in h.iterrows():
        if ts.month == 3:
            out[ts.year] = float(row["Close"])
        elif ts.month == 12:
            out.setdefault(ts.year, float(row["Close"]))  # December year-ends
    return out


def fetch_one(symbol: str, vendor_ticker: str | None) -> dict:
    import yfinance as yf

    t = yf.Ticker(yahoo_ticker(symbol, vendor_ticker))
    info = t.info or {}
    frames = {"income_stmt": t.income_stmt, "balance_sheet": t.balance_sheet, "cashflow": t.cashflow}
    return {"currency": info.get("financialCurrency") or info.get("currency"), "shares_now": _num(info.get("sharesOutstanding")),
            "book_now": _num(info.get("bookValue")), "eps_now": _num(info.get("trailingEps")), "frames": frames}


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--symbols", help="comma-separated NSE symbols (default: every active equity)")
    ap.add_argument("--dry-run", action="store_true", help="fetch and print, write nothing")
    ap.add_argument("--workers", type=int, default=4)
    a = ap.parse_args(argv)

    db = Rest(*load_env())
    listed = [s for s in db.symbols() if s.get("segment") in ("equity", "sme")]
    if a.symbols:
        want = {x.strip().upper() for x in a.symbols.split(",") if x.strip()}
        listed = [s for s in listed if s["symbol"] in want]
    print(f"fundamentals: {len(listed)} stocks", flush=True)

    fx_cache: dict[str, dict[int, float]] = {}
    done = stored = 0
    skipped_stocks: list[str] = []

    def one(s: dict):
        for attempt in range(3):
            try:
                return s, fetch_one(s["symbol"], s.get("vendor_ticker")), None
            except Exception as e:  # noqa: BLE001 - one stock's failure never stops the run
                if attempt == 2:
                    return s, None, str(e)[:120]
                time.sleep(3 * (attempt + 1))

    with ThreadPoolExecutor(max_workers=a.workers) as pool:
        for s, got, err in pool.map(one, listed):
            done += 1
            sym = s["symbol"]
            if err or not got:
                skipped_stocks.append(f"{sym}: {err or 'no data'}")
                continue
            cur = (got["currency"] or "INR").upper()
            fx = None
            if cur != "INR":
                fx = fx_cache.get(cur) or fx_cache.setdefault(cur, fx_by_year(cur))
            rows, why = year_rows(sym, got["frames"], fx, got["shares_now"])
            if not rows:
                skipped_stocks.append(f"{sym}: {'; '.join(why[:2]) or 'no statements'}")
                continue
            # Yahoo's book value and EPS are already in rupees; the converted rows are compared only when INR
            bad = inconsistent(rows, got["book_now"], got["eps_now"]) if fx is None else None
            if bad:
                skipped_stocks.append(f"{sym}: {bad}")
                if not a.dry_run:  # an earlier load must not keep showing a figure we no longer trust
                    db.call("DELETE", f"company_financials?symbol=eq.{sym}&exchange=eq.NSE", prefer="return=minimal")
                continue
            if a.dry_run:
                last = rows[-1]
                print(f"  {sym} ({cur}) {len(rows)} years; latest {last['fiscal_year_end']}: profit Rs {last['net_income'] / 1e7:,.0f} cr, "
                      f"EPS {last['eps']:.2f}, book value/share {last['book_value_per_share']:.2f}")
            else:
                now = datetime.now(timezone.utc).isoformat()
                db.upsert("company_financials", [{**r, "fetched_at": now} for r in rows], "symbol,exchange,fiscal_year_end")
            stored += 1
            if done % 100 == 0:
                print(f"  {done}/{len(listed)} done, {stored} stored", flush=True)

    print(f"fundamentals: {stored} of {len(listed)} stocks {'checked' if a.dry_run else 'stored'}, {len(skipped_stocks)} skipped")
    for line in skipped_stocks[:15]:
        print(f"  skipped {line}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
