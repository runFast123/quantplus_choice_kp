"""python -m unittest test_feed   (no kit, no network)"""

import json
import os
import tempfile
import unittest
from io import BytesIO
from unittest import mock

import pandas as pd

import feed

CAL = ["2026-08-20", "2026-08-21", "2026-08-24"]


def frame(*rows):
    """(day, open, close, split, dividend) as Yahoo sends them."""
    return pd.DataFrame([dict(Open=o, Close=c, Volume=10, **{"Stock Splits": s, "Dividends": d}) for _, o, c, s, d in rows],
                        index=pd.to_datetime([r[0] for r in rows]))


def base(**pack):
    index = dict(v=1, snapshot="x", first=CAL[0], asOf=CAL[-1], calendar=CAL, coverage=[], audit={},
                 stocks=[dict(symbol="AAA", name="A", code=1, first=CAL[0], last=CAL[-1], signals=1, missing=0, unresolved=0, toReview=0)])
    p = dict(v=1, symbol="AAA", code=1, **{"from": 0}, o=[99, 100, 101], c=[100, 101, 102], actions=[], issues=[], ranks={},
             cycles=[dict(signalDate="2026-08-20", status="open")])
    return index, {"AAA": {**p, **pack}}


class NseList(unittest.TestCase):
    def test_amounts(self):
        for text, v in (("Special Dividend Rs -10 Per Share/Interim Dividend Rs - 26 Per Share", 36), ("Dividend Rs- 7 Per Share", 7),
                        ("Dividend-Rs.8.50 Per Share (Including Special Dividend Of Rs.2/- Per Share).", 8.5), ("Interim Dividend", None),
                        ("Interim Dividend - Re 0.75 Per Share", 0.75)):
            self.assertEqual(feed.amounts(text), v, text)

    def test_one_day_can_hold_a_bonus_and_a_dividend_and_a_repeated_line_counts_once(self):
        got = feed.nse_events([dict(exDate="2018-05-31", purpose="Bonus 1:1 /Dividend- Rs 29 Per Share")] * 2
                              + [dict(exDate="2025-04-07", purpose="Demerger"), dict(exDate="2025-11-17", purpose="Rights 3:25 @ Premium Rs 1799/-")])
        self.assertEqual(got, dict(dividend={"2018-05-31": 29}, shares={"2018-05-31": 2}, other={"2025-04-07": "demerger", "2025-11-17": "rights"}))


class AsTraded(unittest.TestCase):
    def test_a_later_split_is_undone(self):
        rows, events = feed.as_traded(frame(("2026-08-25", 50, 51, 0, 2), ("2026-08-26", 52, 53, 2, 0)), "2026-08-24", "2026-08-26")
        self.assertEqual(rows, {"2026-08-25": (100, 102), "2026-08-26": (52, 53)})
        self.assertEqual(events, [("2026-08-25", "dividend", 4), ("2026-08-26", "split", 2)])

    def test_a_split_after_the_last_session_has_already_rewritten_the_days_before(self):
        rows, events = feed.as_traded(frame(("2026-08-25", 50, 51, 0, 2), ("2026-08-26", 52, 53, 20, 0)), "2026-08-24", "2026-08-25")
        self.assertEqual((rows, events), ({"2026-08-25": (1000, 1020)}, [("2026-08-25", "dividend", 40)]))

    def test_nothing_from_the_kits_days_or_after_the_last_session(self):
        rows, events = feed.as_traded(frame(("2026-08-24", 1, 1, 0, 9), ("2026-08-25", 5, 5, 0, 0), ("2026-08-26", 6, 6, 0, 9)), "2026-08-24", "2026-08-25")
        self.assertEqual((rows, events), ({"2026-08-25": (5, 5)}, []))
        self.assertEqual(feed.as_traded(None, "a", "b"), ({}, []))


