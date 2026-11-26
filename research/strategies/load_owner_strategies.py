"""Load the owner's two strategy records into Supabase as they are (ADR-065, migration 64).

    python research/strategies/load_owner_strategies.py --breakout monthly_breakout_app.json \
        --portfolio portfolio_with_upside.json [--dry-run]

Monthly Breakout: 724 trades (buy at a Monday open, stop 20 % below checked on the month-end close, "success" = the high
reaching +20 %). Cycle Analysis: Rs 1 lakh at the next open on every BUY_3 / BUY_1 / "BUY 50+200" signal, never sold,
dividends back into the same stock; vendor codes are matched to NSE symbols by company name. Neither file states its
entry rule, so nothing here makes signals: the rows are stored as given, with the file's own totals, its assumptions,
two checks this script repeats (share counts that do not match Rs 1 lakh / price; the corporate actions the review found
missing) and the yardsticks from the review of 26 Nov 2026. The admin console prices them at today's closes.
Reads web/.env.local for the service role (as pipelines/eod/eod.py); never prints a key.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from decimal import Decimal
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "pipelines" / "eod"))
from eod import Rest, chunks, load_env  # noqa: E402

# Found in the review (Yahoo's corporate actions against the ledger); the ledger did not apply them.
MISSED_ACTIONS = {
    "Wipro Ltd.": "Missed the 1:1 bonus of Dec 2024, so it holds half the shares it should.",
    "Berger Paints India Ltd.": "Missed the 2:1 split of Jan 2015, so the shares after it are short.",
    "Patanjali Foods Ltd.": "Missed the 2019 restructuring (Ruchi Soya): public shares were cut to 1 for every 100, "
                            "so the share count is about 100 times too high and so is its value.",
}
# Vendor names that do not match an NSE name after normalising (checked by hand).
NAME_OVERRIDES: dict[str, str] = {
    "JK Cement Ltd.": "JKCEMENT",
    "Adani Ports and Special Economic Zone Ltd.": "ADANIPORTS",
    "Apollo Hospitals Enterprise Ltd.": "APOLLOHOSP",
    "Power Grid Corporation Of India Ltd.": "POWERGRID",
    "Sun Pharmaceutical Industries Ltd.": "SUNPHARMA",
    "ICICI Prudential Life Insurance Company Ltd.": "ICICIPRULI",
    "RR Kabel Ltd.": "RRKABEL",
    "Indian Railway Catering And Tourism Corporation Ltd.": "IRCTC",
    "CE Info Systems Ltd.": "MAPMYINDIA",
}   # HEG Ltd. is not in market_symbols, so it stays unmatched (no price today).

BREAKOUT_REVIEW = [
    "The file has no entry rule. The closest simple rule (a weekly close above the previous month's high, buy at the "
    "next Monday open) gives about 100 times more buys than the file's 724, so the strategy cannot make new signals here.",
    "\"Successful\" means the high touched +20 % before the stop. There is no sale at +20 %, and 148 of the "
    "\"successful\" trades later fell back to the stop.",
    "The stop is checked only on the month's last close, so stopped trades lost about 26 % on average, not 20 % "
    "(the worst 54 %, apart from one below).",
    "Adani Enterprises' 2015 trade shows a loss of 83.8 %: its price fell at the June 2015 demerger, which the file most "
    "likely does not adjust for, so that loss is probably not real.",
    "Prices match Yahoo for most trades (buy price 648 of 715, stop dates 675 of 683, highest price 666 of 683).",
    "loss_percent is stored as a positive number and uses the month-end close; about 1 in 10 stopped trades in the "
    "file use that close instead of the next open.",
    "Maximum upside and the risk-reward ratio use the best price ever reached: hindsight, not a price anyone could sell at.",
]
BREAKOUT_YARDSTICK = {
    "made_money_pct": 49.9, "median_pct": 0.0,
    "random": "Random Monday buys in the same stocks and years: 80 % touched +20 % first and 57 % made money.",
}
CYCLE_REVIEW = [
    "The file has no rule for BUY_3, BUY_1 or \"BUY 50+200\", so the strategy cannot make new signals here.",
    "The ledger is consistent: every quantity, cash balance, dividend, split, bonus and the 23.82 % XIRR were replayed "
    "and match. Buy prices match Yahoo's open for 5,150 of 5,817 buys checked, dividends 6,261 of 6,905.",
    "Two buys at Rs 6.40 got 15,624 shares instead of 15,625, and one dividend reinvestment bought 13 shares instead of 14.",
    "Three corporate actions are missing: Wipro's Dec 2024 bonus, Berger Paints' Jan 2015 split and Patanjali's 2019 "
    "restructuring (91,084 old shares where about 911 should remain).",
    "It never sells, the upside figures use the best price ever reached (hindsight), and the stock list is today's "
    "survivors: companies that failed or were delisted are not in it.",
]
CYCLE_YARDSTICK = {
    "reproduced_xirr": 24.0, "random_xirr_low": 23.2, "random_xirr_high": 24.0, "nifty500_xirr": 12.3,
    "text": "The same buys on random dates in the same stocks and years made 23.2-24.0 % a year; the same money in a "
            "Nifty 500 fund about 12.3 %.",
}


def norm(name: str) -> str:
    s = name.lower().replace("&", " and ")
    s = re.sub(r"[.,()'\-/]", " ", s)
    s = re.sub(r"\b(the|ltd|limited|co|company|corp|corporation|inc)\b", " ", s)
    return re.sub(r"\s+", " ", s).strip()


def match_names(names: list[str], symbols: list[dict]) -> dict[str, str]:
    """Vendor company name -> NSE symbol: exact after normalising, then without 'india', active symbols first."""
    exact: dict[str, str] = {}
    loose: dict[str, str] = {}
    for r in sorted(symbols, key=lambda r: (not r.get("is_active"), r["symbol"])):
        n = norm(r.get("name") or "")
        exact.setdefault(n, r["symbol"])
        loose.setdefault(n.replace(" india", "").replace("india ", ""), r["symbol"])
    out = {}
    for nm in names:
        if nm in NAME_OVERRIDES:
            out[nm] = NAME_OVERRIDES[nm]
            continue
        n = norm(nm)
        hit = exact.get(n) or loose.get(n.replace(" india", "").replace("india ", ""))
        if hit:
            out[nm] = hit
    return out


def breakout_items(A: dict) -> list[dict]:
    rows = []
    for s in A["stocks"]:
        for t in s["trades"]:
            rows.append({"symbol": s["symbol"], "data": {
                "sym": s["symbol"], "name": s["stock_name"], "buy_date": t["buy_date"], "buy": t["buy_price"],
                "stop": t["stop_loss"], "high": t["highest_price"], "high_date": t["highest_date"],
                "max_up": t["maximum_upside_percent"], "rr": t["risk_reward_ratio"],
                "success_date": t["success_achieved_date"], "stop_date": t["sl_hit_date"], "exit_date": t["exit_date"],
                "loss_pct": t["loss_percent"], "status": t["status"]}})
    rows.sort(key=lambda r: (r["data"]["buy_date"], r["data"]["sym"]))
    return rows


def share_slips(stock: dict) -> list[str]:
    """Buys whose share count is not the whole shares Rs 1 lakh buys at the price (exact decimal arithmetic)."""
    out = []
    for t in stock["transaction_history"]:
        if t["type"] == "BUY":
            q = int(Decimal(str(t["external_investment"])) // Decimal(str(t["price"])))
            if q != t["quantity_change"]:
                out.append(f"The buy on {t['date']} at Rs {t['price']} got {t['quantity_change']:,} shares; "
                           f"Rs 1 lakh buys {q:,}.")
    return out


def cycle_items(B: dict, sym_of: dict[str, str]) -> tuple[list[dict], list[dict]]:
    holdings, buys = [], []
    for s in B["stocks"]:
        sym = sym_of.get(s["stock_name"])
        issues = ([MISSED_ACTIONS[s["stock_name"]]] if s["stock_name"] in MISSED_ACTIONS else []) + share_slips(s)
        holdings.append({"symbol": sym, "data": {
            "code": s["symbol"], "sym": sym, "name": s["stock_name"], "first_buy": s["first_buying_date"],
            "last_buy": s["last_buying_date"], "buys": s["total_buy_signals"], "fresh": s["total_fresh_capital"],
            "invested": s["total_investment"], "div": s["total_dividend_till_date"],
            "div_reinv": s["total_dividend_reinvested"], "bonus_qty": s["total_bonus_quantity"],
            "split_qty": s["total_split_additional_quantity"], "qty": s["current_holding_quantity"],
            "avg": s["average_investment_price"], "cmp": s["current_market_price"], "quote_date": s["last_quote_date"],
            "value": s["current_investment_value"], "cash": s["residual_cash"], "receivable": s["dividend_receivable"],
            "total": s["total_portfolio_value"], "pnl": s["total_profit_loss"],
            "ret_fresh": s["return_on_fresh_capital_percent"], "xirr": s["xirr_percent"],
            "last_up": s["last_buy_maximum_upside_percent"], "issues": issues}})
        for t in s["transaction_history"]:
            if t["type"] != "BUY":
                continue
            buys.append({"symbol": sym, "data": {
                "code": s["symbol"], "sym": sym, "date": t["date"], "signal_date": t["signal_date"],
                "signal_type": t["signal_type"], "price": t["price"], "qty": t["quantity_change"],
                "amount": t["external_investment"], "high": t["highest_price_after_buy"],
                "high_date": t["highest_price_date"], "up": t["maximum_upside_percent"],
                "days_to_high": t["days_to_high"]}})
    holdings.sort(key=lambda r: -r["data"]["total"])
    buys.sort(key=lambda r: (r["data"]["date"], r["data"]["code"]))
    return holdings, buys


def write(db: Rest, key: str, head: dict, items: list[tuple[str, list[dict]]]) -> None:
    n = sum(len(rows) for _, rows in items)
    db.call("POST", "owner_strategies?on_conflict=key", [{**head, "key": key, "item_count": n, "loaded_at": "now()"}],
            prefer="resolution=merge-duplicates,return=minimal")
    db.call("DELETE", f"owner_strategy_items?strategy_key=eq.{key}", prefer="return=minimal")
    for item_type, rows in items:
        payload = [{"strategy_key": key, "item_type": item_type, "seq": i + 1, "symbol": r["symbol"], "data": r["data"]}
                   for i, r in enumerate(rows)]
        for part in chunks(payload, 500):
            db.call("POST", "owner_strategy_items", part, prefer="return=minimal")


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--breakout", type=Path, required=True)
    ap.add_argument("--portfolio", type=Path, required=True)
    ap.add_argument("--dry-run", action="store_true", help="read and check the files, write nothing")
    a = ap.parse_args(argv)
    A = json.loads(a.breakout.read_text(encoding="utf-8"))
    B = json.loads(a.portfolio.read_text(encoding="utf-8"))
    url, key = load_env()
    db = Rest(url, key)
    symbols = db.get_all("market_symbols?select=symbol,name,is_active&exchange=eq.NSE&order=symbol")
    known = {r["symbol"] for r in symbols}

    trades = breakout_items(A)
    missing = sorted({r["symbol"] for r in trades} - known)
    sym_of = match_names([s["stock_name"] for s in B["stocks"]], symbols)
    holdings, buys = cycle_items(B, sym_of)
    unmatched = [h["data"]["name"] for h in holdings if not h["symbol"]]
    flagged = [h["data"]["name"] for h in holdings if h["data"]["issues"]]
    print(f"Monthly Breakout: {len(trades)} trades in {len({r['symbol'] for r in trades})} stocks; "
          f"{len(missing)} symbols not in market_symbols {missing[:10]}")
    print(f"Cycle Analysis: {len(holdings)} stocks ({len(holdings) - len(unmatched)} matched to NSE symbols), "
          f"{len(buys)} buys; flagged: {flagged}")
    if unmatched:
        print("  not matched:", unmatched)
    if a.dry_run:
        return 0

    write(db, "monthly_breakout", {
        "name": "Monthly Breakout", "kind": "signal", "valuation_date": A["valuation_date"],
        "summary": A["summary"],
        "notes": {"source": a.breakout.name, "schema_version": A.get("schema_version"), "entry_rule": None,
                  "review": BREAKOUT_REVIEW, "yardstick": BREAKOUT_YARDSTICK},
    }, [("trade", trades)])
    st = B["strategy"]
    write(db, "cycle_analysis", {
        "name": st.get("name") or "Cycle Analysis", "kind": "portfolio", "valuation_date": B["valuation_date"],
        "summary": B["portfolio_summary"],
        "notes": {"source": a.portfolio.name, "schema_version": B.get("schema_version"),
                  "data_status": B.get("data_status"), "strategy": st, "assumptions": B.get("assumptions"),
                  "warnings": len(B.get("warnings") or []), "review": CYCLE_REVIEW, "yardstick": CYCLE_YARDSTICK},
    }, [("holding", holdings), ("buy", buys)])
    print("Loaded both records.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
