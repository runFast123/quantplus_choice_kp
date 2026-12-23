import json
import tempfile
import unittest
from datetime import date
from pathlib import Path

import nse_days as nd
from eod import Candle
from nse_days import Raw

HEAD = ("SYMBOL, SERIES, DATE1, PREV_CLOSE, OPEN_PRICE, HIGH_PRICE, LOW_PRICE, LAST_PRICE, CLOSE_PRICE, AVG_PRICE, "
        "TTL_TRD_QNTY, TURNOVER_LACS, NO_OF_TRADES, DELIV_QTY, DELIV_PER\n")


def day_file(day="08-Nov-2026", rows=None):
    rows = rows or [("AAA", "EQ", 100, 101, 103, 99, 102, 5000)]
    fill = [(f"S{i}", "EQ", 10, 10, 11, 9, 10, 1) for i in range(600)]
    return HEAD + "".join(f"{s}, {se}, {day}, {p}, {o}, {h}, {l}, {c}, {c}, {c}, {v}, 1, 1, -, -\n"
                          for s, se, p, o, h, l, c, v in rows + fill)


class Parse(unittest.TestCase):
    def test_reads_a_session(self):
        got = nd.parse_day(day_file(), date(2026, 11, 8))
        self.assertEqual(got["AAA"], Raw(101, 103, 99, 102, 100, 5000))

    def test_a_holiday_answers_with_the_previous_file(self):
        self.assertIsNone(nd.parse_day(day_file("30-Apr-2026"), date(2026, 5, 1)))
        self.assertIsNone(nd.parse_day(None, date(2026, 5, 1)))

    def test_an_error_page_or_a_stub_is_not_a_session(self):
        with self.assertRaises(ValueError):
            nd.parse_day("<html>busy</html>", date(2026, 11, 8))
        with self.assertRaises(ValueError):
            nd.parse_day(HEAD + "AAA, EQ, 08-Nov-2026, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1\n", date(2026, 11, 8))

    def test_bonds_are_skipped_and_the_eq_line_wins(self):
        rows = [("AAA", "BE", 1, 2, 2, 2, 2, 1), ("AAA", "EQ", 100, 101, 103, 99, 102, 5), ("BND", "N1", 1, 1, 1, 1, 1, 1),
                ("BAD", "EQ", 5, 9, 8, 7, 8, 1)]
        got = nd.parse_day(day_file(rows=rows), date(2026, 11, 8))
        self.assertEqual(got["AAA"].close, 102)
        self.assertNotIn("BND", got)
        self.assertNotIn("BAD", got)                                  # opened above its own high


class Names(unittest.TestCase):
    def test_follows_a_chain_of_changes(self):
        ch = nd.symbol_changes("Co, OLD, MID, 01-JAN-2024\nCo, MID, NEW, 01-JUN-2025\nbroken line\n")
        self.assertEqual([nd.name_on("NEW", d, ch) for d in (date(2023, 5, 1), date(2024, 5, 1), date(2025, 6, 1))],
                         ["OLD", "MID", "NEW"])
        self.assertEqual(nd.name_on("TCS", date(2023, 5, 1), ch), "TCS")


class Factors(unittest.TestCase):
    """The numbers are NSE's; the expected factors are what TradingView's chart showed on 23 Dec 2026."""

    def test_rights(self):
        self.assertAlmostEqual(nd.rights_factor("Rights 3:25 @ Premium Rs 1799/-", 2516.8, 1), 0.9699, delta=0.0005)
        self.assertAlmostEqual(nd.rights_factor("Rights 6:179 @ Premium Rs 1810/-", 2064.05, 2), 2055.8 / 2064.05, places=4)
        self.assertIsNone(nd.rights_factor("Annual General Meeting", 100, 1))
        self.assertEqual(nd.rights_factor("Rights 1:1 @ Premium Rs 500/-", 100, 10), 1.0)       # priced above the market

    def test_demerger(self):
        self.assertAlmostEqual(nd.demerger_factor(2841.85, 2580.0), 2 * 1290.0 / 2841.85, places=3)     # RELIANCE
        self.assertAlmostEqual(nd.demerger_factor(481.6, 455.6), 440.4 / 466.55, delta=0.003)           # ITC

    def test_split_and_bonus(self):
        for text, f in (("Bonus 1:1", 2), ("Bonus 1:2", 1.5), ("Bonus 5:1", 6), ("Dividend - Rs 5 Per Share", 1),
                        ("Face Value Split (Sub-Division) - From Rs 10/- Per Share To Rs 2/- Per Share", 5),
                        ("Face Value Split (Sub-Division) - From Rs 2/- Per Share To Re 1/- Per Share", 2),
                        ("Scheme Of Arrangement - Bonus Ncrps 4:1", 1)):
            self.assertAlmostEqual(nd.split_factor(text), f, msg=text)


