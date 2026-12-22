"""python -m unittest test_load_kit   (no kit, no network): the pieces that turn the owner's kit into the page's files."""

import json
import gzip
import unittest

from load_kit import align, cycle, num, pack, price


class Pieces(unittest.TestCase):
    def test_a_missing_session_keeps_its_place_empty(self):
        at = {"2024-01-01": 0, "2024-01-02": 1, "2024-01-03": 2, "2024-01-04": 3}
        self.assertEqual(align(at, [("2024-01-02", 10.0, 11.5), ("2024-01-04", None, 12.0)]), (1, [10, None, None], [11.5, None, 12]))

    def test_bad_prices_are_no_price(self):
        self.assertEqual([price(v) for v in (0, -1.0, float("nan"), None, 5.25)], [None, None, None, None, 5.25])
        self.assertIsNone(num(float("inf")))

    def test_a_signal_with_no_opening_price_has_no_result(self):
        row = dict(signal_date="2024-01-01", entry_date="2024-01-02", cycle_status="COMPLETE", entry_status="MISSING_NEXT_OPEN", entry_adjusted=None, peak=9.0,
                   peak_date="2024-01-03", peak_upside_pct=1.0, trading_days_to_peak=1.0, downside_pct=-1.0, cycle_close_return_pct=0.5, observed_until="2024-01-05")
        got = cycle(row)
        self.assertEqual((got["status"], got["peak"], got["closeReturnPct"]), ("no_entry", None, None))
        got = cycle({**row, "entry_status": "AVAILABLE", "entry_adjusted": 8.0})
        self.assertEqual((got["status"], got["entry"], got["daysToPeak"], got["endDate"]), ("complete", 8, 1, "2024-01-05"))
        self.assertEqual(cycle({**row, "entry_status": "AVAILABLE", "cycle_status": "ONGOING", "entry_adjusted": 8.0})["status"], "open")

    def test_the_same_data_packs_to_the_same_bytes(self):
        self.assertEqual(pack({"a": 1}), pack({"a": 1}))
        self.assertEqual(json.loads(gzip.decompress(pack({"n": "É"}))), {"n": "É"})


if __name__ == "__main__":
    unittest.main()
