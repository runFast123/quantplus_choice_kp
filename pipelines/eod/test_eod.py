"""python -m unittest discover pipelines/eod   (no network, no database)"""

import inspect
import io
import sys
import unittest
from contextlib import redirect_stdout
from datetime import date, datetime, timezone

sys.modules.setdefault("_wmi", None)   # pandas import can hang on Windows WMI
import pandas as pd

import eod
from eod import Candle, fetch, has_break, last_settled_day, measured_factors, on_trading_days, repair_series, rescaled, run_analytics, sessions, split_events, split_history, split_symbols, to_candles, whole_history_moved, yahoo_ticker


def frame(rows):
    idx = pd.DatetimeIndex([r[0] for r in rows])
    return pd.DataFrame([r[1:] for r in rows], index=idx, columns=["Open", "High", "Low", "Close", "Adj Close", "Volume"])


class SettledDay(unittest.TestCase):
    def test_before_close_uses_previous_day(self):
        # 15:00 IST = 09:30 UTC: today's bar is still moving
        self.assertEqual(last_settled_day(datetime(2026, 10, 1, 9, 30, tzinfo=timezone.utc)), date(2026, 9, 30))

    def test_after_settle_uses_today(self):
        # 15:45 IST = 10:15 UTC
        self.assertEqual(last_settled_day(datetime(2026, 10, 1, 10, 15, tzinfo=timezone.utc)), date(2026, 10, 1))

    def test_ist_date_not_utc_date(self):
        # 00:30 IST on 2 Oct is still 1 Oct in UTC; the settled day is 1 Oct either way
        self.assertEqual(last_settled_day(datetime(2026, 10, 1, 19, 0, tzinfo=timezone.utc)), date(2026, 10, 1))


