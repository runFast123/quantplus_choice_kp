"""python -m unittest test_fundamentals   (no network, no database): Yahoo statements -> yearly rows, and the guards."""

import sys
import types
import unittest
from datetime import date
from unittest import mock

import pandas as pd

from fundamentals import ALL_YEARS, DEMERGED, company_rows, fetch_one, first_own_year_end, inconsistent, year_rows

Y = [pd.Timestamp("2025-03-31"), pd.Timestamp("2026-03-31")]
FX = {2025: 85.0, 2026: 94.0}  # USD -> INR at each year end


def frames(**over):
    inc = pd.DataFrame({Y[0]: [1000.0, 200.0], Y[1]: [1200.0, 240.0]}, index=["Total Revenue", "Net Income Common Stockholders"])
    bal = pd.DataFrame(
        {Y[0]: [2000.0, 100.0, 50.0, 300.0, 120.0], Y[1]: [2400.0, 100.0, 40.0, 360.0, 150.0]},
        index=["Stockholders Equity", "Ordinary Shares Number", "Total Debt", "Current Assets", "Current Liabilities"],
    )
    cf = pd.DataFrame({Y[0]: [260.0, -60.0, -80.0], Y[1]: [300.0, -70.0, -90.0]}, index=["Operating Cash Flow", "Capital Expenditure", "Cash Dividends Paid"])
    f = {"income_stmt": inc, "balance_sheet": bal, "cashflow": cf}
    f.update(over)
    return f


def later(f: dict, years: int = 1) -> dict:
    """The same statements, each column moved `years` fiscal years on."""
    return {k: df.rename(columns={c: c + pd.DateOffset(years=years) for c in df.columns}) for k, df in f.items()}


def got(f: dict | None = None, currency: str | None = "INR", book_now=None, eps_now=None, price=None, shares_now=None) -> dict:
    """What fetch_one returns for a stock (latest year of frames(): EPS 2.4, book value/share 24)."""
    return {"frames": f or frames(), "currency": currency, "book_now": book_now, "eps_now": eps_now, "price": price,
            "shares_now": shares_now}


class YearRows(unittest.TestCase):
    def test_one_row_per_year_with_eps_and_book_value_per_share_worked_out(self):
        rows, skipped = year_rows("TEST", frames())
        self.assertEqual(skipped, [])
        self.assertEqual([r["fiscal_year_end"] for r in rows], ["2025-03-31", "2026-03-31"])
        last = rows[-1]
        self.assertEqual(last["eps"], 2.4)                   # 240 / 100 shares
        self.assertEqual(last["book_value_per_share"], 24.0)  # 2,400 / 100
        self.assertEqual(last["capex"], 70.0)                # spending stored as a positive amount
        self.assertEqual(last["dividends_paid"], 90.0)
        self.assertEqual(last["source"], "yahoo")

    def test_a_year_without_profit_equity_or_shares_is_skipped(self):
        bal = frames()["balance_sheet"].drop(index="Ordinary Shares Number")
        rows, skipped = year_rows("TEST", frames(balance_sheet=bal))
        self.assertEqual(rows, [])
        self.assertEqual(len(skipped), 2)

    def test_a_share_count_far_from_todays_is_not_trusted(self):
        rows, skipped = year_rows("TEST", frames(), shares_now=1000.0)  # 100 on the statement, 1,000 today
        self.assertEqual(rows, [])
        self.assertIn("far from today's", skipped[0])

    def test_another_currency_is_converted_at_the_year_end_rate(self):
        rows, _ = year_rows("TEST", frames(), fx={2025: 85.0, 2026: 90.0})
        self.assertEqual(rows[-1]["net_income"], 240.0 * 90)
        self.assertEqual(rows[-1]["eps"], 240.0 * 90 / 100)
        self.assertIn("converted", rows[-1]["source"])
        rows, skipped = year_rows("TEST", frames(), fx={2026: 90.0})  # no 2025 rate: that year is left out
        self.assertEqual(len(rows), 1)
        self.assertIn("no exchange rate", skipped[0])

    def test_a_bank_without_current_assets_still_gets_its_row(self):
        bal = frames()["balance_sheet"].drop(index=["Current Assets", "Current Liabilities"])
        rows, _ = year_rows("BANK", frames(balance_sheet=bal))
        self.assertEqual(len(rows), 2)
        self.assertIsNone(rows[-1]["current_assets"])