class History(unittest.TestCase):
    RAW = {date(2024, 3, 4): Raw(800, 820, 790, 800, 790, 10), date(2024, 3, 5): Raw(200, 210, 190, 205, 800, 40),
           date(2024, 3, 6): Raw(205, 206, 204, 206, 205, 40)}

    def test_two_actions_on_one_day_multiply_and_a_repeated_line_counts_once(self):
        acts = [{"exDate": "2024-03-05", "purpose": "Bonus 1:1"}, {"exDate": "2024-03-05", "purpose": "Bonus 1:1"},
                {"exDate": "2024-03-05", "purpose": "Face Value Split (Sub-Division) - From Rs 2/- Per Share To Re 1/- Per Share"}]
        ev = nd.price_events(acts, self.RAW, 1)
        self.assertEqual(ev, {date(2024, 3, 5): 0.25})
        got = nd.adjusted("X", self.RAW, ev)
        self.assertEqual([c.close for c in got], [200, 205, 206])
        self.assertEqual(got[0].volume, 40)

    def test_only_wrong_or_missing_days_are_written(self):
        right = nd.adjusted("X", self.RAW, {date(2024, 3, 5): 0.25})
        ours = {date(2024, 3, 4): (800, 820, 790, 800), date(2024, 3, 6): (205, 206, 204, 206.01)}
        self.assertEqual([c.day for c in nd.differences(ours, right)], [date(2024, 3, 4), date(2024, 3, 5)])


class Fit(unittest.TestCase):
    D = date(2026, 11, 8)

    def test_scales_to_our_adjusted_prices(self):
        raw = Raw(100, 110, 90, 105, 100, 1000)
        bar, why = nd.fit_bar("X", self.D, raw, (50, Raw(1, 1, 1, 100, 1, 1)), (53, Raw(1, 1, 1, 106, 1, 1)))
        self.assertIsNone(why)
        self.assertEqual((bar.open, bar.high, bar.low, bar.close, bar.volume), (50, 55, 45, 52.5, 2000))

    def test_an_unadjusted_stock_keeps_the_price_to_the_paisa(self):
        bar, _ = nd.fit_bar("X", self.D, Raw(100.05, 110, 90, 105.15, 100, 1), (100.1, None), None)
        self.assertEqual((bar.open, bar.close), (100.05, 105.15))

    def test_neighbours_that_disagree_leave_it_out(self):
        bar, why = nd.fit_bar("X", self.D, Raw(100, 110, 90, 105, 100, 1), (100, None), (53, Raw(1, 1, 1, 106, 1, 1)))
        self.assertIsNone(bar)
        self.assertIn("change scale", why)
        self.assertIsNone(nd.fit_bar("X", self.D, Raw(100, 110, 90, 105, 100, 1), None, None)[0])


class FakeDb:
    def __init__(self, rows):
        self.rows, self.written = rows, []

    def get_all(self, path):
        return self.rows

    def upsert(self, table, rows, conflict, ignore=False):
        self.written.append((table, json.loads(json.dumps(rows))))


class Fill(unittest.TestCase):
    def rows(self, sym, *pairs):
        return [{"symbol": sym, "ts": f"{d}T10:00:00+00:00", "close": c} for d, c in pairs]

    def run_fill(self, write=True):
        db = FakeDb(self.rows("NEW", ("2026-11-06", 50.0), ("2026-11-09", 52.0))
                    + self.rows("HAS", ("2026-11-06", 10.0), ("2026-11-08", 10.0), ("2026-11-09", 10.0)))
        files = {date(2026, 11, 6): {"OLD": Raw(1, 1, 1, 100, 1, 1), "HAS": Raw(1, 1, 1, 10, 1, 1)},
                 date(2026, 11, 8): {"OLD": Raw(100, 104, 98, 102, 100, 10), "HAS": Raw(10, 10, 10, 10, 10, 1)},
                 date(2026, 11, 9): {"NEW": Raw(1, 1, 1, 104, 1, 1), "HAS": Raw(1, 1, 1, 10, 1, 1)}}
        log = []
        n = nd.fill(db, [date(2026, 11, 7), date(2026, 11, 8)], write, fetch=files.get,
                    changes={"NEW": [(date(2026, 11, 9), "OLD")]}, log=lambda *a: log.append(" ".join(map(str, a))))
        return db, n, log

    def test_stores_what_yahoo_lacks_as_an_override_first(self):
        db, n, log = self.run_fill()
        self.assertEqual(n, 1)                                        # HAS already holds the day; the 7th was no session
        self.assertEqual([t for t, _ in db.written], ["candle_overrides", "market_candles"])
        row = db.written[0][1][0]
        self.assertEqual((row["symbol"], row["close"], row["source"], row["basis_date"]), ("NEW", 51.0, "nse", "2026-11-09"))
        self.assertEqual(row["ts"], db.written[1][1][0]["ts"])
        self.assertIn("Sun 08 Nov 2026 was a session: 1 bars", log[0])

    def test_a_dry_run_writes_nothing(self):
        db, n, _ = self.run_fill(write=False)
        self.assertEqual((n, db.written), (1, []))

    def test_every_day_without_a_session_is_asked_about(self):
        got = nd.candidates(date(2026, 11, 9), 4, {date(2026, 11, 9), date(2026, 11, 6)})
        self.assertEqual(got, [date(2026, 11, 8), date(2026, 11, 7)])


