"""python -m unittest test_verify_signals   (no network, no database): the TradingView-equivalent formulas on small series."""

import math
import sys
import unittest
from collections import Counter
from datetime import date, datetime, timedelta

sys.modules.setdefault("_wmi", None)   # Windows + Python 3.12+: pandas's import can hang on WMI

import numpy as np

import verify_signals as v

D = date


class Indicators(unittest.TestCase):
    def test_sma_needs_a_full_window(self):
        out = v.sma([1, 2, 3, 4, 5], 3)
        self.assertTrue(np.isnan(out[:2]).all())
        self.assertEqual(list(out[2:]), [2.0, 3.0, 4.0])

    def test_rma_is_seeded_with_the_sma_then_wilder(self):
        out = v.rma([2, 4, 6, 8, 10], 3)
        self.assertTrue(np.isnan(out[:2]).all())
        self.assertAlmostEqual(out[2], 4.0)                 # (2+4+6)/3
        self.assertAlmostEqual(out[3], (8 + 2 * 4.0) / 3)   # 5.3333
        self.assertAlmostEqual(out[4], (10 + 2 * out[3]) / 3)

    def test_true_range_first_bar_is_high_minus_low(self):
        tr = v.true_range([10, 12], [8, 11], [9, 11.5])
        self.assertEqual(list(tr), [2.0, max(1.0, abs(12 - 9), abs(11 - 9))])

    def test_rsi_alternating_series(self):
        # changes: +1 -1 +1 ...; length 2: seed at bar 2 = 50, then up .75 / down .25 -> 75
        out = v.rsi([10, 11, 10, 11, 10], 2)
        self.assertTrue(np.isnan(out[:2]).all())
        self.assertAlmostEqual(out[2], 50.0)
        self.assertAlmostEqual(out[3], 75.0)

    def test_rsi_only_gains_is_100_and_only_losses_is_0(self):
        self.assertAlmostEqual(v.rsi(list(range(1, 10)), 3)[-1], 100.0)
        self.assertAlmostEqual(v.rsi(list(range(10, 1, -1)), 3)[-1], 0.0)


class Supertrend(unittest.TestCase):
    def test_flips_bullish_when_close_clears_the_upper_band(self):
        # ATR 3 / factor 1 on a flat 99-101 range: bands 98/102. Bar 4 closes 110: tr 11, atr 5, ub 115 -> held at 102.
        h = [101, 101, 101, 101, 111]
        l = [99, 99, 99, 99, 109]
        c = [100, 100, 100, 100, 110]
        bull, line = v.supertrend(h, l, c, factor=1.0, n=3)
        self.assertEqual(list(bull), [False, False, False, False, True])
        self.assertAlmostEqual(line[2], 102.0)               # bearish: sits on the upper band
        self.assertAlmostEqual(line[4], 110 - 1.0 * 5.0)     # bullish: lower band, hl2 110 - 5

    def test_flips_back_when_close_drops_below_the_lower_band(self):
        h = [101, 101, 101, 101, 111, 100]
        l = [99, 99, 99, 99, 109, 90]
        c = [100, 100, 100, 100, 110, 92]
        bull, _ = v.supertrend(h, l, c, factor=1.0, n=3)
        self.assertTrue(bull[4])
        self.assertFalse(bull[5])


class Pivots(unittest.TestCase):
    def test_pivot_low_two_each_side(self):
        self.assertEqual(v.pivot_lows([5, 4, 3, 4, 5], 2, 2), [2])
        self.assertEqual(v.pivot_lows([5, 4, 3, 3, 5], 2, 2), [])      # a tie is not a pivot (strict)
        self.assertEqual(v.pivot_lows([3, 4, 5, 6, 7], 2, 2), [])


class SpecialK(unittest.TestCase):
    def test_constant_growth_has_a_closed_form(self):
        g = 1.01
        c = [100 * g ** i for i in range(800)]
        sk = v.special_k(c)
        want = sum(w * 100 * (g ** r - 1) for r, _, w in v.SK_SPEC)
        self.assertTrue(np.isnan(sk[600]))                  # 530 + 195 - 1 = 724 bars needed
        self.assertAlmostEqual(sk[-1], want, places=6)

    def test_flat_price_is_zero(self):
        self.assertAlmostEqual(v.special_k([50.0] * 800)[-1], 0.0)


