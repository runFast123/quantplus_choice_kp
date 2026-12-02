"""python -m unittest test_fundamentals   (no network, no database): Yahoo statements -> yearly rows, and the guards."""

import unittest

import pandas as pd

from fundamentals import inconsistent, year_rows

Y = [pd.Timestamp("2025-03-31"), pd.Timestamp("2026-03-31")]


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


if __name__ == "__main__":
    unittest.main()
