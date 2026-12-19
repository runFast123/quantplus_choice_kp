"""Unit tests for pipelines/eod/load_monthly_history.py (no network, no DB)."""

import sys
import unittest

sys.modules.setdefault("_wmi", None)

import pandas as pd

import load_monthly_history as lmh


class PrepareMonthlyRows(unittest.TestCase):
    def test_excludes_candle_months_and_rescales_at_seam(self):
        # Live candles start in 2023-06 at half the unadjusted Accord price (0.5x bonus ratio)
        accord = {"2023-04": 1000.0, "2023-05": 1100.0, "2023-06": 1200.0, "2023-07": 1300.0}
        live = {"2023-06": 600.0, "2023-07": 650.0}
        rows = lmh.prepare_symbol_monthly_rows("TECHM", accord, live)
        self.assertEqual([r["ym"] for r in rows], ["2023-04-01", "2023-05-01"])
        self.assertEqual([r["close"] for r in rows], [500.0, 550.0])
        self.assertTrue(all(r["symbol"] == "TECHM" and r["exchange"] == "NSE" for r in rows))

    def test_drops_when_anchor_month_missing_or_gap_too_wide(self):
        live = {"2023-06": 100.0}
        self.assertEqual(lmh.prepare_symbol_monthly_rows("MISSING_ANCHOR", {"2023-05": 95.0}, live), [])
        self.assertEqual(
            lmh.prepare_symbol_monthly_rows("WIDE_GAP", {"2020-01": 80.0, "2023-06": 100.0}, live),
            [],
        )

    def test_drops_late_starting_demerger_seam_but_keeps_2023_06_rallies(self):
        # TMPV-like demerger: live starts after 2023-06 with a -39.7% jump from pre-candle month
        tmpv_acc = {"2025-08": 669.0, "2025-09": 680.2, "2025-10": 410.0}
        tmpv_live = {"2025-10": 410.0, "2025-11": 356.8}
        self.assertEqual(lmh.prepare_symbol_monthly_rows("TMPV", tmpv_acc, tmpv_live), [])

        # ABREL-like modest move on a late start stays stitched
        abrel_acc = {"2025-09": 1689.4, "2025-10": 1876.7}
        abrel_live = {"2025-10": 1876.7}
        self.assertEqual(len(lmh.prepare_symbol_monthly_rows("ABREL", abrel_acc, abrel_live)), 1)

        # MAZDOCK-like real June 2023 rally (+54.2%) starts at 2023-06 and stays stitched
        maz_acc = {"2023-05": 404.1, "2023-06": 623.2}
        maz_live = {"2023-06": 623.2}
        self.assertEqual(len(lmh.prepare_symbol_monthly_rows("MAZDOCK", maz_acc, maz_live)), 1)

    def test_live_monthly_closes_uses_ist_day(self):
        # 2023-06-30T18:30Z is 2023-07-01 IST -> belongs to 2023-07, not 2023-06!
        candles = [
            {"ts": "2023-06-29T18:30:00+00:00", "close": 101.0},  # 2023-06-30 IST
            {"ts": "2023-06-30T18:30:00+00:00", "close": 105.0},  # 2023-07-01 IST
        ]
        self.assertEqual(lmh.live_monthly_closes(candles), {"2023-06": 101.0, "2023-07": 105.0})

    def test_build_accord_monthly_drops_saturday_glitch_and_keeps_month_end(self):
        df = pd.DataFrame([
            {"accord_code": 100, "date": "2010-02-06", "close": 9999.0},
            {"accord_code": 100, "date": "2010-02-26", "close": 120.5},
            {"accord_code": 100, "date": "2010-02-15", "close": 110.0},
        ])
        smap = pd.DataFrame([{"accord_code": 100, "symbol": "TCS"}])
        out = lmh.build_accord_monthly(df, smap)
        self.assertEqual(out, {"TCS": {"2010-02": 120.5}})


if __name__ == "__main__":
    unittest.main()