class SecondOpinion(unittest.TestCase):
    def test_a_latest_year_far_from_yahoos_own_book_value_or_eps_is_not_trusted(self):
        rows, _ = year_rows("TEST", frames())  # latest: book value/share 24, EPS 2.4
        self.assertIsNone(inconsistent(rows, 26.0, 2.6))       # a quarter's growth: fine
        self.assertIn("book value", inconsistent(rows, 18.0, 2.4))  # HDFC Bank's case: a third too high
        self.assertIn("EPS", inconsistent(rows, 24.0, 6.0))
        self.assertIsNone(inconsistent(rows, None, None))      # no second opinion: keep

    def test_a_profitable_latest_year_while_the_last_twelve_months_lost_money_is_not_trusted(self):
        rows, _ = year_rows("TEST", frames())  # EPS 2.4; Yahoo's trailing EPS is a loss (MBECL, TMPV in Dec 2026)
        self.assertIn("lost", inconsistent(rows, None, -0.5))
        self.assertIsNone(inconsistent(rows, None, 2.3))

    def test_a_company_that_fails_the_check_is_left_out_and_its_stored_years_forgotten(self):
        rows, why, forget = company_rows("TEST", got(book_now=24.0, eps_now=-0.5), None)
        self.assertEqual(rows, [])
        self.assertIn("lost", why)
        self.assertEqual(forget, ALL_YEARS)


class Currency(unittest.TestCase):
    """Yahoo's per-share book value and trailing EPS are in rupees for an NSE quote; the statements' label may lie."""

    def test_statements_labelled_usd_that_are_already_in_rupees_are_not_converted(self):
        # HCLTECH, Dec 2026: labelled USD, statements in rupees. Converting made EPS 5,803 on a Rs 1,521 share.
        rows, why, _ = company_rows("HCLTECH", got(currency="USD", book_now=25.0, eps_now=2.6), FX)
        self.assertIsNone(why)
        self.assertEqual(rows[-1]["eps"], 2.4)
        self.assertEqual(rows[-1]["book_value_per_share"], 24.0)
        self.assertEqual(rows[-1]["net_income"], 240.0)
        self.assertEqual(rows[-1]["source"], "yahoo (labelled USD, already in INR)")

    def test_a_company_that_really_reports_in_usd_is_converted(self):
        # Infosys: statements in USD; Yahoo's rupee book value and EPS match them once converted
        rows, why, _ = company_rows("INFY", got(currency="USD", book_now=24.0 * 94 * 1.05, eps_now=2.4 * 94 * 0.97), FX)
        self.assertIsNone(why)
        self.assertEqual(rows[-1]["eps"], round(2.4 * 94, 4))
        self.assertEqual(rows[-1]["net_income"], 240.0 * 94)
        self.assertIn("converted", rows[-1]["source"])

    def test_converted_figures_get_the_same_second_opinion(self):
        # before, a converted company skipped the check entirely
        rows, why, forget = company_rows("INFY", got(currency="USD", book_now=24.0 * 94 * 1.6), FX)
        self.assertEqual(rows, [])
        self.assertIn("book value", why)
        self.assertEqual(forget, ALL_YEARS)

    def test_with_no_book_value_or_eps_from_yahoo_the_price_decides(self):
        rows, _, _ = company_rows("HCLTECH", got(currency="USD", price=60.0), FX)  # P/B 2.5 as is, 0.03 converted
        self.assertNotIn("converted", rows[-1]["source"])
        rows, _, _ = company_rows("INFY", got(currency="USD", price=24.0 * 94 * 2.5), FX)  # P/B 235 as is, 2.5 converted
        self.assertIn("converted", rows[-1]["source"])

    def test_nothing_to_tell_the_currency_by_leaves_the_company_out(self):
        rows, why, forget = company_rows("X", got(currency="USD"), FX)
        self.assertEqual(rows, [])
        self.assertIn("USD", why)
        self.assertEqual(forget, ALL_YEARS)

    def test_no_currency_from_yahoo_is_a_failed_fetch_and_keeps_the_stored_years(self):
        # Yahoo turned the company-info request away but sent the statements: no currency, no book value, no EPS.
        # Reading them as rupees would store a USD reporter (Infosys) ~90x too small, so nothing is stored or deleted.
        for currency in (None, "", "  "):
            rows, why, forget = company_rows("INFY", got(currency=currency), FX)
            self.assertEqual(rows, [])
            self.assertIn("didn't load", why)
            self.assertIsNone(forget)

    def test_partial_info_with_only_the_quote_currency_is_a_failed_fetch_too(self):
        # Yahoo sent part of the company info: the quote currency (INR for every NSE stock) but no reporting currency.
        # The quote currency must not stand in for it, or Infosys's USD statements would be read as rupees.
        class Ticker:
            def __init__(self, _ticker):
                self.info = {"currency": "INR", "regularMarketPrice": 1500.0}
                self.income_stmt = self.balance_sheet = self.cashflow = None
        with mock.patch.dict(sys.modules, {"yfinance": types.SimpleNamespace(Ticker=Ticker)}):
            fetched = fetch_one("INFY", None)
        self.assertIsNone(fetched["currency"])
        rows, why, forget = company_rows("INFY", {**fetched, "frames": frames()}, FX)
        self.assertEqual(rows, [])
        self.assertIn("didn't load", why)
        self.assertIsNone(forget)

    def test_no_exchange_rate_keeps_the_stored_years(self):
        rows, why, forget = company_rows("X", got(currency="USD", book_now=24.0), {})  # a failed rate fetch
        self.assertEqual(rows, [])
        self.assertIn("exchange rate", why)
        self.assertIsNone(forget)


