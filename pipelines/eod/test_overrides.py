"""python -m unittest test_overrides   (no network, no database): repaired bars -> candle_overrides rows (ADR-066)."""

import unittest
from datetime import date

from overrides import override_rows


class OverrideRows(unittest.TestCase):
    def test_a_repaired_bar_becomes_a_row_stamped_at_the_close(self):
        rows = override_rows([{"symbol": "ABB", "day": "2025-03-18", "cls": "A",
                               "new": [5216.95, 5425.0, 5216.95, 5410.9, 508165]}], date(2026, 11, 27), "choice")
        self.assertEqual(rows, [{"symbol": "ABB", "exchange": "NSE", "interval": "1d", "ts": "2025-03-18T10:00:00+00:00",
                                 "open": 5216.95, "high": 5425.0, "low": 5216.95, "close": 5410.9, "volume": 508165,
                                 "basis_date": "2026-11-27", "source": "choice", "reason": "placeholder"}])

    def test_reasons_follow_the_repair_class(self):
        bar = [10.0, 11.0, 9.0, 10.5, 100]
        rows = override_rows([{"symbol": "X", "day": "2026-11-13", "cls": c, "new": bar} for c in ("B", "E", "?")],
                             date(2026, 11, 27), "choice")
        self.assertEqual([r["reason"] for r in rows], ["short_run", "ohlc", "manual"])

    def test_an_impossible_bar_is_refused(self):
        with self.assertRaises(ValueError):
            override_rows([{"symbol": "X", "day": "2026-11-13", "cls": "B", "new": [10.0, 9.0, 9.5, 10.0, 1]}],
                          date(2026, 11, 27), "choice")


if __name__ == "__main__":
    unittest.main()