class Extend(unittest.TestCase):
    F = frame(("2026-08-25", 103, 104, 0, 5), ("2026-08-26", 105, 106, 0, 0))

    def run_it(self, nse=None, f=None, signals=None, **pack):
        index, packs = base(**pack)
        return feed.extend(index, packs, {"AAA": self.F if f is None else f}, nse if nse is not None else {"AAA": [dict(exDate="2026-08-25", purpose="Dividend Rs 5 Per Share")]},
                           "2026-08-26", signals)

    def test_adds_the_new_days_and_agrees_with_nse(self):
        index, packs, flags = self.run_it()
        self.assertEqual((index["asOf"], index["calendar"][-2:], index["feed"]), ("2026-08-26", ["2026-08-25", "2026-08-26"], dict(kitAsOf="2026-08-24", signalsTo="2026-08-24", toCheck=0)))
        self.assertEqual((packs["AAA"]["o"][-2:], packs["AAA"]["c"]), ([103, 105], [100, 101, 102, 104, 106]))
        self.assertEqual(packs["AAA"]["actions"], [dict(date="2026-08-25", kind="dividend", value=5, feed=True)])
        self.assertEqual((flags, packs["AAA"]["issues"]), ([], []))

    def test_nses_files_settle_the_prices_and_add_a_weekend_session(self):
        index, packs = base()
        said = []
        index, packs, flags = feed.extend(index, packs, {"AAA": self.F}, {"AAA": [dict(exDate="2026-08-25", purpose="Dividend Rs 5 Per Share")]}, "2026-08-26", None,
                                          {"2026-08-24": {"AAA": (1, 1)}, "2026-08-25": {"AAA": (103, 104)}, "2026-08-26": {"AAA": (107, 108)}, "2026-08-27": {"AAA": (1, 1)}}, said.append)
        self.assertEqual((packs["AAA"]["o"][-2:], packs["AAA"]["c"]), ([103, 107], [100, 101, 102, 104, 108]))
        self.assertEqual(said, ["feed: NSE's files changed 1 of Yahoo's closes and added 0"])
        got = {"AAA": ({}, [])}
        self.assertEqual((feed.settle(got, {"2026-11-08": {"AAA": (5, 6)}}), got["AAA"][0]), ((0, 1), {"2026-11-08": (5, 6)}))

    def test_official_uses_the_symbol_of_the_day_and_skips_holidays(self):
        from nse_days import Raw
        files = {"2026-08-25": {"OLD": Raw(5, 7, 4, 6, 5, 1)}, "2026-08-27": {"AAA": Raw(8, 9, 7, 8.5, 6, 1)}}
        got = feed.official(["AAA"], "2026-08-24", "2026-08-27", lambda d: files.get(d.isoformat()), {"AAA": [(feed.date(2026, 8, 26), "OLD")]})
        self.assertEqual(got, {"2026-08-25": {"AAA": (5, 6)}, "2026-08-27": {"AAA": (8, 8.5)}})

    def test_a_split_and_a_bonus_on_one_day_are_both_counted(self):
        """BOSCHLTD, 23 Dec 2026: Yahoo reported 5 and divided its earlier prices by 20."""
        f = frame(("2026-08-25", 5.1, 5.2, 0, 0.25), ("2026-08-26", 5.3, 5.4, 5, 0))
        nse = {"AAA": [dict(exDate="2026-08-25", purpose="Dividend Rs 5 Per Share"), dict(exDate="2026-08-26", purpose="Bonus 3:1"),
                       dict(exDate="2026-08-26", purpose="Face Value Split From Rs 10 To Rs 2")]}
        run = lambda traded: feed.extend(*base(), {"AAA": f}, nse, "2026-08-26", None, {"2026-08-25": {"AAA": (102, traded)}, "2026-08-26": {"AAA": (5.3, 5.4)}}, lambda *_: None)
        _, packs, flags = run(104)
        self.assertEqual(packs["AAA"]["actions"], [dict(date="2026-08-25", kind="dividend", value=5, feed=True), dict(date="2026-08-26", kind="split", value=20, feed=True)])
        self.assertEqual((packs["AAA"]["c"][-2:], flags), ([104, 5.4], []))
        _, packs, _ = run(26)                                         # an ordinary split of 5: nothing more to explain
        self.assertEqual(packs["AAA"]["actions"][-1]["value"], 5)
        _, packs, _ = run(33)                                         # 1.27 beyond it: a rights issue or demerger, not shares
        self.assertEqual(packs["AAA"]["actions"][-1]["value"], 5)

    def test_a_renamed_stock_is_followed(self):
        from nse_days import Raw
        ch = {"NEW": [(feed.date(2026, 8, 26), "AAA")]}
        files = {"2026-08-25": {"AAA": Raw(5, 7, 4, 6, 5, 1)}, "2026-08-27": {"NEW": Raw(8, 9, 7, 8.5, 6, 1)}}
        self.assertEqual(feed.official(["AAA"], "2026-08-24", "2026-08-27", lambda d: files.get(d.isoformat()), ch), {"2026-08-25": {"AAA": (5, 6)}, "2026-08-27": {"AAA": (8, 8.5)}})
        self.assertEqual([feed.renamed("AAA", feed.date(2026, 8, d), ch) for d in (25, 26)], ["AAA", "NEW"])

    def test_running_on_its_own_result_changes_nothing(self):
        index, packs, _ = self.run_it(signals={"AAA": ["2026-08-25"]})
        again = feed.extend(index, packs, {"AAA": self.F}, {"AAA": [dict(exDate="2026-08-25", purpose="Dividend Rs 5 Per Share")]}, "2026-08-26", {"AAA": ["2026-08-25"]})
        self.assertEqual(feed.snapshot(*again[:2])[0], feed.snapshot(index, packs)[0])

    def test_a_dividend_the_kit_already_announced_is_paid_once(self):
        _, packs, flags = self.run_it(actions=[dict(date="2026-08-25", kind="dividend", value=5)])
        self.assertEqual(packs["AAA"]["actions"], [dict(date="2026-08-25", kind="dividend", value=5)])
        self.assertEqual(flags, [])

    def test_disagreements_are_flagged_and_noted_on_the_stock(self):
        _, packs, flags = self.run_it(nse={"AAA": [dict(exDate="2026-08-25", purpose="Dividend Rs 4 Per Share"), dict(exDate="2026-08-26", purpose="Bonus 1:1")]})
        self.assertEqual([(f["kind"], f["ours"], f["nse"]) for f in flags], [("dividend", 5, 4), ("split or bonus", None, 2)])
        self.assertEqual([i["what"] for i in packs["AAA"]["issues"]], ["review", "review"])
        _, _, flags = self.run_it(nse={})
        self.assertEqual(flags[0]["why"], "NSE's list did not answer")

    def test_a_demerger_is_noted_and_a_big_unexplained_move_flagged(self):
        half = frame(("2026-08-25", 50, 51, 0, 0), ("2026-08-26", 52, 53, 0, 0))
        _, packs, flags = self.run_it(f=half, nse={"AAA": [dict(exDate="2026-08-25", purpose="Demerger")]})
        self.assertEqual((flags, [i["what"] for i in packs["AAA"]["issues"]]), ([], ["demerger"]))
        _, packs, flags = self.run_it(f=half, nse={"AAA": [dict(exDate="2020-01-01", purpose="Annual General Meeting")]})
        self.assertEqual((flags[0]["kind"], [i["what"] for i in packs["AAA"]["issues"]]), ("price", ["unresolved"]))
        _, _, flags = self.run_it(f=frame(("2026-08-25", 98, 60, 0, 0)), nse={"AAA": [dict(exDate="2020-01-01", purpose="Annual General Meeting")]})
        self.assertEqual(flags, [])                                   # opened near the last close: a real fall

    def test_a_night_without_nses_answer_keeps_the_earlier_notes(self):
        half = frame(("2026-08-25", 50, 51, 0, 0), ("2026-08-26", 52, 53, 0, 0))
        index, packs, _ = self.run_it(f=half, nse={"AAA": [dict(exDate="2026-08-25", purpose="Demerger")]})
        _, again, flags = feed.extend(index, packs, {"AAA": half}, {}, "2026-08-26")
        self.assertIn(dict(date="2026-08-25", what="demerger", feed=True), again["AAA"]["issues"])

    def test_the_owners_new_signals(self):
        index, packs, _ = self.run_it(signals={"AAA": ["2026-08-25"]})
        c = packs["AAA"]["cycles"][-1]
        self.assertEqual((c["signalDate"], c["entryDate"], c["status"], index["feed"]["signalsTo"], index["stocks"][0]["signals"]),
                         ("2026-08-25", "2026-08-26", "unmeasurable", "2026-08-25", 2))