class Confirm(unittest.TestCase):
    ROW = {"symbol": "OK", "ts": "2024-04-18T10:00:00+00:00", "day": "2024-04-18", "open": 50, "high": 60, "low": 49.9, "close": 52}

    def test_a_price_nse_shows_is_real_and_one_it_does_not_stays_set_aside(self):
        rows = [self.ROW, {**self.ROW, "symbol": "BAD"}, {**self.ROW, "symbol": "GONE"}]
        calls = []
        db = FakeDb(rows)
        db.call = lambda *a, **k: calls.append(a)
        file = {"OK": Raw(100, 120, 99.8, 104, 99, 1), "BAD": Raw(100, 106, 99.8, 104, 99, 1)}      # ours is split-adjusted by 2
        got = nd.confirm(db, date(2024, 4, 1), True, fetch=lambda d: file, changes={}, log=lambda *a: None)
        self.assertEqual(got, [("OK", date(2024, 4, 18))])
        self.assertEqual(len(calls), 1)
        self.assertIn("status=eq.suspect", calls[0][1])
        self.assertIn("%22OK%22", calls[0][1])
        self.assertNotIn("BAD", calls[0][1])
        self.assertEqual(calls[0][2]["status"], "real")

    def test_a_dry_run_marks_nothing(self):
        db = FakeDb([self.ROW])
        db.call = lambda *a, **k: self.fail("wrote")
        nd.confirm(db, date(2024, 4, 1), False, fetch=lambda d: {"OK": Raw(100, 120, 99.8, 104, 99, 1)}, changes={}, log=lambda *a: None)


class ScaleOverrides(unittest.TestCase):
    def rows(self, basis="2026-12-01", last="2026-11-08"):
        return [{"symbol": "X", "ts": f"{d}T10:00:00+00:00", "open": 200, "high": 200, "low": 200, "close": 200, "volume": 5,
                 "basis_date": basis} for d in ("2024-05-18", last)]

    def run_it(self, rows):
        db = FakeDb(rows)
        db.rpc = lambda fn, args: [{**r, "open": 100, "high": 100, "low": 100, "close": 100, "volume": 10} for r in rows]    # a 1:1 bonus since
        return db, nd.scale_overrides(db, "X", 0.97, date(2026, 12, 21), date(2026, 12, 22))

    def test_repaired_days_move_with_a_rights_issue_once(self):
        db, n = self.run_it(self.rows())
        self.assertEqual(n, 2)
        self.assertEqual({(r["close"], r["volume"], r["basis_date"]) for r in db.written[0][1]}, {(97.0, 10, "2026-12-22")})
        db, n = self.run_it(self.rows(basis="2026-12-22"))
        self.assertEqual((n, db.written), (0, []))

    def test_a_corrected_last_day_is_not_a_rescale(self):
        db, n = self.run_it(self.rows(last="2026-12-21"))
        self.assertEqual((n, db.written), (0, []))


class Apply(unittest.TestCase):
    def test_backs_up_what_it_replaces(self):
        bars = nd.read_bars(['{"symbol":"X","day":"2026-11-08","new":[1,2,1,2,9]}', "", '{"symbol":"X","day":"2026-11-09","new":[2,3,2,3,9]}'])
        self.assertEqual(nd.read_bars(nd.bar_lines(bars).splitlines()), bars)
        db = FakeDb([{"ts": "2026-11-09T10:00:00+00:00", "open": 7, "high": 7, "low": 7, "close": 7, "volume": 3}])
        with tempfile.TemporaryDirectory() as t:
            b = Path(t) / "old.jsonl"
            nd.apply(db, bars, date(2026, 12, 22), b, False, log=lambda *a: None)
            self.assertFalse(b.exists() or db.written)
            nd.apply(db, bars, date(2026, 12, 22), b, True, log=lambda *a: None)
            self.assertEqual(nd.read_bars(b.read_text().splitlines()), [Candle("X", date(2026, 11, 9), 7, 7, 7, 7, 3)])
        self.assertEqual([t for t, _ in db.written], ["candle_overrides", "market_candles"])

    def test_refuses_a_broken_bar(self):
        with self.assertRaises(ValueError):
            nd.read_bars(['{"symbol":"X","day":"2026-11-08","new":[1,2,1.5,2,9]}'])


if __name__ == "__main__":
    unittest.main()