class Slope(unittest.TestCase):
    def test_the_line_through_all_twenty_values_decides_not_the_two_ends(self):
        up_ends_falling_line = [100.0] + [110.5 - 0.5 * (x + 1) for x in range(1, 20)]
        self.assertGreater(up_ends_falling_line[-1], up_ends_falling_line[0])
        self.assertEqual(v.slope_ok(up_ends_falling_line)[-1], 0.0)
        down_ends_rising_line = [100.0] + [89.5 + 0.5 * (x + 1) for x in range(1, 20)]
        self.assertLess(down_ends_rising_line[-1], down_ends_rising_line[0])
        self.assertEqual(v.slope_ok(down_ends_rising_line)[-1], 1.0)

    def test_flat_counts_and_twenty_values_are_needed(self):
        out = v.slope_ok([1000 / 3] * 25)
        self.assertTrue(np.isnan(out[:19]).all())
        self.assertTrue((out[19:] == 1.0).all())
        self.assertTrue(np.isnan(v.slope_ok([1.0] * 19)).all())
        self.assertTrue(np.isnan(v.slope_ok([float("nan")] + [1.0] * 19)[-1]))

    def test_the_first_answer_needs_219_closes(self):
        up = v.slope_ok(v.sma(np.linspace(100, 200, 230), 200))
        self.assertTrue(np.isnan(up[217]) and up[218] == 1.0)

    def test_same_answer_as_a_regression_on_random_walks(self):
        rng = np.random.default_rng(3)
        s = v.sma(100 + np.cumsum(rng.standard_normal(1500)), 200)
        got = v.slope_ok(s)
        for i in range(218, 1500):
            self.assertEqual(got[i] == 1.0, np.polyfit(range(20), s[i - 19:i + 1], 1)[0] >= 0, i)