class Demerger(unittest.TestCase):
    def test_the_first_year_of_its_own_ends_a_year_after_the_demerger(self):
        self.assertEqual(first_own_year_end(date(2025, 10, 14)), date(2026, 10, 13))
        self.assertEqual(first_own_year_end(date(2024, 2, 29)), date(2025, 2, 28))
        self.assertEqual(DEMERGED["TMPV"], date(2025, 10, 14))  # Tata Motors' CV business left on this ex-date

    def test_years_that_began_before_the_demerger_are_left_out(self):
        rows, skipped = year_rows("TEST", frames(), first_end=first_own_year_end(date(2024, 10, 14)))
        self.assertEqual([r["fiscal_year_end"] for r in rows], ["2026-03-31"])  # FY2026 began 1 Apr 2025
        self.assertIn("before the demerger", skipped[0])

    def test_a_demerged_company_has_no_figures_until_a_full_year_of_its_own(self):
        # TMPV in Dec 2026: FY2023-26 are the combined Tata Motors (FY2026 also holds the gain on the split)
        rows, why, forget = company_rows("TMPV", got(), None)
        self.assertEqual(rows, [])
        self.assertIn("demerged on 2025-10-14", why)
        self.assertEqual(forget, ALL_YEARS)

    def test_once_it_has_one_its_older_stored_years_are_forgotten(self):
        rows, why, forget = company_rows("TMPV", got(later(frames())), None)  # FY2026 and FY2027
        self.assertIsNone(why)
        self.assertEqual([r["fiscal_year_end"] for r in rows], ["2027-03-31"])
        self.assertEqual(forget, date(2026, 10, 13))

    def test_other_companies_keep_every_year(self):
        rows, why, forget = company_rows("TCS", got(), None)
        self.assertEqual(len(rows), 2)
        self.assertIsNone(forget)


if __name__ == "__main__":
    unittest.main()