class MarketHours(unittest.TestCase):
    """Runs GitHub starts late, inside market hours, don't fail on SME stocks Yahoo leaves empty then (1-11 Dec 2026)."""

    def test_in_session_on_ist_weekdays_between_pre_open_and_settle(self):
        utc = lambda *a: datetime(*a, tzinfo=timezone.utc)
        self.assertTrue(eod.in_session(utc(2026, 12, 11, 4, 44)))     # Fri 10:14 IST: the failed catch-up run
        self.assertTrue(eod.in_session(utc(2026, 12, 11, 10, 14)))    # 15:44 IST
        self.assertFalse(eod.in_session(utc(2026, 12, 11, 10, 15)))   # 15:45 IST: settled
        self.assertFalse(eod.in_session(utc(2026, 12, 11, 3, 23)))    # 08:53 IST: the catch-up on time
        self.assertFalse(eod.in_session(utc(2026, 12, 12, 4, 44)))    # Saturday

    def test_sme_silence_does_not_count_in_market_hours(self):
        seg = {"AAKAAR": "sme", "TCS": "equity", "SETFGOLD": "etf"}
        missing = ["AAKAAR", "TCS", "SETFGOLD"]
        counted, wait = eod.counted_missing(missing, seg, datetime(2026, 12, 11, 4, 44, tzinfo=timezone.utc))
        self.assertEqual((counted, wait), (["TCS", "SETFGOLD"], ["AAKAAR"]))
        counted, wait = eod.counted_missing(missing, seg, datetime(2026, 12, 11, 13, 27, tzinfo=timezone.utc))
        self.assertEqual((counted, wait), (missing, []))              # after the close every silence counts

    def test_the_11_dec_run_would_have_passed(self):
        # 602 previously covered symbols empty at 12:48 IST: the 555 SME stocks and 47 others, of 3,628 covered
        seg = {f"S{i}": "sme" for i in range(555)} | {f"E{i}": "equity" for i in range(47)}
        counted, wait = eod.counted_missing(list(seg), seg, datetime(2026, 12, 11, 7, 18, tzinfo=timezone.utc))
        self.assertEqual((len(counted), len(wait)), (47, 555))
        self.assertLessEqual(len(counted), max(5, 3628 // 50))


class UniverseRefresh(unittest.TestCase):
    class Db:
        def __init__(self):
            self.upserts = []

        def get_all(self, path):
            return []

        def upsert(self, table, rows, on_conflict, ignore=False, batch=1000):
            self.upserts.append(table)

        def call(self, *a, **k):
            raise AssertionError("nothing to retire")

    def test_screener_failure_keeps_the_stored_list(self):
        calls = []

        def boom():
            calls.append(1)
            raise TimeoutError("curl: (28) Operation timed out after 30001 milliseconds with 0 bytes received")

        db = self.Db()
        self.assertFalse(eod.sync_universe(db, fetch_universe=boom, tries=2, pause=0))
        self.assertEqual((len(calls), db.upserts), (2, []))         # asked twice, nothing written

    def test_second_try_refreshes(self):
        answers = [TimeoutError("timed out"), []]

        def flaky():
            a = answers.pop(0)
            if isinstance(a, Exception):
                raise a
            return a

        db = self.Db()
        self.assertTrue(eod.sync_universe(db, fetch_universe=flaky, tries=2, pause=0))
        self.assertEqual(db.upserts, ["market_symbols", "news_search_cursor"])


class ToCandles(unittest.TestCase):
    def test_valid_rows_rounded_and_partial_bar_dropped(self):
        f = frame([
            ("2026-09-29", 100.004, 101.5, 99.25, 100.996, 99.0, 12345.0),
            ("2026-09-30", 101.0, 102.0, 100.0, 101.5, 99.5, 0.0),
            ("2026-10-01", 101.5, 103.0, 101.0, 102.0, 100.0, 500.0),   # after `settled`
        ])
        candles, problems = to_candles("TCS", f, date(2026, 9, 30))
        self.assertEqual(problems, [])
        self.assertEqual([c.day for c in candles], [date(2026, 9, 29), date(2026, 9, 30)])
        self.assertEqual((candles[0].open, candles[0].close, candles[0].volume), (100.0, 101.0, 12345))

    def test_nan_rows_skipped_silently(self):
        f = frame([("2026-09-29", float("nan"), float("nan"), float("nan"), float("nan"), float("nan"), float("nan"))])
        self.assertEqual(to_candles("TCS", f, date(2026, 9, 30)), ([], []))

    def test_inconsistent_ohlc_reported(self):
        f = frame([("2026-09-29", 100.0, 99.0, 98.0, 100.0, 100.0, 1.0)])   # high below open
        candles, problems = to_candles("TCS", f, date(2026, 9, 30))
        self.assertEqual(candles, [])
        self.assertEqual(len(problems), 1)

    def test_stale_open_pulled_into_range(self):
        f = frame([("2025-11-21", 94.57, 92.68, 92.67, 92.67, 92.67, 10.0)])   # open above high (Yahoo, AAREYDRUGS)
        candles, problems = to_candles("X", f, date(2026, 9, 30))
        self.assertEqual(problems, [])
        self.assertEqual((candles[0].open, candles[0].high, candles[0].low, candles[0].close), (92.68, 92.68, 92.67, 92.67))

    def test_history_before_cutoff_ignored(self):
        f = frame([
            ("2025-10-13", 660.0, 665.0, 655.0, 660.0, 660.0, 1.0),   # pre-demerger Tata Motors
            ("2025-10-14", 400.0, 405.0, 395.0, 398.0, 398.0, 1.0),
        ])
        candles, _ = to_candles("TMPV", f, date(2026, 9, 30))
        self.assertEqual([c.day for c in candles], [date(2025, 10, 14)])

    def test_empty_frame(self):
        self.assertEqual(to_candles("TCS", None, date(2026, 9, 30)), ([], ["TCS: no rows"]))

    def test_flat_zero_volume_placeholder_not_stored(self):
        # ABB, 18 Mar 2025: Yahoo's copy of the 17th's close with no volume; NSE has 5,410.90 on 508,165 shares (ADR-066)
        f = frame([
            ("2025-03-17", 5160.0, 5218.45, 5101.0, 5187.65, 5187.65, 276511.0),
            ("2025-03-18", 5187.65, 5187.65, 5187.65, 5187.65, 5187.65, 0.0),
            ("2025-03-19", 5432.6, 5512.8, 5346.75, 5475.6, 5475.6, 0.0),   # zero volume but a real range: kept
            ("2025-03-20", 5460.7, 5460.7, 5460.7, 5460.7, 5460.7, 1200.0),  # flat but traded: kept
        ])
        candles, problems = to_candles("ABB", f, date(2026, 9, 30))
        self.assertEqual(problems, [])
        self.assertEqual([c.day for c in candles], [date(2025, 3, 17), date(2025, 3, 19), date(2025, 3, 20)])


class Splits(unittest.TestCase):
    def test_split_or_bonus_detected(self):
        idx = pd.DatetimeIndex(["2026-09-29", "2026-09-30"])
        frames = {
            "SPLIT": pd.DataFrame({"Close": [100.0, 50.0], "Stock Splits": [0.0, 2.0]}, index=idx),
            "PLAIN": pd.DataFrame({"Close": [100.0, 101.0], "Stock Splits": [0.0, 0.0]}, index=idx),
            "NOCOL": pd.DataFrame({"Close": [100.0, 101.0]}, index=idx),
            "EMPTY": None,
        }
        self.assertEqual(split_symbols(frames), ["SPLIT"])

    def test_split_events_are_corporate_action_rows(self):
        idx = pd.DatetimeIndex(["2026-09-29", "2026-09-30", "2026-10-01"])
        frames = {
            "SPLIT": pd.DataFrame({"Close": [100.0, 50.0, 50.0], "Stock Splits": [0.0, 2.0, 0.0]}, index=idx),
            "BONUS": pd.DataFrame({"Close": [90.0, 90.0, 60.0], "Stock Splits": [0.0, None, 1.5]}, index=idx),
            "ONE": pd.DataFrame({"Close": [1.0, 1.0, 1.0], "Stock Splits": [0.0, 1.0, 0.0]}, index=idx),
        }
        self.assertEqual(split_events(frames), [
            {"symbol": "SPLIT", "exchange": "NSE", "ex_date": "2026-09-30", "factor": 2.0},
            {"symbol": "BONUS", "exchange": "NSE", "ex_date": "2026-10-01", "factor": 1.5},
        ])
        # a bar after the settled day (a live, unfinished session) is not stored
        self.assertEqual([e["symbol"] for e in split_events(frames, date(2026, 9, 30))], ["SPLIT"])


    def test_a_split_and_a_bonus_on_one_day_are_measured_from_the_prices(self):
        day = date(2026, 12, 22)
        act = lambda f, s="BOSCHLTD": {"symbol": s, "exchange": "NSE", "ex_date": "2026-12-23", "factor": f}
        have = {"BOSCHLTD": (54735.0, day)}
        run = lambda a, close, h=have: (measured_factors(a, {"BOSCHLTD": [Candle("BOSCHLTD", day, close, close, close, close, 1)]}, h), a[0]["factor"])
        notes, f = run([act(5.0)], 2736.75)                       # Yahoo's 5, its prices moved by 20
        self.assertEqual((len(notes), f), (1, 20.0))
        self.assertEqual(run([act(5.0)], 10947.0), ([], 5.0))     # an ordinary split
        self.assertEqual(run([act(5.0)], 54735.0), ([], 5.0))     # prices not rescaled yet
        self.assertEqual(run([act(5.0)], 9630.0), ([], 5.0))      # a further fall of 12 %: a demerger, not a bonus
        self.assertEqual(run([act(5.0)], 2736.75, {}), ([], 5.0)) # a stock seen for the first time
        self.assertEqual(run([act(5.0)], 2736.75, {"BOSCHLTD": (54735.0, date(2026, 12, 23))}), ([], 5.0))  # already stored
        self.assertEqual(run([act(5.0), {**act(2.0), "ex_date": "2026-12-24"}], 2736.75), ([], 5.0))        # two dates: can't tell apart

    def test_repaired_days_are_written_again_after_a_split(self):
        class Db:
            wrote, since = [], []
            def call(self, method, path): return [] if "NEW" in path else [{"ts": "2024-01-01T10:00:00+00:00"}]
            def rpc(self, fn, body):
                self.since.append((fn, body["p_symbols"], body["p_since"]))
                return [{"symbol": "BOSCHLTD", "exchange": "NSE", "ts": "2026-11-08T10:00:00+00:00", "open": 2552.5, "high": 2567.0,
                         "low": 2525.75, "close": 2540.0, "volume": 369580}]
            def upsert(self, table, rows, on): self.wrote.append((table, rows, on))
        db = Db()
        self.assertEqual(eod.restate_repaired_days(db, {"BOSCHLTD", "NEW"}), 1)      # a stock without prices has none to restate
        self.assertEqual(db.since, [("svc_candle_overrides", ["BOSCHLTD"], "2024-01-01T10:00:00+00:00")])
        (table, rows, on), = db.wrote
        self.assertEqual((table, rows[0]["close"], rows[0]["interval"], on), ("market_candles", 2540.0, "1d", "symbol,exchange,interval,ts"))
        src = inspect.getsource(eod.main)
        self.assertLess(src.index('db.upsert("market_candles", rows'), src.index("restate_repaired_days"))
        self.assertLess(src.index("restate_repaired_days"), src.index("sync_monthly_history("))

    def test_splits_are_stored_before_the_prices_that_follow_them(self):
        src = inspect.getsource(eod.main)
        first = src.index('db.upsert("corporate_actions", actions')
        self.assertLess(first, src.index('db.upsert("market_candles", rows'))
        self.assertLess(first, src.index("svc_restore_candle_overrides"))
        self.assertLess(first, src.index("svc_run_eod_notifier"))

    def test_split_history_backfill_rows_and_failures(self):
        idx = pd.DatetimeIndex(["2018-03-01", "2024-07-10"], tz="Asia/Kolkata")
        series = {"TCS.NS": pd.Series([2.0, 1.5], index=idx, name="Stock Splits"), "NONE.NS": pd.Series([], dtype=float)}

        def fetch(t):
            if t == "GONE.NS":
                raise RuntimeError("404")
            return series[t]

        rows, failed = split_history({"TCS": "TCS.NS", "NONE": "NONE.NS", "GONE": "GONE.NS"}, fetch_one=fetch, workers=2)
        self.assertEqual(rows, [
            {"symbol": "TCS", "exchange": "NSE", "ex_date": "2018-03-01", "factor": 2.0},
            {"symbol": "TCS", "exchange": "NSE", "ex_date": "2024-07-10", "factor": 1.5},
        ])
        self.assertEqual(failed, ["GONE"])


class Calendar(unittest.TestCase):
    def test_holiday_bars_dropped_newer_days_kept(self):
        rows = [Candle("ETF", d, 1, 1, 1, 1, 0).row() for d in (date(2026, 10, 1), date(2026, 10, 2), date(2026, 10, 5))]
        # NIFTY fetched this run up to 2 Oct: it had no 2 Oct bar (Gandhi Jayanti); 5 Oct is beyond it.
        kept, dropped = on_trading_days(rows, {date(2026, 9, 30), date(2026, 10, 1)}, date(2026, 10, 2))
        self.assertEqual(dropped, 1)
        self.assertEqual([r["ts"][:10] for r in kept], ["2026-10-01", "2026-10-05"])

    def test_sessions_from_index_or_two_large_caps(self):
        d1, d2, d3 = date(2026, 9, 14), date(2026, 10, 1), date(2026, 10, 2)
        cal = sessions({d2}, {"RELIANCE": {d1, d2}, "TCS": {d1, d2}, "INFY": {d3}})
        self.assertEqual(cal, {d1, d2})        # 14 Sep: NIFTY missing on Yahoo but stocks traded; 2 Oct: one stray bar

    def test_no_calendar_keeps_everything(self):
        rows = [Candle("X", date(2026, 10, 2), 1, 1, 1, 1, 0).row()]
        self.assertEqual(on_trading_days(rows, set(), date(2026, 10, 2)), (rows, 0))


def series(closes, start=date(2026, 1, 1), opens=None):
    from datetime import timedelta as td
    opens = opens or closes
    return [Candle("X", start + td(days=i), o, max(o, c), min(o, c), c, 100) for i, (o, c) in enumerate(zip(opens, closes))]


class Repair(unittest.TestCase):
    def test_unadjusted_split_rescales_history(self):
        fixed, notes = repair_series(series([1000.0, 1010.0, 101.5, 102.0]))      # 1:10 split on day 3
        self.assertEqual([c.close for c in fixed], [100.0, 101.0, 101.5, 102.0])
        self.assertEqual(fixed[0].volume, 1000)
        self.assertIn("×0.1", notes[0])

    def test_consolidation_scales_up(self):
        fixed, _ = repair_series(series([10.0, 10.2, 51.0]))                      # 5:1 consolidation
        self.assertEqual([c.close for c in fixed], [50.0, 51.0, 51.0])

    def test_other_breaks_cut_history(self):
        fixed, notes = repair_series(series([39.65, 40.0, 907.55, 910.0]))        # ARIHANT-style jump
        self.assertEqual([c.close for c in fixed], [907.55, 910.0])
        self.assertIn("dropped", notes[0])

    def test_real_crash_inside_the_session_is_kept(self):
        # PB Fintech, 24 Sep 2026: opened near the prior close, closed -33 %
        s = series([1800.0, 1207.2, 1160.0], opens=[1800.0, 1697.7, 1166.0])
        self.assertEqual(repair_series(s), (s, []))
        self.assertFalse(has_break(s[1:], 1800.0, date(2025, 12, 31)))

    def test_unadjusted_bonus_rescales_history(self):
        # TRENT, 1 Jan 2026: a 1:2 bonus left unadjusted — opened at exactly 2/3 of the prior close.
        s = series([4207.7, 4279.0, 2864.93, 2939.73], opens=[4226.0, 4225.0, 2852.67, 2866.67])
        fixed, notes = repair_series(s)
        self.assertAlmostEqual(fixed[1].close, 2852.67, places=2)
        self.assertEqual(fixed[2].close, 2864.93)
        self.assertIn("×0.666667", notes[0])
        self.assertTrue(has_break(s[2:], 4279.0, date(2026, 1, 2)))

    def test_a_crash_that_opens_off_the_bonus_ratio_is_kept(self):
        s = series([1258.0, 900.6, 905.0], opens=[1250.0, 1020.0, 901.0])      # −28 %, opened −19 %
        self.assertEqual(repair_series(s), (s, []))

    def test_normal_moves_untouched(self):
        s = series([100.0, 120.0, 96.0, 110.0])                                   # ±20 % band moves
        self.assertEqual(repair_series(s), (s, []))

    def test_daily_break_detection_against_stored_close(self):
        new = series([101.0, 102.0], start=date(2026, 10, 1))
        self.assertFalse(has_break(new, 100.0, date(2026, 9, 30)))
        self.assertTrue(has_break(new, 1000.0, date(2026, 9, 30)))               # split happened overnight
        self.assertFalse(has_break(new, 1000.0, date(2026, 10, 2)))              # nothing newer than stored


class Rescaled(unittest.TestCase):
    """Yahoo rescales a stock's history for a rights issue without sending a split (NACLIND, Sep 2026)."""

    def test_a_steady_shift_of_the_stored_close_is_seen(self):
        new = series([97.0, 97.5, 98.0], start=date(2026, 9, 1))
        self.assertTrue(rescaled(new, 100.0, date(2026, 9, 1)))
        self.assertFalse(rescaled(new, 97.4, date(2026, 9, 1)))                  # a small correction, not a new scale

    def test_one_revised_close_is_not_a_new_scale(self):
        new = series([100.0, 101.0, 102.0, 57.0], start=date(2026, 9, 1))
        days = [c.day for c in new]
        self.assertFalse(whole_history_moved(new, dict(zip(days, [100.0, 101.0, 102.0, 56.05])), days[-1]))
        self.assertTrue(whole_history_moved(new, dict(zip(days, [110.0, 111.1, 112.2, 62.7])), days[-1]))   # all by 1/1.1
        self.assertFalse(whole_history_moved(new[-1:], {days[-1]: 62.7}, days[-1]))                         # nothing earlier to see

    def test_nothing_to_compare(self):
        new = series([97.0], start=date(2026, 9, 1))
        self.assertFalse(rescaled(new, 100.0, date(2026, 8, 31)))
        self.assertFalse(rescaled([], 100.0, date(2026, 9, 1)))
        self.assertFalse(rescaled(new, None, None))


class Rows(unittest.TestCase):
    def test_candle_stamped_at_session_close(self):
        row = Candle("M&M", date(2026, 9, 30), 1, 2, 0.5, 1.5, 10).row()
        self.assertEqual(row["ts"], "2026-09-30T10:00:00+00:00")   # 15:30 IST
        self.assertEqual((row["exchange"], row["interval"]), ("NSE", "1d"))

    def test_yahoo_ticker(self):
        self.assertEqual(yahoo_ticker("M&M"), "M&M.NS")
        self.assertEqual(yahoo_ticker("BAJAJ-AUTO"), "BAJAJ-AUTO.NS")


class Analytics(unittest.TestCase):
    class Db:
        """Times out on any batch larger than `limit`, like the 8 s statement limit."""
        def __init__(self, limit, other_error=False):
            self.limit, self.other_error, self.calls = limit, other_error, []

        def rpc(self, fn, args):
            part = args["p_symbols"]
            self.calls.append(len(part))
            if len(part) > self.limit:
                if self.other_error:
                    raise RuntimeError("POST rpc/svc_refresh_market_analytics -> 400: bad input")
                raise RuntimeError('POST rpc/svc_refresh_market_analytics -> 500: {"code":"57014"}')
            return {"quotes": len(part)}

    def test_a_batch_over_the_limit_is_split_until_it_fits(self):
        db, totals = self.Db(limit=5), {}
        run_analytics(db, [f"S{i}" for i in range(20)], 15, totals)
        self.assertEqual(totals, {"quotes": 20})               # every symbol ran once
        self.assertEqual(db.calls, [20, 10, 5, 5, 10, 5, 5])

    def test_other_errors_and_single_symbols_raise(self):
        with self.assertRaises(RuntimeError):
            run_analytics(self.Db(limit=5, other_error=True), [f"S{i}" for i in range(20)], 15, {})
        with self.assertRaises(RuntimeError):
            run_analytics(self.Db(limit=0), ["S0"], 15, {})


class Fetch(unittest.TestCase):
    """fetch(): a request that comes back wholly empty is asked again once (Yahoo busy in market hours)."""

    def frame(self, tickers):
        cols = pd.MultiIndex.from_product([tickers, ["Open", "High", "Low", "Close", "Volume"]])
        return pd.DataFrame([[1.0] * len(cols)], index=[pd.Timestamp("2026-12-03")], columns=cols)

    def run_fetch(self, n, fail_first):
        calls = []

        def download(tickers, **_):
            calls.append(list(tickers))
            if tickers == fail_first and calls.count(list(tickers)) == 1:
                return pd.DataFrame()
            return self.frame(tickers)

        old = eod.FETCH_CHUNK
        eod.FETCH_CHUNK = 2
        try:
            frames = fetch([f"S{i}" for i in range(n)], date(2026, 12, 1), date(2026, 12, 4), download=download, pause=0)
        finally:
            eod.FETCH_CHUNK = old
        return frames, calls

    def test_an_empty_request_is_asked_again(self):
        frames, calls = self.run_fetch(6, ["S2.NS", "S3.NS"])
        self.assertEqual(calls.count(["S2.NS", "S3.NS"]), 2)
        self.assertTrue(all(not frames[f"S{i}"].empty for i in range(6)))

    def test_nothing_asked_again_when_all_came_back(self):
        _, calls = self.run_fetch(6, None)
        self.assertEqual(len(calls), 3)


class SignalGate(unittest.TestCase):
    """The gate step of the nightly run (ADR-087): after the signal checks, before research notes and the notifier; a gate that
    fails skips the notifier and fails the run."""

    def run_gate(self, gate):
        out = io.StringIO()
        with redirect_stdout(out):
            ok = eod.run_signal_gate(object(), days=7, gate=gate)
        return ok, out.getvalue()

    def test_a_clean_gate_passes_and_lists_withheld_signals_as_a_warning(self):
        seen = {}

        def gate(db, days):
            seen["days"] = days
            return dict(ok=True, counts={"ok": 5, "mismatch": 1, "data_suspect": 2}, errors=[])
        ok, log = self.run_gate(gate)
        self.assertTrue(ok)
        self.assertEqual(seen["days"], 7)
        self.assertIn("::warning::signal gate withheld 3 signal(s) (mismatch 1, data suspect 2)", log)

    def test_all_ok_prints_no_warning(self):
        ok, log = self.run_gate(lambda db, days: dict(ok=True, counts={"ok": 4}, errors=[]))
        self.assertTrue(ok)
        self.assertNotIn("::warning::", log)

    def test_a_gate_that_reports_not_ok_fails(self):
        ok, log = self.run_gate(lambda db, days: dict(ok=False, counts={}, errors=["boom"]))
        self.assertFalse(ok)
        self.assertIn("nothing was marked ok", log)
        self.assertIn("boom", log)

    def test_a_gate_that_raises_fails_instead_of_crashing_the_run(self):
        def gate(db, days):
            raise RuntimeError("database away")
        ok, log = self.run_gate(gate)
        self.assertFalse(ok)
        self.assertIn("database away", log)

    def test_the_order_of_the_night(self):
        src = inspect.getsource(eod.main)
        order = [src.index(x) for x in ('"svc_refresh_signal_checks"', "run_signal_gate(db)", '"svc_refresh_research"', '"svc_run_eod_notifier"')]
        self.assertEqual(order, sorted(order))

    def test_the_notifier_and_the_exit_code_depend_on_the_gate(self):
        src = inspect.getsource(eod.main)
        self.assertRegex(src, r"if gate_ok:\s+print\(\"eod: notifier\", db\.rpc\(\"svc_run_eod_notifier\"\)\)")
        self.assertIn("return 1 if (not gate_ok or", src)


class UpsertSplits(unittest.TestCase):
    """Saving prices on a busy database (22 Dec 2026): a batch over the statement limit is halved, not fatal."""

    def saved(self, limit, error="POST market_candles -> 500: {\"code\":\"57014\"}"):
        db, sent = eod.Rest("http://x", "k"), []

        def call(method, path, body=None, prefer=None, retries=2):
            if len(body) > limit:
                raise RuntimeError(error)
            sent.append([r["n"] for r in body])
        db.call = call
        return db, sent

    def test_every_row_arrives_once_and_in_order(self):
        db, sent = self.saved(limit=100)
        with redirect_stdout(io.StringIO()):
            db.upsert("market_candles", [{"n": i} for i in range(700)], "symbol", batch=500)
        self.assertEqual([n for part in sent for n in part], list(range(700)))
        self.assertTrue(all(len(p) <= 100 for p in sent))

    def test_another_error_or_a_single_row_still_stops_the_run(self):
        db, _ = self.saved(limit=100, error="POST market_candles -> 400: bad row")
        with self.assertRaisesRegex(RuntimeError, "bad row"):
            db.upsert("market_candles", [{"n": i} for i in range(200)], "symbol")
        db, _ = self.saved(limit=0)
        with redirect_stdout(io.StringIO()), self.assertRaisesRegex(RuntimeError, "57014"):
            db.upsert("market_candles", [{"n": 1}, {"n": 2}], "symbol")


class SplitRefresh(unittest.TestCase):
    """A split or bonus rescales a stock's history (ADR-088): monthly history, the live rules and their verdicts follow."""

    META = {
        "AAA": {"segment": "equity", "mcap_rank": 12},
        "BBB": {"segment": "equity", "mcap_rank": 501},
        "CCC": {"segment": "equity", "mcap_rank": None},
        "NIFTY": {"segment": "index", "mcap_rank": None},
        "DDD": {"segment": "etf", "mcap_rank": 3},
    }

    def test_only_top_500_equities_get_the_follow_up(self):
        self.assertEqual(eod.split_rule_symbols({"BBB", "AAA", "CCC", "NIFTY", "DDD", "ZZZ"}, self.META), ["AAA"])

    def run_refresh(self, symbols, live=None, **steps):
        calls = []
        fns = {
            "rebuild": lambda s: calls.append(("rebuild", list(s))),
            "verify": lambda s: calls.append(("verify", list(s))) or {"ok": True, "counts": {"ok": 1}, "errors": []},
        }
        fns.update(steps)
        out = io.StringIO()
        with redirect_stdout(out):
            ok = eod.refresh_after_split(object(), symbols, live, **fns)
        return ok, calls, out.getvalue()

    def test_rebuild_then_check(self):
        ok, calls, _ = self.run_refresh(["AAA", "EEE"])
        self.assertTrue(ok)
        self.assertEqual(calls, [("rebuild", ["AAA", "EEE"]), ("verify", ["AAA", "EEE"])])

    def test_nothing_to_do_without_a_split_in_a_top_500_stock(self):
        ok, calls, log = self.run_refresh([])
        self.assertEqual((ok, calls, log), (True, [], ""))

    def test_a_failed_step_is_a_warning_and_the_others_still_run(self):
        def away(s):
            raise RuntimeError("the database is away")
        ok, calls, log = self.run_refresh(["AAA"], rebuild=away)
        self.assertFalse(ok)
        self.assertEqual([c[0] for c in calls], ["verify"])
        self.assertIn("::warning::split refresh: rule rebuild failed for AAA", log)

    def test_a_check_that_reports_errors_fails_the_run(self):
        ok, _, log = self.run_refresh(["AAA"], verify=lambda s: {"ok": False, "errors": ["candles away"]})
        self.assertFalse(ok)
        self.assertIn("signal check reported errors", log)
        self.assertIn("candles away", log)

    def test_the_default_steps_call_the_rebuild_rpc_and_verify_symbols_and_need_no_data_file(self):
        import types
        seen = {}

        class Db:
            def rpc(self, fn, args=None):
                seen["rpc"] = (fn, args)
                return {"deleted": 3}

        # The owner's data file isn't on GitHub, where this runs: asking for the loader fails the test (22 Dec 2026).
        loader = types.SimpleNamespace(run=lambda argv: self.fail("the evening run must not need the data file"))
        checker = types.SimpleNamespace(verify_symbols=lambda db, syms, write=False: seen.update(verify=(syms, write)) or {"ok": True})
        sys.modules["load_monthly_history"], sys.modules["verify_signals"] = loader, checker
        try:
            with redirect_stdout(io.StringIO()):
                ok = eod.refresh_after_split(Db(), ["AAA", "BBB"], {"ma200_trend", "sma_trend"})
        finally:
            del sys.modules["load_monthly_history"], sys.modules["verify_signals"]
        self.assertTrue(ok)
        self.assertEqual(seen["rpc"], ("svc_rebuild_rule_signals", {"p_strategies": ["ma200_trend", "sma_trend"], "p_symbols": ["AAA", "BBB"]}))
        self.assertEqual(seen["verify"], (["AAA", "BBB"], True))

    def test_main_runs_it_after_the_analytics_and_before_the_checks_and_the_gate_and_fails_the_run_when_it_fails(self):
        src = inspect.getsource(eod.main)
        order = [src.index(x) for x in ('db.upsert("market_candles"', "sync_monthly_history(", 'run_analytics(db, part, days, totals)', "refresh_after_split(", '"svc_refresh_signal_checks"', "run_signal_gate(db)")]
        self.assertEqual(order, sorted(order))
        self.assertIn("not split_ok", src)
        self.assertIn("not monthly_ok", src)


class MonthlyHistorySync(unittest.TestCase):
    """The pre-candle monthly history follows the candles every night, without a data file (ADR-091)."""

    def run_sync(self, answer, n=3):
        calls = []

        class Db:
            def rpc(self, fn, args=None):
                calls.append((fn, args))
                return answer(args)
        out = io.StringIO()
        with redirect_stdout(out):
            ok = eod.sync_monthly_history(Db(), [f"S{i}" for i in range(n)])
        return ok, calls, out.getvalue()

    def test_every_stock_is_sent_and_a_rescale_is_logged(self):
        ok, calls, log = self.run_sync(lambda a: {"rescaled": {"S1": 0.5} if "S1" in a["p_symbols"] else {}, "copied": 2}, n=eod.MONTHLY_CHUNK + 1)
        self.assertTrue(ok)
        self.assertEqual({fn for fn, _ in calls}, {"svc_sync_monthly_history"})
        self.assertEqual(sum(len(a["p_symbols"]) for _, a in calls), eod.MONTHLY_CHUNK + 1)
        self.assertIn("'S1': 0.5", log)
        self.assertIn("'copied': 4", log)

    def test_a_failure_is_a_warning_and_fails_the_run_without_stopping_it(self):
        def away(args):
            raise RuntimeError("function not found")
        ok, _, log = self.run_sync(away)
        self.assertFalse(ok)
        self.assertIn("::warning::monthly history not in step", log)


class SignalChecksSkip(unittest.TestCase):
    """svc_refresh_signal_checks timed out every evening for the two rules it checks, both hidden now."""

    def test_skipped_only_when_neither_checked_rule_is_live(self):
        self.assertFalse(eod.signal_checks_wanted({"ma200_trend", "sma_trend", "secular_trend", "supertrend_breakout"}))
        self.assertFalse(eod.signal_checks_wanted(set()))
        self.assertTrue(eod.signal_checks_wanted({"ma200_trend", "rsi_dip"}))
        self.assertTrue(eod.signal_checks_wanted({"strong_trend"}))

    def test_an_unreadable_setting_still_runs_them(self):
        self.assertTrue(eod.signal_checks_wanted(None))

        class Db:
            def call(self, *a, **k):
                raise RuntimeError("GET rule_settings -> 500")
        with redirect_stdout(io.StringIO()):
            self.assertIsNone(eod.live_rule_keys(Db()))

    def test_live_keys_are_read_from_rule_settings(self):
        class Db:
            def call(self, method, path, *a, **k):
                assert (method, path) == ("GET", "rule_settings?select=key&status=eq.live")
                return [{"key": "ma200_trend"}, {"key": "sma_trend"}]
        self.assertEqual(eod.live_rule_keys(Db()), {"ma200_trend", "sma_trend"})


if __name__ == "__main__":
    unittest.main()