class Monthly(unittest.TestCase):
    def days(self, start, n):
        out, d = [], start
        while len(out) < n:
            if d.weekday() < 5:
                out.append(d)
            d += timedelta(days=1)
        return out

    def test_only_completed_months_count(self):
        ds = self.days(D(2026, 1, 1), 110)                    # to ~ 3 June 2026
        bars = v.monthly_closes(ds, list(range(len(ds))))
        self.assertEqual([b["ym"] for b in bars], [(2026, m) for m in range(1, 7)])
        self.assertEqual([b["complete"] for b in bars], [True] * 5 + [False])

    def test_last_weekday_of_the_month_counts_as_closed(self):
        ds = [D(2026, 3, 30), D(2026, 3, 31)]
        self.assertTrue(v.monthly_closes(ds, [1, 2])[0]["complete"])

    def test_monthly_rsi_cross_is_dated_on_the_month_end(self):
        ds = self.days(D(2024, 1, 1), 22 * 44)
        # fall for 20 months then rise: the monthly RSI crosses above 50 some months into the rise
        px = [100 - 0.1 * i if i < 20 * 22 else 100 - 0.1 * 20 * 22 + 0.4 * (i - 20 * 22) for i in range(len(ds))]
        o = h = l = np.array(px)
        evs = v.spec_structural(ds, o, h, l, np.array(px))
        self.assertTrue(evs)
        last_of_month = {}
        for d in ds:
            last_of_month[(d.year, d.month)] = d
        for e in evs:
            self.assertEqual(e["day"], last_of_month[(e["day"].year, e["day"].month)])

    def test_monthly_history_warmup_triggers_in_short_candle_window_and_never_emits_warmup_months(self):
        # 4 completed months + 1 day in next month: too short alone. With 30 warm-up months the 14-month average of the
        # monthly RSI goes 49.98 ... 49.34, 50.80 (the same series as supabase/tests/45).
        ds = self.days(D(2026, 7, 1), 95)  # Jul..Nov 2026
        by_ym = {}
        for d in ds:
            by_ym[(d.year, d.month)] = d
        px = np.array([108.0 if d <= by_ym[(2026, 7)] else 107.0 if d <= by_ym[(2026, 8)] else 106.0 if d <= by_ym[(2026, 9)] else 150.0 for d in ds])
        self.assertEqual(v.spec_structural(ds, px, px, px, px), [])
        warmup = [dict(ym=D(2024 + (m // 12), (m % 12) + 1, 1), close=110 - (m // 2) * 0.2 + (4 if m % 2 else 0)) for m in range(30)]
        evs = v.spec_structural(ds, px, px, px, px, monthly_history=warmup)
        self.assertEqual([e["month"] for e in evs], ["2026-10"])
        self.assertEqual(evs[0]["day"], by_ym[(2026, 10)])
        self.assertAlmostEqual(evs[0]["rsi"], 50.80, places=2)


class SpecRules(unittest.TestCase):
    def test_bedrock_enters_when_both_conditions_turn_true_and_exits_below_the_swing_low(self):
        n = 330
        c = np.concatenate([np.linspace(120, 80, 230), np.linspace(80, 130, 60), np.linspace(130, 70, 40)])
        h, l, o = c + 1, c - 1, c.copy()
        days = [D(2024, 1, 1) + timedelta(days=i) for i in range(n)]
        evs = v.spec_bedrock(days, o, h, l, c)
        buys = [e for e in evs if e["type"] == "buy"]
        self.assertTrue(buys)
        s = v.sma(c, 200)
        for b in buys:                                       # each entry is the first bar the pair of conditions holds
            i = b["idx"]
            b_of = lambda j: np.polyfit(range(20), s[j - 19:j + 1], 1)[0]           # the least-squares slope, another way
            self.assertTrue(c[i] > s[i] and b_of(i) >= -1e-9)
            self.assertFalse(c[i - 1] > s[i - 1] and b_of(i - 1) >= -1e-9)
        exits = [e for e in evs if e["type"] == "exit"]
        for e in exits:
            self.assertLess(c[e["idx"]], e["level"])
            self.assertTrue(e["idx"] > e["entry_idx"])

    def test_phoenix_requires_both_lines_below_the_threshold(self):
        n = 900
        rng = np.random.default_rng(3)
        c = 100 * np.exp(np.cumsum(rng.normal(0, 0.01, n)))
        days = [D(2022, 1, 1) + timedelta(days=i) for i in range(n)]
        sk = v.special_k(c)
        for e in v.spec_phoenix(days, c, c, c, c, dict(v.DEFAULTS, sk_line=1e9)):   # no line: plain crosses
            i = e["idx"]
            self.assertTrue(sk[i] > e["signal"] and sk[i - 1] <= v.sk_signal(sk)[i - 1])
        for e in v.spec_phoenix(days, c, c, c, c):
            self.assertLess(e["sk"], -150)


class Matching(unittest.TestCase):
    def e(self, i):
        return dict(type="buy", idx=i, day=D(2026, 1, 1) + timedelta(days=i))

    def test_exact_first_then_nearest_within_tolerance(self):
        m = v.match([self.e(10), self.e(20), self.e(50)], [self.e(10), self.e(22), self.e(90)], 5)
        self.assertEqual([x[2] for x in m["pairs"]], [0, -2])
        self.assertEqual([x["idx"] for x in m["only_a"]], [50])
        self.assertEqual([x["idx"] for x in m["only_b"]], [90])

    def test_offset_sign_is_stored_minus_spec(self):
        self.assertEqual(v.match([self.e(13)], [self.e(10)], 5)["pairs"][0][2], 3)


class Candles(unittest.TestCase):
    def test_price_guard_substitution(self):
        rows = [dict(ts="t1", open=50, high=200, low=10, close=100)]
        flags = {"t1": dict(status="suspect", bad_open=True, bad_high=True, bad_low=True)}
        out, n = v.apply_checks(rows, flags)
        self.assertEqual((n, out[0]["open"], out[0]["high"], out[0]["low"]), (1, 100, 100, 100))
        out, n = v.apply_checks(rows, {"t1": dict(status="real", bad_open=True, bad_high=True, bad_low=True)})
        self.assertEqual((n, out[0]["high"]), (0, 200))

    def test_day_is_the_ist_day(self):
        self.assertEqual(v.to_day("2026-12-17T10:00:00+00:00"), D(2026, 12, 17))
        self.assertEqual(v.to_day("2026-12-17T10:15:00+00:00"), D(2026, 12, 17))

    def test_sanity_finds_bad_bars(self):
        days = [D(2026, 1, 1) + timedelta(days=i) for i in range(4)]
        data = dict(symbol="X", days=days, o=np.array([10, 10, 10, 10.0]), h=np.array([11, 9, 11, 21.0]),
                    l=np.array([9, 9, 9, 9.0]), c=np.array([10, 10, 10, 20.0]), flagged=0, substituted=0)
        out = v.sanity(None, data, days + [D(2026, 1, 9)], set())
        self.assertEqual(out["high_below_open_close"], 1)
        self.assertEqual(out["jumps_over_25pct_no_split"][0]["ratio"], 2.0)
        self.assertTrue(out["stale"])
        self.assertEqual(out["missing_sessions"], [])


# ------------------------------------------------------------------ the gate (ADR-087)
def walk(plan, seed):
    """Made-up daily candles (the same generator as supabase/tests/fixtures/make_pdf_rules_fixtures.py) on weekdays."""
    rng = np.random.default_rng(seed)
    px, c = 500.0, []
    for n, drift, noise in plan:
        for _ in range(n):
            px = max(px * (1 + drift + noise * rng.standard_normal()), 5.0)
            c.append(px)
    c = np.round(np.array(c), 2)
    o = np.round(np.concatenate([[c[0]], c[:-1]]) * (1 + 0.004 * rng.standard_normal(len(c))), 2)
    h = np.round(np.maximum(o, c) * (1 + np.abs(0.006 * rng.standard_normal(len(c)))), 2)
    l = np.round(np.minimum(o, c) * (1 - np.abs(0.006 * rng.standard_normal(len(c)))), 2)
    days, d = [], D(2018, 1, 1)
    while len(days) < len(c):
        if d.weekday() < 5:
            days.append(d)
        d += timedelta(days=1)
    return dict(symbol="GATE", days=days, o=o, h=h, l=l, c=c, flagged=0, substituted=0)


def stored_rows(events, start_id=1):
    """What the app would have stored for these expected events."""
    rows = []
    for k, e in enumerate(events):
        pay = dict(close=e["price"])
        if "stop" in e:
            pay["stop"] = e["stop"]
        if "pnl" in e:
            pay.update(exit_price=e["price"], pnl_pct=e["pnl"])
        if "entry_day" in e:                              # a Trend Strength exit names the buy it closes (migration 81)
            pay["entry_day"] = str(e["entry_day"])
        rows.append(dict(id=start_id + k, rule=e["rule"], type=e["type"], day=e["day"], payload=pay))
    return rows


DATA = walk([(300, 0.0025, 0.012), (110, -0.0085, 0.014)] * 3 + [(300, 0.0025, 0.012)], 11)
EVENTS = v.expected_events(DATA["days"], DATA["o"], DATA["h"], DATA["l"], DATA["c"])
CAL = list(DATA["days"])


def clone(data):
    return dict(data, o=data["o"].copy(), h=data["h"].copy(), l=data["l"].copy(), c=data["c"].copy())


class AppRules(unittest.TestCase):
    """The two rules the plain spec does not state, folded into the checker (migration 77)."""

    def test_trend_acceleration_still_alternates_buy_exit(self):
        # Supertrend flips alternate, so "one trade at a time" never removed a Trend Acceleration signal (ADR-089)
        seq = [e["type"] for e in EVENTS if e["rule"] == "supertrend_breakout"]
        self.assertGreater(len(seq), 3)
        for a, b in zip(seq, seq[1:]):
            self.assertNotEqual(a, b)
        self.assertEqual(seq[0], "buy")

    def test_trend_strength_trades_overlap_and_each_exit_names_its_own_buy(self):
        evs = [e for e in EVENTS if e["rule"] == "ma200_trend"]
        buys = {e["idx"]: e for e in evs if e["type"] == "buy"}
        exits = [e for e in evs if e["type"] == "exit"]
        self.assertGreater(len(exits), 3)
        for x in exits:
            b = buys[x["entry_idx"]]
            self.assertLess(b["idx"], x["idx"])
            self.assertLess(x["price"], b["stop"])                          # the first later close under ITS level
            self.assertTrue(all(DATA["c"][j] >= b["stop"] for j in range(b["idx"] + 1, x["idx"])))
            self.assertEqual(x["entry_day"], b["day"])
            self.assertEqual(x["pnl"], round((x["price"] / b["price"] - 1) * 100, 2))
        # one exit per buy at most, and a buy whose level never breaks stays open
        self.assertEqual(len({x["entry_idx"] for x in exits}), len(exits))
        # the old rule dropped any buy made while an earlier trade was open: on this fixture trades do overlap now
        spans = sorted((buys[x["entry_idx"]]["idx"], x["idx"]) for x in exits)
        self.assertTrue(any(b2 < x1 for (_, x1), (b2, _) in zip(spans, spans[1:])), "no two trades overlap in the fixture")

    def test_bedrock_buys_always_have_a_safety_level_and_exits_a_result(self):
        for e in EVENTS:
            if e["rule"] == "ma200_trend" and e["type"] == "buy":
                self.assertLess(e["stop"], e["price"] * 1.5)
                self.assertGreater(e["stop"], 0)
            if e["type"] == "exit":
                self.assertIn("pnl", e)

    def test_the_four_rules_all_fire_on_the_fixture(self):
        self.assertEqual({e["rule"] for e in EVENTS}, set(v.GATED))


class GateDecisions(unittest.TestCase):
    def judge(self, rows, data=DATA, nse=None):
        return v.judge_symbol(rows, data, CAL, set(), nse)

    def test_signals_the_recompute_agrees_with_are_ok(self):
        rows = stored_rows(EVENTS)
        out = self.judge(rows)
        self.assertEqual({s for s, _ in out.values()}, {"ok"})
        self.assertEqual(len(out), len(EVENTS))

    def test_a_signal_one_session_off_is_a_mismatch_that_names_the_real_day(self):
        rows = stored_rows(EVENTS)
        i = next(k for k, e in enumerate(EVENTS) if e["rule"] == "secular_trend")
        day = EVENTS[i]["day"]
        nxt = DATA["days"][DATA["days"].index(day) + 1]
        rows[i]["day"] = nxt
        rows[i]["payload"]["close"] = float(DATA["c"][DATA["days"].index(nxt)])
        status, note = self.judge(rows)[rows[i]["id"]]
        self.assertEqual(status, "mismatch")
        self.assertIn(str(day), note)

    def test_a_signal_the_recompute_does_not_have_is_a_mismatch(self):
        rows = stored_rows(EVENTS)
        extra = dict(id=999, rule="sma_trend", type="buy", day=DATA["days"][700], payload=dict(close=float(DATA["c"][700])))
        rows.append(extra)
        out = self.judge(rows)
        self.assertEqual(out[999][0], "mismatch")
        self.assertEqual(sum(1 for s, _ in out.values() if s != "ok"), 1)

    def test_a_price_more_than_a_hundredth_of_a_percent_off_is_a_mismatch(self):
        rows = stored_rows(EVENTS)
        e = next(r for r in rows if r["rule"] == "secular_trend")
        e["payload"]["close"] *= 1.0002
        self.assertEqual(self.judge(rows)[e["id"]][0], "mismatch")
        e["payload"]["close"] = e["payload"]["close"] / 1.0002 * 1.00005          # 0.005 % is inside the tolerance
        self.assertEqual(self.judge(rows)[e["id"]][0], "ok")

    def test_a_missing_price_is_a_mismatch(self):
        rows = stored_rows(EVENTS)
        rows[0]["payload"] = {}
        self.assertEqual(self.judge(rows)[rows[0]["id"]][0], "mismatch")

    def test_a_wrong_safety_level_or_result_is_a_mismatch(self):
        rows = stored_rows(EVENTS)
        buy = next(r for r in rows if r["rule"] == "ma200_trend" and r["type"] == "buy")
        buy["payload"]["stop"] *= 0.9
        self.assertEqual(self.judge(rows)[buy["id"]][0], "mismatch")
        rows = stored_rows(EVENTS)
        ex = next(r for r in rows if r["type"] == "exit")
        ex["payload"]["pnl_pct"] += 1
        self.assertEqual(self.judge(rows)[ex["id"]][0], "mismatch")

    def test_an_exit_is_withheld_with_the_buy_it_closes(self):
        rows = stored_rows(EVENTS)
        rule = "supertrend_breakout"
        buy = next(r for r in rows if r["rule"] == rule and r["type"] == "buy")
        ex = next(r for r in rows if r["rule"] == rule and r["type"] == "exit" and r["day"] > buy["day"])
        buy["payload"]["close"] *= 1.01                                  # the buy no longer matches
        out = self.judge(rows)
        self.assertEqual(out[buy["id"]][0], "mismatch")
        self.assertEqual(out[ex["id"]][0], "mismatch")
        self.assertIn("buy it closes", out[ex["id"]][1])

    def test_an_exit_with_no_stored_buy_is_not_ok(self):
        rows = stored_rows(EVENTS)
        first = next(r for r in rows if r["rule"] == "supertrend_breakout" and r["type"] == "buy")
        rows.remove(first)
        ex = next(r for r in rows if r["rule"] == "supertrend_breakout" and r["type"] == "exit")
        self.assertEqual(self.judge(rows)[ex["id"]][0], "mismatch")

    def test_a_bad_candle_behind_the_signal_is_data_suspect_even_when_the_signal_matches(self):
        rows = stored_rows(EVENTS)
        sig = next(r for r in rows if r["rule"] == "ma200_trend" and r["type"] == "buy")
        i = DATA["days"].index(sig["day"])
        for col, value, what in (("h", DATA["l"][i - 30] - 5.0, "a high below the low"), ("c", -1.0, "a negative close")):
            data = clone(DATA)
            data[col][i - 30] = value
            status, note = self.judge(rows, data)[sig["id"]]
            self.assertEqual(status, "data_suspect", what)
            self.assertTrue(note)

    def test_a_missing_session_a_duplicate_day_and_a_jump_are_data_suspect(self):
        rows = stored_rows(EVENTS)
        sig = next(r for r in rows if r["rule"] == "ma200_trend" and r["type"] == "buy")
        i = DATA["days"].index(sig["day"])
        cut = clone(DATA)                                                  # one session dropped from the stored candles
        for col in ("days", "o", "h", "l", "c"):
            cut[col] = np.delete(cut[col], i - 20) if col != "days" else cut[col][:i - 20] + cut[col][i - 19:]
        self.assertEqual(v.candle_problems(cut["days"], cut["o"], cut["h"], cut["l"], cut["c"], i - 100, i - 2, CAL, set())[0][2:9], "trading")
        dup = clone(DATA)
        dup["days"] = list(dup["days"])
        dup["days"][i - 5] = dup["days"][i - 6]
        self.assertIn("a day appears twice", v.candle_problems(dup["days"], dup["o"], dup["h"], dup["l"], dup["c"], i - 50, i, CAL, set()))
        jump = clone(DATA)
        jump["c"][i - 8] = jump["c"][i - 9] * 1.4
        probs = v.candle_problems(jump["days"], jump["o"], jump["h"], jump["l"], jump["c"], i - 50, i, CAL, set())
        self.assertTrue(any("one-day move" in p for p in probs))
        self.assertFalse(any("one-day move" in p for p in v.candle_problems(
            jump["days"], jump["o"], jump["h"], jump["l"], jump["c"], i - 50, i, CAL, {jump["days"][i - 8]})))   # a recorded split explains it

    def test_a_signal_on_a_day_with_no_candle_is_data_suspect(self):
        rows = stored_rows(EVENTS)
        rows[0]["day"] = D(2030, 1, 1)
        self.assertEqual(self.judge(rows)[rows[0]["id"]][0], "data_suspect")

    def test_a_newest_bar_that_differs_from_nse_holds_back_the_signal_on_it_only(self):
        # a buy on the newest session: cut the series right after one of Phoenix's crosses
        sig = next(e for e in reversed(EVENTS) if e["rule"] == "secular_trend")
        cut = DATA["days"].index(sig["day"]) + 1
        short = {k: (x[:cut] if k != "symbol" and k not in ("flagged", "substituted") else x) for k, x in DATA.items()}
        evs = v.expected_events(short["days"], short["o"], short["h"], short["l"], short["c"])
        rows = stored_rows(evs)
        last = [r for r in rows if r["day"] == short["days"][-1]]
        self.assertTrue(last)
        ok = v.judge_symbol(rows, short, CAL, set(), None)
        held = v.judge_symbol(rows, short, CAL, set(), "review")
        for r in rows:
            self.assertEqual(ok[r["id"]][0], "ok")
            self.assertEqual(held[r["id"]][0], "data_suspect" if r in last else "ok")
        self.assertIn("NSE", held[last[0]["id"]][1])


# Seed 14 has two Trend Strength trades whose safety levels break on the same close.
SAME = walk([(300, 0.0025, 0.012), (110, -0.0085, 0.014)] * 3 + [(300, 0.0025, 0.012)], 14)
SAME_EVENTS = v.expected_events(SAME["days"], SAME["o"], SAME["h"], SAME["l"], SAME["c"])


class OverlappingTrades(unittest.TestCase):
    """Trend Strength: each exit is judged with the buy it names, never with 'the buy before it' (ADR-089)."""

    def judge(self, rows, data=SAME):
        return v.judge_symbol(rows, data, list(data["days"]), set(), None)

    def test_two_exits_on_one_close_are_both_ok_and_pair_with_their_own_buys(self):
        twin = [e for e in SAME_EVENTS if e["rule"] == "ma200_trend" and e["type"] == "exit"]
        by_day = Counter(e["day"] for e in twin)
        day = next(d for d, n in by_day.items() if n > 1)
        pair = [e for e in twin if e["day"] == day]
        self.assertEqual(len({e["entry_day"] for e in pair}), 2)
        out = self.judge(stored_rows(SAME_EVENTS))
        self.assertEqual({s for s, _ in out.values()}, {"ok"})

    def test_an_exit_that_names_the_wrong_buy_is_a_mismatch(self):
        rows = stored_rows(SAME_EVENTS)
        x = next(r for r in rows if r["type"] == "exit" and r["rule"] == "ma200_trend")
        buys = [r for r in rows if r["type"] == "buy" and r["rule"] == "ma200_trend" and str(r["day"]) != x["payload"]["entry_day"]]
        x["payload"]["entry_day"] = str(buys[0]["day"])
        status, note = self.judge(rows)[x["id"]]
        self.assertEqual(status, "mismatch")
        self.assertIn("closing the buy of", note)

    def test_an_exit_that_names_no_buy_is_a_mismatch(self):
        rows = stored_rows(SAME_EVENTS)
        x = next(r for r in rows if r["type"] == "exit" and r["rule"] == "ma200_trend")
        del x["payload"]["entry_day"]
        status, note = self.judge(rows)[x["id"]]
        self.assertEqual(status, "mismatch")
        self.assertIn("does not name the buy", note)

    def test_an_exit_is_withheld_with_its_own_buy_even_when_a_later_buy_is_fine(self):
        rows = stored_rows(SAME_EVENTS)
        evs = [e for e in SAME_EVENTS if e["rule"] == "ma200_trend"]
        x = next(e for e in evs if e["type"] == "exit" and any(b["type"] == "buy" and e["entry_idx"] < b["idx"] < e["idx"] for b in evs))
        own = next(r for r in rows if r["rule"] == "ma200_trend" and r["type"] == "buy" and r["day"] == x["entry_day"])
        own["payload"]["close"] *= 1.01                                    # its own buy no longer matches ...
        out = self.judge(rows)
        self.assertEqual(out[own["id"]][0], "mismatch")
        xr = next(r for r in rows if r["rule"] == "ma200_trend" and r["type"] == "exit" and r["day"] == x["day"]
                  and r["payload"]["entry_day"] == str(x["entry_day"]))
        self.assertEqual(out[xr["id"]][0], "mismatch")                     # ... though the buy before the exit is fine
        self.assertIn("buy it closes", out[xr["id"]][1])

    def test_overlapping_trades_are_a_feature_of_the_fixture(self):
        evs = [e for e in SAME_EVENTS if e["rule"] == "ma200_trend"]
        opened = 0
        peak = 0
        for e in sorted(evs, key=lambda e: (e["idx"], e["type"] != "exit")):
            opened += 1 if e["type"] == "buy" else -1
            peak = max(peak, opened)
        self.assertGreaterEqual(peak, 2)


class FakeDb:
    """Just enough of eod.Rest for verify_recent: canned reads, recorded writes."""

    def __init__(self, data=DATA, rows=None, fail_on=None, live=("ma200_trend", "supertrend_breakout", "secular_trend", "sma_trend", "rsi_dip")):
        self.data, self.fail_on, self.live = data, fail_on, live
        self.rows = rows if rows is not None else stored_rows(EVENTS)
        for r in self.rows:
            r.setdefault("verify_status", None)
        self.writes: list = []
        self.calls: list = []
        self.researched: list = []

    def ts(self, d):
        return f"{d}T10:00:00+00:00"

    def get_all(self, path):
        self.calls.append(path)
        if self.fail_on and self.fail_on in path:
            raise RuntimeError("boom: " + path.split("?")[0])
        if path.startswith("rule_settings"):
            return [dict(key=k) for k in self.live]
        if path.startswith("market_candles") and "symbol=eq.NIFTY" in path:
            return [dict(ts=self.ts(d)) for d in self.data["days"]]
        if path.startswith("market_candles"):
            return [dict(ts=self.ts(d), open=o, high=h, low=l, close=c) for d, o, h, l, c in
                    zip(self.data["days"], self.data["o"], self.data["h"], self.data["l"], self.data["c"])]
        if path.startswith("candle_checks") or path.startswith("corporate_actions"):
            return []
        if path.startswith("trading_signals"):
            import re
            keys = re.search(r"strategy=in\.\(([^)]*)\)", path).group(1).split(",")
            want = [r for r in self.rows if r["rule"] in keys and ("verify_status=is.null" not in path or r["verify_status"] is None)]
            m = re.search(r"symbol=eq\.([^&]+)", path)
            if m and m.group(1) != "GATE":
                want = []
            m = re.search(r"generated_at=gte\.([^&]+)", path)
            if m:
                import urllib.parse
                since = datetime.fromisoformat(urllib.parse.unquote(m.group(1))).date()
                want = [r for r in want if r["day"] >= since]
            if "select=id,symbol,generated_at" not in path and "select=id,strategy" not in path:
                raise AssertionError(path)
            return [dict(id=r["id"], symbol="GATE", strategy=r["rule"], signal_type=r["type"], payload=r["payload"],
                         generated_at=f"{r['day']}T10:15:00+00:00") for r in want]
        raise AssertionError(path)

    def call(self, *a, **k):
        raise AssertionError("not expected: " + str(a))

    def rpc(self, fn, args=None):
        if fn == "svc_get_monthly_history":
            return getattr(self, "monthly_history", [])
        if fn == "svc_set_signal_verification":
            if self.fail_on == "write":
                raise RuntimeError("write refused")
            self.writes.append(args["p_rows"])
        elif fn == "svc_refresh_research":
            self.researched.append(args["p_symbols"])
        return None


class GateRun(unittest.TestCase):
    def run_gate(self, db, **kw):
        logs: list[str] = []
        res = v.verify_recent(db, days=10_000, use_nse=False, log=logs.append, **kw)
        return res, logs

    def test_a_clean_run_writes_ok_for_every_signal(self):
        db = FakeDb()
        res, _ = self.run_gate(db)
        self.assertTrue(res["ok"])
        sent = [r for batch in db.writes for r in batch]
        self.assertEqual(len(sent), len(EVENTS))
        self.assertEqual({r["status"] for r in sent}, {"ok"})
        self.assertEqual(res["written"], len(EVENTS))

    def test_every_unchecked_signal_is_swept_whatever_its_age(self):
        # days=1: the old gate looked only at the last session and left the rest of a new top-500 stock's history unchecked
        db = FakeDb()
        logs: list[str] = []
        res = v.verify_recent(db, days=1, use_nse=False, log=logs.append)
        self.assertTrue(res["ok"])
        self.assertEqual(res["written"], len(EVENTS))
        self.assertEqual(res["counts"]["ok"], len(EVENTS))
        self.assertEqual(db.researched, [["GATE"]])                  # old signals: their notes are rebuilt too

    def test_a_recheck_looks_back_days_sessions_or_everything(self):
        rows = stored_rows(EVENTS)
        for r in rows:
            r["verify_status"] = "ok"
        recent = v.verify_recent(FakeDb(rows=rows), days=100, recheck=True, use_nse=False, log=lambda _: None)
        allofit = v.verify_recent(FakeDb(rows=stored_rows(EVENTS)), days=100, recheck=True, everything=True, use_nse=False, log=lambda _: None)
        self.assertLess(recent["counts"].total(), len(EVENTS))
        self.assertEqual(allofit["counts"].total(), len(EVENTS))

    def test_verify_symbols_rechecks_a_stocks_whole_history_and_nothing_else(self):
        rows = stored_rows(EVENTS)
        for r in rows:
            r["verify_status"] = "ok"                                # already judged: still judged again
        db = FakeDb(rows=rows)
        res = v.verify_symbols(db, ["GATE"], write=True, log=lambda _: None)
        self.assertTrue(res["ok"])
        self.assertEqual(res["counts"]["ok"], len(EVENTS))
        self.assertEqual(sum(len(b) for b in db.writes), len(EVENTS))
        db2 = FakeDb(rows=stored_rows(EVENTS))
        other = v.verify_symbols(db2, ["OTHER"], write=True, log=lambda _: None)
        self.assertTrue(other["ok"])
        self.assertEqual(db2.writes, [])
        dry = FakeDb(rows=stored_rows(EVENTS))
        self.assertTrue(v.verify_symbols(dry, ["GATE"], write=False, log=lambda _: None)["ok"])
        self.assertEqual(dry.writes, [])

    def test_a_dry_run_writes_nothing(self):
        db = FakeDb()
        res, logs = self.run_gate(db, write=False)
        self.assertTrue(res["ok"])
        self.assertEqual(db.writes, [])
        self.assertTrue(any("dry run" in x for x in logs))

    def test_a_shifted_signal_is_written_as_a_mismatch_and_listed(self):
        rows = stored_rows(EVENTS)
        r = next(r for r in rows if r["rule"] == "secular_trend")
        r["day"] = DATA["days"][DATA["days"].index(r["day"]) + 1]
        res, _ = self.run_gate(FakeDb(rows=rows), write=False)
        self.assertEqual(res["counts"]["mismatch"], 1)
        self.assertEqual(res["withheld"][0]["rule"], "secular_trend")
        self.assertEqual(res["withheld"][0]["status"], "mismatch")

    def test_already_judged_signals_are_left_alone_unless_rechecked(self):
        rows = stored_rows(EVENTS)
        for r in rows:
            r["verify_status"] = "ok"
        res, _ = self.run_gate(FakeDb(rows=rows))
        self.assertTrue(res["ok"])
        self.assertEqual(res["counts"].total(), 0)
        db = FakeDb(rows=stored_rows(EVENTS))
        for r in db.rows:
            r["verify_status"] = "ok"
        res, _ = self.run_gate(db, recheck=True)
        self.assertEqual(res["counts"]["ok"], len(EVENTS))

    def test_any_read_error_marks_nothing_ok_and_fails(self):
        for where in ("corporate_actions", "candle_checks", "rule_settings"):
            db = FakeDb(fail_on=where)
            res, logs = self.run_gate(db)
            self.assertFalse(res["ok"], where)
            self.assertEqual(db.writes, [], where)
            self.assertTrue(res["errors"])
            self.assertTrue(any("nothing was marked ok" in x for x in logs))

    def test_a_write_error_fails_the_run(self):
        res, logs = self.run_gate(FakeDb(fail_on="write"))
        self.assertFalse(res["ok"])
        self.assertEqual(res["written"], 0)
        self.assertTrue(any("FAILED while writing" in x for x in logs))

    def test_no_calendar_is_an_error_not_a_pass(self):
        db = FakeDb()
        db.data = dict(DATA, days=[])
        res, _ = self.run_gate(db)
        self.assertFalse(res["ok"])
        self.assertEqual(db.writes, [])

    def test_a_live_rule_without_a_recompute_is_named_and_stays_hidden(self):
        db = FakeDb(live=("ma200_trend", "kk_dip"))
        res, logs = self.run_gate(db, write=False)
        self.assertTrue(res["ok"])
        self.assertTrue(any("kk_dip is live but has no recompute" in x for x in logs))
        self.assertTrue(res["counts"]["ok"] > 0)
        self.assertEqual(sum(res["counts"].values()), sum(1 for e in EVENTS if e["rule"] == "ma200_trend"))


class RealMoves(unittest.TestCase):
    """A 25 %+ day is a data error unless NSE's own file shows it as traded."""

    def ask(self, raw, closes=(604.5, 452.2)):
        from nse_days import Raw
        days = [date(2024, 6, 3), date(2024, 6, 4)]
        data = dict(days=days, c=list(closes))
        return v.confirmed_moves({"X": (data, set(), [])}, fetch=lambda d: {"X": Raw(*raw)}, changes={}, log=lambda *a: None)

    def test_a_crash_that_opened_near_the_last_close_is_real(self):
        self.assertEqual(self.ask((594.0, 594.0, 446.0, 452.2, 604.5, 1)), {"X": {date(2024, 6, 4)}})

    def test_an_unrecorded_split_is_not(self):
        self.assertEqual(self.ask((455.0, 460.0, 446.0, 452.2, 604.5, 1)), {})

    def test_a_move_only_our_prices_show_is_not(self):
        self.assertEqual(self.ask((594.0, 610.0, 590.0, 600.0, 604.5, 1)), {})

    def test_nse_out_of_reach_confirms_nothing(self):
        def down(_d):
            raise OSError("no route")
        data = dict(days=[date(2024, 6, 3), date(2024, 6, 4)], c=[604.5, 452.2])
        self.assertEqual(v.confirmed_moves({"X": (data, set(), [])}, fetch=down, changes={}, log=lambda *a: None), {})


if __name__ == "__main__":
    unittest.main()