class AskNse(unittest.TestCase):
    """NSE's list refused every request of the first scheduled run (23 Dec 2026) and answered an hour later."""

    def ask(self, refuse):
        from nse_check import NseUnreachable
        asked, slept = [], []

        class Client:
            def call(self, _, args):
                asked.append(args["symbol"])
                if refuse(args["symbol"], len(slept)):
                    raise NseUnreachable("tools/call: HTTP 403")
                return {"actions": [{"symbol": args["symbol"]}]}
        names = [f"S{i:02}" for i in range(20)]
        return feed.ask_nse(names, "2005-01-01", "2026-12-23", Client, lambda *_: None, slept.append), asked, slept

    def test_a_closed_list_is_left_alone_and_asked_again(self):
        got, asked, slept = self.ask(lambda s, waits: waits == 0)
        self.assertEqual((len(got), slept, len(asked)), (20, [600], 25))

    def test_a_refusal_half_way_goes_on_from_the_first_one_refused(self):
        got, asked, slept = self.ask(lambda s, waits: s >= "S10" and waits == 0)
        self.assertEqual((len(got), slept, asked[14:16]), (20, [600], ["S14", "S10"]))

    def test_it_gives_up_after_the_last_wait_without_asking_for_the_rest(self):
        got, asked, slept = self.ask(lambda s, waits: True)
        self.assertEqual((got, slept, len(asked)), ({}, [600, 900], 15))

    def test_the_daily_files_are_asked_for_again_too(self):
        tries, slept = [], []

        def ask():
            tries.append(1)
            if len(tries) < 3:
                raise OSError("HTTP Error 403: Forbidden")
            return {"day": 1}
        self.assertEqual((feed.patiently(ask, lambda *_: None, slept.append), slept), ({"day": 1}, [600, 900]))
        self.assertIsNone(feed.patiently(mock.Mock(side_effect=OSError("403")), lambda *_: None, lambda _: None))

    def test_a_kept_file_is_not_asked_for_again_unless_it_was_empty_and_recent(self):
        from pathlib import Path
        asked = []

        def get(path):
            asked.append(path[-12:-4])
            return None if path.endswith(("25122026.csv", "02122026.csv")) else "SYMBOL"
        with tempfile.TemporaryDirectory() as d, mock.patch("nse_days.get", get), mock.patch("nse_days.parse_day", lambda t, _: t and {}):
            for _ in range(2):
                feed.official(["AAA"], "2026-12-01", "2026-12-26", changes={}, cache=Path(d))
        self.assertEqual((asked.count("02122026"), asked.count("24122026"), asked.count("25122026"), len(asked)), (1, 1, 2, 26))

    def test_one_stock_it_never_answers_for_costs_no_wait(self):
        got, _, slept = self.ask(lambda s, waits: s == "S07")
        self.assertEqual((len(got), slept), (19, []))


class Files(unittest.TestCase):
    def test_signals_file(self):
        with tempfile.TemporaryDirectory() as t:
            p = os.path.join(t, "s.csv")
            with open(p, "w") as f:
                f.write("symbol,signal_date\naaa,2026-09-01\nAAA,2026-09-01\n")
            self.assertEqual(feed.read_signals(p, {"AAA"}), {"AAA": ["2026-09-01"]})
            self.assertRaises(SystemExit, feed.read_signals, p, {"BBB"})

    def test_prune_keeps_the_new_snapshot_and_the_one_before(self):
        sent = []

        def call(req, timeout):
            body = json.loads(req.data)
            sent.append((req.method, body))
            if req.method == "DELETE":
                return BytesIO(b"[]")
            top = [dict(name=n) for n in ("current.json", "2026-08-24-aaaaaaaaaa", "2026-12-21-bbbbbbbbbb", "2026-12-22-cccccccccc")]
            return BytesIO(json.dumps(top if body["prefix"] == "" else [dict(name="AAA.json.gz")]).encode())

        with mock.patch.object(feed, "env", lambda n: "https://x"):
            feed.prune({"2026-12-21-bbbbbbbbbb", "2026-12-22-cccccccccc"}, call, log=lambda *a: None)
        gone = [b["prefixes"] for m, b in sent if m == "DELETE"]
        self.assertEqual(gone, [["2026-08-24-aaaaaaaaaa/index.json.gz", "2026-08-24-aaaaaaaaaa/s/AAA.json.gz"]])


if __name__ == "__main__":
    unittest.main()
