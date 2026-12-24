# Changelog

All notable changes. Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Newest first.
**Every change adds a line under _Unreleased_** — what changed, why, and where. Agents: read this before
building something; it may already exist (then check `docs/CODEMAP.md`).
## [Unreleased]

### Added — a new video on the landing page, and a clearer page around it (ADR-101, 24 Dec 2026)
- **"Watch it in 30 seconds."** after the brokers strip: the close, four rules reading every stock, two real past signals on Titan (one down 5.52%,
  the next up 16.42%), the same two rows in its trade log, QuantGrowth on a made-up price, the sign-up. 1080p, silent, a wide cut and a taller one
  for phones. It replaces the video taken down on 23 Dec, which drew the averages behind the signals; this one shows no indicator (ADR-097).
- `web/scripts/tour/` draws it frame by frame from `film.html` in the site's own fonts (`render.mjs`, needs ffmpeg); `ProductVideo` plays it only on
  screen, loads nothing before that and only the cut for the visitor's screen, and never plays by itself with reduce motion. e2e in `public.spec.ts`.
- **What's inside:** the six cards follow the app of today: signals on the chart and QuantGrowth are new, miniatures look like the app
  (`feature-grid.tsx`, `mini-candles.tsx`). "How it works" uses real-looking candles and a signal card, with less empty space.
- **Phones:** 1,400 px shorter with the video in; trust points and "Read more" two to a row (`MorePages` on the other public pages too).
- Removed the unused `MoneyRace`; its `useReducedMotion` is now `lib/use-reduced-motion.ts`.

### Fixed — QuantGrowth's feed waits when NSE's list refuses (24 Dec 2026)
- The first scheduled run (23 Dec) got HTTP 403 for all 500 stocks and rightly stored nothing; the price run an hour later was answered. The feed
  now stops after five refusals in a row, waits 10 and then 15 minutes, and goes on from the first stock refused (`feed.py` `ask_nse`).
- Its second try was refused by NSE's archive of daily files instead: every run fetched all 80 or so since August. They are kept between runs now
  (`actions/cache`, `--day-cache`), two are asked for at a time, and a refusal is waited out the same way (`patiently`).

- **Fixed:** a split and a bonus on one day (BOSCHLTD, 23 Dec: x5 and x4) counted as Yahoo's x5 only, so a holding would have looked four times too
  small. The factor is measured from NSE's traded prices (`true_split`, `eod.second_split`). Caught by the check after the update, 24 Dec; the data
  before it was put back within minutes. Renamed stocks (HEG to HEGAM, ICICIPRULI to ICICILIFE) are followed (`renamed`).

### Added — QuantGrowth shows each signal on the stock's chart (ADR-100, 23 Dec 2026; live since 23 Dec)
- **"Signals on the chart"** under the answer: pick a chosen stock, see its price over the plan with a ▲ on every bullish signal (one the plan
  bought and one it had no money for look different), candles like the Markets page where the site has them and closing prices before. Picking a
  signal shows what followed it and what the plan bought; "See on chart" in the Signals tab does the same.
- `POST /api/wealth/chart`, `lib/wealth-prices.ts`, `lib/wealth-chart-view.ts`, `components/wealth/signal-chart.tsx`, tests for each.

### Fixed — a split on a stock with repaired days (23 Dec 2026)
- **BOSCHLTD, 23 Dec:** split (x5) and bonus (x4) on one day. Yahoo reported x5 and moved its prices by x20, and the split was recorded after
  the prices were written, so eight repaired days stayed 20 times too high. The signal gate withheld all its signals, so members saw none of
  the false ones. No holding was changed. The only stock affected.
- `pipelines/eod/eod.py`: splits are recorded before the prices; `measured_factors` stores the factor the prices really moved by when a second
  split or bonus explains it; `restate_repaired_days` writes the repaired days again after a rescale (Yahoo sends no bar for a weekend session);
  `whole_history_moved` no longer takes one revised close for a new scale (SANGANI). Tests in `test_eod.py`.
- **An admin sync with today's unfinished prices** updates the charts only: no signals, notes or messages (`eod-sync.ts`). It is off by default.

### Changed — QuantGrowth, private rules, and prices that match NSE (ADR-097, 098, 099, 23 Dec 2026)
- **Wealth Creation is now QuantGrowth** everywhere it shows: `/app/quantgrowth` (the old address redirects), menu, title, downloads.
- **The rules are private (ADR-097).** No page members or the public see says how a rule works; the five blog posts and the landing page's tour
  video (it drew the averages behind the signals) are gone, `/blog/*` redirects to `/method`. Migration 86 also takes the details out of the
  database: a live rule's signal keeps its prices, dates and result only, and `signal_conditions` / `signal_check_models` are for platform
  admins. `strategy-privacy` unit and browser tests keep it so. An exit message says "It closed its trade", not why.
- **Signals checked against an independent rebuild from the rule document on NSE's own daily files.** Differences came from prices, not the rules:
  seven weekend sessions Yahoo never has, rights issues and demergers it did not adjust, and real spikes the price guard set aside.
- **`pipelines/eod/nse_days.py` (ADR-098):** the evening run now adds a session Yahoo lacks from NSE's file, marks set-aside prices NSE shows as
  real, and re-fetches a stock whose history Yahoo rescaled without a split. `--rebuild` / `--apply` repair a stock's history. The signal gate
  accepts a 25 %+ day NSE shows as traded (RECLTD, INDUSINDBK, POLICYBZR, OFSS were withheld).
- **`pipelines/wealth/feed.py` (ADR-099):** QuantGrowth's prices, dividends, splits and bonuses after the kit's last day, from Yahoo, checked
  against NSE's list; every new open and close is NSE's own (Yahoo rewrites prices the day of a split and has no weekend sessions). It can't make signals: they end 24 Aug 2026 until the owner sends more (`--signals`), and the page says so.
- **Fixed:** correcting a trade closed the form over the old figures until the page caught up, up to 13 seconds on a slow database moment.
  It now says "Saving…" and closes together with the new figures (`EditTrade`).
- **Fixed:** PTC Industries was listed as PTC (PTC India) in QuantGrowth's stock list; it is PTCIL.
- **Live since 23 Dec:** the site and migration 86 (15,314 signals cleaned, no date or price changed). `44_signal_gate` now counts only its own
  rows, so it passes on the live project; `42_pdf_rules` still times out there while loading its fixture, `03` needs calm TCS news.
- **Prices repaired live, 23 Dec (ADR-098):** 21,101 bars from NSE's files (6,288 corrected, 14,813 added), 1,314 of 1,402 set-aside days marked real, the
  four rules rebuilt: 15,729 signals, 15,683 confirmed, 46 withheld (was 176). Compared with the independent rebuild: 0 false, 0 missed in all
  four rules. The landing page's trade snapshot is refreshed (`trade-field-data.ts`). The chart test's pointer sweep is finer than a candle.
- **QuantGrowth's data refreshed live, 23 Dec** (snapshot `2026-12-22-3fac9a1043`, the one before kept): prices to 22 Dec, 3,490 sampled opens and closes
  equal NSE's, PTCIL fixed. **Open to every member since 23 Dec, 14:36 IST** (`page_settings` wealth = live, set by
  SQL with an audit row; Platform admin → Strategies → Pages hides it again).
- **QuantGrowth's feed runs by itself** on weekdays from 18:10 IST since 23 Dec (`quantgrowth-feed.yml`). It keeps the newest two snapshots.
- **Fixed:** the notes on a stock in QuantGrowth's "Data notes" were cut off at the table's edge; they wrap now.

### Fixed — a deploy from this computer no longer uploads private local files (22 Dec 2026)
- `.vercelignore` now also leaves out root-level archives, documents, data files and the folders the build does not use. `vercel deploy` had
  sent them with the source (never served by the site; the source view needs a login to the Vercel project). PLAYBOOK §Q.

### Added — the Wealth Creation page (ADR-096, 22 Dec 2026; live for platform admins since 22 Dec)
- `/app/wealth`: pick stocks and a monthly amount; the page shows how investing on their bullish signals and holding would have gone,
  with the stock ledger, what followed every signal, instalments, reserve and dividends, a comparison with a fund's file, data notes
  and seven downloads. Hidden from members until a platform admin turns it on (Platform admin → Strategies → Pages).
- The owner's prices and signals stay on the server: a private Storage bucket, read only by `server/privileged/wealth.ts`; the browser
  gets one run's results from `POST /api/wealth` (60 runs in 10 minutes per member).
- Migration 85 (`page_settings`, `set_page_status`, bucket `wealth-data`), `lib/wealth-report.ts`, `components/wealth/`,
  `pipelines/wealth/load_kit.py`, tests `50_wealth_page.sql`, `wealth-report.test.mts`, `test_load_kit.py`, `e2e/wealth.spec.ts`.
- **Fixed in the engine:** with dividend reinvesting off, a dividend whose ex-date was not a trading day was still reinvested.
- **Checked against the owner's exports:** both reference portfolios, every cell of the stock ledger and the stock summary equal; all
  500 stocks run alone pass the ledger's own controls.
- **Checks:** DB harness (51 test files), unit 361, loader tests, typecheck, ESLint, build and the full e2e suite pass; a member gets no menu
  entry, page or data while it is hidden.
- **To go live:** push and deploy, `npm run migrate`, `load_kit.py KIT --upload`, look at the page as an admin, then the switch.

### Changed — three rules follow the owner's revised text (ADR-094, 22 Dec 2026)
- **Trend Strength, Trend Acceleration:** "the 200-day average is flat or rising" is the least-squares slope of its latest 20 values
  (was: two end points). **Structural Momentum:** the 14-month average of the monthly RSI crosses 50 (was: the RSI itself), so it
  signals about a quarter as often. Momentum Revival is unchanged.
- Migration 84, `pipelines/eod/verify_signals.py`, tests 42, 45, 49, `test_verify_signals.py`; `records_independent.py` now prints all three
  records (`--checker` for an older version of the rules), `head_start_independent.py` also covers Trend Acceleration, whose
  "Am I too late?" numbers were still those of the rule before ADR-086. Records and texts updated.
- **Live since 22 Dec.** Order used, and the one for a future rule change: push and deploy, `npm run migrate`, `rebuild-rules.mjs --rules
  ma200_trend,supertrend_breakout,sma_trend`, then `verify_signals.py --gate --recheck --all --write`, and `npm run trade-field`
  for the landing page's snapshot. 15,115 signals of the three rules; recomputed by hand from the live prices: no difference on 482
  stocks (176 stay withheld for gaps in their prices). A delayed scheduled price run overlapped the rebuild without harm: check
  `gh run list --workflow market-eod.yml` right before starting, not only the clock.
- **Checks:** DB harness, checker tests 161, unit 353, typecheck, ESLint, build; e2e 190 passed and 2 failed on the old record's
  figures, which pass now that the spec has the new ones.

### Added — the Wealth Creation calculation (ADR-095, 22 Dec 2026; no page yet)
- `web/src/lib/wealth-sim.ts` + tests: monthly investing, the reserve, dividends, splits, XIRR, drawdown and signal cycles. Equal to the
  owner's reference code on 71 of 72 portfolios (the last differs by one share, a rounding slip there) and on 2,001 signal cycles.

### Fixed — slow stock pages: headlines are read from the stock (ADR-093, 22 Dec 2026)
- A stock with fewer than 12 headlines (2,592 of 3,296) made its page read the whole news feed: 3.2 s for RECLTD in the
  database, now 8 ms. Same headlines on 7 stocks and filters compared through the live API. Overview gains too.
- `getNews` (`web/src/server/news-data.ts`), `web/src/lib/news-links.ts` + tests, `e2e/research.spec.ts`. No migration.

### Changed — less on every page, and lighter reads (ADR-092, 22 Dec 2026)
- **Chart:** a hovered signal shows two words ("▲ Bullish", "▼ Bearish ×7"). After a click everything else sits in one closed
  bar, "Trade details"; the "what happens next" simulation runs only once it is opened.
- **Trade logs:** three columns (bullish day, bearish day, result), one layout for phone and desktop; a row opens to its
  prices, highest, lowest, days, reason and milestone. Three headline numbers.
- **Every member page:** shorter text, how-it-works notes and formulas behind tips, repeated headings gone; records, data
  dates and "research, not advice" stay in view. Rule cards 2 × 2; Signals and yearly figures no longer clip at 1440.
- **Speed (migration 83):** `market_snapshot` worked out every company's value check on each read (14,309 pages for one
  stock). The scores are stored (`market_value_scores`, refreshed every 30 minutes by the database): 9 pages, same rows
  (0 of 3,659 differ). An index ends the 3.6 s search for the first graded trade that timed out a holding's page.
- **Fixed:** Trend Strength cards no longer show a review date (it has none since ADR-086); the extension version on
  Integrations (1.2.4); the AI key form's Claude models (Sonnet 5.6 recommended).
- **Evening run:** a batch of prices that hits the database's 8 s limit is sent in halves (`Rest.upsert`); on 22 Dec one such
  batch stopped a run after the prices and before the figures members see.
- **Decided:** the database stays on Supabase (owner, 22 Dec).
- **Checks:** DB harness 730, typecheck, ESLint, unit 328, build; e2e 188 passed, 3 failed while the live price run was going and
  passed on their own (`setups`, `tradebook-import`, `writes`). Live since 22 Dec, migration 83 included.

### Fixed — the evening run no longer ends red after a split, and the monthly history keeps up by itself (ADR-091, 22 Dec 2026)
- **What happened:** since 21 Dec both evening runs failed. CHOICEIN's bonus (18 Dec) made `eod.py` reload its monthly
  history from the 20-year data file, which is not on GitHub; the red step then skipped the price audit and the NSE check.
  Prices, signals, the gate and the notifier did run. The tests had replaced that step with a stand-in.
- **Migration 82, `svc_sync_monthly_history`:** the database also keeps the closes of each top-500 stock's first six candle
  months, and every evening compares them with the candles: a split shows as the exact ratio (median of the months, so one
  bad bar can't cause it) and rescales the older months once. `eod.py` calls it before the analytics; no file needed.
- **A second problem, before it started:** the 1,300-day retention would have trimmed June 2023 onwards from January 2027,
  leaving a growing hole in Structural Momentum's monthly RSI that the checker shares and so could not see. The copies
  above fill it.
- **`market-eod.yml`:** the accuracy audit and the NSE check now run even when the load step ends red.
- **Checks:** DB harness 723/723 (new `47_monthly_history_sync.sql`), Python 151; a rolled-back rehearsal on the live data:
  0.3 s a night, 0 of 365 stocks out of step.
- **Live, 22 Dec:** migration 82 applied (2,968 months copied for 503 stocks). CHOICEIN: 6 `rsi_events` rows computed from the two
  bad prices repaired on 21 Dec were left behind and failed the accuracy audit; removed, its analytics recomputed.

### Fixed — readable chart signals and no jitter on hover (22 Dec 2026)
- **Clutter:** with Trend Strength following every signal (ADR-089) a stock hovering around its average drew dozens of
  labelled arrows and a tower of same-day "Bearish" labels. Same-day, same-side signals are now one arrow with a count
  ("Bearish ×7"); arrows too close for their labels share one ("Bullish ×12") that splits as you zoom in; clicking a grouped
  arrow steps through its trades, each still opening with its own entry and exit (`lib/chart-marker-groups.ts`, 10 tests).
- **Jitter:** hovering near a signal inserted the signal chip and its explanation above the chart, pushing the plot down
  22 px (measured on the old code) and back on every hover (owner's recording, ICICIBANK). They now float as a legend over the top-left of the
  chart (`signal-hud`), or sit under it on a phone, so the plot never moves; e2e `chart-trade-view.spec.ts` sweeps the
  pointer at 1440 and 375 px and fails on any move.
- **Checks:** typecheck, ESLint, unit 328/328, chart e2e specs 16/16; the jitter test fails on the old code (22 px).

### Changed — Trend Strength signals stand alone; review fixes; CHOICEIN repaired from NSE (ADR-089, ADR-090, 21 Dec 2026)
- **No more "one trade at a time" (migration 81):** every fresh Trend Strength signal is followed on its own, with its own
  safety level and its own bearish exit; each exit names its entry (`payload.entry_day`) and Trade logs, the chart, record
  views and the checker pair by it (`rule_open_buys`, `signal_trades`, `rule_trades`; `verify_signals.py`). Trend
  Acceleration needed no change (Supertrend flips alternate: 0 signals dropped in 20 years); the entry-only rules are
  unaffected. 20-year record: 10,483 closed / 2,248 open, 3.0 % made money, −7.99 % average (was 1,355 / 316, 3.4 %,
  −10.02 %), `research/strategies/records_independent.py`; head-start re-measured (`head_start_independent.py`). The
  Backtest Lab splits the amount when trades overlap. Every other strategy was already independent of the rest.
- **Gate:** sweeps every unchecked live-rule signal whatever its age; `verify_symbols(db, symbols, write)` re-checks a
  stock's whole history. `svc_rebuild_rule_signals` (service only).
- **Splits:** `eod.py` `refresh_after_split` reloads the monthly history, rebuilds the four live rules and re-checks the
  stock (the CHOICEIN problem can't repeat silently).
- **Review fixes:** blog rule diagrams removed (ADR-085); method page and `llms.txt` show the four live rules with honest
  records (`lib/method-rules.ts`: closed-trade record, median, survivorship note); no internal rule keys in the browser
  (ADR-090); old `?strategy=` slugs work (`keyOfSlug` aliases); candle paging throws on a failed page (`lib/paginate.ts`);
  remote DB tests create and drop `test_support` (`supabase/scripts/test-support.mjs`); signal checks skipped while their
  rules are hidden (the nightly 57014 timeout); `audit.py` price-flag float boundary (INDIAVIX 15 Dec).
- **Data (live, 21 Dec):** CHOICEIN 15 Jan 2024 and 18 Mar 2025 replaced with NSE bhavcopy prices adjusted for the two 1:1
  bonuses (`candle_overrides`, source `nse`); its signals rebuilt and re-checked (data-suspect holds 27 → 0).
- **Live, 21 Dec:** migration 81 applied; Trend Strength replayed (2,218 → 5,869 stored signals); all 16,036 live
  signals re-checked (15,846 ok, 189 data suspect, 1 mismatch held back: MAHABANK Trend Strength 9 Oct 2025, one day apart
  from the recompute); landing trade field regenerated. Remote DB tests: the runner now passes fixtures and isolates the
  count-based tests 43/44 from live rows (`supabase/scripts/test-run.mjs`).
- **Checks:** DB harness 709/709, Python 130, scripts 12, typecheck, ESLint, unit 318/318, build; e2e 176 passed against the
  live DB, 4 failed: 2 test fixes (research factor label after the rename; trade-field clearance checked on the live field),
  the others passed on rerun.

### Fixed — Live post-split `CHOICEIN` signal rebuild & agent handoff log (19–21 Dec 2026)
- **Live DB (`CHOICEIN`, `trading_signals`, `private.market_monthly_history`):** Following `CHOICEIN`'s `2026-12-18` `2:1` split/bonus, all `36` stored live signals (`6` `ma200_trend` + `30` `supertrend_breakout`) still carried `2.0000×` pre-split prices (the only top-500 stock out of sync with `market_candles`). Ran `private.refresh_market_analytics(1300, array['CHOICEIN'])`, rebuilt all 4 live rules (`0` signal-vs-candle mismatches), loaded `14` rescaled (`0.5×`) Accord monthly rows, and re-verified (`9 ok`, `27 data_suspect` — catching two unadjusted `2×` Yahoo bars on `2024-01-15` and `2025-03-18`).
- **Handoff doc (`docs/HANDOFF_2026-12-21.md`):** Recorded current live DB/CI state (including `Market EOD` `50470650838` and `Company financials` `50599290512`), full changes log (`d5c0827..616c1b6` + live `CHOICEIN` fix), why each change was made, exact TradingView comparison findings, and prioritized next steps.

### Fixed — Double-check audit: demerger seam guard, new top-500 monthly warm-up, unchecked signal verification & IST date formatting (19 Dec 2026)
- **Demerger seam guard (`pipelines/eod/load_monthly_history.py`, `pipelines/eod/test_load_monthly_history.py`):**
  - `prepare_symbol_monthly_rows` now rejects pre-candle Accord history for late-starting live series (`live_min_ym > "2023-06"`) when the month-to-month move across the seam is `<= -30%` or `>= +50%`, preventing pre-demerger price histories (`TMPV` `−39.7%` at `2025-09 → 2025-10`, `VEDL` `−58.5%` at `2026-03 → 2026-04`) from corrupting Wilder Monthly RSI(14) while preserving clean late starts (`ABREL`, `CYIENT`, `DOMS`, `SOBHA`, `TRIDENT`) and `2023-06` rallies (`MAZDOCK`, `FORCEMOT`).
  - Removed the `443` corrupted pre-demerger rows for `TMPV` (`237`) and `VEDL` (`206`) from `private.market_monthly_history` on the live DB (neither had emitted `sma_trend` signals).
- **Newly top-500 monthly history & live signal verification (`private.market_monthly_history`, `public.trading_signals`):**
  - Loaded `529` clean Accord monthly rows for newly top-500 equities `ARE&M`, `CCL`, and `DCMSHRIRAM` (`VGUARD` is absent from Accord) and rebuilt `sma_trend` for `ARE&M`, `CCL`, `DCMSHRIRAM`, `TMPV`, and `VEDL` (replacing `ARE&M`'s un-warmed `2026-07` entry with its 4 warmed-up crossings and restoring `DCMSHRIRAM`'s 3 earlier crossings).
  - Verified all `32` previously unchecked (`verify_status is null`) live signals via `verify_signals.py --gate --write` (`10 ok`) and `--gate --all --symbols … --write` (`22 ok`), bringing all 4 live rules to **`12,247 ok`, `147 data_suspect`, `0 mismatch`, `0 unchecked`** (`51,843` monthly rows across `364` symbols).
- **IST timezone formatting (`web/src/components/charts/price-chart.tsx`, `web/src/components/charts/trade-odds.tsx`, `web/src/components/market/value-check.tsx`):**
  - Added explicit `timeZone: "Asia/Kolkata"` to the remaining `toLocaleDateString("en-IN", …)` calls (chart `sr-only` exit date, Daily OHLCV table date column, `TradeOdds` entry date, and `ValueCheck` fiscal year end) so midnight-IST timestamps never shift to the previous day on non-IST browsers.

### Fixed & Changed — Chart vs Trade Logs alignment, 20-year Monthly RSI warm-up & verified 20-year records (ADR-088, 18 Dec 2026)
- **Chart vs Trade Logs parity (`components/charts/price-chart.tsx`, `chart-controls.tsx`, `lib/trade-plan.ts`, `lib/signal-trade.ts`, `server/data/stock-page.ts`, `server/market-data.ts`):**
  - `chooseRule` now widens the chart range (`fitRangeTo`) to the **earliest** signal within stored candles instead of only the newest, preventing older signals (such as 7 of `Trend Strength`'s 8 signals on `TCS`) from disappearing behind `1Y`/`2Y`. When zoomed or filtered below the rule's total count, `ChartMenu` displays `shown/total`.
  - Proximity collapsing (`"clean"` 5-day spacing) now applies only when `"All rules"` is selected; picking any individual rule renders every signal shown in `Trade logs`.
  - `deduplicateChartSignals` now groups by `istDay(ts)` and keeps consolidated `buy` and `exit` markers separately when different strategies fire opposite directions on the same day. `"See on chart"` (`selection.focus`) resets `signalFilter` to `"all"`, and `focusRange`, `selectedCandle`, `activeSignal`, and chart range filtering use `istDay` consistently.
  - `tradeFor()` stops pairing across a subsequent same-direction entry (`RECLTD` unclosed-entry pattern), matching `buildTradeLog` and SQL `rule_trades`.
  - `loadStockPage` limits `trading_signals` queries to catalog rule keys (`RULES`, limit `500`), and `getCandles`/`getCloses` paginate past PostgREST's 1,000-row cap.
- **20-year Monthly RSI(14) warm-up for `Structural Momentum` (`supabase/migrations/20261001000080_monthly_history_and_20y_records.sql`, `pipelines/eod/load_monthly_history.py`, `pipelines/eod/verify_signals.py`, `supabase/tests/45_monthly_history_and_20y.sql`):**
  - Added `private.market_monthly_history` and service-only RPCs `svc_put_monthly_history` / `svc_get_monthly_history` so pre-candle Accord month-end closes (51,757 rows across 363 active top-500 equities, rescaled at each stock's first live candle month for split/demerger seams such as `TECHM` `0.5`, `SIEMENS` `0.587`, `RELIANCE` `0.923`, `ITC` `0.9629`, with Saturday outlier `2010-02-06` dropped) warm up Wilder RSI(14) inside both `private.refresh_sma_trend` and `verify_signals.py`, emitting signals for completed candle-backed months only.
  - Rebuilt `sma_trend` across all 501 active top-500 equities and verified via `verify_signals.py --gate --all --write` (`818` checked across `353` stocks: `801 ok`, `17 data_suspect`, **`0 mismatch`**; across all live rewritten rules: `12,215 ok`, `0 mismatch`, `0 unchecked`).
- **20-year PIT-top-300 empirical records published across DB & Web (`migration 80`, `lib/rules.ts`, `lib/strong-trend.ts`, `lib/head-start-data.ts`, `lib/head-start.ts`, `components/market/head-start.tsx`, `components/market/rule-health.tsx`, `app/app/signals/page.tsx`, `app/(site)/page.tsx`, `app/(site)/method/page.tsx`, `components/marketing/*`, `lib/trade-field-data.ts`):**
  - Updated `public.rule_expectations` (`ma200_trend`: `3.4%` positive, `−10.02%` avg over `1,355` closed trades; `supertrend_breakout`: `39.9%` positive, `+1.62%` avg over `17,329` closed trades), refreshed 53 weekly `rule_health` snapshots, and regenerated `trade-field-data.ts` (`8,276` closed trades).
  - Replaced `NOT_TESTED_YET` placeholders with full `Jan 2007 – Aug 2026` PIT-top-300 records (explicitly disclosing surviving-500 scope, `Trend Strength`'s 316 open winners on an un-trailed safety level vs 1-year forward return, and 1-year forward outcomes for entry-only `Structural Momentum` / `Momentum Revival`), restored the `HeadStart` stage comparison table for closed-trade rules, and showed clean entry-only status in `RuleHealthCard`.

### Changed — Descriptive display names for the four live strategies & 20-year Excel dataset evaluation (18 Dec 2026)
- **Display names across app & SQL (`lib/rules.ts`, `lib/format.ts`, `lib/signal-trade.ts`, `app/app/signals/page.tsx`, `components/market/head-start.tsx`, `components/dry-run/dry-run-studio.tsx`, marketing/blog pages, migration `79`):** renamed the four live ADR-086 strategies from brand codenames to plain descriptive names while keeping all internal strategy keys (`sma_trend`, `ma200_trend`, `secular_trend`, `supertrend_breakout`) unchanged:
  - `sma_trend`: `Vanguard` (`VGD`) → **Structural Momentum** (`STM`, slug `structural-momentum`)
  - `ma200_trend`: `Bedrock` (`BDR`) → **Trend Strength** (`TST`, slug `trend-strength`)
  - `secular_trend`: `Phoenix` (`PHX`) → **Momentum Revival** (`MRV`, slug `momentum-revival`)
  - `supertrend_breakout`: `Voyager` (`VOY`) → **Trend Acceleration** (`TAC`, slug `trend-acceleration`)
  - `slugOf` / `keyOfSlug` in `lib/rules.ts` now normalize whitespace to hyphens so multi-word strategy links (`?strategy=structural-momentum`) round-trip cleanly; adjusted `fieldBox` right margin and mobile wrapping in `lib/trade-field.ts` and `components/landing/trade-field.tsx` so longer two-word strategy names fit cleanly without horizontal overflow at 375–390 px.
- **Migration 79 (`supabase/migrations/20261001000079_strategy_display_names.sql`):** updated `private.rule_label`, the four `refresh_*` functions (`refresh_ma200_trend`, `refresh_supertrend_breakout`, `refresh_secular_trend`, `refresh_sma_trend`), existing `trading_signals.payload.label` values (with `trading_signals_clear_verdict` disabled only for the label-only update so verified verdicts remain intact), and `research_notes`. Updated `supabase/tests/16_rule_names.sql`, `20_holdings_trust.sql`, `24_secular_trend.sql`, `31_supertrend_breakout.sql`, unit tests, and Playwright E2E specs.
- **20-year historical Excel ingestion & backtest (`2006-01-02` .. `2026-08-24`):** parsed 1,604,513 Accord/Ace Equity rows across 500 surviving companies into local Parquet (`research/strategies/data/accord_20yr_raw.parquet`, 499/500 NSE symbols matched after 7 manual overrides, 0.0% median close diff across 259k overlapping DB bars, 16 split/Saturday glitches quarantined) and evaluated all four ADR-086 strategies locally without bloating Postgres (ADR-041). Left `NOT_TESTED_YET` active pending owner review of `ma200_trend`'s un-trailed entry-day pivot stop (3.4% closed win rate while 316 winners stay open indefinitely) and dataset survivorship bias.

### Fixed — left sidebar, popovers, modals and Dry Run plan panel scrolling (18 Dec 2026)
On shorter laptop screens and zoomed viewports, the left sidebar could only scroll over its inner link list (wheeling over the logo header or Plan card scrolled the main page instead, and reaching the bottom chained into page scroll), while several overlay menus, modals, and the Dry Run plan panel lacked height bounds or scroll containment.
- **Left sidebar & mobile sheet (`components/shell/sidebar.tsx`):** made the `<aside>` itself the `overflow-y-auto overscroll-contain` scroll container with `scroll-pt-14` and a `sticky top-0 z-10 shrink-0 bg-sidebar` logo header plus `mt-auto shrink-0` Plan card so wheeling anywhere in the left section scrolls the sidebar without chaining to the page; bounded `#mobile-more` with `max-h` + `overflow-y-auto overscroll-contain` for landscape phones.
- **Header menus (`tenant-switcher.tsx`, `notifications.tsx`, `user-menu.tsx`, `symbol-search.tsx`):** bounded menus to viewport height (`max-h-[calc(100dvh-…)]`) with `overflow-y-auto overscroll-contain`.
- **Dry Run & modals (`dry-run-studio.tsx`, `csv-import.tsx`, `contract-note-modal.tsx`, `symbol-ai-chat.tsx`):** moved the sticky Dry Run plan card from `lg:top-20` to `lg:top-24` (clearing the 85 px sticky header + ticker) with viewport `max-h` and `overflow-y-auto overscroll-contain`; added `max-h-72 overflow-y-auto` to Dry Run's inline symbol suggestions; added `shrink-0` to modal headers and `min-h-0 overscroll-contain` to modal scroll bodies.
- **e2e:** `navigation.spec.ts` checks that wheeling over the bottom of the left sidebar on a `1024×560` viewport scrolls the sidebar without scrolling the page.

### Changed — four rules on the owner's spec, Live/Hidden rules, and a sanity gate on every signal (ADR-086, ADR-087, 18 Dec 2026)
The owner asked to keep only the four strategies of the signal framework PDF (under our names), to let a platform admin
make any rule live or hidden, and to stop signals that don't match TradingView built the same way.
- **Why signals didn't match TradingView:** a read-only recompute of the 40 largest stocks (`verify_signals.py`) found
  the definitions, not the data: Bedrock had an extra trend-quality filter and a stop / 60-session review instead of the
  swing-low exit (24 of 295 spec signals matched); Voyager used Supertrend 10 × 3, a 195-day average and a later
  confirming close (its buy came 1–43 sessions after the flip); Phoenix added a rising test and exits. Candles were clean
  (no bad bars or duplicates in ~1 million; 50 missing sessions, 31 unexplained 25 % moves, now part of the gate).
- **The four rules (migration 77):** Bedrock = close above a 200-day average that is not lower than 20 sessions ago,
  exit on a close below the latest confirmed swing low (2 bars each side); Voyager = Supertrend (21, 2) turning up with
  the price above the 200-day average or the average rising, exit when it turns down; Phoenix = Special K crossing its
  50/50 signal line below −150, entry only; Vanguard = monthly RSI (14) crossing 50, entry only (it replaces Vanguard's old
  logic). Signals are stamped on the session that fired them at its close. The SQL matches the checker exactly on test
  fixtures (`42_pdf_rules`). Their old tested records described the old definitions, so they now say "Not yet tested on
  its current definition." (signals cards, rule health, head-start); the landing money race is removed.
- **Live / Hidden (migration 76):** `rule_settings` decides which rules members see; hidden rules keep computing for
  admins. Enforced in the database (member read policies, notifier) and in every rule list (`server/live-rules.ts`). Admin
  console → Strategies switches a rule after a confirmation (audit `rule.status`). Live: Bedrock, Phoenix, Voyager,
  Vanguard; hidden: Apex, Recoil, Springboard and the old rules.
- **Sanity gate (migration 78, `eod.py`):** after the signals are made, `verify_signals.py --gate` recomputes each new
  signal independently and checks the candles behind it; only `ok` signals are shown, counted or notified. Mismatches
  and suspect data are held back and listed in Strategies → Signal check. Any error marks nothing and skips the notifier.
- **Checks & go-live (18 Dec 2026):** DB harness 672/672, Python 105, typecheck, ESLint, unit 291/291, `next build`.
  Migrations 76–78 applied to the live database (`00_verify_rls_and_grants` + `01_isolation` pass live; `02_eod_notifier`
  requires the PGlite `test_support` shim). Rebuilt the four rewritten rules across 511 top stocks (`ma200_trend`: 2,223,
  `supertrend_breakout`: 9,280, `sma_trend`: 542, `secular_trend`: 41; 4.5 min), then backfilled the sanity gate
  (`verify_signals.py --gate --all --write`): 12,086 signals checked on 480 stocks — 11,941 `ok`, 145 `data_suspect`, 0
  mismatches (15m01s write). Removed lingering hidden-rule names (`Apex`, `Recoil`, `Springboard`) from `HeadStart`
  and `weatherView` when Apex is hidden, and updated `signals`, `public`, `habits`, and `chart-trade-view` e2e specs for
  migration 77's rules; all e2e specs green (184 passed in full run + 22/22 `auth`/`a11y` sequential rerun + 11/11 `habits`/`writes`, 10 opt-in skipped).

### Removed — Pine Script, everywhere: the rules' logic stays on the server (ADR-085, 17 Dec 2026)
The owner asked that no one can take the signal rules' core logic: a Pine Script carries a rule's exact conditions
(`lib/pine-script.ts` followed each live rule's SQL bar by bar), so anyone could rebuild our signals in TradingView.
- **Web app:** deleted `lib/pine-script.ts` (+ tests), `components/market/copy-pine-button.tsx` and
  `pine-script-generator-panel.tsx` (no longer rendered, but still in the source). The Backtest Lab's "TradingView
  Pine v5" copy button and `generateBacktestPineScript` (+ test) are gone; CSV export stays.
- **Chrome extension 1.2.4:** the on-chart overlay's two "Copy Pine Script" buttons, the side panel's "Pine Script"
  button and both script generators are removed. `web/public/downloads/quantspulse-terminal.zip` is rebuilt from it
  (same 15 files, no Pine code). Copies members installed earlier still hold the old generator until they update.
- **Backtest Lab, rebuilt on the seven current rules:** it simulated four old strategies in the browser (MA crossover, RSI
  mean reversion, a 20-day breakout, KK breakout), which were not our rules, shipped their logic to every member and showed
  technique names. Now "Follow a rule" compounds the chosen rule's recorded trades on the stock (the Trade logs rows, from
  signals computed in the database) with your amount and a round-trip cost, against buying and holding over the same days:
  a headline, four figures, a two-line chart and each trade (`lib/rule-backtest.ts`, 6 tests). The monthly SIP stays. The old
  simulators are deleted from `lib/backtest-engine.ts` (it keeps `simulateSip` and `computeSma`).
- **No rule recipes in copy:** the method page, landing, about, `llms.txt`, Open Graph image, marketing sections and member
  text name rules by their member names and plain "why" lines; techniques, settings, stops, review lengths and the market
  weather definition are gone. Old rules read "Earlier rule 1/2/3 (retired)". The five research notes keep their tested
  numbers for a common technique and the matching rule by name only; their addresses changed and the old ones redirect
  (`next.config.ts`). The FAQ no longer claims a TradingView chart on stock pages (removed in ADR-082).
- **e2e:** `chart-trade-view.spec.ts` checks that the stock page, its Backtest tab included, offers no Pine Script;
  `backtest-lab.spec.ts` follows a rule on TCS and checks no technique words show; `strategy-plan.spec.ts` drops the KK
  breakout simulator test.


### Changed — a server data layer, a simpler page header, and each trade's journey since its signal (ADR-084, 16 Dec 2026)
The owner asked for a check of the ADR-082 changes against the two reference PDFs (signal framework, UI developer reference),
a simpler UI, and frontend and backend kept apart. Built by two sub-agents (backend, UI), merged and checked here.
- **Data layer:** the stock page, Signals, QuantsPulse Value, Overview and Markets no longer query Supabase in the page.
  Each calls one server-only loader in `server/data/` (`stock-page.ts`, `signals-page.ts`, `research-page.ts`,
  `overview.ts`, `markets.ts`) that runs its independent reads together (one `Promise.all`), selects only the columns
  the page uses and skips reads a view doesn't need (radar and holdings on "Every stock", the AI consent read without
  AI keys). RLS is unchanged (the caller's own client). The stock page's notification read no longer waits on the first batch.
- **Signal journey (the PDFs' "complete signal journey"):** every Trade logs row now carries `journey`: the close on the
  bullish day (S), the latest close or the bearish day's close once closed (frozen at exit), the highest high and lowest
  low after the signal day with their dates, distance below the peak, days since the signal and the NIFTY 500 over the
  same days with the difference in percentage points (`lib/trade-log.ts`, `buildTradeLog(…, benchmark)`; 8 tests incl.
  the PDF's ₹500 → ₹650 example). The rule's own entry-based record is unchanged. `summary.medianPct` added.
  "See on chart" shows it as a card under the chart (`components/market/signal-journey.tsx`): four prices, a small
  line of closes marked Signal / Low / Peak / Now, days, below peak, NIFTY 500 and the difference; "Peak upside is not
  realised profit."
- **Page headers:** every page shows one plain sentence under its title (it hid behind an "i"); a longer explanation
  goes in `PageHeader`'s new `more` prop. Research, News, Workspace, Settings and a holding's page got shorter sentences.
- **Markets:** three filters show (Segment, Sort, Last signal); the rest sit under "More filters", which opens itself
  when one is in use (`FilterBar`'s `primary`). On phones the table shows Symbol, Last, Change, Signal and Radar.
- **SQL wording (ADR-082 leftover):** migration 74 rewrites the EOD notifier's messages ("<Rule> turned bearish on SYM",
  "It closed on the bounce", the Stay-in Plan "turns bearish here") and the research note's signal line
  ("Bullish/Bearish on …" instead of "BUY/EXIT on …"). Stored keys are unchanged. Notes pick it up at the next close.
- **Markets' value sort (ADR-082 leftover):** migration 75 leaves a P/E above 0 and under 3 out of `market_snapshot`'s
  value margin and checks, so Markets' "Most below Pulse Value" sort and both value filters match the value list.
- **Public copy (ADR-082 leftover):** the method page, landing page, sign-in panel, `llms.txt` and the blog say bullish
  and bearish signals; the sign-in panel no longer promises price levels (Alerts is hidden) and the blog no longer offers
  a Pine Script copy button nobody can reach.
- **Checks:** typecheck, ESLint, unit tests 295/295, `next build`, DB harness 604/604 (new `41_wording_low_pe.sql`),
  e2e 182 passed / 10 skipped / 1 flaky (`holdings-trust` settings test, passes alone, as before this change); new e2e
  test for the journey card (`chart-trade-view.spec.ts`).
  Migrations 74 and 75 applied to the live database on 16 Dec 2026 (remote tests 604/604): Markets' "Most below Pulse
  Value" no longer lists the 21 companies with a P/E under 3 (HCLTECH, at P/E 0.30, led it before).


### Data — demo trades in the platform admin's own portfolio, to check the portfolio pages (15 Dec 2026)
At the owner's request, 10 sample trades went into the admin's "My Portfolio" (Personal workspace) as one tradebook
import (broker "other", each trade's note says "Demo trade (sample data)"): buys and sales from Mar 2025 to Jul 2026 in six
large stocks, dated after each stock's last split or bonus so the ledger doesn't adjust them twice. The ledger rebuilt
5 holdings and 3 realized sales (₹3,123.80 realized); at the 14 Dec close ₹1,21,095.50 invested, ₹1,01,242.00 value.
Remove them with Portfolio → Import → Undo. No other account was touched; no code changed.

### Fixed — Pulse Value's yearly figures: HCLTECH's currency, TMPV's demerger, every company checked (ADR-083, 15 Dec 2026)
The QuantsPulse Value list (ADR-082) sorts by widest margin first and opened with figures that could not be right.
- **HCLTECH was stored about 90× too big.** Its FY2026 profit was stored as ₹15.7 lakh cr (real ₹16,642 cr), giving EPS
  5,803, P/E 0.3 and a Pulse Value of ₹58,503 on a ₹1,521 share. Yahoo labels its statements USD but they are in
  rupees, and `fundamentals.py` converted them. Statements labelled in another currency are now read as they are or
  converted, whichever agrees with Yahoo's own rupee book value per share (else trailing EPS, else the price):
  `reads_as_rupees`. Infosys, which really reports in USD, still converts (EPS 77.24 against Yahoo's 75.10).
- **Converted companies skipped the second opinion** (Yahoo's book value and trailing EPS). Every company gets it now.
  A profitable latest year is also not trusted when Yahoo's trailing twelve months are a loss.
- **TMPV carried the old Tata Motors**: FY2023–25 with the commercial vehicles business, FY2026 with the ₹76,170 cr
  quarter from the split itself. `DEMERGED` in `fundamentals.py`: a demerged company's years count only from the first
  fiscal year that began after its ex-date, so TMPV has no Pulse Value until its FY2027 results (PLAYBOOK: add each new
  demerger there).
- A company left out for a reason the data gives also loses its stored years: a currency nothing can tell, a
  demerger, the second opinion. A failed fetch or a missing exchange rate still leaves them alone. Deletes now quote
  the symbol (M&M). A dry run lists every skipped company. Tests: `test_fundamentals.py` 7 → 21.
- **Dry run on the 44 companies with a P/E under 5** (live DB read, Yahoo fetched 15 Dec 2026, nothing written). P/E
  before → after:

  | Cause | Companies | After |
  |---|---|---|
  | Currency label | HCLTECH 0.3 | P/E 24.7, Pulse Value ₹620 (EPS 61.51, book value/share 277.80) |
  | Demerger | TMPV 1.2 | left out until a full year of its own |
  | One-off gain, Yahoo's figures have moved on | MBECL 0.3 | left out (book value/share 171 vs Yahoo's 371) |
  | One-off gain (one quarter carries the year); figures match Yahoo | GAYAPROJ 0.2, KIRIINDUS 0.5, MOTOGENFIN 0.7, JPOLYINVST 1.1, ASHOKA 1.2, BGLOBAL 1.6 | unchanged |
  | Negative net worth, debt write-backs (no Pulse Value) | GTL 0.2, VISACHROME 0.4, STCINDIA 1.0, KOHINOOR 1.3, GTLINFRA 1.7, NOIDATOLL 2.4 | unchanged |
  | The market doubts the books, or the year is stale | OSIAHYPER 1.2 (latest FY2025), BCG 1.7, ASHOKAMET 2.9 | unchanged |
  | Yahoo's trailing EPS has moved since the 13 Dec load | SKIL 2.2; PRISMX 3.3, SADBHAV 4.4, SONAL 4.5, RVHL 4.9 | left out |

  So 19 companies with a P/E under 3 become 15, none from a data error. They are real figures, so the value list keeps
  its P/E-under-3 guard (ADR-082).
- **A missing currency no longer means rupees.** The full-universe dry run (15 Dec, 3,282 companies) was throttled by
  Yahoo: 399 requests were turned away, and 2,142 companies were checked. When Yahoo turns the company-info request
  away but still sends the statements, there is no reporting currency (and no book value or EPS to check against).
  The code read that as INR, which would store a USD reporter like Infosys ~90× too small. HCLTECH and MBECL came
  through that way in that run, and MBECL was kept with EPS 1,034. Now a missing currency counts as a failed fetch:
  the company is skipped and its stored years are kept (`company_rows`). The fallback to the quote currency (INR for
  every NSE stock) is gone too, so partial info counts the same (`fetch_one`); full info carried the reporting
  currency for all 40 companies sampled on 15 Dec, small ones included. Two more tests. Dry run after the fix on
  HCLTECH, INFY and TCS: rupees as labelled, USD converted (EPS 77.24), rupees.
- The production figures change with Sunday's scheduled `fundamentals.yml` run (20 Dec, 07:47 IST), which applies these
  rules to every company. In the throttled dry run that would delete the stored years of 20 companies: 18 by the
  trailing-loss check (ADL, APOLLOPIPE, AXISCADES, DELTACORP, DREAMFOLKS, ELIN and others), TMPV for its demerger,
  one by the EPS check. Companies Yahoo turns away keep their stored years until a later run.

### Changed — a cleaner app: bullish and bearish signals, a clean chart, Trade logs, QuantsPulse Value (ADR-082, 15 Dec 2026)
The owner asked for a calmer, more minimal app that never says buy, sell or target.
- **Words:** every signal is **Bullish** or **Bearish** (▲/▼ and colour too), on the chart, badges, Overview, Signals,
  Markets filter, extension labels, Dry Run replay, the stretch card's levels and the landing page's examples
  (badges, the chart mock-up now shows Vanguard's milestones). Levels are milestones named for each rule at +5/+10/+20 % from
  the entry (Apex: Ridge / Crest / Summit, Vanguard: Advance / Spearhead / Conquest, Bedrock: Foundation / Pillar /
  Keystone, Phoenix: Ember / Flame / Blaze, Voyager: Liftoff / Orbit / Deep space, Recoil: Rebound / Snapback / Full
  recoil, Springboard: Takeoff / Leap / Vault); the old classic rules' levels are Pulse 1–3. `lib/signal-words.ts`.
- **Stock page:** the chart is the **QuantsPulse chart**: TradingView Pro, TradingView Web and the library toggle are
  gone (no links away from the app). It opens clean (no signals, no indicators) until a rule is chosen. The Signals
  Timeline, the "Within its year" card, the Signal history tab, the Value tab and the price-alert panel are gone. A new
  **Trade logs** tab shows, per rule, every trade it took on the stock (bullish and bearish days, result, highest and
  lowest after the signal, sessions, milestone, why it closed) with a summary; picking a rule there or on the chart
  picks it in both, and "See on chart" opens the trade with **What usually happens next?** under the chart.
  `lib/trade-log.ts`, `components/market/trade-logs.tsx`, `components/charts/chart-selection.ts`.
- **QuantsPulse Value** (`/app/research`) joins the research notes and the value check (Pulse Value) on one page: a
  value list (widest margin first; filters below value / 5+ checks / strength; sort by checks or P/E) and
  `?symbol=X` for one company. The stock page's Research tab links to it.
- **Alerts is hidden** (ADR-082): `/app/alerts` redirects to the Overview and leaves the menus; members' alerts stay
  stored and an armed alert still fires once. Copy that promised price alerts (pricing, plans, FAQ, method, feature
  grid, push settings) no longer does.
- **Overview:** the line under the greeting is gone. **Header:** the EOD date chip is gone (the session status stays);
  the account menu lists every page plus the account links; each notification opens its page (a bearish signal the
  stock's Trade logs, a stance change its research note).
- **Attribution:** the public footer credits TradingView Lightweight Charts™, which draws the chart (its licence asks
  for this).
- **Signals page, Stay-in Plan, settings:** "Fresh buys" → "Fresh bullish signals", "Dip-buy levels" → "Dip entry
  levels", "Buys…/sells…" → "Enters…/closes…", "target 2 of 3" → "Pulse 2 of 3"; the Stay-in card says "Phoenix bullish",
  "Closes below"; the dip levels' note names the rules by brand (it named the technique).
- **A P/E under 3 stays out of the value list:** sorting by widest margin put HCL Technologies first (P/E 0.3, Pulse
  Value ₹58,503 on a ₹1,521 price): its figures were stored ~90× too big (fixed at the source by ADR-083, below). Even
  with right figures, 15 companies have a P/E above 0 and under 3: one quarter's one-off gain carried their year, or
  the company is in trouble. Pulse Value assumes steady profits, so they are left out of the list with a footnote, and
  their company view says Pulse Value doesn't fit them and why (`lib/valuation.ts` `LOW_PE`, `peTooLow`).
- Removed: `components/charts/tradingview-widget.tsx`, `tv-library-chart.tsx`, `lib/tv-datafeed.ts` (+ test).
- Checked: typecheck, ESLint, 287 unit tests (11 new for the trade log, 2 for `peTooLow`), `next build`; the whole e2e
  suite green on desktop and phone (183 passed, 10 opt-in skipped), then the specs touched by the last fixes again;
  screens checked at 390, 768 and 1440, light and dark.
- Not changed yet: notification and rule text written by SQL still says "sold"/"exit" in places (needs a migration),
  and the public method and blog pages still describe buys and sells (ROADMAP).

### Fixed — Maharashtra Scooters is one stock again, under its new symbol BAJAJNIV (ADR-081, 14 Dec 2026)
The price audit failed every run from 9 Dec on BAJAJNIV's missing November days. BAJAJNIV is not a new listing:
Maharashtra Scooters changed its NSE symbol to BAJAJNIV (Bajaj Nivesh) on 8 Dec 2026, and Yahoo serves the whole history
under both tickers, so we held the company twice: MAHSCOOTER with 3.5 years and 40 signals, BAJAJNIV with nine days.
- Migration 73 adds `private.move_symbol`, which moves a company's market data (prices, repaired bars, signals and
  their grades, leaders, research, news links) to its new symbol and retires the old one with a note and its successor,
  as TATAMOTORS was. Run once for MAHSCOOTER → BAJAJNIV.
- Why not just re-fetch BAJAJNIV's history: every rule would have replayed the company's past from the start and
  counted its 11 closed trades twice. After the move the rules continue after their last stored signal.
- No member's holdings, watchlists or alerts named either symbol, so none were touched.
- Checked: a rolled-back run on the live data moved 856 prices, 40 signals and 742 leader rows, filled all 12 sessions
  of 11–27 Nov, kept the two Choice-repaired days, and left no market rows under MAHSCOOTER. Applied live 14 Dec; the
  live tests pass and the audit's 13 BAJAJNIV price failures are gone. Its quote, 52-week range, RSI and backtest are
  still the copies worked out from its nine days until its analytics run again (the evening load does).
- Files: `supabase/migrations/20261001000073_symbol_change.sql`, `supabase/tests/40_symbol_change.sql` (13 checks);
  PLAYBOOK recipe "A company changes its NSE symbol".

### Fixed — the daily price load stops failing on Yahoo's screener and on SME stocks in market hours (14 Dec 2026)
The Market EOD job failed 28 of 31 runs from 27 Nov to 12 Dec 2026. Sorted by cause:
- **Yahoo's screener timed out** (6 runs: 30 s, 0 bytes) during the optional universe refresh, which stopped the run
  before any price loaded. `sync_universe` now asks twice, then keeps the stored symbol list and the load goes on.
- **Runs GitHub started in market hours** (5 runs, 10:03–14:54 IST): Yahoo answers SME stocks' history with nothing
  while the market is open (~600 empty; all 555 came back at 18:57 IST the same day), which crossed the 2 % "missing"
  line. In market hours SME silence is now reported, not counted (`in_session`, `counted_missing`); the evening run
  loads them.
- Left as they are, on purpose: the audit's "a session behind" failure (6 runs between 00:04 and 06:15 IST, when Yahoo
  had not yet published the day for most large companies; the next run re-fetches ten days) and BAJAJNIV's missing
  11–27 Nov bars (5 audits, the only failure on 11–12 Dec once prices loaded; the cause was a symbol change, fixed in
  the entry above). TECHM and the price-flag failures
  of 1–4 Dec were fixed by ADR-077.
- The on-time trigger (ADR-043) is still off: Vercel has no `GITHUB_DISPATCH_TOKEN` / `GITHUB_REPO`, so every run
  came from GitHub's own schedule, hours late.
- Files: `pipelines/eod/eod.py`, `pipelines/eod/test_eod.py` (5 new tests; 101 pipeline tests pass).

### Landing — every closed trade, in 3D (ADR-080)
- What: "Built to be trusted." now opens with a 3D field of the rules' closed trades. Each rule has its own tray (Apex
  at the front, Recoil at the back), with nine ranges of result from left to right. Each column is that rule's share of
  trades in that range: wins rise above the tray, losses hang below it, and a gap at 0 % splits them. The field turns
  a little toward the pointer, its columns grow in once as it comes into view, hovering a column shows its count, and
  "See every number as a table" opens every number. It stays still with reduce motion, on touch and under test.
- Why: the owner asked for modern 3D motion and picked "Every trade we kept" from three directions found on 21st.dev
  (the thin-line look follows "Hairline Terrain"; no 21st code was fetched). It shows the record, losses included:
  5,710 closed trades since Dec 2023, of which 2,785 did not make money.
- Drawn honestly: a first version stood every rule on one shared floor. Seen from above, each rule's hanging losses hid
  behind the rule in front, so the record looked better than it is. The trays are now spaced so the deepest loss
  clears the tray in front from every view the pointer can reach, and a unit test checks this.
- Smooth on phones: the columns grow in with a CSS animation (`tf-rise`) instead of a React redraw of every shape
  on every frame, and the extra hover outlines are gone (each column's top face is the hover target). Benchmarked
  against the last commit on this machine (7–9 cold loads each, Chrome; baseline in `.ecc/benchmarks/`): on a
  4×-slowed phone the grow-in went from 7 dropped frames to 0. The page gains 5.2 KB of HTML and 4.1 KB of JS
  (compressed), and on desktop the load times show no change. On the phone, first paint is about 40 ms later
  (932 → 972 ms). The page has 1,575 elements, up from 1,232.
- Data: `supabase/scripts/trade-field.mjs` (`npm run trade-field`, read-only) counts the closed trades of the seven
  rules in use from `public.rule_trades` into nine ranges and writes `web/src/lib/trade-field-data.ts` (no stock names).
  Results are before costs. Phoenix has closed 1 trade, so it is counted but not drawn.
- Files: `web/src/lib/trade-field.ts` (+ `trade-field.test.mts`), `web/src/components/landing/trade-field.tsx`,
  `landing.css` (`.tf-*`), `web/src/app/(site)/page.tsx`, `web/e2e/public.spec.ts`, `supabase/scripts/package.json`.

### Security — the 10 Dec 2026 audit: framework patched, sign-in attempts limited, browser locks on (ADR-079)
- Why: a full check of the database, the web app, its packages and the live site from the outside. The database held
  (row security on every table, visitors read only the plan prices, every service-only function closed); the gaps were
  in the web layer.
- Next.js 16.3.8 → 16.4.6 (two critical advisories: remote code execution through image optimization and through
  `use cache`; a server-action denial of service; cache and cookie leaks). Zod 4.6.5 → 4.6.7 (memory exhaustion on
  oversized input), fast-xml-parser 5.11.2 → 5.12.1 (slow-regex denial of service on feeds). Checked against OSV: 0
  known advisories left in the 105 production packages.
- Attempt limits on sign-in (10 per email, 50 per address, 15 min), sign-up (3 / 5 an hour) and the reset and
  confirmation emails (3 / 20 an hour). Supabase Auth sees every request coming from our server, so its own limits
  could not tell visitors apart: password guessing was unlimited, and anyone could use up the project's email allowance
  so real members got no confirmation mails. Migration 72 adds `private.rate_limits` and `svc_rate_limit_hit`
  (service role only); `lib/rate-limit.ts`, `server/privileged/rate-limit.ts`; counts are keyed by an HMAC of the email
  or address, never the value. Fails open if the counter can't be reached.
- Security headers on every response (`next.config.ts`): `frame-ancestors 'none'` and `X-Frame-Options: DENY` (no other
  site can frame ours and trick a click), `nosniff`, `strict-origin-when-cross-origin`, a Permissions-Policy, no
  `X-Powered-By`.
- Sign-in sends a member who hasn't accepted the terms to the welcome step whatever page the link named (before, only
  the dashboard checked, so `/login?next=/app/markets` skipped it; open since the 14 Nov audit).
- Migration 72 also takes the unused write grants off every view (Supabase's default privileges gave them; none could be
  written through). `/api/extension/quote` no longer returns internal error text.
- Tests: `supabase/tests/39_security_hardening.sql`, `web/src/lib/rate-limit.test.mts`, `e2e/security.spec.ts` (headers;
  the counter is closed to members), `e2e/auth.spec.ts` (the welcome gate).

### Fixed — Dry Run, the stock page and Markets load faster (ADR-078, 7 Dec 2026)
- Why: Dry Run took 2–3 s after a click, the stock page about 1 s. Timed on the live site and query by query: Dry
  Run's list of matches took 1.4 s in the database, because `market_snapshot` worked the whole value check
  (`market_valuation`, migration 67) out again for each matching stock (98 times); and the stock page and Dry Run read a
  year of rule-health rows (1,235 rows, 316 kB, in two reads one after the other) to show each rule's latest check.
- Migration 71 `snapshot_value_once`: `market_snapshot` computes the value check once per read (a materialized CTE) and
  joins it by symbol. Dry Run's query: 1.4 s → 0.11 s; the same rows (0 differ on the live data). Test
  `supabase/tests/38_snapshot_value_once.sql`.
- `app/markets/[symbol]/page.tsx`, `app/dry-run/page.tsx`: `getLatestRuleHealth` (one read, 30 days) in place of
  `getRuleHealth` (a year, two reads); the stock page now waits on two database rounds, not three.
- Checked and left: each stock's prices are stored close together (a cold read is 56–76 ms), the sign-in check verifies
  the token on the server (no round trip), and the Markets rows still prefetch on click only (ADR-037).

### Fixed — only the rules in use show as a stock's signal; open trades close; TECHM re-priced (ADR-077, 7 Dec 2026)
- Why: a data check found Market Radar and the Markets list showing "BUY Classic bounce (old rule)" from replaced
  rules (29–30 Oct), seven open trades frozen after their stock slipped below the 500 largest (ATLANTAELE past its
  safety stop), and TECHM's trades still in the price scale from before its 1:1 bonus (ex 30 Nov).
- Migration 68 `live_rules_only`: `private.is_live_rule`; `refresh_last_signal` and the research note's Signals factor
  read the seven rules in use only. Test `36_live_rules_only`.
- Migration 69 `follow_open_trades`: `private.rule_open`; the six rule functions follow an open trade on a stock outside
  the 500 to its exit, with no new buys there. Test `37_follow_open_trades`.
- Web: the Overview's signal list (`app/app/page.tsx`), Dry Run's candidates and the extension's signals read
  `RULE_KEYS` only.
- Data: TECHM's rule history rebuilt (`supabase/scripts/rebuild-rules.mjs --symbols TECHM`).
- Migration 70 `orphan_price_flags`: the nightly candle trim also removes price-guard flags whose candle it trimmed
  (42 left over; the price audit failed on GFLLIMITED 17 Oct 2025).

### Changed — the hero shows one evening after the close (ADR-076, 7 Dec 2026)
- Why: the owner asked for a hero scene like 21st.dev's "cold email crowd", made for QuantsPulse.
- `components/landing/close-scene.tsx` (new, `CloseScene`): NSE names drift in two rows, a rule stops one, its own
  sentence says why it fired, the way out is typed, and the closed trade comes back as a notice. Examples are marked;
  still frame with reduce motion and under test; pauses off screen and with a Pause button. Motion in `landing.css`
  (`cs-*`, replacing the `hs-*` 3D stage).
- `app/(site)/page.tsx`: the scene replaces `HeroStage` (`hero-stage.tsx` removed); the eyebrow loses its middle dot
  and the line under the h1 says what the scene shows.
- `e2e/public.spec.ts`: "landing: the after-the-close scene…" (the still frame's words, axe light and dark, then a
  moving browser: a rule picks a stock and Pause holds it).

### Changed — the Overview reads in plain words, and the radar fits a phone (ADR-075, 7 Dec 2026)
- Why: ALL-CAPS labels with middle dots, three ₹0.00 blocks for an empty portfolio, a 760 px radar table that
  scrolled sideways on a phone, and trader jargon ("Advance / Decline Ratio (A/D)", "RISK-OFF DRAG", "OB/OS").
- `app/app/page.tsx`: a plain date line ("NSE is closed; prices are from the 4 Dec close"), the day in one sentence
  under the greeting (your signals in 14 days, then whether more stocks rose or fell), sentence-case figures, one
  "No holdings yet… Add a holding" line instead of ₹0 blocks, "On your radar: 5 of 15", "▲ Buy / ▼ Exit" in the
  signal list. Same queries, nothing new read.
- `components/market/radar-list.tsx` (new): `RadarList`, one row per stock (name, 45 sessions in ink, price with
  ▲/▼, "Calm, RSI 57", research note, last signal); inspired by 21st.dev "Market Watchlist" (ssych ui).
- `components/market/market-breadth-card.tsx`: "How the market moved": "1,106 NSE stocks rose and 1,555 fell on
  4 Dec", a verdict ("More stocks fell than rose"), the bar with ▲/▼ %, "Biggest risers / fallers in the NSE 500".
- e2e: `writes.spec.ts` "overview: the day in a sentence…" (a one-off Pro user adds two stocks; rows, summary,
  breadth, no jargon, no overflow, axe light and dark).

### Added — a 21-second product tour on the landing page (ADR-074, 7 Dec 2026)
- Why: the landing page described the chart and the stock page but never showed them moving.
- The video was made in 21st.dev's video editor (project "QuantsPulse: signals for NSE stocks") from real screens:
  the TCS Signals Chart and the stock page's "At a glance". Four parts: "Tested first.", "Every buy comes with a way
  out.", 12,871 tested trades, the sign-up close. 720p MP4 (2.1 MB, 21 s, silent) in `web/public/video/` with a poster.
- `components/landing/product-video.tsx` (new): `ProductVideo`. Muted, loops, loads nothing until it is on screen,
  plays only while at least half of it is visible and never with "reduce motion" (then a "Play the tour" button);
  one play/pause button, and a pause by hand stays. A list under it says what each part shows.
- `app/(site)/page.tsx`: new section "See it in 21 seconds." after the "Works with" strip.
- `src/proxy.ts`: `.mp4` skips the session refresh, like images (each video range request would have run it).
- e2e: `public.spec.ts` "the 21-second tour…" (file served as video/mp4, plays on screen, axe on the section light and
  dark, still with reduce motion, play/pause by hand, no overflow).

### Changed — the stock page's "At a glance" shows what each answer means (ADR-073, 7 Dec 2026)
- Why: the five cards were labels and words; a beginner couldn't see the 200-day average, the RSI zones or the year's
  range behind "Rising", "Calm" or "41%".
- `components/market/at-a-glance.tsx` (new): `GlanceStrip`, `Glance`, `TrendSpark`, `RsiTrack`, `YearRange`.
  `app/app/markets/[symbol]/page.tsx` uses them (six months of closes and the rolling 200-day average computed from the
  candles it already loads). Sentence-case labels, an info tip on the dashed line; "41% of the way up" with the low and
  high. On a phone, one row per answer. Same five answers and test ids; no new data.

### Changed — the stock chart's controls are calm and fit a phone (ADR-072, 7 Dec 2026)
- Why: ~20 buttons in two rows took about 800 px on a phone before the chart, with two "Clean" buttons and two
  TradingView links.
- `components/charts/chart-controls.tsx` (new): `ChartMenu` (a menu button; a sheet above the bottom bar on a phone,
  Escape or a click outside closes it and returns focus), `MenuGroup`, `Swatch` (how an indicator is drawn).
- `price-chart.tsx`: "Signals" and "Indicators" menus, Line / Replay / Table, the range, and a key under the bar that
  doubles as the off switch. The "Plan / Strategy" row and the second TradingView link are gone. Behaviour unchanged.
- Tests: `e2e/helpers/chart.ts` (`chooseRule`, `expectRule`); `chart-studies`, `strategy-plan`, `chart-trade-view`
  updated; `a11y.spec.ts` checks both menus open, light and dark. The old "KK" chip assertion now checks chips never
  show the technique's name (ADR-067).

### Fixed — the daily price job no longer fails on three things (4 Dec 2026)
- Why: Market EOD had been marked failed on every run since 27 Nov although prices loaded, which would hide a real
  outage.
- Tech Mahindra: Yahoo halved its history for the 30 Nov 2026 2-for-1 but left 18 Mar 2025 unadjusted (₹1,430.65 among
  ~₹720 days), failing the audit's big-move and RSI checks. Repaired from Choice's raw NSE bar ÷ 2 (volume × 2) as a
  `candle_overrides` row (ADR-066), TECHM's analytics and note recomputed (no notifier). The refresh adds RSI events
  but never removes one, so the bad day's "overbought" event (RSI 88.86; 26.22 on the right price) was deleted by
  hand. Audit for TECHM: 268 passed, 0 failed.
- `eod.py` `fetch()`: a 100-stock request that comes back wholly empty (6–7 of 37 in market-hour runs on 1, 2 and 4 Dec,
  ~640 stocks) is asked again once after a pause, instead of failing the run as an outage. Tests `Fetch` in `test_eod.py`.
- `universe.py`: NSE's 22 dummy test securities (`011NSETEST` … `181NSETEST`, a flat ₹200, listed by Yahoo as equities)
  are left out; the next sync retires the stored ones, so they leave Markets. Test `TestListings`.

### Added — chart studies, your own price lines, and TradingView's library with our signals (ADR-071, 4 Dec 2026)
- Why: the owner asked to put the rules' logic on the TradingView chart (Pine Script). Pine can't run on our data, so
  we (1) feed TradingView's Charting Library our candles and signals, and (2) improve our own Signals Chart.
- Signals Chart (`components/charts/price-chart.tsx`): EMA 20, Bollinger Bands, MACD and RSI 14 toggles (MACD and RSI in
  panels under the price), plus "Line" to place your own price lines (up to 12 a stock, `qp:chart-lines:<SYMBOL>` in
  this browser), "Clear lines". Math in `lib/indicators.ts` (tests `indicators.test.mts`); colours `--ema-20`,
  `--bands` (validated with the SMA colours: light passes; dark keeps the SMA colours' existing lightness warning).
- TradingView library: `lib/tv-datafeed.ts` (JS datafeed from the page's candles and signals; B/E marks with brand
  names; tests `tv-datafeed.test.mts`), `components/charts/tv-library-chart.tsx`, and a "TradingView + signals" button
  in `market-chart-view.tsx` shown only when `/charting_library/charting_library.standalone.js` exists. `.gitignore`
  keeps the licensed files out of git.
- e2e `chart-studies.spec.ts`: panels open, a drawn line survives a reload and clears; the library chart (with a fake
  library) gets our bars and brand-named marks only.
- Not done: the Charting Library itself (the owner applies at TradingView); chart replay does not show the new studies.

### Added — Pulse Value: a value-investing check for every listed company (ADR-070, migration 67, 2 Dec 2026)
- Why: the owner wanted the Graham/Buffett idea (buy a business below what it is worth, judge it by profit, cash and
  debt over years) in the product, under our own name.
- `pipelines/eod/fundamentals.py` (weekly, `.github/workflows/fundamentals.yml`): yearly results from Yahoo, about 4
  fiscal years; EPS = profit / shares (Yahoo gives none for NSE); companies reporting in USD (Infosys) converted at the
  year-end rate; share-count and missing-field guards. Spot check: TCS FY2025 EPS 134.1 (reported 134.19), Coal India
  FY2025 57.6 (reported about 57.4). Tests `test_fundamentals.py` (in CI).
- Migration 67: `company_financials` (members read, service role writes), `market_valuation` view (Pulse Value =
  √(22.5 × EPS × book value per share), margin of safety, seven value checks, business strength), and two new
  `market_snapshot` columns (`value_margin_pct`, `value_checks`). DB test `35_value_check.sql`.
- Stock page: a "Value" tab (`components/market/value-check.tsx`, `lib/valuation.ts`); Markets: "Value" filter (below
  Pulse Value, 5+ checks) and a "Most below Pulse Value" sort. Research only, on every plan, no performance claims.
- First load (2 Dec 2026): 1,778 of 3,298 listed companies stored (1,480 with a Pulse Value, 407 below it); 362 of the
  top 500. Skipped: SME stocks Yahoo has no results for, and companies whose latest year disagrees with Yahoo's own
  book value (> 25 %) or trailing EPS (> 50 %), mostly after a bonus or split (HDFC Bank, Nestlé, Torrent Pharma):
  `inconsistent()` in `fundamentals.py` removes them rather than show a wrong value.
- Not done: the research note's weight-0 value line (planned) is left for later; split/bonus-adjusted share counts
  (from `corporate_actions`) would bring the skipped large companies back.

### Changed — landing page, round 2: interaction and trust (ADR-069, 28 Nov 2026)
- Why: scored against Groww, INDmoney, smallcase, Stripe, Wise and Linear (Zerodha, Upstox, Dhan and Robinhood refuse
  automated reads) on design, motion, clarity, interactivity and trust, the page averaged 6.4; interactivity and trust
  were the gaps. Now about 7.8.
- "Your money, followed two ways" gets an amount slider (₹10,000 to ₹10 lakh; growth from `SAME_MONEY`, so ₹10 lakh shows
  the tested figures). New `steps-story.tsx` (a sticky three-step "How it works" whose picture changes as you scroll),
  `proof.tsx` (`WorksWith`: the brokers the extension supports, in a slow strip; `TrustPoints`: four things true by
  design), and a price-alert card in the 3D hero. The dateline ticker and the layered "Inside a signal" planes left the
  home page (the planes stay on `components/marketing/signal-layers.tsx`).

### Changed — a new landing page with depth and motion (ADR-069, 27 Nov 2026)
- Why: the owner wanted the home page to feel as smooth and alive as Groww's, with 3D motion, short copy and nothing that
  looks AI-generated. Studied Groww, INDmoney and 21st.dev fintech heroes first (`design-system/quantspulse/pages/landing.md`).
- Hero: one headline, one button and a 3D stage of three real product cards (an example signal with its chart drawing
  itself, what ₹1 lakh became, how often each signal made money) that rise in, float, turn toward the pointer and part
  as you scroll (`components/landing/hero-stage.tsx`).
- New sections: "₹1 lakh, followed two ways" (`money-race.tsx`, from `SAME_MONEY`; bars grow and amounts count up in
  view, both periods), numbers that count up (`count-up.tsx`), a product grid of six live-looking cards
  (`feature-grid.tsx`), and a dark band with the extension's bar on a broker chart (`chart-band.tsx`). The old hero
  chart and "One page each" header made way; the privacy band, the page cards, the FAQ and the 3D "Inside a signal" stay.
- No library: CSS scroll timelines and transforms, rAF for the pointer, everything off with "reduce motion"
  (`components/landing/landing.css`). e2e `public.spec.ts` checks the race, the grid and hydration.

### Changed — brand names for the rules; "Am I too late?" shows why our signals (ADR-067, ADR-068, migration 66, 27 Nov 2026)
- Why: the owner asked that members never learn the technique behind a signal, and that the meter show why following
  our signals beats a normal indicator on another platform.
- Names: Apex, Vanguard, Bedrock, Phoenix, Voyager, Recoil, Springboard (old rules: "Classic … (old rule)") in
  `lib/rules.ts`, `lib/format.ts`, chart chips and markers, Signals page, Dry Run, settings, exit messages and research
  notes (migration 66 `private.rule_label`). Descriptions say what each rule is for, not how; `?strategy=` links use the
  brand slug; stored payload labels are no longer shown for live rules (`markerFromSignal`).
- Removed for members: the Pine script export (chart button, Integrations section) and Bedrock's regression line on the
  chart; `lib/pine-script.ts` is kept.
- "Am I too late?": the stage in one line, "Not by itself" with the tested reason, and what ₹10 lakh became following our
  trend signals against a 20/50 crossover, an RSI-30 bounce, a golden cross and the Nifty 50 (`SAME_MONEY` in
  `lib/head-start.ts`, from `research/strategies/portfolio_plain.py`; `head_start_plain.py` kept as the per-trade check
  that did not pass).
- Tests: unit, DB (16, 20, 24, 31) and e2e specs updated for the names; `chart-trade-view` checks no code is offered.

### Changed — small polish (27 Nov 2026)
- `SectionTabs`: one underline slides to the chosen tab (200 ms ease-out, none with reduced motion; the tab draws its own
  until measured). Trade-plan card headers no longer wrap ("Target / 1 / Hit"); fresh-buy cards keep the stop on one
  line. 3D tilt, glow and glass ideas from 21st.dev were left out: MASTER.md rules them out.

### Changed — shorter pages: explanations behind an "i" (27 Nov 2026)
- Why: the owner found the signed-in app too wordy (sub-headings, footnotes and sentences under every title) and asked
  for a clean, few-words interface with instructions in a hover "i".
- New `components/ui/info-tip.tsx` `InfoTip`: opens on hover, focus or tap, closes on Escape or a tap elsewhere, stays
  open under the pointer; the text is also in the page for screen readers. `PageHeader`'s `description` and the new
  `Panel` `info` prop now render one instead of a paragraph; `PageHeader` gains `subtitle` for a short visible line.
- Overview: the greeting's summary sentence is gone (the cards already show it); shorter set-up steps and empty states.
- Stock page: open signals are one line of numbers (signal, stop, review) with the reasoning behind an "i"; the Stay-in
  Plan, "Am I too late?", trade plan, history and backtest lose their long metas and footnotes.
- Signals: each rule card shows a one-line summary (the full rule behind its "i"), "Fresh buys" / "Dip-buy levels" /
  "Rules" titles, the weather sentence and the checks' method behind "i"; rule-health cards keep the numbers only.
- Every other app page (Market Radar, Markets, Alerts, Portfolio and its sub-pages, Research, News, Dry Run, Workspace,
  Integrations, Billing, Settings): filler eyebrows removed, descriptions and footnotes moved behind "i", empty states cut
  to a line. Dry Run's full disclosure still shows at the gate; later screens show one line with the rest behind "i".
- No R multiples anywhere a member looks: the trade plan shows "Stop loss" and "Target 1/2/3" with their % only (no
  "1R / 0.75R / 2.0R", "De-risking", "Core objective"); chart markers, price lines and the timeline say "Target 1" /
  "Stop"; KK results, the chart explainer and the Backtest Lab show % (its R column and CSV column are gone); the
  trade-odds read and the landing page specimen drop R. Files: `trade-plan.tsx`, `price-chart.tsx`, `backtest-lab.tsx`,
  `lib/signal-trade.ts`, `lib/backtest-engine.ts`, `lib/trade-odds.ts`, `marketing/sections.tsx`. The maths is unchanged.
- Chrome extension 1.2.3: the side-panel ladder and the bundled Pine script label "Stop loss" / "Target 1–3" without R;
  `public/downloads/quantspulse-terminal.zip` rebuilt from `extension/`.
- e2e: updated texts in `signals`, `setups`, `habits`, `rule-health`, `signal-checks`, `strategy-plan`,
  `chart-trade-view` specs; `signals`, `habits` and `signal-checks` now open an `InfoTip`.

### Added — a guard so Yahoo can't bring repaired prices back (ADR-066, migration 65, 27 Nov 2026)
- Why: the repair below rewrote bars Yahoo still serves wrong; the nightly ten-day re-fetch, a long backfill or a
  per-stock `--repair` would have written them back (the 13 and 20 Nov 2026 fixes the same evening), and Yahoo keeps
  emitting new placeholder days.
- `eod.py` `to_candles` no longer stores Yahoo's flat, zero-volume placeholder bars (as `eod-sync.ts` already did), so
  one can't overwrite a stored real bar; after a history reload it calls `svc_restore_candle_overrides`.
- Migration 65 `candle_overrides`: the repaired bars, and a trigger on `market_candles` that stores an overridden day's
  repaired values whatever any writer sends (rescaled by splits recorded after the repair); restore and read RPCs;
  service role only. Test `supabase/tests/34_candle_overrides.sql`.
- `audit.py` checks a repaired day against its override instead of Yahoo (`overrides_by_day`, `matches_override`),
  and lists the retired rules' frozen signals within 180 days after a repaired day for review instead of failing
  (`near_repair`; ICICIBANK's 26 Mar 2025 RSI exit was computed on the 18 Mar placeholder).
- The repaired stocks' RSI crossings (`rsi_events`, not the daily rows) were deleted and rebuilt from all stored
  candles, as migration 47 did: the analytics only upsert, so crossings computed on the wrong prices stayed.
- `pipelines/eod/overrides.py` loads a repair's bars into the table (`--remove` before a rollback); tests
  `test_overrides.py` (in CI), `test_eod.py` placeholder case, `test_audit.py` repaired days.

### Fixed — 6,406 wrong daily bars in 916 stocks, repaired from Choice FinX (ADR-066, 27 Nov 2026)
- Why: the owner asked to double-check our Yahoo prices against the Choice FinX data set up in `iron_Condors`. On 905
  sampled stocks 97.8 % of closes and all volumes matched; where they differed, NSE's bhavcopy agreed with Choice in
  every case checked. Yahoo had left placeholder bars (flat, zero volume, the previous close) on 18 Mar 2025 (467 of
  488 stored bars) and 15 Jan 2024 (93 of 429), wrong bars on 2 May 2025 (~100 stocks; Ambuja 528.45 vs NSE 531.70),
  short runs where a small stock's last trade was stored instead of its official close, recent-window rights/demerger
  adjustments that broke a series for a week (GENESYS Jul 2026 about 32 % low, SHIVAMAUTO Oct 2026 16 % low), and opens
  copied from the close on illiquid stocks.
- What: production `market_candles` rewritten for those bars only (4,921 placeholder days, 495 short-run days, 990
  open/high/low fixes), each scaled to our own split/bonus adjustment where it differs (KIMS 1:5 split, Siemens Energy
  demerger, CCAVENUE 10:1 consolidation); then analytics, signal checks and research notes rebuilt for those stocks
  (the alert notifier was not run). 16 repaired days are now held by the price guard (ADR-053) until reviewed.
- Not changed: corporate-action stretches where only the adjustment differs (ours is right: Choice leaves splits and
  demergers unadjusted and adjusted CONCOR's bonus twice); differences of a paisa (Choice truncates some prices);
  special sessions Choice has and we skip; ARIHANTACA, DUCON, OLIL and the MIDCAP ETF (held for review).
- Where: one-off scripts, the plan and a full backup of every old bar in `reports/choice_repair_2026-11-27/` (local,
  not committed; `python apply.py --rollback` removes their overrides and restores the old bars).

### Added — admin: Owner strategies, the owner's two records as they are (ADR-065, 26 Nov 2026)
- Why: the owner asked to add two strategies from result files, a signal strategy (Monthly Breakout) and a portfolio
  (Cycle Analysis), "as they are". Neither file says what makes a buy, so they are stored and shown as records, priced
  today, not run as live rules.
- Database (migration 64 `owner_strategies`): `owner_strategies` (one row per record: the file's date, totals,
  assumptions, the review's findings) and `owner_strategy_items` (trades, holdings, buys as JSON); RLS on with no
  policies and no grants to members, read with the service role after the admin check. Test
  `supabase/tests/33_owner_strategies.sql`.
- Loader `research/strategies/load_owner_strategies.py --breakout FILE --portfolio FILE [--dry-run]`: matches the
  portfolio's vendor codes to NSE symbols by name (467 of 468), flags buys whose share count is not Rs 1 lakh / price and
  the three corporate actions the review found missing, and replaces the stored rows.
- `/admin?tab=strategies` (`app/admin/strategies-tab.tsx`, `strategies-explorer.tsx`): a switch between the two; for
  Monthly Breakout the file's success rate next to how many trades made money, the median trade, stopped trades' average
  and worst loss, how it works, the review's findings, and every trade (filters: still held, sold at the stop, reached
  +20 % then stopped, never reached +20 %; search; order). Trades still held in the file follow the same stop on the
  stored month-end closes after 24 Aug 2026 and are priced at today's close. For Cycle Analysis: money put in, the
  file's value, today's value, the file's XIRR and today's, the Nifty 500 and random-date yardsticks, buys by signal,
  and every stock with its problems (filter "Only stocks to check").
- Math `lib/owner-strategies.ts` (`breakoutOutcome`, `breakoutSummary`, `holdingToday`, `xirr`, `portfolioXirr`,
  `monthEndCloses`, `splitFactors`), tests `owner-strategies.test.mts`; data `server/privileged/owner-strategies.ts`
  (`getOwnerRecords`, cached an hour, tag `OWNER_STRATEGIES_TAG`; `getOwnerLive`, market data with the admin's own
  sign-in). `e2e/security.spec.ts`: the tab is a 404 for a member.

### Changed — a faster admin console (ADR-064, 19 Nov 2026)
- Why: every tab and every Signals filter took 2–3 seconds: a filter was a full page reload, each tab waited for all of
  its data (and the ~15-count database inventory, on every tab, for the header's EOD date) before showing anything, and
  the admin check ran three times one after another.
- Signals tab (`app/admin/signals-explorer.tsx`, `server/admin-signals.ts` `loadSignalSessions`): all ten sessions come
  with the page in two round trips (was three, plus a year of rule health); the session picker, Show buttons, rule cards
  and every filter now work in the browser (25–40 ms, measured) and the URL follows (`history.replaceState`), so a view
  can still be shared. The search filters as you type; no Apply button.
- Every tab (`app/admin/page.tsx`): the header and tabs are sent at once and the open tab streams in behind a skeleton
  (`Suspense`, `loading.tsx`); the clicked tab lights up immediately with a pending dot (`app/admin/admin-tabs.tsx`,
  `useLinkStatus`); each tab reads only what it shows. The header's EOD date is one small read (`getLatestEod`).
- `server/privileged/admin.ts`: `isPlatformAdmin` is asked once per request (React `cache`); the database inventory and
  platform counts are kept 60 seconds across requests (`unstable_cache`, tag `ADMIN_COUNTS_TAG`, cleared by every admin
  action with `updateTag`). `server/market-data.ts` `getLatestRuleHealth` reads only each rule's latest check.
- Measured on a local production build (this machine is ~200 ms from the database per round trip; Vercel is next to
  it): Overview 4.8 s → 0.9 s, Database & Pipelines 2.8 s → 0.9 s, a Signals filter 2–3 s → 0.03 s.
- Fixed: the Accounts search landed on Overview (the form didn't keep the tab); it now stays on Accounts and moves within
  the app (`next/form`).

### Added — admin: Signals after the close (ADR-063, 19 Nov 2026)
- Why: the owner wanted one place to see, after each day's prices are loaded, which stocks each of the seven rules
  picked: how many per rule, which ones, and what the rule does the next session, with filters.
- `/admin?tab=signals` (`app/admin/signals-tab.tsx`, second tab of the console): a picker of the last ten sessions (with
  the stocks bought or given a dip-buy level on each), totals (stocks with a buy, buy signals, dip-buy levels for the
  next session, stocks on 2+ rules, exits), one card per rule (buys, levels, exits, rule health, the stocks as links,
  why Strong trend is quiet when the market is not sunny) and a table of stocks with each rule's signal, what the rule
  does next ("Buys at the next open", "Buys the next session only if it trades at ₹X or lower", "Sold: safety stop"),
  the signal close, the safety stop (SuperTrend breakout: none) and the latest price. Filters: stock search, rule,
  Show (buys and dip levels / buys / levels / exits / everything), company size, board, sector, 2+ rules, sort; all in
  the URL. Says when the newest prices are in but the rules have not run on them yet.
- Data (`server/admin-signals.ts` `loadDaySignals`, `lib/admin-signals.ts`): `trading_signals`, `signal_watch`,
  `market_snapshot`, `signal_checks`, `rule_health`, read with the admin's own sign-in (market data; no service role, no
  one's lists or holdings). Unit tests `lib/admin-signals.test.mts`; `e2e/security.spec.ts` checks the tab is a 404 for
  non-admins.
- Fixed on the way: the console header's "EOD" date and the Overview freshness showed "—" / stale because the newest
  `market_snapshot.as_of` was read with symbols that have no quote sorted first (`server/privileged/admin.ts`).

### Fixed — news for smaller companies (ADR-062, 19 Nov 2026)
- Why: in the last 14 days 85 % of the 100 largest companies had a headline but only 7 % of everything past the 500
  largest. Two causes: headlines were matched by name only for the 500 largest, and the per-company search reached about
  25 companies a day (8 per run, 3 of them retired symbols that never left the front of the queue, and GitHub fires the
  schedule ~5 times a day), so 2,747 of 3,619 had never been searched.
- Matching (`lib/news/match.ts`): every listed company is now matched by name under stricter rules (`smallNameForms`):
  the full name; a one-word name only in its own capitals and never a common word (`COMMON_ONE_WORD`); the shorter form
  headlines use ("Indo Count", "Tata Teleservices") only in its own capitals and only when no other company shares it;
  never a small company's ticker. A broker credited after "target of Rs 900:" is no longer linked as the subject. A
  first-word pre-check makes matching 25x faster (0.13 ms a headline). On 30 days of stored headlines: 1,109 companies
  with news instead of 466, 1,927 more links, and 13 links dropped, all of them wrong before ("Vedanta Oil and Gas" was
  linked to Vedanta, "Sun Pharma Advanced Research" to Sun Pharma, "Jay Bharat Maruti" to Maruti).
- Quote pages (`lib/news/feed.ts` `isQuotePage`): "X Share Price Live Today", "(X.NS) interactive stock chart", "X Ltd
  Announcements - Business Standard" and machine-written price notes are not news and are no longer stored (394 of
  14,941 stored in 30 days; the relink command unlinks those already stored).
- Search (`server/privileged/news.ts`, migration 63 `svc_claim_news_search`): 40 companies a run instead of 8, four at
  a time, side by side with the feeds; stocks someone watches or holds come first once 6 hours old, then never-searched
  and larger companies; retired symbols, ETFs and indices are out of the queue; claimed stocks are stamped at once, so a
  failure can't block the queue and overlapping runs never repeat a stock; the query asks only for the last 14 days and
  for the short name; if the site says slow down, the run stops searching and puts the rest back at the front. A live
  try on 20 small companies kept 73 recent stories instead of 29, in 3.6 seconds.
- Stock pages (`app/app/markets/[symbol]/page.tsx`, `refreshSymbolNews`): when a stock has no headline in 6 hours, its
  news is searched after the page is sent (`after()`; the page never waits), at most once per stock per 6 hours however
  many people open it, and not while 30 searches ran in the last minute. The next visit shows what it found.
- Schedules: `NEWS_SEARCH_SYMBOLS` 40 in `news-ingest.yml`, the cron route, the CLI and the admin "Fetch now".
- Tests: `news.test.mts` (small names, short forms, shared forms, common words, broker credits, quote pages),
  `supabase/tests/32_news_search_claim.sql` (queue order, stamping, page claims, busy guard, grants).

### Fixed — whole-system check (18 Nov 2026)
- Rule health history was cut at 1,000 rows (PostgREST's page): a year of daily rows for seven rules is 1,130 today, so
  each rule's sparkline lost its oldest weeks. `getRuleHealth` (`server/market-data.ts`) now reads every page.
- Portfolio realised gains read at most 1,000 sales (the query asked for 5,000, PostgREST returns 1,000): an imported
  tradebook with more sales showed an incomplete total. `app/app/portfolio/page.tsx` now pages with `pageAll`.
- `e2e/rule-health.spec.ts` expects seven health cards (one per live rule) and checks SuperTrend breakout's.
- Checked, no change needed: every rule's live signals against its independent Python version on the live prices the
  rules read (Secular trend and SuperTrend breakout identical; RSI dip and KK dip identical for today's 500 largest;
  the rest differ only in early 2024 history and SMA trend's day-by-day leader ranking), all 15 database jobs (7 days, no
  failures), rule health on all seven rules, next quarter's RSI dip refit (dry run), production logs (no errors, no 5xx).


### Added — SuperTrend breakout, the owner's seventh rule (ADR-061, 18 Nov 2026)
- Why: the owner's AmiBroker rule ("200DMA LR SuperTrend NEXT OPEN ENTRY & EXIT"): the 25-day regression slope of the
  195-day average above 0, SuperTrend (10, 3) turning up, a later close at or above that day's high + 0.05; buy at the
  next open, sell at the next open after SuperTrend turns down, no stop. Tested first, it did not pass the house check
  (its entries did no better than a random uptrend day with the same exit; 2024-26 made 4.5 % a year in 10 slots against
  15.5 % for the trend rules; four changed versions also failed). The owner chose to add it; its record is shown as it is.
- Research (`research/strategies/`): `supertrend_lr.py`, `supertrend_v2.py` (the tests), `ab_check.py` (the formula
  ported line by line: 99.7 % of trades identical to the first test), `st_stock_level.py` (stock by stock),
  `record_supertrend.py` (the record: Jul 2019 – Oct 2026, 3,158 trades, 41.0 % made money, +5.28 % a trade; 2024-26
  1,258 trades, 33.5 %, +0.65 %; a random day with the same exit 32.4 %, +0.57 %), `pglite_supertrend.mjs` (the SQL on
  the live candles: all 2,880 signals equal to the Python port's, after the price guard's repairs).
- Database: migration 62 `private.refresh_supertrend_breakout` (reads `trusted_candles`; continues from the last stored
  signal: after a sale from the next session, after a buy holding it), and the rule lists (`rule_label`,
  `signal_trades`, `rule_trades`, `rebuild_rule_signals`, `svc_refresh_market_analytics`, the `market-analytics` cron);
  holders may choose it for messages (off by default); its `rule_expectations` row. Signals from 2 May 2024 (stored
  prices). Test `31_supertrend_breakout`; `17_rule_history` now counts every live rule's signals.
- App: `lib/rules.ts` (`supertrend_breakout`, tag ST, `hasSuperTrendExit`), labels and plain sentences, the Signals page
  card and open-buy plan ("No safety stop", sells when SuperTrend turns down), the stock page's open-trend note, the
  chart's SuperTrend filter and "ST BUY" marks, a Pine Script that follows the formula, the dry run, and "Am I too late?"
  (`head_start.py` now includes it; the other rules' numbers are unchanged). The Stay-in Plan stays with the four rules
  it was tested on.
- Copy: "seven rules" everywhere; "every buy comes with a safety stop" now says six of the seven.

### Added — three paid features: "Am I too late?", "Your trading habits", Stay-in Plan (ADR-059/060, 17 Nov 2026)
- Why: the owner asked for exclusive features to sell around the motive "be in a long trend at Rs 200, not after the
  breakout at Rs 400", and chose these three. Each was tested or defined before any result was seen.
- "Am I too late?" on the stock page (`lib/head-start.ts`, `lib/head-start-data.ts`, `components/market/head-start.tsx`):
  where the price stands against its 1-year low and range, and each rule's past trades from the same stage, period by
  period next to the rule's own median. The test (`research/strategies/head_start.py`, 2019-26) found being nearer the
  low did not make trades better (dip rules did better further up, in both periods), so the copy never says "early is
  better".
- "Your trading habits" at `/app/portfolio/mirror` (`lib/behaviour-mirror.ts`, `server/behaviour-mirror.ts`): how long
  you kept winners and losers, what stocks did in the 60 sessions after you sold, buying after a 10 %+ run-up, and the
  size of wins and losses (with the share of winnings the three largest losses took back). Past facts, not advice;
  needs 5 trades (3 a side). Linked from Portfolio ("Your habits").
- Stay-in Plan (`lib/stay-in.ts`, `components/market/stay-in.tsx`, migration 61): `research/strategies/stay_in.py`
  passed its pre-set check (hold to the first close below the 200-day average: 30.5 % vs 24.2 % a year in 2019-23,
  19.6 % vs 15.5 % in 2024-26, worst fall within 5 points), shown with its caveats. A card on stocks a trend rule bought;
  a message to holders who turn it on in Settings (off by default), sent once per buy by the nightly notifier. The
  rules' own plans are unchanged.
- Plans: keys `head_start`, `behaviour_mirror` (migration 60) and `stay_in` (migration 61) on Pro and Pro Plus; listed on
  Pricing and Billing. Both migrations are applied live; `npm run test:remote` 31/31.
- Fixed on the way: `notification_prefs` grants update per column, so a new column needs its own grant (the settings
  upsert would have failed); the meter's period headers were cut off at desktop width.
- Tests: unit +28 (head-start, behaviour-mirror, stay-in; 233 in all), database `29_paid_features`, `30_stay_in` (97 files
  locally, 31 live), Playwright `habits` (4) and two pages added to `a11y`.

### Fixed — deep check: news research timeout, silent write failures (16 Nov 2026)
- Why: the owner asked for a deep check of the code, the logic and the logs. Typecheck, lint, 205 unit, 50 pipeline,
  93 database test files and the build were green; production (Vercel) showed no errors or 5xx; the database's pg_cron
  jobs had no failures in 7 days. The logs showed one real fault, and the review found writes whose result was ignored.
- News ingest: every run since at least 9 Nov 2026 ended with `research: canceling statement due to statement timeout`
  while the job stayed green. It rebuilt the research notes of the whole market (~3,600 stocks) in one API call, which
  takes ~45 s against the API's 8 s limit, so headlines reached the notes only at the next database cron (none at
  weekends). It now rebuilds only the stocks that got a headline in that run, 100 to a call, halving a batch that still
  times out (`refreshResearch` in `server/privileged/news.ts`, as `pipelines/eod` does; 100 uncached stocks took
  4.5 s). `--relink` rebuilds the stocks whose links changed. `scripts/ingest-news.mts` prints every error and failed
  feed as a GitHub `::warning::` and fails the run when headlines could not be saved.
- Writes that ignored their result now validate the id, check for an error and for zero rows (rule 11) and say why:
  deleting an AI key (`integrations/actions.ts`), revoking an invitation and removing a member (`workspace/actions.ts`),
  withdrawing a consent (`settings/actions.ts`; `applyConsentWithdrawal` now throws when the AI keys could not be
  removed), onboarding (`welcome/actions.ts`: a failed save returns to the page with a fixed message instead of
  looping through the consent gate), and removing a stock from the radar (`components/market/radar-toggle.tsx` shows
  the error; it was dropped before).
- Found, not changed (owner action): `GITHUB_DISPATCH_TOKEN` and `GITHUB_REPO` are not set in Vercel, so the 17:00 IST
  cron never starts the full GitHub load (ADR-043) and it runs on GitHub's schedule, 5-8 h late.

### Changed — production pass: public pages from cache, 3D and motion, About page, NSE price check, audit fixes (ADR-057/058, 16 Nov 2026)
- Why: the owner asked for a fast, smooth, robust, easy system ready for production, pages built to rank, modern 3D
  motion, and a proper check of what works and what does not. A read-only audit (all tests green: 448 database
  assertions, 205 unit, 27 pipeline) found the issues fixed or listed below.
- Speed (ADR-058): the public pages no longer read the request. Theme from an inline `<head>` script (`lib/theme.ts`,
  `shell/theme-sync.tsx`, `theme-toggle.tsx`); signed-in buttons as client islands (`marketing/session-links.tsx`,
  `lib/supabase/use-signed-in.ts`); `/?deleted=1` note in the browser (`marketing/deleted-banner.tsx`); /pricing reads
  plans without cookies (`lib/supabase/public.ts`) and revalidates hourly. Home, About, Method, Chrome extension, FAQ,
  Research, every note, legal, `llms.txt` and the sitemap are now prerendered.
- 3D and motion (ADR-057): home "What every signal is made of" (`marketing/signal-layers.*`, four planes that lift
  apart as you scroll); Method rule cards tilt; in the app, each section glides in (`app/app/template.tsx`,
  `app-motion.css`), the sidebar highlight slides, the first rows of the radar, alerts and positions tables settle, and
  13 new page-shaped loading skeletons (`app/app/**/loading.tsx`, new helpers in `ui/skeleton.tsx`). Transforms only,
  nothing loops, reduced motion turns it off.
- SEO/GEO: new `/about` (how every rule is tested, data, limits; `AboutPage` JSON-LD), in the sitemap and `llms.txt`.
- NSE second opinion (ADR-057): `pipelines/eod/nse_check.py` + `test_nse_check.py` (23 tests) compare the newest
  stored candle with NSE's own bhavcopy and check big one-day moves against NSE's corporate actions; a non-failing step
  in `market-eod.yml`. Self-test passed from GitHub Actions on 16 Nov 2026.
- Fixes from the audit: the portfolio AI reads no longer ask the model for trades, stop-losses, trimming or tax-loss
  harvesting (personalised advice; `server/privileged/ai.ts`), and their buttons use plain words
  (`components/portfolio/ai-diagnostic.tsx`); deleting or pausing an alert and removing a radar stock or list now
  validate the id, check the result and say when nothing changed (`alerts/actions.ts`, `watchlist/actions.ts`,
  `ui/confirm-button.tsx`, `alerts/status-toggle.tsx`); the invite page shows its own sentences, never text from the
  address (`invite/[token]/page.tsx`); the in-app price sync pages past 1,000 rows, looks symbols up in batches and
  reports read errors (`eod-sync.ts`); it reports failure when nothing was written or a write failed, the cron answers
  502 then, and the GitHub full load is started first so it still runs if the sync times out
  (`api/cron/market-eod/route.ts`).
- Not done (ROADMAP): one trial per user, the consent gate on every /app page, the sync's User-Agent, limits on the
  extension quote API, the extension's localhost permission and page observer, an audit-hash pepper, and the remaining
  error-ignoring actions.

### Changed — a new home hero, "Method" for "How it works", SEO + GEO on every public page, animated Research charts (ADR-056, 12 Nov 2026)
- Why: the hero read as unprofessional, "How it works" did not sound like a product page, and the pages lacked the
  headings, structured data and answer-first copy search and AI engines use. The owner's USP ("signals before the
  breakout, at a lower price") was tested first and is not supported (see below), so the copy claims only what is.
- Research: `research/strategies/early_entry.py` (each live rule vs the next 50-day breakout and random days) and
  `pre_breakout.py` (a candidate rule for the claim: passed 2019-23, failed 2024-26). No live rule changed.
- Home (`app/(site)/page.tsx`): H1 "NSE stock signals you can check before you trust them.", a two-sentence lead, two
  buttons, three figures; `components/marketing/signal-anatomy.tsx` replaces `hero-scene.tsx` (deleted): an
  illustrative signal, stop and plan drawn in on load, with a keyboard/pointer scrubber. Own title, description,
  canonical; Organization + WebSite JSON-LD.
- `/how-it-works` → `/method` (308 in `next.config.ts`; navbar, footer, cards, sitemap, old `#how` link): the six rules
  as H3s with links to their notes.
- Every topic page: an answer-first lead, real H2s (`HowSteps`, `ExtensionBody`, `PricingCards`, `MorePages` "Keep
  reading"), FAQ questions as headings (`FaqList` `level`); `SoftwareApplication` + `Offer`s on /pricing (from
  `plans`) and /chrome-extension; breadcrumb on /blog. New `lib/site.ts` (`DEFINITION`, `ORGANIZATION`),
  `app/llms.txt/route.ts`, `app/opengraph-image.tsx`; sitemap `lastModified`.
- Research charts (`components/blog/*`: `use-in-view.ts`, `motion.tsx`, `chart-motion.ts`, `chart-motion.css`): bars
  grow, lines draw, markers pop and stat tiles count up, once, when in view; switching the measure slides the bars;
  the server HTML is the finished chart; text never fades; nothing with "reduce motion".
- Tests: `e2e/public.spec.ts` (new H1, home canonical, the hero chart's keyboard, `/how-it-works` forwards).

### Fixed — moving between public pages is smooth: the navbar stays, the drop slides, the page glides in (ADR-055, 12 Nov 2026)
- Why: each navbar click was a full page reload (the items were plain `<a>` links), and home, the four pages and Research
  each rendered their own navbar, so the bar was rebuilt and the water drop jumped instead of sliding.
- Home (`app/page.tsx`) and Research (`app/blog/*`) moved into `app/(site)/`, sharing its layout (the separate
  `blog/layout.tsx` is gone); URLs are unchanged. `components/ui/liquid-glass-navbar.tsx` uses `next/link` and lets the
  drop appear in place when it was hidden (home); `components/marketing/landing-nav.tsx` moves the drop on click, before
  the server answers. New `app/(site)/template.tsx` + `.page-in` in `globals.css`: each page slides up 14 px (movement
  only; off with reduced motion).
- Test: `e2e/public.spec.ts` "the navbar stays put between pages" (same document and navbar element across three clicks).

### Changed — How it works, the extension, pricing and the FAQ are their own pages; Research gets the motion (ADR-055, 11 Nov 2026)
- Why: the Research pages had none of the landing page's motion (ADR-054 had limited it to `/`), and one long page gave
  four topics one title and one URL, so none could rank for its own searches.
- New pages `/how-it-works`, `/chrome-extension`, `/pricing`, `/faq`: one H1 each, own title/description/canonical/Open
  Graph, breadcrumb structured data (plus `FAQPage` on /faq), links to the other pages, listed in the sitemap. Home
  keeps the hero, ticker, a card per page, the privacy band and three questions. Old `/#pricing`-style links forward.
- The glass navbar links to the pages and lights the one you are on, on every public page (Research and legal too);
  the footer lists the pages. Research index and notes: headings arrive line by line, cards tilt and rise in, charts and
  tables rise in; running text stays still. Still nothing with "reduce motion".
- Files: `web/src/app/(site)/{layout,how-it-works/page,chrome-extension/page,pricing/page,faq/page}.tsx`,
  `web/src/components/marketing/{sections,legacy-hash,landing-nav,site-nav}.tsx`, `web/src/app/page.tsx`,
  `web/src/app/blog/{page,[slug]/page}.tsx`, `web/src/components/blog/post-body.tsx`,
  `web/src/components/ui/liquid-glass-navbar.tsx`, `web/src/app/sitemap.ts`, `web/e2e/public.spec.ts`.

### Changed — the landing page redesigned with 3D depth and motion (ADR-054, 11 Nov 2026)
- Hero: the signal chart now sits on a tilted 3D stage with cards floating in front at different depths (the buy, the
  Market Radar, the safety stop, rule health); it leans toward the pointer and flattens as you scroll. The headline
  slides in line by line. How-it-works, extension and pricing cards tilt under the pointer; sections rise in with a
  slight 3D turn; the extension preview flattens like a screen as it scrolls in; the dateline is a slow ticker; the
  pricing cards are separate with Pro lifted. CSS 3D, no new library; still with "reduce motion"; ideas from 21st.dev,
  no paid code. Copy corrected: six published rules (was five).
- Files: `web/src/app/page.tsx`, `web/src/components/marketing/{hero-scene,tilt}.tsx`, `web/src/app/globals.css`.

### Added — a liquid-glass navbar on the landing page (ADR-054, 11 Nov 2026)
- The landing page's section links are now a floating glass pill at the top: a water drop (WebGL, a CSS drop without
  it) sits on the section you are reading and stretches to the next one; icons only below 1280 px, hidden on phones as
  before. From a 21st.dev component the owner shared, adapted: Phosphor icons, theme ink, the glass tinted with the page
  background so the labels read over the dark Privacy band, no sound, and no animation while nothing happens. The app,
  the blog and the legal pages are unchanged (design rule 16 still applies there).
- Files: `web/src/components/ui/liquid-glass-navbar.tsx`, `web/src/components/marketing/{landing-nav,site-nav}.tsx`,
  `web/src/app/page.tsx`.

### Changed — the phone bottom bar's highlight slides between tabs (11 Nov 2026)
- A pill behind the active tab's icon slides to the tab you tap, stretching toward it on the way (the leading edge moves
  first, the trailing edge follows) and settling with a small overshoot; the active label goes bold and the icon hops.
  It moves on the tap, not when the next page has rendered; pages in the More sheet keep it on More. Zen Linen colours
  in light and dark, plain CSS (nothing runs while it is still), no motion with "reduce motion". The idea comes from a
  liquid-glass navbar the owner shared; the glass, gradients and WebGL water were left out (design rule 16).
- Files: `web/src/components/shell/sidebar.tsx` (`MobileNav`), `web/src/app/globals.css` (`.nav-pill`, `.nav-hop`).

### Fixed — the alert's Armed/Paused switch (11 Nov 2026)
- In a narrow Alerts table column the switch's track shrank and its knob sat over the label ("
med"). The track no
  longer shrinks, the knob is pinned to its track, the label stays on one line, and the "off" track is a little darker so
  a paused alert is easier to see. The Settings switch got the same knob pinning and colour.
- Files: `web/src/app/app/alerts/status-toggle.tsx`, `web/src/app/app/settings/forms.tsx`.

### Fixed — system audit, 9 Nov 2026 (migration 59)
- **Admin console 5–7 s → about 1 s.** Every tab read every tab's data, and the inventory counted the big tables exactly
  (the ~1M candle rows alone took 3–5 s). Now only the open tab's data is read, and the candle, signal, RSI, news, notes
  and audit counts are the planner's estimate (marked as estimates).
- **Admin inventory was wrong in three places:** segment counts came from the first 1,000 of ~3,700 symbols (now counted
  in the database: 2,748 equity, 577 SME, 325 ETF, 21 index); the research-notes read asked for a column that does not
  exist and showed 0 (now `generated_at`); four descriptions were untrue (prices "from verified NSE sources" — they are
  Yahoo end of day; signals named the retired rules; a "cryptographic" audit log; "GST compliance" for payments).
- **Signal lists:** `trading_signals` had indexes by stock only, so the Signals page's newest-200 reads sorted the whole
  table: 0.7–0.8 s when it is not cached (up to 7.7 s under load). Migration 59 adds `(strategy, generated_at desc)` and
  `(generated_at desc)` (about 2 MB each).
- **Independent reviews of migrations 57–58 (database) and the admin changes (security)** found no critical issue; fixed
  what they found:
  - a market-wide day now also needs the NIFTY 50's low at least 3 % under its close before (5 of 842 stored sessions);
    before, any 3 flagged large companies switched the guard off, so a vendor glitch across a few stocks would have passed.
    23 Jan 2024 (NIFTY −2.0 %) is no longer market-wide: its 4 flags wait for review and those stocks' rules were rebuilt;
  - an admin review now also rewrites that stock's signal conditions (they belonged to the rebuilt buys);
  - market days are worked out one writer at a time (two overlapping price loads could each miss the third flag), and
    flags whose day is no longer stored are not counted;
  - `candle_checks_review` (the 500 largest, stored days only) feeds the admin panel, which no longer passes 500 symbols in
    the URL, and the stock page, whose note is now shown only where the rules run and an admin can review;
  - the review action checks the date properly (`z.iso.date()`), and a failed audit write no longer reports a saved
    review as failed.
- Files: `web/src/app/admin/{page,actions}.tsx`, `web/src/server/privileged/admin.ts`, `web/src/app/app/markets/[symbol]/page.tsx`,
  `web/e2e/price-guard.spec.ts`, `supabase/migrations/…59_audit_fixes.sql`, `supabase/tests/{27_price_guard_market_days,28_audit_fixes}.sql`.

### Added — price guard and signal conditions (ADR-053; migration 57)
- **Price guard.** Yahoo sometimes serves a day's open, low or high far from the closes around it (6 Nov 2026: CLEANMAX
  "opened" at ₹1,021.20 between closes of ₹1,276.50 and ₹1,259.70, and the SMA 20/50 trend trade there was stopped out
  at −29 %). A day more than 12 % away from both the close before and its own close is now flagged as it is written
  (statement triggers on `market_candles`; 1,284 stored days, 108 among the 500 largest). Until an admin calls the price
  real, the six rules, the grades, the RSI dip check and price alerts read it through `private.trusted_candles`, where
  only the close counts for that day. Stored prices are not changed; the chart still shows what Yahoo sent.
- **Review.** Admin → Database & Pipelines → "Prices to check": each flagged day with the close before, what looked
  wrong, and "Bad price" / "Real price" (`svc_review_candle`; when that changes what the rules read, the stock's rule
  history is worked out again). Audit log: the verdict only, no symbol.
- **Stock page.** Under the chart, a plain note when a day's price was set aside and what the rules used instead.
- **Audit and pipeline.** `audit.py` fails if the database's flags differ from the rule and lists days waiting for a
  review; `eod.py` prints the recent ones after loading prices.
- **Signal conditions.** Every buy of the six rules now keeps the market and the stock as they were at its close
  (`signal_conditions`: the RSI dip check's 23 numbers, such as distance from the 50- and 200-day averages, RSI, ATR,
  volume, relative strength, sector rank, Nifty trend, VIX, weather and market breadth, plus how crowded the rule was:
  buys that day, trades still open, and open in the same sector). Point in time; frozen once written; back-filled for
  every stored buy and written nightly after the breadth. It is what research needs to learn which conditions each rule
  works in; nothing in the app changes on it yet.
- **Market-wide days count as real (migration 58).** The rebuild preview showed the guard setting aside two real crashes:
  4 Jun 2024 (election results, 9 of the 500 largest flagged) and 7 Apr 2025 (tariffs, 32 flagged), and with them real
  dip-rule and Strong trend wins. A bad Yahoo price is one stock's (56 of the other flagged days among the 500 largest
  have one company), so when 3 or more of the 500 largest are flagged on the same day every flag of that day gets status
  `market`, read like `real`. Conditions near those days were written again.
- Not done here: past trades are not rewritten by the migration. 48 trades in 33 stocks had a flagged day while open;
  rebuilding those stocks (`supabase/scripts/rebuild-rules.mjs --symbols …`) is a separate step.
- Files: `supabase/migrations/…57_price_guard.sql`, `supabase/tests/26_price_guard.sql`, `web/src/lib/price-checks.ts`
  (+ test), `web/src/server/privileged/admin.ts`, `web/src/app/admin/{page,actions,price-review-form}.tsx`,
  `web/src/app/app/markets/[symbol]/page.tsx`, `pipelines/eod/{audit,test_audit,eod}.py`.

### Fixed — the Research list no longer times out under load (ADR-052; migration 56)
- The list, its three stance counts and the two "turned" lists read `public.research_list`, one row per stock with only
  the list's columns (2,878 rows, about 1 MB), instead of the `research_latest` view, which walks every stock's notes
  (the 33 MB notes table) six times per page load: 3.2 s cold and 0.2 s warm before, about 150 ms (mostly the network)
  now. Under load the old reads passed the 8 s limit and the page said "The notes didn't load".
- Kept in step by statement triggers on `research_notes` (new, rewritten and deleted notes) and on `market_symbols` (a
  name, sector, segment, size rank or listing change). One stock's full note still reads the view.
- Files: `supabase/migrations/…56_research_list.sql`, `supabase/tests/25_research_list.sql`, `app/app/research/page.tsx`.

### Added — Secular trend, the sixth rule (ADR-051; migration 55)
- **Secular trend** (the owner's rule, from Pring's Special K): buy when Secular trend crosses above its signal line (its
  50-day average, averaged again over 50 days) while it is flat or rising and still below −150, a deep, long slump
  starting to turn up. The plan is the other trend rules': a safety stop 4× ATR14 under the signal close, otherwise out
  at the 60th session; the 500 largest companies; one trade per stock.
- **Tested record** of the exact rule (record_secular.py, Jul 2019 – Oct 2026): 450 trades, 53 in 100 made money,
  +6.8 % a trade after costs, most of them in the 2020 rebound; 2024 – Oct 2026: 84 trades, 39 in 100, +1.4 % (a random
  day below −150: 34 in 100, −0.5 %). Shown on the Signals page as it is, and the yardstick for its rule health.
- **Live from 9 Nov 2026, no back history:** it needs 823 sessions before its signal line has a value and the database
  keeps about 843 for the 500 largest (ADR-041), so it is worked out from the last stored days only. The 500 largest now
  keep 1,300 days (was 1,250), so the margin grows as days are added; no re-download.
- **Checked twice:** the SQL run on the read-only copy of the live candles writes exactly the signals an independent
  Python version expects (12 of 12: 11 buys and 1 exit, same stops and reasons); a database test on made-up prices
  matches Python to the day (buy day 894, exit day 954).
- Everywhere the rules are listed: the chart's rule bar (Secular trend, "SEC BUY"), the Signals page card and its tested
  record, rule health, Pine script (TradingView, with the −150 line as an input), Dry Run, your trades next to the rules,
  holders' message choices (off by default), names in research notes.
- Files: `supabase/migrations/…55_secular_trend.sql`, `supabase/tests/24_secular_trend.sql` (+ tests 09 and 17 for 1,300
  days), `lib/{rules,format,signal-trade,strong-trend,pine-script}.ts` (+ tests), `components/charts/price-chart.tsx`,
  `app/app/signals/page.tsx`, `components/dry-run/dry-run-studio.tsx`, `components/market/pine-script-generator-panel.tsx`,
  `research/strategies/{download_long,specialk,secular_trend,record_secular}.py`, `pglite_secular.mjs`; e2e specs that
  count the rules.
- Also: a rule card now says "1 trade closed", not "1 trades closed" (`app/app/signals/page.tsx`).

### Added — your trades next to the rules' trades (Step D, ADR-050; migration 54)
- **Portfolio → Next to the rules** (`/app/portfolio/compare`, Pro): each of your buys next to every live rule that was
  in the stock at the time (its trade open on your buy date, or it bought within the next 10 trading sessions), and each
  sale next to a rule that was holding that day. Every match is shown, better or worse; nothing is picked after the fact.
- **The two "would have" lines, on the rule's whole trade**: "You would have paid ₹200 a share less (₹2,000 on your 10
  shares)" and "You would have made ₹2,522 more": your same money through the rule's trade to its sale (or the last
  close while open), less the same charges as yours, against what that purchase of yours made (oldest shares sold
  first). Sales: "Selling with the rule, you would have made ₹1,500 more". Splits between the dates are allowed for.
- A summary (how many of your buys a rule was in, buys from before the records start, opening balances not compared),
  a table by rule, filters (rule, stock, buys or sales, the rule did better or worse), pages of 20, Export CSV, and
  "How we match". Each stock's history page shows its own comparison; the import result links to the page.
- `public.rule_trades` (migration 54): the five live rules' trades, the graded entry paired with the next exit before the
  next buy; market data only, signed-in users read it. Checked on the live data: 4,320 trades, every exit's own entry
  equal to the graded one.
- Files: `supabase/migrations/…54_rule_trades.sql`, `supabase/tests/23_rule_trades.sql`, `lib/rule-compare.ts`
  (+ test), `server/rule-compare.ts`, `components/portfolio/compare-cards.tsx`, `compare-export.tsx`,
  `app/app/portfolio/compare/page.tsx`, `app/app/portfolio/{page,[symbol]/page}.tsx`, `portfolio/tradebook-import.tsx`,
  `e2e/compare.spec.ts`, `e2e/a11y.spec.ts`, `e2e/helpers/admin.ts` (`seedTrades`, `removeTrades`).

### Fixed — system health check (2026-11-08)
- **Exact half paisa**: prices are rounded to paise from their decimal digits (`toPaise`), and averages of prices are
  summed exactly in ten-thousandths (`priceMean`). TCS's 20-day average on 7 Nov 2026 was exactly 2430.025 and the stock
  page showed ₹2,430.02; it now shows ₹2,430.03, as the database does. Used by `price`, `rupees`, `signed`,
  `signedRupees` and the stock page's SMA 20/50/200.
- **Research page no longer says "0 notes" when the list fails**: it reads only the columns the list shows (the
  `select *` took up to 3 s cold and could hit the 8 s limit under load) and shows "The notes didn't load." with Try
  again when the read fails.
- **Error screens**: there were none, so any failure showed Next's bare "Application error". Now `app/app/error.tsx`
  (inside the app's menu), `app/error.tsx` (public pages) and `app/global-error.tsx` show "This page didn't load." with
  Try again, a way home and a reference that matches the server log (`ui/error-screen.tsx`).
- **A failed read is an error, not "none"**: Overview, Portfolio, a holding's page, Market Radar and Alerts call
  `throwIfFailed` on their reads, so a database timeout shows the error screen instead of "You have no holdings".
- **Price audit**: a retired SMA cross exit that repeats the side before it (Yahoo revised a bar between two writes, as
  for INTERNET on 7 and 8 Oct) is a REVIEW line, not a failure (`repeats_side`), so the evening Market EOD run no longer
  fails on it.
- Files: `lib/format.ts` (+ `format.test.mts`), `lib/errors.ts` (+ `errors.test.mts`), `components/ui/error-screen.tsx`,
  `app/error.tsx`, `app/global-error.tsx`, `app/app/error.tsx`, `app/app/{page,portfolio/page,portfolio/[symbol]/page,
  watchlist/page,alerts/page,research/page,markets/[symbol]/page}.tsx`, `e2e/markets.spec.ts`,
  `pipelines/eod/audit.py` (+ `test_audit.py`).

### Added — chart replay on the stock page (ADR-048)
- **Replay** in the chart's toolbar plays the stock's past one trading day at a time. Pick where it starts (3 months, 6
  months, 1 or 2 years back, a date, or a click on the chart; the hidden part is shaded), then Play / Pause, a day
  back or forward, a scrubber, and 1× to 20× (trading days a second). Keys: Space, ← and → (Shift: ten days), Esc.
- **The rules' signals appear on the day they happened** (the rule chosen in the chart's rule bar), named in a line
  above the chart; "Pause at each rule signal" (on by default) stops there. Moving averages and volume grow with the
  bars: nothing after the day on screen is shown.
- **Practise**: Buy and Sell with a practice ₹1,00,000, filled at the day's close (whole shares, one position at a
  time); the open position's result, the trades and their total, marked on the chart. Stepping back before a practice
  sale undoes it. Nothing is saved.
- **Smooth**: each new bar is added with `series.update` (no redraw), a step back with `series.pop`; playback runs on
  animation frames with the remainder carried, so the pace is even at 60 or 120 Hz; only the small readout re-renders.
  Measured at 20×: 16.7 ms median frame, none over 50 ms. On a phone, fewer bars and arrows without words.
- Files: `lib/chart-replay.ts` (+ test), `components/charts/chart-replay.tsx`, `components/charts/price-chart.tsx`
  (Replay button), `e2e/chart-replay.spec.ts`.

### Added — import trades from a broker's tradebook (ADR-047; migration 53)
- **Import trades** (Portfolio → Import trades, `/app/portfolio/import`): pick the broker, add one or more CSV or
  Excel files (read in the browser, never uploaded; `lib/xlsx.ts` reads .xlsx with no new dependency), match columns
  by hand only when they aren't recognised (remembered per broker), check every stock, import in one go, undo.
- **The reader** (`lib/tradebook.ts`) finds the header row by name (title rows above it are skipped), matches columns
  against the names brokers use, reads day-first dates, month names, ISO dates and Excel serials, takes a stock name
  where there is no symbol, a trade value where there is no price, and leaves out futures and options, other
  segments, cancelled or rejected orders and footer rows (each listed, downloadable). Only Zerodha's tradebook columns
  are known for certain; Groww, Upstox, Angel One and Choice are read by column name (their formats aren't published).
- **The check** (`preview_trades`, a dry run that stores nothing): per stock, the trades, the holding afterwards, the
  gain on sales, what was imported before, trades you entered yourself on the same day, and what stops a stock (most
  often a sale of shares bought before the file starts: add an earlier file). Stocks entered by hand as an opening
  balance can use the tradebook instead (chosen automatically when it gives the same shares). Unknown stocks can be
  matched to an NSE symbol; renamed stocks follow their new symbol.
- **The import** (`import_trades`): all or nothing; a trade already stored (same broker trade id, or the same row of a
  file without ids) is skipped, so overlapping files and a second import add nothing. **Undo** (`undo_import`) puts
  back any opening balance the import replaced; refused while a later sale needs its shares.
- **Split history**: `eod.py --splits-history` stores every split and bonus Yahoo has for each stock (a tradebook
  reaches back years; the daily run only sees recent ones). Loaded on 5 Nov 2026: 1,453 records for 907 stocks (two
  passes; Yahoo had no page for about 700 symbols, mostly exchange test symbols and new SME listings).
- **A price check in the review**: each stock's prices are compared with the market close on those days after the
  splits we know of; far apart means a split is missing from Yahoo's record or the file is wrong. It found Yahoo's
  Bajaj Finance record of 16 Jun 2025 (a 4:1 bonus with a 1:2 split) as x2; corrected to x10.
- Tests: `supabase/tests/22_trade_import.sql` (21 checks), `lib/tradebook.test.mts`, `lib/xlsx.test.mts`,
  `test_eod.py` (`split_history`), `e2e/tradebook-import.spec.ts`.

### Added — the portfolio ledger: every buy and sell, gains after charges, a history per stock (ADR-046; migrations 51–52)
- **Every buy and sell is a dated row** (`portfolio_transactions`), and holdings are worked out from them oldest first
  (FIFO, as Zerodha Console and Indian tax do): `portfolio_lots` (each purchase, still open in today's shares) and
  `portfolio_realized` (each sell's gain after charges, days held). `holdings` stays what the rest of the app reads.
- **Splits and bonus issues apply by date, in any order**: the replay reads `corporate_actions` directly, so a
  tradebook spanning a split imports in one go; a split a person lived through is still announced once with Undo
  (`private.corporate_action_ledger` records seen / undone).
- **Imports** (`portfolio_imports`) can be undone as a whole; the same broker trade is never stored twice.
- **Existing holdings become opening balances** with the same numbers (`private.ensure_opening_balances`, also run by
  the evening job). Sells larger than the shares held, and trades dated after today, are refused.
- Why: realized gains, the growth view and the "your trades next to our rules" comparison all need dated buys and sells.
- **The app records trades** (`portfolio/actions.ts`): "Record a trade" (buy or sell, date, quantity, price; charges,
  note and a SIP tick under "Charges, note and SIP") replaces "Add a holding"; a sale says what it made after charges.
  Each stock has a history page (`/app/portfolio/[symbol]`): every trade with edit and delete, the purchases still held
  in today's shares, its sales, and any split in between. The portfolio adds "Realized gain" and "What you've sold";
  "Overall P&L" is now "On shares you hold". Positions get History and Sell links; Remove deletes the stock's trades.
- **Imports write trades too.** The holdings CSV adds new stocks as opening balances dated today and lists stocks
  already in the portfolio instead of merging them; a contract note saves its dated trades as one import (all or
  nothing; the note's date is read by the AI and shown to check).
- **Holdings are read-only to clients** (migration 52), so no write can put a holding out of step with its trades.
- Tests: `supabase/tests/21_portfolio_ledger.sql` (41 checks); tests 01, 04 and 20 now write through trades (01 also
  checks a direct holding write is refused); `lib/ledger.test.mts`; `e2e/writes.spec.ts` (buy, buy, sell with its
  gain, history edit and delete, remove); `e2e/holdings-trust.spec.ts` seeds through the ledger on a made-up stock.

### Added — holdings you can trust: split and bonus adjustments, exit messages that say what they are (ADR-045)
- **Splits and bonus issues adjust your holding** (migration 50). `pipelines/eod/eod.py` stores each split or bonus
  Yahoo reports (`split_events` → `corporate_actions`); the evening notifier rescales holdings last edited before the
  ex-date (`private.apply_corporate_actions`: quantity × ratio, whole shares stay whole, the money put in is kept),
  records the before and after (`holding_adjustments`) and sends a `holding_adjusted` message. The portfolio shows
  "Split and bonus changes" with **Undo** (`undo_holding_adjustment`, `undoHoldingAdjustment`). Before this, a split
  showed as a large loss that never happened.
- **Exit messages say what they are.** "Exit signal on X … You hold this stock" named only the retired rules and read
  like advice; now: "SMA 20/50 trend closed its trade in TCS · Its safety stop was hit at ₹3,500.00. This is the rule's
  own research trade, not advice. Your holding is unchanged."
- **You choose which rules message you about stocks you hold** (Settings → Notifications, `notification_prefs`,
  `saveExitRules`). The three trend rules are on by default; RSI dip and KK dip (trades of ten sessions at most) are off.
- Tests: `supabase/tests/20_holdings_trust.sql` (25 checks: adjustment, edited holding left alone, bonus rounding,
  second run, wording, defaults, choices, isolation, grants, undo once, edit wins); `test_eod.py`
  (`split_events`); `rules.test.mts` (defaults match the SQL); `push-payload.test.mts`; `e2e/holdings-trust.spec.ts`.
  Tests 02 and 04 use a live rule's exit (the notifier only messages about live rules now).

### Added — research notes (/blog) and a Pine script per rule (ADR-044)
- **Copy Pine script follows the chosen rule.** The old button gave one script of the retired rules whatever the chart
  showed. `lib/pine-script.ts` now writes one Pine v6 script per live rule (KK dip, SMA 20/50 trend, RSI dip, Strong
  trend, 200-day trend) with the same entry, safety stop and exit as the SQL; the button moved into the chart's rule bar
  (`CopyPineButton`, `pineRuleForChart`), and Integrations picks a rule. A Python port matched the research code on
  150 stock-rule runs; all five scripts passed TradingView's editor checks. `e2e/chart-trade-view.spec.ts` copies each.
- **Five research notes** at `/blog`, one per rule against the usual way of using its indicator, tested on each year's
  300 most traded NSE stocks, July 2019 to October 2026, 0.5 % costs (`research/strategies/compare_blog.py` →
  `blog_ts.py` → `lib/blog/data.ts`): interactive charts (period, year, result spread, one real stock picked by a fixed
  rule), an illustration per rule, comparison table, takeaways, FAQ. No hyphens in the text (unit test). SEO/GEO:
  short answer box, JSON-LD (BlogPosting, FAQPage, BreadcrumbList, Blog), canonical, OG images, `sitemap.xml`,
  `robots.txt`, `metadataBase`; "Research" in the site menu and footer. New colour tokens `--series-usual` /
  `--series-ours` (validated pair). `e2e/public.spec.ts` covers the pages (axe, overflow, structured data).

### Fixed — the nightly jobs keep the record right and finish on time; the chart shows every past signal (ADR-042, ADR-043)
- **The 200-day trend rule is unchanged** (the SMA version live since ADR-040; an EMA version was tested and not adopted —
  `research/strategies/compare_200dma.py`, `compare_sources.py`, `record_ema.py`).
- **Rules continue their record** (migration 45, `private.rule_resume`): the five rules rebuilt their one-trade-per-stock
  chain from the oldest stored candle each night, and the nightly trim moves that candle, so the chain could start again
  on another day and write a second trade over a stored one (PGlite on the live-candle copy, 150 days trimmed: 68 such
  rows for 200-day trend, 159 for Strong trend, 10 for SMA 20/50). Each rule now starts after the stock's last stored
  signal (an open buy is followed to its exit) and writes only later rows. Nightly runs = one full run (3,822 signals,
  none missing or extra); on live all five rules wrote 0 rows for all 500 stocks. Test 19.
- **Analytics within the 8 s limit** (migration 46): `refresh_leaders` re-ranked the 500 largest over 270 days in every
  batch whenever only part of the market had the latest session (4 Nov: the 17:00 cron's 33 benchmarks) — 3–6 s a batch,
  and the 4 Nov pipeline timed out. It now ranks only while a ranked stock lacks the latest session's rank (4.2 s → 0.16 s;
  a 20-stock batch 2.8 s). `eod.py` `run_analytics` splits a batch that still times out (`test_eod.Analytics`).
- **RSI crossings rebuilt** (migration 47) for the 500 largest on their 1,250-day history: rows from the Sep 2024 cold
  start were never replaced (the audit: up to 15 RSI points off).
- **Kept records refresh from the pipeline** (migration 48): API sessions load `safeupdate`, which refused migration
  44's bare `DELETE`, so `svc_refresh_signal_checks` failed over the API (the cron backstop still ran). `where true`;
  test 18 now fails on any function with a DELETE lacking a WHERE.
- **Evening checks in the database cron** (migration 49): with 1,250 days stored, the checks outgrew the API's 8 s
  limit on a cold cache (breadth 33.7 s, rule health 6.5 s, kept records 7.3 s); the kept records left
  `svc_refresh_signal_checks`, and cron jobs `evening-checks` (21:40, 00:40, 03:40 IST) and `morning-checks`
  (09:40 IST) run the checks, the kept records and the research notes after GitHub's late loads. `eod.py`: research
  in batches of 100 split on a timeout (`run_split`), and a research failure no longer stops the alerts (4 Nov: it
  did).
- **Prices repaired** for CGCL, GPIL, MOTILALOFS (splits, 1 Jan 2024), TRENT (1:2 bonus, 1 Jan 2026), DIACABS, SWANDEF
  and VEDL (breaks: history now starts at the break) with `eod.py --repair`, then `rebuild-rules.mjs` for them. ADR-041's
  1,300-day load had stored Yahoo's unadjusted series: a long backfill skipped `repair_series`; it now runs it.
- **Price audit** (`audit.py`): the SIP check rounds like SQL (STARHEALTH was 5 paise off on float rounding); the retired
  rules are compared from each stock's first stored signal plus the warm-up (they never ran on the history added by
  ADR-041), not at all after a repair deleted them; IDEA 19 Sep 2024 and PAYTM 1 Feb 2024 are reviewed real moves.
- **On-time full load:** the Market EOD schedules moved off :00/:30 (GitHub ran them 5–8 h late); with
  `GITHUB_DISPATCH_TOKEN` + `GITHUB_REPO` set in Vercel the 17:00 / 20:00 IST crons start the workflow
  (`server/github-dispatch.ts`, `?dispatch=full` in `vercel.json`).
- **Chart:** the stock page loads every stored candle (`getCandles` 730 → 1,300 days; 2,356 of the rules' signals were
  older than 2 years and could not show; Dry Run keeps its two years). Choosing 200-day trend turns on the SMA 200, draws its 100-session regression
  line ("Trend line ±x.xx%", the rule's own measure) and widens the range to the rule's latest signal; toggles carry
  `aria-pressed`.
- **Speed** (migration 44): the Signals page reads kept records (`strategy_trade_summary`, `strategy_scorecard_summary`,
  refreshed each evening) instead of views that took up to 2.6 s cold; `research_latest` reads one stock for one stock;
  `retention_derived` deletes RSI crossings, leader ranks and rule health nothing can show. Test 18.
- Admin facts panel: the candle-table sentence was wrong (no symbol partitions; 760 days) — corrected.
- **UI audit** (18 pages × 375 / 768 / 1440 × light / dark, no sideways scroll anywhere): the landing page, sign-in
  page, site description and Integrations page described the retired rules (crosses, RSI reversals, breakouts, three
  price targets, "NSE and BSE") — now the five rules with a safety stop and a plan; "How it works" is three even
  columns (one card sat alone under two). `Panel` headers let their actions wrap instead of squeezing the title (the
  breadth panel read "Market …" on a phone). Markets lists price and move right after the name (a phone showed the
  sector first). The Signals weather sentence is shown whole (it was cut at three lines). The stock page's targets
  calculator follows a retired rule's buy only within 30 days, otherwise today's price ("BREACHED" plans from months
  back read as live).

### Added — the five rules' past signals (ADR-041)
- **Why:** stock charts showed few or no past signals from the five rules, most of all Strong trend and 200-day trend:
  two years of candles were stored and each rule spent the first year warming up (200-day trend needs 300 sessions),
  so its first possible signal was January 2026.
- **What:** migration 43 keeps ~3.4 years (1,250 days) for the 500 largest companies and the indices the rules read, and
  adds `private.rebuild_rule_signals`; `supabase/scripts/rebuild-rules.mjs` (`npm run rebuild:rules`, `--dry-run`) rebuilds
  the five rules on everything stored after the one-time back-fill (`eod.py --days 1250`), keeping the ids of signals
  written again. The old rules' signals are untouched. `universe.py` gives a new top-500 company the same history.
  Tests: `supabase/tests/17_rule_history.sql`, `09_history_top500.sql`, `test_universe.py`. PLAYBOOK §R has the steps.
- **Live (4 Nov 2026):** history from 2 Jun 2023; the five rules' signals on the 500 largest went from 3,812 to 8,527
  (Strong trend 364 → 1,350, first June 2024; 200-day trend 660 → 1,552, first August 2024); 400 MB of 500. The evening
  analytics batch drops from 50 to 20 stocks (`eod.py`, `eod-sync.ts`): 50 took ~12 s on the longer history, over the 8 s limit.

### Fixed — the 200-day trend shows everywhere a rule shows
- **Stock chart** (`charts/price-chart.tsx`): a *200-day trend* button with its count beside Strong trend (choosing it turns on
  the SMA 200 line); the other buttons are unchanged and keep each old rule's signals with its family. The SMA 20/50
  button matched any label containing "ma"; it now takes the two SMA rules by name. Rules without a fixed target draw an
  "Exit ±x%" line and the zone to the exit; a profitable review exit reads "★ EXIT +", not "TARGET". The chart heading no
  longer lists only KK / SMA / RSI. On phones the timeline chips drop the long label.
- **Stock page:** the open-trade card used the SMA rule's words for any trend rule other than Strong trend; each rule now
  has its own (`lib/rules.ts`, the one list of rules). *Signal history* opens with *Each rule on this stock* (trades closed,
  made money, average, open now; cards on phones; `signal_trades`).
- **Latest signal** (migration 42): each quote's last signal was written before the five rules ran, so a new rule's signal
  reached Markets, Market Radar, Overview and Dry Run a day late (200-day trend's not at all); `refresh_last_signal` now
  runs after them. Lists show which rule fired (`SignalBadge`); research notes name it ("200-day trend", not "ma200
  trend"); the AI prompt gets the rule's name. Tests: `supabase/tests/16_rule_names.sql`, `lib/rules.test.mts`, e2e
  `strategy-plan` (200-day trend button, per-rule table).

### Fixed — the nightly price audit fails only on real errors
- **Why:** `Market EOD` had failed every run since at least 13 Oct 2026 (92–1,227 failed checks a night), so a real data
  error would have gone unnoticed. Almost all were Yahoo, not the database: some tickers' newest bar is published late and
  Yahoo's copy flips between two downloads minutes apart; thinly traded funds lose past days on Yahoo (HFTSEINDIA's
  16–27 Oct); NSE sector indices (`^CNXFIN`, `^CNXMEDIA`, `NIFTY_MIDCAP_100.NS`, `^CNXSC`) return only the live bar since
  about 1 Oct, leaving a 1–7 Oct hole; three retired RSI reversal signals were written before Yahoo revised a price.
- **What** (`pipelines/eod/audit.py`): those cases are listed as REVIEW (printed, not failing): the newest session missing
  on either side, a stock one session behind (two or more still fails), the newest session's volume revised after the
  close, a past day missing for a fund outside the indices and top 100, an index with no Yahoo history (not
  cross-checked), the reviewed 1–7 Oct sector-index gap (`REVIEWED_GAPS`), a retired-rule signal whose stored RSI no longer
  matches today's prices, a SIP ledger computed before the nightly trim. Everything else still fails — and so does a
  lag shared by more than a tenth of the symbols (`widespread`), because then the site is a day old. Helpers
  `vendor_has_history`, `split_extra`, `sessions_behind`, `widespread`, `revised_since`; tests `pipelines/eod/test_audit.py`
  (in CI). Checked on live: 0 failures, the review lines as above, until the market-wide gap below.
- **Found while fixing it:** only 642 of ~3,600 symbols had 2 Nov 2026 stored — both evening loads (20:51, 22:50 IST)
  ran before Yahoo had published most stocks' bar. `market-eod.yml` gets an 08:30 IST Tue–Sat catch-up run (same
  10-day re-fetch, idempotent) so late Yahoo bars are in before the market opens.

### Added — 200-day trend, the fifth signal rule (ADR-040)
- **The rule** (`supabase/migrations/20261001000041_ma200_trend.sql`, `private.refresh_ma200_trend`): the first session
  a stock among the 500 largest closes above its 200-day average while the least-squares line through the last 100 values
  of that average is flat or rising (slope × 20 ≥ −0.25 % of the average) and its last 100 closes lean up fairly straight
  (Pearson's R ≥ 0.5). Same plan as the other trend rules: next-open entry, safety stop 4 × ATR14, review after 60
  sessions. Runs in `svc_refresh_market_analytics` and the pg_cron backstop; all stored candles back-filled and graded.
- **Why:** the owner's moving-average + linear-regression idea. Of 48 pre-written variants (`research/strategies/improve_lr.py`)
  chosen on 2019–23, it made money on 56 of 100 of 1,906 trades (Mar 2020 – Oct 2026), +5.9 % a trade; 2024–26 47 in 100
  vs 42 for a random day above the 200-day average (`record_lr.py`). SQL and an independent Python version give the
  same 666 signals on the live-candle copy (`pglite_ma200.mjs`, `record_lr.py --live`). Report:
  `reports/QuantsPulse-200-day-trend-report.pdf` (built by `report_ma200.py`; not in git).
- **Self-checking:** `signal_trades` includes it and `rule_expectations` holds its tested rate (56), so rule health and the
  mistake review cover it from day one (a year of weekly history back-filled).
- **UI:** Signals shows five rules (headings count the rules; the cards sit three over two on wide screens, trend rules
  first, the last odd card spans the row on tablets); `ruleSentence`, `strategyLabel` ("200-day trend"), `isTrendRule`,
  `defaultHorizon`, `HEALTH_RULES`, the stock page's open-trend card, the chart tag "200D", a Dry Run filter
  ("Long-term trend up"). Tests: `supabase/tests/15_ma200_trend.sql` (14 now counts the rules from `rule_expectations`),
  unit tests in `strong-trend.test.mts` / `rule-health.test.mts`, e2e `signals`, `rule-health`, `extension-api`.

### Changed — Signals, Research and News: the answer first, details one step away
- **Signals** (`app/app/signals/page.tsx`, ~11,900 px → ~2,000 px on desktop): a *Today* strip (market weather, fresh
  buys from the last 7 days, dip-buy levels for the next session, rules on track); then tabs *Today* (fresh buys as
  cards with stop, exit plan, tag and rule health; the dip-buy levels with four columns), *All signals* (the four rules
  by default, *Old rules* / *Both* on request, Open / Closed filter, 60 rows then "Show all", cards on phones), *The four
  rules* (each rule's description with its health and live record; tested record folded), *Track record* (the record
  table and the signal checks, tested years folded). The old-rule target stats and the "price mood" column are gone from
  the default view. `#health` and `#checks` still open the right tab. Filters: `status=open|closed`, `rules=old|all`.
- **Research** (`app/app/research/page.tsx`): find a stock by name or symbol (`?q=`); each stance says what it means
  ("most signs point up"); *Turned constructive / Turned cautious* lists the stocks whose stance changed at the latest
  note; the cryptic T/M/R/S/N letters are replaced by the note's own plain sentence; cards on phones; 50 per page;
  scoring explained in a fold.
- **News** (`app/app/news/page.tsx`): tone and type as one-tap chips; headlines grouped by Today / Yesterday / date;
  *Stocks in the news* (most named in the latest 200 headlines, with ▲ positive / ▼ negative counts, first on phones);
  the tone explanation beside the list with the sources folded. `lib/news/display.ts` (`cleanTitle` drops a trailing
  publisher name, `summaryEchoes` hides a summary that only repeats the headline, `groupByDay`, `stocksInNews`), used by
  `NewsList` everywhere (`byDay` prop). Tests: `lib/news/display.test.mts`; e2e `signals`, `signal-checks`, `research`.

### Added — rule health and mistake review: every rule checked against its tested record after every close (ADR-039)
- **Database** (`supabase/migrations/20261001000040_rule_health.sql`): `rule_expectations` (each rule's tested rate,
  Jul 2019 – Oct 2026), `rule_health` (one row per rule per day: the last 40 finished trades, how many made money, the
  90 % range the tested rate allows for that many trades, status below / within / above / too_few, losing trades by
  cause), view `rule_mistakes` (every losing trade with the Nifty 500's move over the same days and one cause: whole
  market fell ≥ 3 %, stock fell on its own, or a small loss under 1.5 %), `private.refresh_rule_health(day)`.
  `signal_trades` gains `exit_reason`. `svc_refresh_signal_checks` now also returns `health`, so it runs after every
  close with the checks. A year of weekly history is back-filled. Tests: `supabase/tests/14_rule_health.sql`.
- **Nothing changes a rule on its own:** a rule outside its range is flagged for the quarterly review (PLAYBOOK §S); any
  change still needs a test fixed in advance. On the live data at the time of writing, SMA 20/50 trend was below its
  range (7 of its last 40 made money; 26 of 33 losses came while the whole market fell).
- **App:** a *Rule health* panel on Signals (`components/market/rule-health.tsx`: status chip, record against the range
  on a track, a sparkline of past checks, the losses by cause in plain words); a "Lately" line on each rule card; a
  *Rule:* chip on stock-page signal notes and Dry Run cards; a rule-health block in the admin review.
  `lib/rule-health.ts` holds the words (`healthSentence`, `mistakeSentence`).

### Changed — Dry Run is one screen: pick on the left, your plan beside it, results in tabs
- `components/dry-run/dry-run-studio.tsx`: three steps across the top tick themselves off; stock cards show a two-month
  sparkline, why the stock is listed, its safety stop and distance, its signal check tag and how its rule has done lately;
  a *My radar* filter adds Market Radar stocks (with or without a fresh signal); the plan panel (sticky on wide screens,
  one tap away on phones) sizes the money live with an allocation bar, per-stock stops, the most you'd lose and the
  good-habit score; results sit in three tabs (What happened, Bad days, Checks); a "What do these words mean?" glossary.
- `app/app/dry-run/page.tsx` loads each match's stop and tag, rule health, the user's radar and sparklines.
  `getSparks` now queries in chunks so long lists stay under the 1,000-row cap.

### Changed — the stock page answers five questions first, then shows one section at a time
- `app/app/markets/[symbol]/page.tsx`: an *At a glance* strip (long-term direction, how hot it is, where it sits in its
  year, what our rules say now, the research stance) under the header; the chart; then tabs *Plan & alerts* (signal
  notes and trade plan beside alert, key levels and position), *Research & news* (five headlines, the rest folded),
  *Signal history*, *Backtest*. The empty gaps between uneven panels are gone.
- `components/ui/section-tabs.tsx`: `SectionTabs` — one section at a time, `#hash` links open the right tab (old anchors
  `#levels`, `#news` still work), panels mount on first open so charts measure their width.
- e2e: `rule-health.spec.ts` (new); the `dry-run`, `research` and `strategy-plan` specs follow the tabs.

### Added — signal checks: Strong trend and RSI dip check their own record (ADR-038)
- **Research by a team of four** (`research/strategies/team/`: BRIEF, ROUND2, ROUND3, FINAL): switching rules by market
  state, re-tuning settings every quarter, a health card per rule and a probability checker, each tested walk-forward
  2021–26 with one shared scorer, then cross-examined and re-tested on stocks ranked 301–500. Nothing that hides or skips
  signals passed; the rules keep their settings (the wider-stop / longer-hold trend plan failed a clean 2024–26 test).
  Two display-only checks passed and all four agreed on them (design D***).
- **Strong trend check** (`private.refresh_trend_checks`): a buy is tagged *Weak lately* when the rule's last 30 finished
  trades in the same market weather lost money over their first 20 sessions (mean < 0, t < −1; finished = signalled
  over 42 days earlier). Tested: tagged signals made money 40 in 100 vs 57 for the rest, but in only 9 of 18 months.
- **RSI dip check** (`private.refresh_rsi_checks`): a logistic regression on 25 numbers known at the setup's close scores
  each RSI dip; the best third is tagged *Stronger dip*. Refitted at each quarter start on finished trades only
  (`pipelines/eod/checks_refit.py`, workflow `signal-checks-refit.yml`) and in force only while its forward calibration
  ranks its own past. Tested 2023–26: tagged dips made money 80 in 100 (205 signals) vs 59 for the rest; worse in 2025.
  A look-ahead in one input (it counted next-day fills) was found and fixed before shipping.
- **Database** (`supabase/migrations/20261001000039_signal_checks.sql`): `signal_checks` (frozen once written),
  `market_breadth`, `market_sectors`, `market_pit_top`, `signal_check_models`, `signal_check_training` (service only),
  views `signal_trades` and `signal_check_record`; `svc_refresh_signal_checks`, `svc_signal_check_training`,
  `svc_put_signal_check_model`; cron backstop. Reference data `supabase/seed/ref_signal_checks.sql` (research models
  2024Q1–2026Q4, top-300 lists, 3,058 research trades), generated by `research/strategies/team/export_seed.py`.
- **Pipelines:** `eod.py`, the Vercel EOD route and the admin analytics button run the checks once after every batch.
- **App:** tags on the Signals list, the dip-buy levels and the stock page (`components/market/check-tag.tsx`); a
  *Signal checks* panel with each check's tested record by year, a computed line naming the years it was wrong, and the
  live record; an admin *Signal checks review* (models in force, training set, last 90 days).
- **Checked:** on a read-only copy of the live candles the SQL RSI dip check matches the research on 441 of 446 shared
  signals (chance correlation 0.997) and the Strong trend check matches a Python re-implementation 180 of 180
  (`research/strategies/team/check_live.mjs`, `check_live.py`). Tests: `supabase/tests/13_signal_checks.sql` (23 checks),
  `web/src/lib/signal-checks.test.mts`, `pipelines/eod/test_checks_refit.py`, `web/e2e/signal-checks.spec.ts`.

### Changed — SMA 20/50 fixed, a faster site, a track record of the rules in use (ADR-037)
- **SMA 20/50 trend** (`supabase/migrations/20261001000038_sma_trend.sql`, `private.refresh_sma_trend`, `private.refresh_leaders`,
  table `public.market_leaders`): the 20/50 cross only in a market leader (6-month return in the top 30 % of the 500
  largest companies), with Strong trend's plan (4 × ATR safety stop, review after 60 sessions). Tested 2019–2026 after
  costs: 52 % of trades made money (the old cross: 43 %; 2024–26: 46 % vs 37 %). The old cross stops producing signals.
- **Speed:** links in lists, tables, the ticker and filters no longer prefetch on sight (`prefetch={false}`, 31 links): on
  the live site a few clicks set off 62 background page renders, each one a server function reading the session, which
  queued the click the user made. The app layout starts the ticker and notifications alongside the session check; the
  overview and stock pages make one fewer database round trip; the Signals page runs its summaries alongside the signal
  list instead of before it.
- **Menu links prefetch on intent** (pointer over, focus, touch) instead of on every page load (`shell/sidebar.tsx`): each
  page load prefetched about a dozen menu pages at once, and on the live site the first click after a page load waited
  2.5–3.5 s behind that burst (the same request replayed later took 0.4–0.5 s).
- **Track record** lists the four rules in use; the old rules' signals stay in the signal list as history.
- Audit recomputes the old SMA 20/50 and RSI rules only up to the day each was retired. Tests:
  `supabase/tests/12_sma_trend.sql` (11 checks), unit tests for the trend rules.

### Changed — RSI and KK fixed: RSI dip and KK dip replace the old rules (ADR-036)
- **RSI dip / KK dip** (`supabase/migrations/20261001000035_dip_rules.sql`, `private.refresh_dip_rules`): a sharp dip
  (2-day RSI under 10, or a push 1 % under the 20-day low) in a stock above its 200-day average, bought the next session
  only at close − 1 ATR, sold on the first close above the 5-day average (≤ 10 sessions), 5 ATR safety stop; the 500
  largest companies. Tested 2019–2026 after costs: 64 % and 68 % of trades made money (the old rules: ~38–40 %).
- **Dip-buy levels** for the next session (`public.signal_watch`) on the Signals page and the stock page.
- **RSI reversal stops producing signals** (removed from `refresh_market_analytics`); its and KK's stored signals stay
  as history, labelled "(old rule)", and keep their grades in the track record. The chart no longer recomputes the old
  KK rule in the browser: its KK and RSI chips show the stored signals of the old and new rules.
- Accuracy audit (`pipelines/eod/audit.py`) recomputes only the rules it knows (SMA 20/50, RSI reversal up to its last
  day) instead of flagging every other rule's signals as unexpected. Dry Run's rule filter knows the new rules.
- **Track record by each rule's own plan** (`public.strategy_trade_results`, migrations 36–37): closed trades, how many
  made money and the average result, next to the 20-session grades (which understate rules that sell within days).
  Results stored on the exit are used as is; SMA 20/50 exits are paired with the buy before them; RSI reversal gets
  none (its exits only followed rallies, so pairing flattered it: 98.6 % "winners"). One window pass, ~0.3 s.
- Tests: `supabase/tests/11_dip_rules.sql` (17 checks), `web/src/lib/dip-rules.test.mts`; e2e specs follow the new
  chip names; `03_news_research` expects notes only for symbols with 50 sessions (the function's rule). KK shorts: researched, no version made money after costs — not replaced (ADR-036).

### Fixed — Daily job inside its time limits; CI and the admin refresh
- **Chart: an occasional "from index cannot be after the to index" error** on a stock page's first load. The pan
  animation's first frame could carry a timestamp a little earlier than its start, so the progress went negative and
  the visible range came out inverted (about 1 load in 6 on a phone). The progress is clamped to 0–1
  (`components/charts/price-chart.tsx`, `animateRange`).
- **The daily price job's analytics batches timed out** after migration 33 added weather, Strong trend and grading to
  each call (a batch of 100 took up to 6.4 s of PostgREST's 8 s, and went over under load). The pipeline now sends
  50 symbols a call (`pipelines/eod/eod.py`, like the Vercel route) and the weather step rewrites only the last 10
  sessions (`private.refresh_market_weather(p_full)`, migration 34): batches take 1–2 s. Measured on the live
  database with `supabase/scripts/time-analytics.mjs` (rolled back, writes nothing).
- **Admin → Refresh market analytics** sent all ~3,600 symbols in one call (always over the limit); it now batches
  50 at a time and the page allows 300 s. The Vercel EOD route now logs a failed analytics batch instead of
  dropping it silently.
- **Retired symbols keep no SIP ledger**: a trigger deletes it when `is_active` turns false; the 8 left from earlier
  retirements are gone (the live DB test `05_market_analytics` failed on them).
- **CI**: `test_universe` still expected a new company to get 400 days although ADR-034 gives the top 500 two years;
  the test now covers both (rank 900 → 400 days, rank 120 → 760).
- Signals page: the weather sentence names the actual reason (a falling Nifty trend, a nervous VIX, or both).

### Added — Strong trend signal, market weather and a graded track record (ADR-035)
- **Strong trend** (`supabase/migrations/20261001000033_strong_trend.sql`, `private.refresh_strong_trend`): a buy when one of
  the 500 largest companies closes at a new 52-week high on at least 2× its usual volume, above its 50-day average, in a
  sunny market; safety stop 4 × ATR14 below, exit at the stop or after 60 sessions (stored as an exit signal). The only
  rule of ten tested on 2019–2026 prices that kept beating the average stock out of sample (`research/strategies/`).
- **Market weather** (`public.market_weather`, from Nifty 50 + India VIX): sunny / mixed / stormy, on the Signals page.
- **Every signal graded** (`public.signal_outcomes`, `private.grade_signals`, view `public.strategy_scorecard`): each
  entry signal of every rule after 5, 20 and 60 sessions and against the Nifty 500, winners and losers alike. The
  Signals page gets a **Track record** table and the Strong trend card shows its tested record.
- The pipeline wrapper `svc_refresh_market_analytics` (and the pg_cron backstop) now also run the weather, Strong trend and
  grading. Chart: a "Strong trend" filter and Stop / Review exit labels. Stock page: an open Strong trend signal shows its
  safety stop and review date instead of price targets. Odds panel opens at 20 sessions for it.
- Tests: `supabase/tests/10_strong_trend.sql` (19 checks), `web/src/lib/strong-trend.test.mts`.

### Changed — Easier to read and get around (`web/`)
- **Signals page tells closed trades from open ones.** A buy that its rule has already exited (or a KK short that was
  covered) used to be judged against today's price as if still open — "Stop breached", "+0.5R" — and counted in "Active
  buy signals" (104 for a 4-stock radar; 21 are really open). Rows now pair entry and exit with `tradeFor`: closed trades
  show "Closed" with the trade's result, open buys keep the stop and their **next** target (one column instead of three),
  KK short entries read SHORT / COVER instead of EXIT. Status sits next to the signal. Plain words throughout (no "R",
  "nodes", "de-risked"); `evaluateSignalProgress` labels are now "Hit target 1", "Below stop", "Open".
- **Stock page:** "jump to" links under the header (Chart, Levels & alert, Trade plan, Research, Headlines, Signal history,
  Backtest) with smooth scrolling (off under reduced motion); the research note and signal history no longer stretch to
  their neighbour's height and leave an empty block.
- **Search box remembers** the last 6 stocks you opened ("Recently viewed"); plain labels for its shortcuts.
- **Markets:** one sector control instead of two (chips; the duplicate dropdown is gone), a "What do these columns mean?"
  note above the table, and the table fits a 1440 px screen.
- **Money reads as money:** Day's / Overall P&L show `+₹…` (`Delta kind="inr"`, `signedRupees`); thousands grouped in the
  overview's market sentence and the research counts.
- **Copy that is true:** Integrations showed extension "v1.0.0 · 48 KB" (it is 1.2.2) and promised "trailing stops" and
  "real-time" P&L; the landing page listed a Ctrl+Q shortcut that doesn't exist, "+3 % / +6 % / +12 %" targets, "trailing
  stops", BSE data and "4-tier sentiment audits". Both pages now describe what the product actually does, in plain words.
- Phones: the Signals summary no longer draws a doubled border under its 2×2 grid.
- **Portfolio health flags** (`lib/portfolio-health.ts`) in plain words and without advice: they said "review for systematic
  trimming or profit locking" and "whether to accumulate, hold, or tax-loss harvest", and quoted a 15 % threshold for a
  20 % check.

### Changed — Two years of prices for the 500 largest companies (`supabase/`, `pipelines/`; ADR-034)
- Most stocks kept only 400 days (free-tier sizing, ADR-027), which cut Dry Run replays and the odds pool to ~13 months.
  **Migration 32** adds a `market_symbols` trigger: a top-500 company (now or later) keeps 760 days, never lowered;
  `universe.py` mirrors it. The top 500 were backfilled from Yahoo (`eod.py --days 760`). Test `09_history_top500.sql`.

### Fixed — Market data cleanup after the backfill (`pipelines/eod`, live data)
- **Unadjusted bonus issues are now repaired.** `repair_series` / `is_break` recognise a 1:2 or 1:3 bonus by the open landing
  on exactly 2/3 or 3/4 of the prior close beyond the 20 % band (a real fall opens anywhere). TRENT's 1:2 bonus (record
  date 4 Jun 2026) had left 2025 unadjusted against 2026 — a −33 % "drop" on 1 Jan 2026; repaired with `--repair`.
  A scan of every stock found no other case. `replace_history` no longer deletes KK Breakout signals (imported, not
  rebuilt by the pipeline). +2 tests.
- **408 holiday bars removed** (zero volume on days the NIFTY didn't trade; 398 of them on 2 Oct 2026), with their RSI
  rows and signals.
- **Stale rule signals rebuilt** for the top 500 and every stock that had a holiday bar: SMA/RSI signals and RSI crosses
  inside each stock's stored history were cleared and recomputed (the last 5 days and KK signals untouched, so no alert
  can repeat); ~520 signals left over from the old 400-day history start are gone.
- **`audit.py`**: KK signals skipped (not recomputed there); the hard staleness / gap / big-move checks cover indices and
  the 100 largest companies; a big move fails only without real-move volume (1.5× the 20-day median), with reviewed
  exceptions listed in `REVIEWED_MOVES`; blank RSI for brand-new listings and 2-dp rounding no longer fail. It compares
  against Yahoo's history after the same split/bonus repair the pipeline applies, ignores signals older than the stored
  prices, and skips RSI-based values in a stock's first 120 stored sessions (computed when older bars still existed).
- **ICICIPRULI retired → ICICILIFE.** The same company had two active tickers with identical prices; Yahoo now serves its
  history only as ICICILIFE. ICICIPRULI is inactive with a successor note (nobody watched, held or alerted on it), and
  ICICILIFE's two-year history was reloaded.
- 13 recent crossovers that moved by a day once the holiday bars were gone were replaced by their corrected twins
  (no notification referred to them).
- VEDL (Apr 2026 demerger) and SWANDEF (Jan 2025 scrip change) start at their breaks, as the repair policy intends;
  the 21 NSE indices were backfilled to two years (sector indices had ~35 days) and their signals rebuilt; missing
  30 Sep–12 Oct sessions for indices and INSURADD refilled.
- **Why "Market EOD" showed red on GitHub since ~20 Oct:** the data load succeeded every run; the final `audit.py` step
  failed on the issues above (KK signals it couldn't recompute, RSI warm-up, stale signals). The audit now passes on
  the touched symbols; the next scheduled run should be green once this is pushed.

### Added — Dry Run, phase 1 (`web/`; ADR-033)
Why: help beginners plan an amount (say ₹2.5 lakh) properly without the platform telling them what to buy.
- **`/app/dry-run`** (sidebar, phone menu, command palette): a disclosure gate first ("a practice tool, not advice;
  not SEBI-registered…", must be ticked once), then six steps: **your money** (amount, quick amounts, % kept as cash) →
  **pick stocks** (fresh rule buys in the 500 largest companies, newest first, filter by rule, or add any stock; up to
  10) → **your plan** (whole shares, editable stop-loss prefilled from the signal, loss at each stop, the chart's odds
  chip) → **what if you'd done this before?** (same amounts replayed vs the same money in the NIFTY 50, animated line,
  hindsight warning) → **bad-day test** (worst day, worst week, biggest fall and recovery) → **guardrail score** (7
  general checks with a plain "why" each). Disclosure repeated at the end.
- `lib/dry-run.ts` (+12 unit tests), `api/dry-run/stock` (one stock's 2-year candles and signals on demand),
  `components/dry-run/*`; `markerFromSignal` moved to `lib/signal-trade.ts` (symbol page uses it too);
  `defaultHorizon` / `oddsForTrade` in `lib/trade-odds.ts` so the odds chip matches the chart.
- `e2e/dry-run.spec.ts` on desktop and phone: gate, picking, sizing, replay, bad days, score, axe and overflow.

### Fixed — Chrome extension, found by driving it in a real browser (`extension/` 1.2.2, `web/`)
- **The extension could never sign in.** The worker asked `/api/extension/session` with a GET, and Chrome sends no `Origin`
  header on an extension's GET to a host it has permissions for, so the route (which hands the token only to a
  `chrome-extension://` origin) answered "signed in" without a token. The worker now POSTs (Chrome includes the Origin
  then); the route accepts POST; CORS allows it. ADR-029 amended. `e2e/extension-api.spec.ts` covers POST.
- **Side panel showed the wrong stock** when an older lookup finished after a newer one (typing a symbol right after the
  panel opened showed the previous one). Each load now has a sequence number and stale answers are dropped.
- **On-chart box in plain words:** "End of day · 29 Oct close" next to the price (it differed from the live chart with no
  explanation); "Signal price", "Stop-loss", "Earlier signals", "Target 1–3" instead of "Arrow Trigger Price",
  "Protective Stop", "Asymmetric Targets (0.75R / 2.0R / 3.0R)"; "No signal" instead of a made-up "Consolidation";
  emoji icons (🔒 ⚡ ⚙ 📋) replaced with small SVG icons.
- **New `web/e2e/extension-live.spec.ts`:** loads the unpacked extension into Chromium and checks the worker, website
  sign-in and sign-out sync, side panel (signed out, signed in, unknown symbol), options page and the TradingView
  detector, failing on any console, page or worker error. Opt-in (`EXTENSION_E2E=1 E2E_PORT=3000`; branded Chrome no
  longer side-loads extensions, so it uses Playwright's Chromium or `EXTENSION_CHROME`).
- Download zip repackaged.

### Changed — Plain words, modern visuals (`web/`)
Why: the odds panel and the RSI "audit" were accurate but read like a quant report; a beginner should get each one in
five seconds. Standing rule from now on: lead with one plain answer, put the method behind a fold.
- **Odds panel (`components/charts/trade-odds.tsx`)**: now "What usually happens next?" — one headline ("About even",
  "Leans toward the stop"…), 100 dots for 100 replays (target / neither / stop, with ▲▼• counts and the actual prices),
  a pass-mark bar ("the target won 49 of 100, it needs 57 to break even"), past signals as a ▲▼• strip, and pill
  controls for 5/10/20 days and the target price. R, seed, pool size and the both-sides rule moved under "How is this
  worked out?". Dots fill in once (`.waffle-cell` in `globals.css`, off under reduced motion).
- **`lib/trade-odds.ts`**: `plainOdds(sim)` (same thresholds as `oddsVerdict`, counts out of 100) and `wholeCounts`
  (largest remainder, always sums to 100); unit tests added.
- **RSI zones in plain words (`lib/trade-plan.ts`)**: "Sentiment Peak / Overbought Zone / Momentum Expansion / Oversold
  Accumulation / Equilibrium" → "Very stretched / Stretched up / Rising steadily / Beaten down / Calm", with one-line
  meanings. Shows on Portfolio, Market Radar, Alerts, the trade plan and the extension API.
- **Fixed — advice in copy**: the audit's guidance said "scale out partial gains and trail stop" / "tighten stop
  protection" (AGENTS rule 13). It now only describes what RSI says about the recent past; a test guards it.
- **"How stretched are your stocks?" (`components/market/quantum-audit.tsx`)**, was "Quantum Sentiment Audit": no
  "Node 0–3" jargon, filter chips with counts, an RSI gauge ("Fell hard … Ran up fast"), "Show stop and targets"
  (`aria-expanded`), and a note when the price is already below the stop. Radar cards no longer show a "Delta vs Base"
  that was always 0% (the base was today's price).
- Removed looping `animate-pulse` from the warning badge and the admin status dot.

### Added — Odds before the trade (`web/`; ADR-032)
- **`components/charts/trade-odds.tsx` + `lib/trade-odds.ts`**: with a signal's trade view open, the chart shows one verdict
  ("Close to a coin flip", "Leans toward the stop"…), 10,000 replays of the next 5/10/20 sessions drawn from the stock's
  own 250 sessions before the entry (seed 19), and the same rule's history on that stock with its own stops and a target
  at the same R. Pick the target (T1/T2, or 1R/2R) and the horizon. Days touching both sides count as the stop; fewer than
  10 past trades is flagged; "a simulation, not a prediction". Method adapted from the MIT-licensed Time Machine skill.
- Tests: `lib/trade-odds.test.mts` (seeded RNG, one-way markets, both-sides rule, no look-ahead, history, verdicts incl.
  the reel's TSLA coin flip), `e2e/chart-trade-view.spec.ts` (panel, verdict, horizon re-run). axe clean light + dark.

### Added — Daily setup scanner (`supabase/`, `web/`; ADR-031)
- **Nightly tags (migration 31)**: every active stock's last close is checked against five rules — 20-day closing high,
  bull flag, reclaimed 20-day average, oversold (RSI < 30), oversold bounce — and tagged in `market_quotes.setups`.
  Runs inside `svc_refresh_market_analytics` (EOD pipelines) and the `market-analytics` cron. First live run: 658 stocks
  tagged (266 oversold, 206 bounce, 172 reclaim, 95 breakout, 41 flag). Rules adapted from the MIT-licensed
  `trader-scanner` skill (credited in ADR-031).
- **Markets**: a "Setup today" filter, a Setups column, and the rule stated under the filters ("a rule match on a chart, not a
  recommendation"). **Stock page**: "Matched on the last close" with links to every stock that matched the same rule.
  **Market Radar**: setup badges under the signal.
- Tests: `supabase/tests/08_setups.sql` (five fixture charts, clearing on refresh, grants, wrapper), `lib/setups.test.mts`,
  `e2e/setups.spec.ts`.

### Fixed — Off-site redirect test hung on "network idle" (`web/e2e/auth.spec.ts`)
- After signing in, the test waited for `networkidle`, which on some runs never fires for the signed-in shell (it hung on
  `/app` until the 135 s limit, though the redirect itself was correct). It now waits for the URL to leave `/login` — any
  destination, so an off-site redirect still fails the hostname check. 3/3 green against production, ~20 s each.

### Added — Phase 3: browser push alerts, setup checklist, freshness note, page-shaped loading; new logo (`web/`, `extension/`, `supabase/`)
- **New mark (`components/brand/logo.tsx`, `app/icon.svg`, `scripts/brand-icons.mts`)**: a Q whose tail ends in the coral signal
  dot replaces the five-step pulse, which blurred at favicon size. The tail cuts into the bowl so it reads as a Q, not a magnifier.
  One script renders the Apple touch icon, install icons (incl. maskable), a white notification badge and the extension icons.
  Extension 1.2.1 uses it in the toolbar, side panel and chart overlay.
- **Browser push (ADR-030)**: migration 30 adds `push_subscriptions` (own rows only), `notifications.pushed_at` and
  `svc_claim_push_batch` (each notification handed out once; existing ones marked handled so nobody gets a backlog).
  `server/privileged/push.ts` sends after the EOD and news jobs and on `/api/cron/push` (18:15 IST weekdays); dead browsers are
  dropped. Settings → Notifications turns it on/off per browser, lists your browsers and sends a test. `public/sw.js` shows the
  notification and opens the stock (or billing) on click. `export_my_data()` lists push browsers (never their keys).
- **Installable (`app/manifest.ts`)**: name, theme, icons — also what iPhone needs before it allows web push.
- **Setup checklist (`components/onboarding/first-run.tsx`)**: on the overview — add 3 stocks, set an alert (if on the plan), turn
  on notifications, add the Chrome extension (detected in the browser). Hides when done or dismissed.
- **Freshness note (`components/shell/market-clock.tsx`, `lib/market.ts`)**: the header shows "EOD 28 Oct · next today 17:00";
  `nextEodUpdate` skips weekends and NSE holidays.
- **Loading (`components/ui/skeleton.tsx`)**: static, page-shaped placeholders for the stock page, portfolio, research and news; the
  default `/app` skeleton no longer pulses in a loop.
- **Secret scanners**: `VAPID_SUBJECT` (the public site URL) is excluded like `NEXT_PUBLIC_SITE_URL`.
- Tests: `supabase/tests/07_push.sql` (isolation, claim once, export), `lib/push-payload.test.mts`, `nextEodUpdate` cases,
  `e2e/onboarding.spec.ts`.
- **Found, not changed**: `npm audit` flags Next.js 16.3.8 (critical, fixed after 16.4.0) and zod 4.6.5 (high, fixed in 4.6.6).

### Added — Price chart phase 2: trade view, signal explanations, smooth pan, new-signal marking (`web/`)
- **Trade view (`web/src/components/charts/price-chart.tsx`)**: selecting a signal in the timeline shows its whole round trip —
  entry, stop (−1R) and target lines labelled on the price axis, a risk zone (entry→stop) and reward zone (entry→furthest target)
  shaded from entry to the exit (or today if still open), and a "▲ Long · 1R = ₹75.20 (3.7%)" label. Exits and covers find the
  entry before them; shorts draw risk above and reward below. Screen readers get the same as one sentence.
- **Signals explain themselves**: the hover readout and every timeline chip (tooltip) say what the rule saw and how a closed trade
  ended ("…dipped at least 1% below its 20-day low, then traded back above that day's high within 5 sessions", "The stop was hit.
  Result −1.00R."). Same sentences as the Chrome extension.
- **Smooth pan**: focusing a signal eases the chart to its trade over ~260 ms (instant under reduced motion), and a chart rebuild
  (range, style, overlays) keeps the trade in frame instead of resetting.
- **New since last visit**: signals newer than the last time this symbol's chart was opened in this browser get a "New" tag in the
  timeline and a single ring on the chart (plays once, never loops; hidden under reduced motion).
- **One classifier (`web/src/lib/signal-trade.ts`)**: `signalAction` / `isWinningExit` replace three copies of the buy/sell/exit/
  cover logic in the chart (same order of checks, so no marker changes). `describeSignal` in `extension-signals.ts` now uses the
  shared `ruleSentence`.
- **CSS (`globals.css`)**: `.animate-fade-quick` (150 ms opacity) for overlays that sit on exact prices; `.signal-ring` (one-shot).
- Tests: `lib/signal-trade.test.mts` (pairing, short side, wrong-side stops, explanations); `e2e/chart-trade-view.spec.ts` (zones on
  the right sides, explainer, clearing, "New" once per visit).

### Changed — Chrome extension 1.2.0: side panel redesign, phase 1 (`extension/`, `web/`)
- **Layout (`extension/sidepanel/*`)**: one long scroll became a sticky quote header plus three tabs — **Signal**, **Plan**,
  **Levels** — remembered between sessions, with arrow-key navigation and a sliding indicator (180 ms; off under reduced motion).
- **Quote**: price and change, a 3-month price line (1.5 px ink, end dot by direction, 8 px signal dots by buy/sell) with a
  hover/arrow-key tooltip for any day and a text summary for screen readers, plus "EOD · 27 Oct close" so nobody reads it as live.
- **Signal tab**: the latest signal as a short story — badge, what the rule saw in one sentence (`describeSignal`), sessions since
  it fired, signal price, stop and move since — and the last five signals as a timeline.
- **Plan tab**: a price ladder with Stop / Entry / T1 / T2 / T3 at their real distances, risk and reward rails, % from entry, and a
  "Now" marker at the last close; labels never collide. Still shown only for an open long entry. Disclaimer kept.
- **Levels tab**: SMA 20/50/200 with a diverging bar for distance above/below, the 52-week range with a position pin, RSI (14) on a
  0–100 track with the 30–70 band. The "ALPHA TARGET / NODE LEVEL" tag is dropped (jargon).
- **States**: placeholder blocks instead of "Fetching…" (static, no shimmer), and clear empty, signed-out and error views; errors
  say whether the symbol isn't covered or the server didn't answer, with Retry.
- **Design system**: Zen Linen tokens from MASTER.md (validated gain/loss ink and mark colours, light + dark), Phosphor icons
  (inline sprite) instead of emoji/Unicode, type scale 11/12/13/16/22 (was 17 sizes from 8.5 px), click-to-copy on every price with
  a toast. axe (WCAG 2.1 AA) clean on every tab and state, light and dark, at 320–360 px.
- **Settings → options page (`extension/options/`)**: overlay on/off and style, and the server as a choice of two (production or
  localhost); switching server clears the token and re-checks sign-in.
- **Server (`web/src/server/privileged/extension.ts`, `web/src/lib/extension-signals.ts`)**: the quote adds `history` (≤63 daily
  closes) and, on `latestSignal`, `rule`, `sessionsSince` and `moveSincePct`. KK wording follows `simulateKkStrategy` (a ≥1% push past
  the 20-day extreme, confirmed by crossing that bar's other end).
- Tests: `describeSignal` unit tests; `extension-api.spec.ts` checks the new fields; the zip test covers the options page.

### Fixed — Flaky off-site redirect e2e test (`web/e2e/auth.spec.ts`)
- "sign-in never redirects off-site" does four full sign-ins (~32 s against production) and sometimes hit the 45 s default
  timeout; it's now `test.slow()`. The redirect assertions are unchanged.

### Fixed — Chrome extension 1.1.0: sign-in, honest signals and plans, token safety (`extension/`, `web/`)
- **Sign-in sync never worked (`extension/background.js`, `content-scripts/auth-sync.js`, `web/src/app/api/extension/session/route.ts`)**:
  `auth-sync.js` looked for the Supabase session in `localStorage`, but the site keeps it in cookies (`@supabase/ssr`), and a
  stored token was never renewed (locked after ~1 h). The background worker now asks `/api/extension/session` with the site's
  cookies and stores the access token, renewing it 2 min before expiry and once after a 401. The endpoint returns the token
  only to a `chrome-extension://` origin. `auth-sync.js` now just triggers that check (no storage or cookie reads).
- **Invented signals (`web/src/server/privileged/extension.ts`)**: when a stock had no stored signal the server made one up
  ("SMA 20/50 Golden Trend", "Trend Breakdown") with an invented stop. Removed: only stored rule signals are shown (AGENTS #13).
  The HUD's "Mean-reversion Equilibrium / Range" stand-in label is now "No recent rule signal".
- **Short entries shown as EXIT (`web/src/lib/extension-signals.ts`, side panel, HUD)**: 4,321 KK breakdown entries and their
  covers are stored as `signal_type = exit`. Signals now carry the trade action (`buy` / `sell` / `exit` / `cover` from
  `payload.action`) and render as "SELL (SHORT)" / "COVER". Exits and covers carry no stop.
- **Trade plan contradicted the signal**: the plan used the last BUY even after a later exit, or the last price with an
  SMA-based stop for stocks with no signal. A plan is now shown only while the latest signal is a long entry, built from that
  signal's own entry and stop; otherwise the panel says why there is none.
- **Token could leave QuantsPulse**: the settings field accepted any server and the HUD fetched from the broker page's origin
  with the token. Only `https://quantplus-ten.vercel.app` and `http://localhost:3000` are accepted (background, panel, HUD),
  and every quote goes through the background worker.
- **CORS (`web/src/lib/extension-cors.ts`)**: `/api/extension/*` reflected any origin with credentials. Now only extension
  origins get credentials; `/quote` allows other origins without credentials (Bearer only); `/session` gives them nothing.
- **Smaller fixes**: unstyled "Go" button; "▼ -1.50% (₹-38.10)" → "▼ −1.50% (−₹38.10)"; signal labels escaped before HTML
  insertion; manifest/README no longer claim "real-time" (EOD data); version 1.1.0.
- **Download zip (`web/public/downloads/quantspulse-terminal.zip`)**: repackaged with `/` paths and LF endings — the old zip had
  `content-scripts\detector.js`-style names that unpack as flat files on macOS/Linux, so the extension wouldn't load there.
  `extension-syntax.test.mts` now fails if the zip is stale or uses backslashes.
- Tests: `lib/extension-signals.test.mts` (mapping + CORS), `e2e/extension-api.spec.ts` (token only to the extension, no
  stand-in signals, plan only for an open long).

### Fixed — Neutral-state badges failed WCAG contrast (`web/src/components/market/`, `app/app/signals`, `app/admin`)
- `text-muted-foreground` on `bg-muted` is 4.11:1 (needs 4.5:1). It only renders in neutral states, so axe passed until the
  market turned neutral on 2026-10-29 ("Consolidating / Neutral" breadth on `/app`, "Equilibrium" on `/app/markets/INFY`;
  production failed `e2e/a11y.spec.ts` the same way). The nine badges with that pairing now use `text-foreground`
  (`market-breadth-card`, `quantum-audit`, `trade-plan`, signals page, admin console).

### Fixed — EOD sync data integrity, screener ranking, contract-note validation, cron auth (`web/`, `pipelines/eod/`)
- **Native EOD sync wrote unsettled and BSE bars (`web/src/server/privileged/eod-sync.ts`)**: `includeToday` now defaults to
  `false` (settled sessions only, like `last_settled_day` in `eod.py`), so a run before 15:45 IST can't store a partial bar
  that fires alerts and issues signals that are never rewritten. Removed the `.BO` fallback that merged BSE prices into the
  NSE series (and could pick up a different company's ticker; ADR-027 is NSE-only). OHLC validation now matches
  `to_candles()`: a stale open is clamped into the day's range instead of widening high/low (which faked alert crossings),
  inconsistent bars are dropped, and Yahoo's flat zero-volume holiday bars are skipped.
- **Admin "Include today" checkbox couldn't be turned off (`web/src/app/admin/actions.ts`, `maintenance-panel.tsx`)**: an
  unchecked box is absent from the form and was read as "on". Absence now means off, and the box defaults to unchecked.
- **RELIANCE and TCS sank to the end of "Largest first" (`pipelines/eod/universe.py`, `eod.py`, `test_universe.py`)**: Yahoo's
  screener omits `marketCap` on a varying ~1,000 of ~3,600 quotes per call, and `merge()` overwrote good ranks with null
  (166 active equities were unranked, incl. the two largest). `merge()` now keeps the last known rank when Yahoo omits it.
  Ranks already blanked were restored by a universe sync on 2026-10-28 (RELIANCE #1, TCS #5; the 149 still unranked are
  names Yahoo gives no market cap for). Caught by `e2e/writes.spec.ts` (TCS not on page 1).
- **`eod.py` crashed on a Windows console (`pipelines/eod/eod.py`)**: the `→`/`—` progress lines raised `UnicodeEncodeError`
  under cp1252 after the universe writes, aborting the price load. `main()` now sets `errors="replace"` on stdout.
- **Contract-note trades applied unvalidated (`web/src/app/app/portfolio/actions.ts`)**: `applyParsedTrades` receives the
  reviewed trades from the client, so they're now re-validated with zod (positive finite quantity/price, symbol format,
  ≤ 250 rows). Holdings are always stored as NSE (a BSE row never priced), and SELL delete/update errors are reported.
- **Cron secret accepted in the URL (`web/src/app/api/cron/market-eod/route.ts`)**: removed `?token=$CRON_SECRET` (it lands in
  access logs); only `Authorization: Bearer` is accepted, which Vercel Cron and `market-eod.yml` already send.

### Fixed & Enhanced — Multi-Directional Chart Signals & Strategy Count Parity (`web/`, `scripts/`)
- **Strategy Count Badge Mathematical Parity (`web/src/components/charts/price-chart.tsx`)**:
  - Fixed count divergence where `All Plans` displayed a sum that didn't match individual strategy badges (e.g. showing `(96)` when plans showed `(7)`, `(9)`, `(17)`):
    - Removed double-counting where client-side simulated markers were added to already-ingested database signals.
    - Synchronized individual strategy counts so `kkCount + smaCount + rsiCount === totalCount` with 100% mathematical consistency.
    - Added transparent directional counts to `▲ Buy (N)` and `▼ Exit (N)` filter buttons, ensuring every count on screen matches the exact number of markers rendered on the chart.
- **Multi-Directional Chart Signal Rendering Parity (`web/src/components/charts/price-chart.tsx`, `web/src/lib/backtest-engine.ts`, `web/src/lib/trade-plan.ts`)**:
  - Investigated and resolved chart signal display discrepancies where SELL (short breakdown) trades and milestone exits were misrendered or inverted:
    - **Entry vs Exit Directional Distinction**: Explicitly distinguished `action: "buy"` (long entry, arrow up below bar, gain), `action: "sell"` (short breakdown entry, arrow down above bar, loss), `action: "exit"` (long target/stop exit, arrow down above bar), and `action: "cover"` (short target/stop cover, arrow up below bar).
    - **Milestone Labels & Color-Coding**: Resolved label inversion where short covers hitting $+2.0R$ were displayed as green BUY arrows. Now accurately displays `T2 +2R Cover` (gain), `T1 +0.75R Cover` (gain), `SL Cover` (loss), and `5d Cover`.
    - **Active Signal HUD & Timeline Ribbon**: Enhanced crosshair hover HUD and timeline chip strip to render distinctive badges (`▲ BUY`, `▼ SELL`, `★ TARGET`, `★ COVER`, `▼ EXIT`) with R-multiples, P&L percentages, and trade holding durations.
- **Full Nifty 500 Equities Database Signal Ingestion (`scripts/ingest_kk_signals.py`, `web/src/app/app/markets/[symbol]/page.tsx`)**:
  - Resolved PostgREST pagination limit (default 1,000 rows) by implementing recursive pagination across all 3,615 active NSE symbols with explicit corporate name overrides.
  - Ingested 16,687 rich trading signals spanning 2024–2026 across all 500 Nifty equities into Supabase `public.trading_signals`, covering both BUY breakouts and SELL breakdowns with complete target milestone payloads.
  - Increased symbol page `trading_signals` query limit from 40 to 200, ensuring complete historical coverage across multi-year chart views.

### Fixed & Aligned — KK Breakout Empirical Signal Parity, Database Ingestion & Multi-Strategy Precision Audit (`web/`, `scripts/`)
- **Empirical Signal & Target Anchoring Parity (`web/src/lib/backtest-engine.ts`, `web/src/lib/backtest-engine.test.mts`)**:
  - Investigated and resolved divergence between `kk_eod_results_fixed.json` (44,856 empirical trades over 2006–2026 across Nifty 500) and the backtest engine:
    - **Target Anchoring**: Targets ($T1 = \text{trigger} + 0.75R$, $T2 = \text{trigger} + 2.00R$) are now strictly anchored to the planned entry trigger (signal bar extreme), rather than `entryFillPrice`. This eliminates target distortion on confirmation days with opening gaps.
    - **Signal Confirmation Loop**: Removed the `i = maxConfBar + 1` skip when a signal went unconfirmed, advancing bar-by-bar (`i++`). This ensures valid breakout signals occurring during pending confirmation windows are never dropped.
    - **Exact Realized R-Multiple & Slippage Math**: Aligned realized $R$ calculation to match `kk_eod_results_fixed.json` down to 7 decimal places: computes per-leg realized $R$ on actual fill price ($(\text{fill} - \text{exit}) / R_{\text{planned}}$ for SELL and $(\text{exit} - \text{fill}) / R_{\text{planned}}$ for BUY) across all result types (`TARGET_2_HIT`, `TARGET_1_HIT_TIME_EXIT`, `SL_HIT_AFTER_TARGET_1`, `SL_HIT`, and `TIME_EXIT`).
    - **Trade Holding Duration**: Aligned holding window to 5 full sessions after the entry day (`entryBar + 5`).
    - **Multi-Directional Support**: Added support for both BUY and SELL signals (`direction: "both"`) and dual-color chart markers (`KK 20d Breakout Buy` vs `KK 20d Breakdown Sell`).
  - Added targeted unit test in `web/src/lib/backtest-engine.test.mts` validating target anchoring on gap fill and exact R calculation.
- **Database Signal Ingestion & Signals Desk Integration (`scripts/ingest_kk_signals.py`, `web/src/app/app/signals/page.tsx`, `web/src/lib/format.ts`)**:
  - Ingested 7,549 verified historical signals from `kk_eod_results_fixed.json` into Supabase `public.trading_signals` for covered NSE equities.
  - Added `kk_breakout` to `STRATEGIES` on `/app/signals`, enabling filtering by KK 20d Breakout with live quote tracking, asymmetric trade plan milestones, and sentiment exhaustion alerts.
  - Registered `kk_breakout` in `strategyLabel` and `signalDisplayName` in `web/src/lib/format.ts`.
- **Comprehensive Audit of Other Trading Strategies (`web/src/lib/backtest-engine.ts`, `supabase/migrations/`)**:
  - **SMA 20/50 Cross**: Verified exact mathematical parity between TypeScript backtest engine (`f1 <= s1 && f0 > s0` Golden Cross / `f1 >= s1 && f0 < s0` Death Cross) and Supabase PostgreSQL migration (`s20[i] > s50[i] and s20[i-1] <= s50[i-1]`).
  - **RSI Reversal**: Synchronized Wilder RSI 14 boundary comparison operators in `simulateCustomStrategy` (`r1 < rsiOversold && r0 >= rsiOversold` for Buy, `r1 > rsiOverbought && r0 <= rsiOverbought` for Exit) with PostgreSQL `refresh_market_analytics`. Refactored `simulateTechnicalStrategy` to compute true Wilder RSI crossings.
  - **Breakout (Donchian Channel)**: Verified 20-day high breakout entry and 10-day low channel exit logic for lookahead bias and execution accuracy.

### Added — Strategy-Isolated Signal Charts & Dynamic KK 20d Breakout Overlays (`web/`)
- **Strategy Signal Isolation & Multi-Plan Conflict Resolution (`web/src/components/charts/price-chart.tsx`, `web/src/components/charts/market-chart-view.tsx`)**:
  - Resolved trading UX conflict where signals from multiple disparate plans (e.g., SMA Golden Cross trend following, RSI mean-reversion, and Breakout swings) were interleaved on the same candlestick chart, causing confusion.
  - Added an intuitive **Trading Plan / Strategy Isolator** to `PriceChart`:
    - `KK 20d Breakout`: Isolates the chart to 20-bar extreme breakout entry arrows, target milestones, and disciplined exits.
    - `SMA 20/50`: Isolates to Golden and Death cross trend signals.
    - `RSI Reversal`: Isolates to Oversold bounce and Overbought exhaustion levels.
    - `All Plans`: Displays signals across all plans with explicit strategy badges (`[KK 20d]`, `[SMA]`, `[RSI]`).
    - `Clean (Off)`: Completely disables signal markers for pure price action and candlestick pattern inspection.
  - Added dynamic client-side KK Breakout overlay calculation via `generateKkChartMarkers(candles)` in `web/src/lib/backtest-engine.ts`, rendering breakout BUY arrows, $+0.75R$ T1 partial scale-outs, $+2.0R$ T2 targets, stop losses, and 5-day time-stop exits directly on the candlestick chart for all symbols without requiring server round-trips.
  - Added comprehensive unit tests in `web/src/lib/backtest-engine.test.mts` validating `generateKkChartMarkers` output structure, timestamps, and parameters.
  - Added dedicated Playwright E2E suite (`web/e2e/strategy-plan.spec.ts`) validating strategy isolator radio controls, signal chip selection, Clean Mode signal suppression, BacktestLab 4-stage empirical architecture, and trade log milestone execution.
  - Hardened strategy filter count pills for WCAG 2.1 AA color contrast compliance, ensuring axe accessibility passes cleanly in both light and dark modes.

### Added — KK 20-Day Asymmetric Breakout Strategy & Simulator Integration (`web/`)
- **KK 20-Bar Extreme Extension & Asymmetric Breakout Strategy Engine (`web/src/lib/backtest-engine.ts`, `web/src/lib/backtest-engine.test.mts`)**:
  - Implemented `simulateKkStrategy` and extended `simulateCustomStrategy` with the `"kk_breakout"` systematic quantitative model (derived from 20-year empirical backtest `kk_eod_results_fixed.json` spanning 44,856 trades across Nifty 500 equities).
  - Exact core mechanics preserved:
    - **Signal Bar Detection**: Identifies 20-period extremes with configurable extension buffer (default: $\ge 1.0\%$).
    - **Confirmation Window**: Waits up to 5 trading sessions (`confirmation_window_bars: 5`) for an extreme breakout to trigger market fill.
    - **Asymmetric Milestone Targets**: Calculates Target 1 ($+0.75R$) with automatic 50% partial position scale-out, Target 2 ($+2.00R$) for asymmetric payoff ($+1.375R$ net), and initial Stop Loss ($-1.0R$).
    - **Disciplined Time Stop**: Liquidates remaining units at market close after 5 sessions (`trade_window_bars: 5`) if targets or stop loss are not reached (`TIME_EXIT` or `TARGET_1_HIT_TIME_EXIT`).
    - **Setup Filtering**: Defaults to `Long Only (Cash Delivery)` (which delivered +1,030.33 R alpha over 2006–2026) with optional `Both (Long & Short)` for the F&O derivatives segment.
  - Added TradingView **Pine Script v5 generator** (`generateBacktestPineScript`) for `kk_breakout` enabling 1-click export to TradingView charts.
  - Added unit test suite validating signal generation, entry fills, target scale-out math, and Pine Script generation.
- **Interactive BacktestLab UI Integration (`web/src/components/market/backtest-lab.tsx`)**:
  - Added `"KK 20d Breakout"` to the interactive strategy model selector on the Stock Research desk (`/app/markets/[symbol]`).
  - Added interactive parameter adjustment controls for Lookback Period (10d, 20d, 30d, 50d), Extension Buffer (0.5%, 1.0%, 1.5%, 2.0%), Confirmation Window (3d, 5d, 7d), Holding Window (3d, 5d, 7d, 10d), and Setup Direction.
  - Added an intuitive **Architecture Guidance Card** displaying the 4 sequential trade milestones (Signal Bar, 5d Confirmation, 50% Trim @ +0.75R, and Target 2 / 5d Time Exit) ensuring users understand the strategy without confusion.
  - Enriched Trade Log table with `Signal` pills, `Milestone Result` status badges (`Target 2 Hit +1.38R`, `T1 Hit + Time Exit`, `5d Time Exit`, `Stop Loss -1.0R`, `SL after T1 -0.13R`), and `Realized R` multiples.
  - Enriched CSV trade export with Signal, Milestone Result, and Realized R data columns.

### Fixed, Hardened & Polished — Full-History Chart SMAs, Multi-Fill Import Merging, WCAG 2.2 AA Accessibility & Zen Linen Motion System (`web/`, `extension/`)
- **Chart SMA Continuity, Signal Candle Focus & Accessible Data Table (`web/src/components/charts/price-chart.tsx`, `web/src/components/charts/market-chart-view.tsx`, `web/src/components/charts/tradingview-widget.tsx`)**:
  - Fixed moving average truncation on shorter time horizons (`1M`, `3M`, `6M`, `1Y`): `SMA 20`, `SMA 50`, and `SMA 200` are now computed over the full historical candle series before slicing to the visible range so moving averages plot continuously from the leftmost visible bar.
  - Fixed daily `%` change lookup on the leftmost visible candle by resolving the prior session against the full `candles` array.
  - Decoupled `selectedSignal` from the Lightweight Charts creation `useEffect` and added a dedicated range-focus effect so clicking a signal pill in the Signals Timeline smoothly zooms/pans to the signal's candle and displays its OHLCV values without destroying and recreating the chart canvas.
  - Added an accessible, toggleable **Daily OHLCV Table** (`Table`) in `PriceChart` (`MASTER.md` §Charts & WCAG 2.1 AA chart fallback).
  - Restored the unified **Signals Chart** / **TradingView Pro** view switcher in `MarketChartView` and initialized `TradingViewWidget` theme state from `document.documentElement` on mount to prevent double iframe initialization in light mode.
- **Portfolio CSV & Contract Note Multi-Fill Merging & Validation (`web/src/app/app/portfolio/actions.ts`, `web/src/app/app/portfolio/page.tsx`)**:
  - Updated `importHoldingsCsv` and `applyParsedTrades` to track newly inserted holdings in `existingMap` within the same batch so multiple rows or partial fills for the same symbol in a single CSV or contract note merge accurately at the volume-weighted average price (or reduce/close on intraday `SELL`) instead of failing unique constraints.
  - Enforced `segment === "index"` and `!is_active` validation on `BUY` trades in `applyParsedTrades`.
  - Enabled `<EditHolding />` inline editing for all portfolio holdings (including CSV and Contract Note imported positions, not only `source === "manual"`).
- **WCAG 2.1 / 2.2 AA Accessibility, ARIA & Hydration Hardening (`web/src/components/shell/symbol-search.tsx`, `web/src/components/market/quantum-audit.tsx`, `web/src/components/portfolio/csv-import.tsx`, `web/src/components/portfolio/contract-note-modal.tsx`, `web/src/app/app/layout.tsx`)**:
  - Fixed `SymbolSearch` `isMac` detection using `useSyncExternalStore` to prevent SSR/Client hydration mismatches on macOS/iOS, guarded `aria-activedescendant` when `totalItems === 0`, and restricted global `/` and `Ctrl+K` listeners to the visible search input instance (`offsetParent !== null`).
  - Added missing `role="tab"` and `aria-selected` attributes to filter buttons inside `role="tablist"` in `QuantumAudit`.
  - Added `role="dialog"`, `aria-modal="true"`, `aria-labelledby`, `Escape`-key dismissal, and backdrop-click dismissal to `CsvImportModal` and `ContractNoteModal`.
  - Added an accessible `Skip to main content` link in `AppLayout` and `scroll-padding-top: 6rem` on `html` (`focus-not-obscured`).
- **Zen Linen Design Tokens, Copy Accuracy & Motion System (`web/src/app/globals.css`, `web/src/app/page.tsx`, `web/src/components/ui/button.tsx`, `extension/`)**:
  - Replaced remaining hardcoded hex colors in `web/src/app/page.tsx`, `web/src/components/charts/price-chart.tsx`, and `web/src/components/ui/button.tsx` with semantic CSS tokens (`--coral-foreground`, `--sma-20`, `--sma-50`, `--sma-200`, `--gain`, `--loss`).
  - Corrected landing page hero subcopy to accurately reflect Basic plan entitlements (`public.plans`) and aligned `TerminalSpecimen` target labels with `0.75R` and `2.0R`.
  - Added `.animate-scale-in`, `.animate-slide-up`, and `.bar-fill` micro-interaction utilities plus comprehensive `@media (prefers-reduced-motion: reduce)` guards across `web/src/app/globals.css`, `extension/sidepanel/sidepanel.css`, and `extension/content-scripts/detector.js`.

### Fixed & Hardened — Trade Plan State Sync, Dynamic CORS Headers, Alias Routing & CSS Animation Integrity (`web/`)
- **Trade Plan Prop Synchronization & Clean Keying (`web/src/components/market/trade-plan.tsx`, `web/src/app/app/markets/[symbol]/page.tsx`)**:
  - Fixed persistent state retention issue when navigating between symbols in `/app/markets/[symbol]`: bound `<TradePlan key={q.symbol} />` and added prop synchronization so switching stocks immediately clears previous entry/stop levels and recalculates fresh asymmetric targets for the active stock.
  - Added user feedback warning when Stop Loss is configured greater than or equal to Entry Price in the interactive position calculator.
  - Corrected invalid Tailwind badge classes (`py-0.2` → `py-0.5`) across `<TradePlan>`, `<QuantumAudit>`, and platform console admin tabs.
- **Dynamic CORS Credentials Support (`web/src/app/api/extension/session/route.ts`, `web/src/app/api/extension/quote/route.ts`)**:
  - Dynamically reflected request `Origin` in `Access-Control-Allow-Origin` with `Vary: Origin` to comply with browser CORS specifications when requests use `credentials: 'include'`, preventing browser request rejections on extension authentication checks.
- **Index Alias Redirection & Command Palette Link Resolution (`web/src/app/app/markets/[symbol]/page.tsx`, `web/src/components/shell/symbol-search.tsx`, `web/src/lib/market.ts`)**:
  - Added automatic alias redirection for popular Indian index names (`FINNIFTY` → `NIFTYFINSERV`, `NIFTY50` → `NIFTY`, `NIFTYBANK` → `BANKNIFTY`, `MIDCPNIFTY` → `NIFTYMIDCAP50`) preventing 404 not found errors.
  - Updated Nifty Financial Services quick benchmark in the global command palette (`symbol-search.tsx`) to link directly to canonical `NIFTYFINSERV`.
  - Added TradingView ticker mapping for `NIFTYFINSERV` and `FINNIFTY` (`NSE:CNXFIN`) in `toTradingViewSymbol`.
- **CSS Animation & Micro-Interaction Fixes (`web/src/app/globals.css`, `web/src/components/portfolio/ai-diagnostic.tsx`)**:
  - Added `.animate-fadeIn` alias to `.animate-fade-in` in `globals.css` so modal dialogs, calculators, and audit cards trigger the smooth 21st.dev fade-in animation.
  - Streamlined "Integrations" link copy in the BYOK diagnostic notice.

### Added & Improved — Advanced AI Portfolio Health Check (BYOK), Desk Reordering & BacktestLab Hardening (`web/`)
- **Advanced AI Portfolio Health Check (BYOK) (`web/src/lib/portfolio-health.ts`, `web/src/components/portfolio/ai-diagnostic.tsx`, `web/src/server/privileged/ai.ts`, `web/src/app/app/portfolio/`)**:
  - **Deterministic Quantitative Health Engine (`portfolio-health.ts`)**:
    - Calculates Herfindahl-Hirschman Index (HHI) concentration, Effective N holdings count (`N_eff`), single-stock allocation alerts (>15%), and sector concentration caps (>35%).
    - Computes momentum dispersion (overbought RSI ≥ 70 vs oversold RSI ≤ 30) and underwater cost-basis drag (>10% unrealized loss).
    - Generates a composite 0-100 institutional health score weighted across Diversification (30%), Sector Exposure (25%), Momentum Dispersion (25%), and Loss Containment (20%).
  - **Targeted AI Diagnostic Modes (`ai.ts`, `actions.ts`, `ai-diagnostic.tsx`)**:
    - Added 4 BYOK diagnostic focus modes: `Comprehensive Diagnostic`, `Risk & Downside Audit`, `Trimming & Rebalancing Plan`, and `Cost-Basis & Tax Drag Audit`.
    - Injects deterministic quantitative KPIs, portfolio concentration metrics, and sector allocations directly into member-encrypted BYOK LLM prompts (Claude 3.7 / GPT-4o / Gemini 2.0).
  - **Portfolio Health HUD & Interactive Actions (`ai-diagnostic.tsx`)**:
    - Instant quantitative health rating HUD showing composite score, HHI rating, Effective N, and dynamic risk/opportunity chips without waiting for LLM generation.
    - Animated multi-stage diagnostic synthesis progress indicators.
    - Formatted AI analysis with interactive ticker links directly navigating to `/app/markets/[symbol]`.
    - Added 1-click **Copy Brief** and **Export Markdown (.md)** actions for local archival.
- **Overview Desk Hierarchy & Layout Reordering (`web/src/app/app/page.tsx`)**:
  - Restructured Overview workspace hierarchy to place **Market Radar** (watchlist equities, user signals, and top headlines) at the top immediately below the summary KPIs.
  - Positioned **Market Breadth & Movers** (`MarketBreadthCard`) full-width directly below Market Radar, providing clear macro market sentiment without displacing user-tracked symbols.
- **BacktestLab Responsive Metric Grid & Parameter Wrapping (`web/src/components/market/backtest-lab.tsx`)**:
  - Replaced cramped 8-column metric row (`lg:grid-cols-8`) with a responsive 4-column grid (`grid-cols-2 sm:grid-cols-4`) with `truncate` and `min-w-0`, preventing horizontal text collisions on high-res and standard screens.
  - Added `flex-wrap` and `min-w-0` to parameter button strips and input groups, eliminating sideways page scroll.

- **Advanced Quantitative Strategy Backtester (`backtest-engine.ts`, `backtest-lab.tsx`)**:
  - Implemented `simulateCustomStrategy` supporting three systematic models:
    - **Dual Moving Average Crossover**: Configurable fast SMA (default 20) and slow SMA (default 50) with golden-cross entries and death-cross exits.
    - **Wilder RSI Mean Reversion**: 14-period smoothed RSI with oversold entry thresholds (e.g. RSI ≤ 30) and overbought/exhaustion exits (e.g. RSI ≥ 70).
    - **Donchian Channel Breakout**: N-period rolling high breakout entry and rolling low exit.
  - Added institutional risk parameters: Stop Loss % (1% - 15%), Take Profit % (2% - 30%), and flexible starting capital presets (`₹25,000`, `₹50,000`, `₹1,00,000`, `₹5,00,000`).
  - Added daily marked-to-market equity curve calculation and maximum peak-to-trough drawdown (`maxDrawdownPct`) metrics.
- **Interactive SVG Equity Curve & Metrics HUD (`backtest-lab.tsx`)**:
  - Rendered a lightweight responsive SVG equity curve comparing systematic strategy performance against a Buy & Hold benchmark.
  - Built interactive hover inspection slice displaying exact date, strategy equity, and benchmark value with delta badge.
  - Metric summary cards: Net Strategy Return, Buy & Hold Return, Strategy Alpha, Win Rate %, Profit Factor, Max Drawdown %, Payoff Ratio, and Average Holding Duration.
- **Filterable Systematic Trade Log with CSV & Pine Script v5 Export**:
  - Full trade execution ledger with filter tabs (`All`, `Wins`, `Losses`), trade duration in days, P&L in ₹ and %, and trigger badges (`strategy`, `stop_loss`, `take_profit`, `end_of_period`).
  - 1-click **Export CSV** action downloading trades directly into a spreadsheet-ready `.csv` file.
  - 1-click **TradingView Pine v5** generator copying clean Pine Script v5 strategy code matching the exact user-configured parameters for live deployment on TradingView.


### Added & Improved — Market Breadth Radar, Global Command Palette, Sector Pulse & E2E Hardening (`web/`)
- **Interactive Market Breadth & Sentiment Radar (`web/src/components/market/market-breadth-card.tsx`, `web/src/app/app/page.tsx`)**:
  - Added an institutional Advance/Decline ratio bar (`up` vs `down`) calculating market breadth and real-time bias (`Broad Advance`, `Risk-Off Drag`, `Consolidating`).
  - Integrated top NSE 500 movers (top 3 gainers and losers) with live `<Delta>` pills and 1-click ticker jumps directly into the signed-in Overview desk.
- **Global Command Palette with Keyboard Navigation (`web/src/components/shell/symbol-search.tsx`)**:
  - Upgraded the top symbol search into a global command palette supporting `Ctrl+K`, `Cmd+K`, and `/` hotkeys with accessible `<kbd>` indicator badges.
  - Added quick benchmark shortcuts (`NIFTY`, `BANKNIFTY`, `FINNIFTY`, `RELIANCE`, `TCS`, `HDFCBANK`) and desk navigation links (`Market Radar`, `Signals`, `Portfolio`, `Research`, `Integrations`).
- **Interactive Position Sizing & Asymmetric Payoff Ladder (`web/src/components/market/trade-plan.tsx`)**:
  - Enhanced the trade plan position calculator with quick capital preset chips (`₹25k`, `₹50k`, `₹100k`, `₹250k`, `₹500k`), risk percentage presets (`0.5%`, `1.0%`, `1.5%`, `2.0%`), and a reset action.
  - Rendered complete asymmetric target payoff spectrum (Stop Loss, T1 +0.75R de-risking, T2 +2.0R systematic target, T3 +3.0R runner).
- **Sector Pulse Rotator (`web/src/components/market/sector-pulse.tsx`, `web/src/app/app/markets/page.tsx`)**:
  - Added horizontal sector rotation strip across all 11 Indian equity sectors (Automobile, Banking, Financials, IT, Pharma, Energy, Metals, FMCG, Realty, Media, Telecom) with 1-click filtering and reset controls.
- **Accessibility & Mobile Layout Hardening (`web/src/components/`, `web/e2e/`)**:
  - Refactored SMA overlay indicators in [`price-chart.tsx`](file:///c:/Users/kaival.trapasia/Desktop/Quantpluse_kp/web/src/components/charts/price-chart.tsx) with solid high-contrast dots and `text-foreground` labels, satisfying WCAG 2.1 AA 4.5:1 color contrast.
  - Fixed mobile horizontal overflow across all pages by enabling responsive header wrapping in [`layout.tsx`](file:///c:/Users/kaival.trapasia/Desktop/Quantpluse_kp/web/src/components/ui/layout.tsx) (`Panel`) and removing restrictive `shrink-0` from `<h2>` titles.
  - Consolidated single-message AI reason rendering on [`markets/[symbol]/page.tsx`](file:///c:/Users/kaival.trapasia/Desktop/Quantpluse_kp/web/src/app/app/markets/[symbol]/page.tsx) to prevent duplicate text strict-mode violations.
  - Fully verified across all 91 Playwright end-to-end tests (90 passed, 0 failures), 67 unit tests, and the 29-migration PGlite isolation suite.


### Added & Improved — AI Model Auto-Detection & Dynamic Provider Selector (`web/src/app/app/integrations/`)
- **Dynamic Provider-Specific Model Selector (`forms.tsx`)**:
  - Replaced the error-prone freeform text input with a curated, provider-tailored dropdown for Anthropic, OpenAI, and Google Gemini.
  - Pre-populates recommended default models (e.g. Claude 3.7 Sonnet for Anthropic, GPT-4o for OpenAI, Gemini 2.0 Flash for Gemini) so members never need to memorize complex model strings.
  - Added "Custom model ID…" fallback option for custom fine-tuned or unlisted enterprise model IDs.
- **Live Model Auto-Detection with API Key Verification (`actions.ts`, `forms.tsx`)**:
  - Introduced [`fetchProviderModelsAction`](file:///c:/Users/kaival.trapasia/Desktop/Quantpluse_kp/web/src/app/app/integrations/actions.ts): queries the official models API of Anthropic (`/v1/models`), OpenAI (`/v1/models`), or Google Gemini (`/v1beta/models`) directly via server-side fetch with the entered key.
  - Added an interactive **"Auto-detect models"** action on the key field that instantly validates the key and updates the dropdown with all active, authorized models available to the member's account.
  - Displays inline real-time status feedback (`✓ Key verified (N models loaded)` or `✕ Key rejected by provider`).
- **Browser Autofill Prevention**:
  - Eliminated accidental email/username auto-population into the model field (e.g. browser autofill inserting emails into model inputs) by switching to a `<Select>` element and tagging the API key input with `autoComplete="new-password"` and `data-lpignore="true"`.

### Improved & Hardened — Chrome DevTools Extension Audit & Industry-Standard Logic Upgrades (`extension/`, `web/`)
- **Chrome DevTools Audit Completed (Zero Errors, Zero Warnings)**:
  - Audited the Chrome extension runtime across background service worker (`background.js`), side panel controller (`sidepanel.html`/`sidepanel.js`), and content script (`detector.js`) using Chrome DevTools Protocol via Chromium.
  - Result: **0 runtime errors, 0 uncaught exceptions, 0 warnings**.
- **Industry-Standard Logic & Resilience Upgrades (`extension/background.js`)**:
  - **Session & Startup Lifecycle**: Registered `chrome.runtime.onStartup` alongside `onInstalled` so toolbar click side panel behavior persists reliably when Chrome reboots or restores sessions.
  - **Intelligent In-Memory Caching (30s TTL)**: Added high-speed quote caching (`quoteCache = new Map()`) to eliminate redundant network round-trips when rapid-flipping between charts or watchlist instruments.
  - **Network Retry Resilience**: Added transient network retry logic (`fetchWithRetry`) with backoff before failing requests on intermittent connection hiccups.
- **Institutional Trading UX Upgrades (`extension/sidepanel/`)**:
  - **Pro Keyboard Shortcuts**: Added `/` and `Ctrl+K` / `Cmd+K` global shortcuts to instantly focus the symbol search input; `Escape` clears focus or closes open settings drawers. Added `<kbd>/</kbd>` shortcut indicator badge.
- **Fixed Side Panel Load State & Added Compile-Time CI Guard (`extension/sidepanel/sidepanel.js`, `web/src/lib/extension-syntax.test.mts`)**:
  - Fixed a missing closing brace on `loadSymbol` in `sidepanel.js` which previously caused a V8 compilation `SyntaxError: Unexpected token ')'` that aborted side panel script execution upon opening and left the UI frozen on the default "No active chart detected" placeholder.
  - Added [`web/src/lib/extension-syntax.test.mts`](file:///c:/Users/kaival.trapasia/Desktop/Quantpluse_kp/web/src/lib/extension-syntax.test.mts) checking manifest validity and running `node -c` compilation on all extension scripts during `npm run test:unit` to guarantee zero syntax regressions.
  - Re-packaged and verified [`web/public/downloads/quantspulse-terminal.zip`](file:///c:/Users/kaival.trapasia/Desktop/Quantpluse_kp/web/public/downloads/quantspulse-terminal.zip).

### Improved & Polished — 21st.dev Inspired Micro-Animations & Fluid Visual Interactions (`web/src/`, `extension/`)
- **21st.dev "Zen Linen" Smooth Motion & Micro-Interactions**:
  - Queried 21st.dev MCP catalog for modern micro-interaction patterns by `serafimcloud` and top community designers.
  - Upgraded [`Button`](file:///c:/Users/kaival.trapasia/Desktop/Quantpluse_kp/web/src/components/ui/button.tsx) with tactile micro-interactions: added smooth cubic-bezier transitions, micro-scale down on active click (`active:scale-[0.985] active:translate-y-0.5`), and subtle shadow depth.
  - Added live pulse dot support to [`Badge`](file:///c:/Users/kaival.trapasia/Desktop/Quantpluse_kp/web/src/components/ui/data.tsx) (`pulse?: boolean`), rendering a gentle radar ping animation (`animate-ping-soft`) for live production, active signals, and connected states.
  - Enhanced [`MarketClock`](file:///c:/Users/kaival.trapasia/Desktop/Quantpluse_kp/web/src/components/shell/market-clock.tsx) with a soft pulsing live ring during active NSE cash market sessions.
  - Introduced `.panel-interactive` class in [`globals.css`](file:///c:/Users/kaival.trapasia/Desktop/Quantpluse_kp/web/src/app/globals.css) and [`layout.tsx`](file:///c:/Users/kaival.trapasia/Desktop/Quantpluse_kp/web/src/components/ui/layout.tsx): smooth card elevation (`translateY(-2px)`), subtle border tone tint, and shadow bloom on hover without jarring layout shifts.
  - Enhanced table rows (`tr`) with smooth `duration-150 ease-out` hover background fades.
  - Added modern focus rings to form inputs and selects with subtle tone border transitions.
  - Refined [`TickerTape`](file:///c:/Users/kaival.trapasia/Desktop/Quantpluse_kp/web/src/components/shell/ticker-tape.tsx) and sidebar navigation with smooth hover highlights and edge fade masks.
  - Enhanced Chrome Extension Side Panel ([`extension/sidepanel/sidepanel.css`](file:///c:/Users/kaival.trapasia/Desktop/Quantpluse_kp/extension/sidepanel/sidepanel.css)) with smooth card hover transitions and a live pulsing auth indicator dot. Repackaged into [`quantspulse-terminal.zip`](file:///c:/Users/kaival.trapasia/Desktop/Quantpluse_kp/web/public/downloads/quantspulse-terminal.zip).

### Added & Secured — Chrome Extension Public Distribution & Account-Gated Signal Protection (`extension/`, `web/`)
- **Public 1-Click Extension Distribution**:
  - Replaced manual developer/repository clone workflows with direct 1-click ZIP package download (`quantspulse-terminal.zip`, 48 KB) available via `/api/extension/download` and `/downloads/quantspulse-terminal.zip`.
  - Added primary download buttons and clear 3-step setup guides to the marketing homepage (`web/src/app/page.tsx`) and the integrations desk (`web/src/app/app/integrations/page.tsx`).
  - Generalized `extension/README.md` for public consumers with simple unpack-and-load instructions for Google Chrome, Brave, Edge, and Opera.
- **Strict Authentication Guard & Anti-Theft Protection (`web/src/app/api/extension/`)**:
  - Protected `/api/extension/quote` with server-side authentication verification. Requests lacking a valid Supabase JWT or cookie session return `401 Unauthorized` with `{ error: "account_required", login_url, signup_url }`.
  - Created `/api/extension/session` route enabling the extension to test and confirm account validity via Bearer token or session cookies.
- **Web-to-Extension Auth Synchronization Bridge (`extension/content-scripts/auth-sync.js`)**:
  - Created background sync bridge running on QuantsPulse web domains (`quantplus-ten.vercel.app` and `localhost:3000`). Automatically detects the member's active Supabase session from `localStorage` and securely persists `qpAuthToken`, `qpUser`, and `qpAuthenticated` in `chrome.storage.local`.
  - Listens for tab login/logout events and dispatches `QP_AUTH_STATUS_CHANGED` across the browser.
- **Locked Extension States & Real-Time Auto-Unlock (`extension/`)**:
  - **Locked On-Chart HUD (`renderHudLocked`)**: When an unauthenticated user or non-member opens a broker chart, the HUD renders a sleek lock pill (`🔒 Account Required · Sign In to Unlock Signals` + `3 Mo Free` trial link) while completely hiding all proprietary trend signals, 1.0R risk stops, and profit targets.
  - **Locked Side Panel (`#auth-gate`)**: Unauthenticated users see a branded lock view with 1-click links to `/login` and `/signup`, plus an interactive `Check Login Status` verification button.
  - **Zero-Reload Live Unlock**: When a member signs in on the website, `QP_AUTH_UPDATE` signals open broker tabs to instantly transition from the locked view to active live signals without requiring page refresh.

### Added & Secured — Landing & Integrations Experience with Core Algorithm IP Protection (`web/src/app/`, `web/src/components/`)
- **Intellectual Property Protection for Core Trading Logic**:
  - Removed open Pine Script source code display and public code generator panels from the marketing landing page (`web/src/app/page.tsx`) to protect the platform's proprietary quantitative algorithms, moving average parameters, and risk/target formulas from unauthorized exposure and scraping.
  - Encapsulated `PineScriptGeneratorPanel` (`web/src/components/market/pine-script-generator-panel.tsx`): removed exposed raw `<pre>` code text blocks on screen. The indicator package is now presented as a protected platform asset that copies directly to the member's clipboard for pasting into TradingView without rendering raw algorithmic source on screen.
- **QuantsPulse Chrome Extension Terminal Showcase (`web/src/app/page.tsx`)**:
  - Added dedicated `#terminal` section highlighting the Chrome Extension Heads-Up Display (HUD) and slide-over research panel with live on-chart specimens across 23+ Indian brokers (Choice FinX, Zerodha Kite, Groww, Angel One, Upstox, Dhan, TradingView).
  - Outlined on-chart HUD capabilities: live signals (`ACTIVE LONG` / `EXIT`), Entry base, 1.0R trailing stop, and scale-out targets (T1 +3%, T2 +6%, T3 +12%) with 0 broker credentials or trading key requirements.
- **Enhanced Integrations Desk (`web/src/app/app/integrations/page.tsx`)**:
  - Restructured the integrations portal into 4 comprehensive operational modules: Chrome Extension Terminal with installation instructions, Protected TradingView Indicator Integration, Multi-Broker CSV Portfolio Import (Zerodha, Groww, Angel One, ICICI Direct, Upstox), and Bring-Your-Own-Key (BYOK) AI encryption.
- **Updated Marketing Dateline, Steps & FAQs**:
  - Updated marketing dateline to feature 3,600+ listings, 17:00 IST automated settlement, broker HUD overlays, TradingView chart integration, and 1-click CSV imports.
  - Added FAQs covering Chrome Extension broker compatibility, TradingView charts, and CSV portfolio imports.

### Fixed — Chrome Extension Symbol & HUD Sync on Chart Switching (`extension/`)
- **Resolved Stale Symbol Bug when Switching Charts on Broker Platforms**:
  - Fixed an issue where switching instruments/charts on the same broker terminal (Choice FinX, TradingView, Zerodha Kite, Groww, etc.) caused the extension on-chart HUD and Side Panel to remain stuck on the previously detected symbol.
  - **Eliminated Watchlist Row-0 Trap**: Previously, un-scoped queries (e.g. `.scrip-name`, `div[class*='symbolName']`, `[data-name='symbol-title']`) matched the first row of the broker's watchlist table in document order rather than the active selected row, repeatedly locking the detected symbol to row 0. Replaced with `extractActiveWatchlistItem` scoped exclusively to active/selected elements (`.instrument.selected`, `.active`, `[aria-selected='true']`).
  - **Prioritized Live On-Chart Elements Over Stale URL Parameters**: In TradingView and broker chart wrappers, the active toolbar button (`#header-toolbar-symbol-search`) and legend series title (`[data-name='legend-source-title']`, `.pane-legend-line`) now take highest precedence over static URL search parameters that may not update during client-side charting changes.
  - **Enhanced Multi-Token Ticker Parsing**: Upgraded `extractTickerFromText` to extract tickers from legend strings containing multiple tokens (e.g. `"TCS, 1D, NSE O:3850..."`), preventing regex failures on multi-token chart headers.
  - **Enabled CharacterData & Attribute DOM Observers**: MutationObserver in `extension/content-scripts/detector.js` now watches `characterData: true` and `attributes: true` with filters on `data-symbol-full`, `aria-label`, and `class`, detecting in-place chart changes that do not alter the DOM node hierarchy.
  - **Hooked HTML5 History API for Instant SPA Navigation**: Added hooks for `history.pushState`, `history.replaceState`, `popstate`, and `hashchange` to trigger immediate debounced symbol re-probing whenever single-page broker applications navigate client-side.
  - **Unblocked Multi-Frame & Storage Sync Deadlocks**:
    - Fixed a blocking condition in `detector.js` storage listener where `matchesCurrent` discarded incoming quote updates if `quote.symbol !== lastDetectedSymbol`, which incorrectly prevented new symbol updates from applying.
    - Updated `renderHud` in subframes to resolve and render into the top window's HUD root if hosted at the parent level.
    - Added direct `chrome.runtime.onMessage` listener, `tabs.onActivated`, and `tabs.onUpdated` event handlers in `sidepanel.js` to ensure the side panel immediately syncs on chart changes.
    - Prioritized on-chart frame extraction results in `sidepanel.js` over background iframe fallbacks.

### Added — Automated EOD Market Price Ingestion & Admin Manual Sync Engine (`web/src/`, `pipelines/eod/`)
- **Native TypeScript EOD Market Price Sync Engine**:
  - Implemented `syncEodPrices` in `web/src/server/privileged/eod-sync.ts` directly fetching and reconciling daily candles from Yahoo Finance v8 chart API without requiring external Python environments on serverless hosts.
  - Automatically identifies active universe (symbols watched in radars, held in portfolios, or monitored in price alerts, plus benchmarks) or full NSE universe (~3,600 symbols).
  - Implemented dual-exchange backfill fallback: automatically queries BSE (`.BO`) to patch missing or NaN candles if Yahoo's NSE (`.NS`) feed experienced upstream gaps.
  - Enabled active market bar acceptance (`includeToday`): captures today's live trading bar during market hours so symbols immediately show today's active prices rather than remaining frozen on prior days.
  - Added `--live` parameter to `pipelines/eod/eod.py` allowing command-line ingestion of the current session's candles.
  - Automatically chains into downstream database pipelines: triggers `svc_refresh_market_analytics` (RSI & SMAs), `svc_refresh_research` (valuation/factor stances), and `svc_run_eod_notifier` (trailing stops and alert delivery).
- **Automated Vercel Cron Scheduling (`web/vercel.json`)**:
  - Added daily automated schedules to `vercel.json`:
    - `30 11 * * 1-5`: Mon–Fri at 11:30 UTC = **17:00 IST** (immediately after daily session settles).
    - `30 14 * * 1-5`: Mon–Fri at 14:30 UTC = **20:00 IST** (evening settlement retry).
- **Secured Cron Route Handler (`/api/cron/market-eod`)**:
  - Added timing-safe authorization via `CRON_SECRET` for Vercel Cron and external webhook triggers.
- **Admin Console Manual Sync Panel (`web/src/app/admin/`)**:
  - Added prominent **EOD Market Price Ingestion Engine** controls to the Admin Maintenance Panel (`web/src/app/admin/maintenance-panel.tsx`).
  - Allows platform admins to manually trigger 1-click syncs anytime across:
    - *Watched & Held Active Universe* (~50–200 symbols, fast sync in ~15–30s).
    - *Top 100 Large Caps + Indices*.
    - *Full NSE Universe* (~3,600 symbols).
    - *Custom Tickers* with arbitrary scrip input.
  - Added backfill window selection (5 days, 10 days, 30 days) and instant execution summary.
- **Enhanced GitHub Workflow Resilience (`.github/workflows/market-eod.yml`)**:
  - Added dual-path execution supporting Python `pipelines/eod/eod.py` when direct database secrets exist, and fallback webhook to `/api/cron/market-eod` when `CRON_SECRET` is set, with clear diagnostic notices.

### Fixed — TradingView Pine Script Indicator Strategy Alignment with QuantsPulse Core Engine (`extension/`)
- **Resolved Indicator vs Platform Strategy Discrepancy**:
  - Identified cause of signal mismatch between TradingView Pine Script and QuantsPulse web portal: the Pine Script generator previously evaluated fast candle breakouts (`ta.crossover(close, sma20)`) and trend breaks (`ta.crossunder(close, sma20)`), creating rapid whipsaw buy/exit triggers during sideways consolidation. In contrast, the QuantsPulse platform database calculates macro `sma_20_50_cross` (20/50 SMA Golden/Death cross) and `rsi_reversal` (14-day RSI oversold 30 bounce / overbought 70 exit).
  - Upgraded `generateCleanPineScript` in both `extension/content-scripts/detector.js` and `extension/sidepanel/sidepanel.js` with dual Strategy Modes:
    1. **`QuantsPulse Core (Platform Match)`** (Default): Exact mathematical match with backend PostgreSQL `svc_refresh_market_analytics`, evaluating `sma_20_50_cross` and `rsi_reversal` with identical targets and stops.
    2. **`Fast Swing (Price vs SMA20)`**: Available for traders seeking fast price crossovers against the 20-period moving average.
  - Eliminated false whipsaw exit signals during tight consolidation periods, ensuring signals pasted into TradingView match the main portal charts identically.

### Added — Production-Grade Admin Console Operations, Database Inventory & Financial Ledger (`web/src/app/admin/`, `web/src/server/privileged/`)
- **System Health & Market Session Header**:
  - Added live telemetry badges showing active database connection pooler status (`aws-0-ap-northeast-2.pooler.supabase.com:5432`), NSE Cash Market session clock (IST time, Open/Closed/Pre-Open status, Next bell countdown), and EOD market price dataset freshness.
- **Tabbed Operational Architecture**:
  - Replaced single long page layout with high-clarity tabbed navigation: `Overview & Operations`, `Database & Pipelines`, `Accounts & Plans`, `Financial Ledger`, `News Feeds`, and `Audit & Security`.
- **Database Storage & Universe Inventory**:
  - Added `getDatabaseInventory()` in `src/server/privileged/admin.ts` querying live table record counts across 11 core application tables (`prices_daily`, `market_symbols`, `trading_signals`, `research_notes`, `news_articles`, `profiles`, `tenants`, `watchlists`, `holdings`, `price_alerts`, `audit_log`).
  - Added universe segment distribution breakdown (Main Board EQ, SME, Indices, ETFs) and storage matrix with automated growth warning triggers.
- **1-Click Pipeline & Maintenance Operations**:
  - Added interactive operations panel with zero-code 1-click execution:
    1. *Recalculate Market Analytics*: Triggers `svc_refresh_market_analytics` RPC to recalculate 14-day Wilder RSI and 20/50/200 SMA across active symbols.
    2. *Rebuild Research Notes & Stances*: Triggers `svc_refresh_research` RPC to update valuation/momentum algorithmic stances.
    3. *Dispatch EOD Alerts & Exit Signals*: Triggers `svc_run_eod_notifier` RPC to evaluate trailing stops and user price alert thresholds.
    4. *Ingest Live RSS Feeds*: Triggers `ingestNews` pipeline across registered RSS feeds.
  - Implemented pending execution states and clear success/error action feedback.
- **Plan Activation Duration Presets**:
  - Added quick preset buttons (`1 Mo`, `3 Mo`, `6 Mo`, `12 Mo`) to the manual workspace plan activation form that auto-calculate expiration dates and INR pricing amounts (`₹1,499`, `₹3,999`, `₹6,999`, `₹11,999`).
- **Financial Ledger & Immutable Audit Trail**:
  - Added `getRecentPayments()` displaying recent plan activations, Razorpay reference IDs, amounts, and statuses.
  - Added `getRecentAuditLogs()` rendering platform-level audit security events with actor email, action type, IP address, and timestamp.
  - Enforced ADR-025 / §3 rule 3 compliance: user holdings, portfolios, watchlists, and BYOK AI keys remain strictly private and unexposed.

### Added — Prominent Buy & Exit Arrow Signal Markers in On-Chart HUD & Sidepanel (`extension/`, `web/`)
- **Rendered On-Chart Buy (`▲ BUY`) and Exit (`▼ EXIT`) Arrow Signal Markers in Extension HUD**:
  - Replicated the visual indicator arrow markers from the main QuantsPulse portal charts (`price-chart.tsx`) directly inside the floating On-Chart HUD overlay across all display modes (`compact`, `signal_only`, and `full` card).
  - Designed crisp vector arrow badges (`▲ BUY` in Gain Emerald `#0B6A4E` / `#34D399` and `▼ EXIT` in Loss Cinnabar `#A8380B` / `#F87171`) with matching directional markers, high-contrast typography, and trigger price badges.
  - Added mini arrow signal chips right in the HUD header adjacent to the active symbol tag for instant visibility.
- **Added Recent Signal Markers Sequence Timeline**:
  - Extended `/api/extension/quote` payload with `recentSignals`, passing historical buy/exit strategy signals.
  - Rendered a horizontal timeline of recent arrow signals in both the Full HUD Card and Sidepanel (`[▲ BUY @ ₹...] ➔ [▼ EXIT @ ₹...]`), allowing traders to trace recent signal progression on their charts.
  - Implemented dynamic trend fallback baseline when a symbol lacks historical `trading_signals` records in the database, ensuring valid directional signals are always available.
- **Enhanced Sidepanel Signal Card**:
  - Upgraded `#signal-badge` in `sidepanel.html` and `sidepanel.js` with matching SVG upward/downward arrows and high-contrast pill styling.
  - Added `#signal-history-row` in sidepanel displaying recent alternating chart arrow signals.

### Fixed — False 'ALERT' Symbol Extraction & Prioritized TradingView Official Router (`extension/`)
- **Eliminated False Positive 'ALERT' Symbol Extraction**:
  - Identified root cause where TradingView's top toolbar contains an "Alert" button (`#header-toolbar-alerts`) that matched over-broad button queries (`div[class*='text-'][class*='button-']`), causing the word `"Alert"` to be extracted as the active ticker instead of the charted equity (`HDFCBANK`).
  - Purged all generic button selectors from `tvHeaders` in both `detector.js` and `sidepanel.js`, strictly restricting queries to elements explicitly carrying `symbol` in their ID, class, data-name, title, or aria-label attributes (`#header-toolbar-symbol-search`, `[data-name='header-toolbar-symbol-search']`, `button[id*='symbol-search']`, `button[aria-label*='Symbol']`, etc.).
  - Added full toolbar button action terms (`ALERT`, `ALERTS`, `REPLAY`, `COMPARE`, `PUBLISH`, `UPGRADE`, `UNDO`, `REDO`, `SAVED`, `LAYOUT`, `LAYOUTS`, `SNAPSHOT`, etc.) to the `EXCLUDED` and `EX` exclusion sets.
- **Prioritized Official TradingView URL Router Parameter (`?symbol=`)**:
  - Positioned TradingView's official router parameter (`?symbol=NSE:HDFCBANK`) at the absolute top of the detection ladder on `tradingview.com`, guaranteeing instant, 100% accurate symbol resolution that updates seamlessly as the user switches charts without relying on DOM scraping.
- **Enhanced Legend Attribute Inspection**:
  - Expanded legend series title element inspection to read `data-symbol-full` and `title` attributes before visible text content, ensuring canonical exchange tickers (`NSE:HDFCBANK`) are captured even when user preferences format the legend with full company names (`HDFC Bank Limited · 1D · NSE`).
- **Fixed `parseTabMeta` Symbol Extraction**:
  - Resolved gap in `parseTabMeta` where colon-separated symbols (`?symbol=NSE:HDFCBANK`) and `/symbols/` paths in URL metadata were bypassed when Choice tokens were absent.

### Fixed — False 'ONLINE' Symbol Extraction & Prioritized On-Chart TradingView Engine Detection (`extension/`)
- **Eliminated False Positive 'ONLINE' Symbol Extraction**:
  - Identified root cause where Choice FinX web portals with titles such as `"Choice FinX - Trade Online"` or `"Online Trading"` triggered un-guarded title token fallbacks (`title.split(...)`), taking the word `"ONLINE"` as a ticker before any chart inspection took place.
  - Expanded `EXCLUDED` and `EX` exclusion dictionaries across `detector.js` and `sidepanel.js` with comprehensive web and broker UI terms (`ONLINE`, `TRADE`, `TRADING`, `PLATFORM`, `BROKER`, `BROKING`, `PORTAL`, `APP`, `FREE`, `DEMAT`, etc.).
  - Added strict title parser (`extractTickerFromTitle`) restricting page title extraction strictly to structured formats (known indices, `NSE:TICKER`, bracketed `(TICKER)`, or tickers followed by live price/change), completely preventing arbitrary marketing words from being interpreted as symbols.
  - Restricted token splitting in `extractTickerFromText` strictly to short UI labels (≤ 3 tokens like `"Q NIFTY"` or `"RELIANCE EQ"`), eliminating word extraction from full sentences.
- **Inverted Detection Priority Ladder (Chart Authoritative Truth First)**:
  - Reordered detection order across both `detector.js` and `sidepanel.js` so that the **Embedded TradingView Chart Header Toolbar Button** (e.g. `Q NIFTY`, `RELIANCE`) and **Chart Legend Series Title** (`Nifty 50 · 1D · NSE`) are inspected first with highest authority.
  - Demoted page title analysis from step 1 to the final fallback step (step 6).
- **Added Choice FinX Exchange Security Token Mapping**:
  - Implemented `CHOICE_INDEX_TOKENS` and `resolveChoiceToken()` mapping Choice FinX URL segment/token parameters (e.g. `symbols=1@26000` -> `NIFTY`, `1@26009` -> `BANKNIFTY`, `1@26037` -> `NIFTYFINSERV`, `1@26014` -> `NIFTYMIDCAP50`, `1` -> `SENSEX`, `12` -> `BANKEX`) for instant pre-render index detection.
- **Enhanced Empty / Error State Recovery**:
  - Replaced generic error text in `showError()` with interactive quick-switch buttons for major Indian symbols (`NIFTY`, `BANKNIFTY`, `RELIANCE`, `TCS`), allowing instant one-click recovery.

### Fixed — Extension Infinite Reload Loops, Cross-Tab Fighting & UI Flashing (`extension/`)
- **Eliminated Cross-Tab Symbol Ping-Pong Loops**:
  - Added visibility guard `if (document.hidden) return;` at the entry of `detectSymbol()` and attached a `visibilitychange` listener in `detector.js`. Inactive/background tabs no longer broadcast periodic detections, eliminating the infinite battle where background tabs continuously overrode the foreground chart symbol.
- **Removed Storage Event Hijacking & Inter-Frame Collisions**:
  - Removed global `storage.onChanged` symbol override in `detector.js` that previously caused all open tabs to re-detect and broadcast back whenever any tab changed storage.
  - Restricted `activeQuoteData` HUD updates in `detector.js` strictly to quotes matching the active chart's symbol or currently visible tab, preventing HUD thrashing.
  - Guarded subframes (`window !== window.top`) to only scan if the frame contains actual chart/scrip indicators, avoiding outer page header ticker banners (like persistent `NIFTY 50` tickers) from conflicting with inner iframe chart instruments.
  - Eliminated generic `<header>` and `[class*='top-bar']` querySelectors on broker portals that previously picked up static site-wide ticker banners instead of active charts.
- **Normalized Canonical Index Symbols**:
  - Standardized `KNOWN_INDICES` and ticker cleaners across `detector.js` and `sidepanel.js` to canonical database symbols (`NIFTYFINSERV`, `NIFTYMIDCAP50`, `NIFTY100`), eliminating alias ping-pong where `FINNIFTY` triggered repeated re-fetches against canonical responses.
- **Removed Background Worker Idle Wakeup Re-Injection**:
  - Removed top-level `injectIntoExistingTabs()` call in `background.js` outside `onInstalled`. The Manifest V3 service worker no longer re-injected content scripts into all tabs every time it woke up from idle.
- **Optimized Sidepanel Rendering & Debounced State**:
  - Added in-flight request guard (`isLoading`) and non-destructive smooth updating in `loadSymbol()`: the sidepanel no longer wipes content or flashes the loading spinner when refreshing an already loaded symbol.
  - Avoided writing to `chrome.storage.local` when the detected symbol hasn't changed, preventing cascading `storage.onChanged` cycles.

### Fixed — Universal Broker Index Detection & Choice FinX Multi-Frame Sync (`extension/`, `web/`)
- **Resolved Broker Index Detection Failure (Choice FinX, Zerodha Kite, Upstox, Dhan, etc.)**:
  - Identified root cause where `choiceindia.com` and other broker domains were omitted from `isSupportedFinanceUrl()` in `sidepanel.js`, causing the active tab inspector to bypass the Choice FinX charting tab and fall back to stale TradingView tabs or cache.
  - Added full multi-broker coverage across `manifest.json`, `background.js`, `detector.js`, and `sidepanel.js` for **Choice FinX** (`choiceindia.com`), **Zerodha Kite**, **Groww**, **Dhan**, **Angel One**, **Upstox**, **Fyers**, **Kotak Neo**, **ICICI Direct**, **Motilal Oswal**, **Paytm Money**, **5paisa**, **Sharekhan**, **HDFC Sky**, **Axis Direct**, **Shoonya**, and **Alice Blue**.
- **Multi-Word Indian Index Parsing (`KNOWN_INDICES`)**:
  - Implemented prioritized phrase-matching dictionary (`KNOWN_INDICES`) before word tokenization, ensuring multi-word index descriptions (e.g. `Nifty Bank · 15 · NSE`, `Bank Nifty`, `CNX Bank`) resolve cleanly to `BANKNIFTY` without being mistakenly truncated to `NIFTY`.
  - Added support for `BANKNIFTY`, `NIFTY`, `FINNIFTY` (mapped to `NIFTYFINSERV`), `MIDCPNIFTY` (mapped to `NIFTYMIDCAP50`), `NIFTYJR` (mapped to `NIFTY100`), `SENSEX`, and `BANKEX`.
- **Embedded Broker Chart Iframe Direct Injection (`all_frames: true`)**:
  - Enabled `"all_frames": true` in `manifest.json` content scripts and `allFrames: true` in `chrome.scripting.executeScript`, ensuring detector scripts hook directly inside nested charting canvas windows (such as Choice FinX `/tv/tv-charts` or broker-hosted TradingView chart frames).
  - Added direct messaging probe (`POLL_DETECTED_SYMBOL`) between side panel and active broker content scripts for instant symbol sync upon opening or clicking refresh.
- **Backend Index Tolerance & Alias Resolution** (`web/src/server/privileged/extension.ts`):
  - Expanded `cleanExtensionSymbol` with Indian index aliases (`FINNIFTY` -> `NIFTYFINSERV`, `MIDCPNIFTY` -> `NIFTYMIDCAP50`, `NIFTYJR` -> `NIFTY100`, `NIFTY BANK` -> `BANKNIFTY`).
  - Added fallback quote search across `market_snapshot` without hardcoded exchange constraints so index requests succeed regardless of whether `NSE` or `BSE` is passed.

### Fixed — Chrome Extension Context Invalidation, Lag Debounce & HUD Body Portal (`extension/`)
- **Eliminated `Extension context invalidated` Runtime Errors**:
  - Implemented `isExtensionValid()` lifecycle guard and `safeSendMessage` / `safeStorageGet` / `safeStorageSet` wrappers in `detector.js`, catching context teardown whenever the unpacked extension is reloaded at `chrome://extensions`.
  - Added auto-cleanup (`destroyContentScript()`) that cleanly disconnects all `MutationObserver`s, clears all `setInterval` / `setTimeout` timers, and detaches event listeners when an orphaned context is detected, preventing rogue background callbacks from throwing unhandled exceptions.
  - Added singleton guard `window.__qp_detector_loaded` at the entry of `detector.js` preventing duplicate instances from being evaluated in the same document.
  - Removed duplicate `chrome.scripting.executeScript` injections from `pushHudDirectToTabs` in `sidepanel.js` and `tabs.onActivated` / `tabs.onUpdated` in `background.js`, stopping runaway script re-injection loops.
- **Fixed TradingView Glitching & Main-Thread Lag**:
  - Debounced symbol detection with a 300ms scheduler (`scheduleDetect`), stopping high-frequency TradingView canvas mutations from flooding the main thread with repetitive DOM inspection.
- **Fixed Edge-Case Ticker Tokenization & State Resilience**:
  - Refined `extractTickerFromText` and `parseTabMeta` regular expressions (`/[\s,·|_\/\(\)]+/`) to preserve hyphens in tickers, preventing hyphenated symbols like `BAJAJ-AUTO` and `M&M-FIN` from being truncated into separate tokens.
  - Added null-safe fallbacks in `sidepanel.js` for stocks without active trade plans or sentiment audits, clearing static placeholder targets with clean em-dashes (`—`) instead of stale template numbers.
  - Reset `isDragging = false` in `destroyContentScript()` to prevent stuck drag states if context teardown occurs mid-gesture.
  - Returned `false` by default in `background.js` `onMessage` handler for unhandled message types, preventing dangling message ports and timeout errors.

### Enhanced — Stateful Clean Pine Script v5 Engine & Multi-Layout On-Chart HUD (`extension/`)
- **Stateful Clean Pine Script v5 Engine**:
  - Eliminated repeating "EXIT" signal clutter with an internal state machine (`tradeState`: Cash vs In-Trade) guaranteeing clean alternating `▲ BUY` -> `▼ EXIT` cycles.
  - Eliminated stepped staircase lines extending into empty space: active target lines (T1, T2, T3) and stop loss now plot strictly during active positions and cleanly terminate on exit.
  - Added a native **TradingView Executive Dashboard Table** in the top-right corner displaying live Trade Status, Entry & Return %, Stop Loss (1.0R), Targets (0.75R/2.0R), RSI, and Trend.
  - Added TradingView user settings (`input.*`) allowing users to toggle dashboard table, signal arrows, targets, stops, and SMAs with one click.
- **Multi-Layout On-Chart HUD Customizer (Option 1)**:
  - Added an interactive customizer drawer (`⚙`) on the HUD and Side Panel letting users choose between 4 distinct layouts: **Full Terminal Card**, **Compact Bar (32px)**, **Targets Roadmap Only**, or **Signal Badge Only**.
  - Added granular component checkboxes (Signal Card, Targets T1-T3, Key Levels, RSI Sentiment) and quick-snap corner docking (`↗ Top-Right`, `↖ Top-Left`, `↘ Bottom-Right`, `↙ Bottom-Left`).
  - Saved preferences immediately to `localStorage` and `chrome.storage.local` across all tabs and symbols.

### Added — Live On-Chart Signal HUD & Native TradingView Pine Script Indicator (`extension/`)
- **Direct On-Chart Floating Signal HUD** (`extension/content-scripts/detector.js`):
  - Injects a responsive, non-intrusive floating HUD overlay directly on broker charts (**TradingView**, **Zerodha Kite**, **Groww**, **Dhan**, **Angel One**).
  - Uses **isolated Shadow DOM** so styling never conflicts with or distorts broker chart layouts.
  - Features draggable repositioning (with `localStorage` coordinate memory), 1-click collapse/minimize to a compact 32px status chip, and minimize-to-bubble.
  - Displays real-time quantitative signal badge (`▲ BUY SIGNAL` / `▼ EXIT SIGNAL` / `⚖ CONSOLIDATION`), entry price, protective stop loss, asymmetric trade plan targets (Stop 1R, T1 0.75R, T2 2.0R, T3 3.0R), SMAs, and RSI sentiment.
- **Native Pine Script Indicator Generator**:
  - Added 1-click **"📋 Copy TradingView Pine Script"** in both the on-chart HUD and the Side Panel.
  - Generates verified Pine Script v5 code ready to paste into TradingView's Pine Editor to paint native signal arrows and target levels directly on candlesticks.
- **Overlay Control & Settings**:
  - Added "Show Live Signal HUD on Broker Charts" preference toggle in the side panel settings drawer and `chrome.storage.local`.
- **Background Relay Proxy** (`extension/background.js`):
  - Background service worker proxies `FETCH_QUOTE_DATA` requests to bypass any host-page Content Security Policy (CSP) on TradingView or broker domains.

### Fixed & Enhanced — Chrome Extension Proactive Tab Sync & TradingView DOM Detection (`extension/`)
- **Proactive Tab Sync & In-Page Injection**: Fixed empty state on newly opened side panels by adding `"scripting"` permissions, auto-injecting `detector.js` into pre-existing open financial tabs on startup/install, and querying active tabs directly upon panel load.
- **TradingView DOM Priority over Query Strings**: Prioritized active header toolbar button (`#header-toolbar-symbol-search`), dynamic document title, chart legend, and active watchlist items over URL search parameters, resolving desyncs where TradingView's query string lagged behind chart clicks (e.g. `HINDUNILVR` clicked while URL still had `MANALIPETC`).
- **Interactive Sync Refresh**: Re-wired header "↻" refresh button to immediately re-probe the active tab DOM with spin animation feedback, and added click/keyup listeners for instantaneous detection on TradingView watchlist changes.

### Added — QuantsPulse Indian Equities Terminal Chrome Extension (`extension/`)
- Built complete Manifest V3 Chrome Extension utilizing the native **Chrome Side Panel API** (`chrome.sidePanel`).
- **Auto Ticker Detection** (`extension/content-scripts/detector.js`): Automatically detects active stock tickers across **TradingView**, **Zerodha Kite**, **Groww**, **Dhan**, **Angel One**, **Google Finance**, and **Yahoo Finance**.
- **Docked Side Panel Terminal** (`extension/sidepanel/`): Renders live quotes, active Buy/Exit signals, Asymmetric Trade Plan milestone targets (Stop 1R, T1 0.75R, T2 2.0R, T3 3.0R), Key Technical Levels (SMA 20/50/200, 52W range), and RSI Sentiment Audit directly beside the chart.
- **Backend API** (`web/src/app/api/extension/quote/route.ts` & `web/src/server/privileged/extension.ts`): High-speed CORS-enabled endpoint providing quantitative analysis payloads for any NSE stock.
- Styled strictly with **Zen Linen** design system tokens (light/dark mode, Inter & JetBrains Mono typography, Coral accents, ink gain/loss).

### Fixed & Restored — Live News Feeds for Moneycontrol, Business Standard & Corporate Announcements
- Restored active status (`is_active = true`, `status = ok`) for **Moneycontrol · Market reports**, **Moneycontrol · Business**, **Business Standard · Markets**, and **NSE · Corporate announcements** via public syndication RSS feeds (ADR-028).
- Fixed the previous `0 items` issue caused by deprecated legacy XML endpoints and WAF bot-blocking: feeds now ingest 100 items per source with zero errors.
- Enhanced `web/src/server/privileged/news.ts` to support syndicated corporate announcements in addition to direct NSE PDF links, linking regulatory announcements directly to covered NSE equities.
- Added migration `supabase/migrations/20261001000029_news_feeds_live_syndication.sql` (applied and verified).

### Changed — Full-Width Chart Layout & Reorganized Key Levels & Alerts (`/app/markets/[symbol]`)
- Made the TradingView Chart full width (`100%` widescreen) by removing the constricting `xl:grid-cols-[minmax(0,1fr)_340px]` sidebar layout.
- Increased chart canvas height to `h-[420px] md:h-[480px] lg:h-[520px]` to provide expansive desktop breathing room for candles, volume, and Buy/Exit signals.
- Relocated **Key levels**, **Price alert**, and **Your position** (when held) directly below the chart in a clean, responsive multi-column grid (`grid-cols-1 md:grid-cols-2 lg:grid-cols-3`).
- Positioned the full-width **Trade plan & targets** milestone roadmap beneath the stats row, followed by Research Notes and Quantum Audit.
- Cleaned up UI controls conforming strictly to Zen Linen design system rules (zero emojis, token-only styling).

### Added & Verified — Quantitative Signal Logic & Sentiment Exit Node Protocol
- Added `getAlphaLevel` and `computeExitNodeHistory` in `web/src/lib/trade-plan.ts` conforming to user sentiment exit scan protocol (PDF §6 & `QuantAnalysis`):
  - Enforces minimum +1.5% consecutive step (`eventPrice > lastRefPrice * 1.015`), RSI threshold (`RSI >= 60`), and Alpha Level tiering (`SENTIMENT PEAK` for RSI ≥ 80, `NODE LEVEL 2` for RSI ≥ 70, `ALPHA TARGET` otherwise).
  - Validated with unit tests in `web/src/lib/trade-plan.test.mts` matching the exact multi-node worked example from the user specification (59/59 unit tests passing).
- Enhanced `<QuantumAudit>` (`web/src/components/market/quantum-audit.tsx`) with historical sentiment exit logs rendering in the expandable roadmap drawer.
- Integrated quantitative discount gap analysis (>10% below cost basis) and portfolio breadth evaluation (13–15 stocks optimal diversification target) into `portfolioHealthReadWithMyKey` in `web/src/server/privileged/ai.ts`.

### Added & Fixed — Unified Single TradingView Chart View (`/app/markets/[symbol]`)
- Eliminated confusing dual-chart tab switcher ("TradingView Signals" vs "BSE Live Widget"): unified the market page into **one single, crystal-clear TradingView Chart**.
- All verified Indian stock candles, Volume, SMA 20/50/200 overlays, and Buy (`▲`) & Exit (`▼`) strategy signals now live in a single, focused workspace.
- Added direct "TradingView Web ↗" launcher link in the header for fast access to TradingView's full external workstation.
- Fixed symbol fallback issue where Indian stocks defaulted to Apple Inc (`AAPL`) in the embed widget: added `toTradingViewWidgetSymbol` in `web/src/lib/market.ts` routing to `BSE:${symbol}` for free iframe compatibility.
- Fixed strategy label mismatch: added `signalDisplayName` in `web/src/lib/format.ts` ensuring exit signals are accurately labeled "SMA Death Cross" or "RSI Overbought Pullback" (rather than erroneously saying "Golden Cross").
- Replaced bulky 8-card ledger grid with an ultra-compact **Signals Timeline Ribbon** (~36px height) using high-contrast pills (`▲ BUY` / `▼ EXIT`) that click to highlight candle parameters.
- Streamlined chart controls into a single compact header row with tight padding and unified pill styling.
- Fixed signal label overlap and collisions on candlesticks:
  - Implemented `deduplicateChartSignals` (`web/src/lib/trade-plan.ts`) merging multiple same-day triggers (e.g. `MA + RSI`) and proximity filtering consecutive exit runs in "Clean Triggers" mode.
  - Replaced long overlapping text banners with clean, high-visibility arrow glyphs (`▲` and `▼`) with optional compact label toggle.
  - Added **Active Signal HUD**: Real-time crosshair banner displaying signal details upon hovering any trigger candle.
- Upgraded `<PriceChart>` (`web/src/components/charts/price-chart.tsx`) with full TradingView Lightweight Charts features:
  - High-visibility QuantsPulse **Buy / Exit strategy markers** directly on the candlesticks (`▲ Buy`, `▼ Exit`) with signal filters (All / Buy / Exit).
  - Built-in interactive **technical indicator overlays**: SMA 20 (Amber), SMA 50 (Sky Blue), SMA 200 (Purple), and Volume histogram.
  - Interactive **Chart Type switcher**: Candlesticks vs Area/Line chart.
  - Active signal detection in hover crosshair readout showing trigger strategy and price.
  - Quick launcher linking directly to the official TradingView web chart for the exact symbol (`https://in.tradingview.com/chart/?symbol=NSE:${symbol}`).
- Updated `<MarketChartView>` (`web/src/components/charts/market-chart-view.tsx`) with explicit **TradingView Signals** (primary verified NSE data with signals) and **BSE Live Widget** tabs.
- Added 8 unit tests across `market.test.mts` and `trade-plan.test.mts` (56/56 passing).

### Added — Official NSE Holiday Calendar & Session Accuracy (`lib/market.ts`)
- Integrated official NSE Cash Market trading holiday calendar for 2025, 2026, and 2027 into `web/src/lib/market.ts`.
- `nseSession(now)` detects all national and exchange holidays (Republic Day, Holi, Good Friday, Independence Day, Gandhi Jayanti, etc.) and returns precise labels (e.g., `Closed · Gandhi Jayanti`).
- Integrated special support for Diwali evening Muhurat Trading sessions (18:15 to 19:15 IST).
- Added 7 dedicated unit test cases in `web/src/lib/market.test.mts`.

### Added — Contract Note Ingestion via BYOK AI (`/app/portfolio`)
- Implemented `parseContractNoteWithMyKey` in `web/src/server/privileged/ai.ts` and `<ContractNoteModal>` in `web/src/components/portfolio/contract-note-modal.tsx`.
- Securely parses broker contract notes (Zerodha, Groww, Angel One, ICICI Direct, HDFC Securities, Upstox) using the user's BYOK LLM key without saving documents or plaintext prompts.
- Review table before applying trades; automatically merges BUYs with existing holdings at the volume-weighted average price and deducts SELLs.

### Added — Interactive Backtest Lab (`/app/markets/[symbol]`)
- Built pure simulation engine in `web/src/lib/backtest-engine.ts` with unit tests in `web/src/lib/backtest-engine.test.mts`.
- Integrated `<BacktestLab>` (`web/src/components/market/backtest-lab.tsx`) replacing static ledger tables:
  - Dynamic SIP vs Lump Sum calculator with quick installment presets (₹5k, ₹10k, ₹25k, ₹50k) and custom inputs.
  - Rule Strategy Simulation (SMA 20/50 Golden Cross and SMA 20 Pullback) displaying Win Rate %, Total Return %, Profit Factor, and Max Drawdown %.
  - Complete historical trade breakdown log.
- **1-Click Alert Arming on Trade Plan**: Added direct 1-click price alert buttons to each milestone card (Stop Loss 1R, Target 1 0.75R, Target 2 2.0R, Target 3 3.0R) in `TradePlan` (`web/src/components/market/trade-plan.tsx`) via `quickArmAlert`.
- **Indian Broker CSV Importer**: Integrated smart holdings importer (`web/src/components/portfolio/csv-import.tsx`) supporting Zerodha Console/Kite, Groww, Angel One, Upstox, Dhan, and generic CSV/TSV exports:
  - Automatically identifies broker-specific header columns (Instrument, Qty, Avg Cost, etc.).
  - Strips exchange suffixes (`-EQ`, `.NS`, `.BO`, `-BE`) and currency prefixes (`₹`, `Rs`, `INR`).
  - Merges positions with existing holdings using weighted average buy prices ($q_{new} = q_0 + q_1$, $avg = \frac{q_0 p_0 + q_1 p_1}{q_0 + q_1}$).
  - Live client-side preview table validating symbols against the NSE market registry prior to import.
  - Unit-tested with 5 dedicated test cases in `web/src/lib/csv-parser.test.mts` (37/37 test suite passing).

### Added — BYOK AI Intelligence & Interactive Research Expansion
- **Portfolio Health & Concentration Diagnostic (`/app/portfolio`)**:
  - Implemented `portfolioHealthReadWithMyKey` in `web/src/server/privileged/ai.ts` and `<AiPortfolioDiagnostic>` in `web/src/components/portfolio/ai-diagnostic.tsx`.
  - Computes Herfindahl-Hirschman Index (HHI), single-stock concentration risk, sector weight imbalances, and portfolio-wide RSI momentum alignment.
  - Synthesizes risk diagnosis using the user's own BYOK key (Claude, OpenAI, Gemini) with zero stored prompts or telemetry.
- **Interactive Symbol AI Research Chat (`/app/markets/[symbol]`)**:
  - Implemented `symbolResearchChatWithMyKey` and `<SymbolAiChat>` (`web/src/components/research/symbol-ai-chat.tsx`).
  - Provides interactive Q&A grounded exclusively in verified market facts, moving averages, RSI exhaustion nodes, signals, and recent headlines.
  - Pre-baked research prompts for fast analysis with zero hallucinations.
- Integrated automated sentiment exhaustion scanning into `/app/alerts`:
  - Monitors all held and watched stocks across the user's account against critical RSI exhaustion boundaries.
  - Automatically raises alerts for stocks entering Node 3 Sentiment Peak ($\ge 80$) or Node 2 Overbought ($\ge 70$) with clear scale-out warnings, or Node 0 Oversold Accumulation ($\le 30$).
  - One-click navigation directly to the stock's Trade Plan and sizing calculator.

### Added — Quantum Sentiment Audit Scanner (Portfolio & Market Radar)
- Interactive `<QuantumAudit>` component (`web/src/components/market/quantum-audit.tsx`):
  - Audits all portfolio holdings and Market Radar stocks simultaneously against their entry base, current LTP, and RSI exhaustion nodes.
  - Displays instant KPI overview: total audited count, Sentiment Peak (Node 3) alerts, Overbought (Node 2) alerts, Momentum Expansion (Node 1) runners, and Oversold Accumulation (Node 0) mean-reversion setups.
  - Interactive source tabs (`Portfolio Holdings` vs `Market Radar`) and node category filters (`Exhaustion`, `Momentum`, `Oversold`).
  - Action guidance per position (e.g., partial profit de-risking and trailing stop advice on overbought exhaustion).
  - Expandable Asymmetric Target Roadmap drawer revealing $T_1 (+0.75R)$, $T_2 (+2.0R)$, and $T_3 (+3.0R)$ levels.
- Embedded `<QuantumAudit>` into `/app/portfolio` (audits user's actual holdings against purchase price base) and `/app/watchlist` (audits watched radar symbols).
- Implemented `auditStockSentiment` in `web/src/lib/trade-plan.ts` with 3 dedicated unit tests (29/29 test suite passing).

### Added — Signals Desk Milestone Tracker & Sentiment Badges
- Upgraded Signals Desk (`/app/signals`):
  - Added quantitative desk overview metrics strip: Active BUY Signals, T1+ De-risked (≥ +0.75R), T2+ Core Targets (≥ +2.0R), and Sentiment Exhaustion Warnings (Node 2/3 RSI ≥ 70).
  - Added interactive milestone filter tabs (`All`, `T1+ Targets`, `In Progress`, `Exhaustion`).
  - Added real-time tracking of asymmetric targets ($T_1, T_2, T_3$) in the signals table with visual target hit highlights.
  - Added dynamic milestone badges (`T3 (+3.0R)`, `T2 (+2.0R)`, `T1 (+0.75R)`, `+X.XR`, `Stop Breached`).
  - Added RSI sentiment exhaustion node indicators (`Node 3 Peak`, `Node 2 Overbought`, `Node 1 Momentum`, `Equilibrium`, `Oversold`) with live RSI index.
  - Implemented `evaluateSignalProgress` in `web/src/lib/trade-plan.ts` with 6 dedicated unit tests (26/26 test suite passing).

### Added — Quantitative Trade Plan & Capital-Constrained Position Sizing
- Quantitative trade plan model (`web/src/lib/trade-plan.ts`) with asymmetric multiples ($T_1 = 0.75R$ de-risking, $T_2 = 2.0R$ core target, $T_3 = 3.0R$ trend runner) and unit tests in `web/src/lib/trade-plan.test.mts`.
- Capital-constrained position sizing fixing prototype audit Issue #6: unconstrained fractional sizing previously led to 300%+ leverage on tight stops. Units are strictly bounded by available cash ($\min(\lfloor \text{riskBudget} / R \rfloor, \lfloor \text{capital} / \text{entry} \rfloor)$), with an active shield badge and max-loss protection.
- Quantitative sentiment exhaustion classifier (`evaluateSentiment`): categorises 14-period RSI into actionable exhaustion nodes (Node 3: Sentiment Peak $\ge 80$, Node 2: Overbought $\ge 70$, Node 1: Momentum Expansion $\ge 60$, and Node 0: Oversold Accumulation $\le 30$).
- New interactive `<TradePlan>` component (`web/src/components/market/trade-plan.tsx`) embedded directly on stock market pages (`/app/markets/[symbol]`), anchored dynamically to active rule-based buy signals or key moving average support (SMA 20/50).

### Added — the whole NSE market (ADR-027)
- Coverage went from 43 hand-picked stocks to **3,571 symbols**: every NSE equity Yahoo lists (main board + SME
  Emerge), 13 major ETFs and 21 NSE indices (NIFTY 50, Bank Nifty, sector indices, India VIX …).
- `pipelines/eod/universe.py` + `eod.py --sync-universe` (daily in `market-eod.yml`): screener → names, market-cap
  rank, Yahoo sector (one vocabulary for every symbol), segment, vendor ticker (SME `-SM`); existing names, history
  and retirement notes kept; delisted symbols retired only when the screener answer looks complete. New symbols get
  their full `history_days` on the next run; downloads in chunks of 100; analytics/research in batches under the 8 s
  PostgREST limit; reads paged past the 1,000-row cap. Tests `test_universe.py`.
- Migration 26 `whole_market`: `market_symbols.segment / vendor_ticker / mcap_rank / history_days / status_note /
  successors`; `market_quotes` (latest quote per symbol, written by the analytics refresh) behind `market_snapshot`;
  `refresh_market_analytics(days, symbols)` rewritten per symbol with arrays (same rules, same 1,039 dev signals);
  `refresh_research_notes(symbols)`; `search_symbols(q)`; news-search cursor for the 300 largest + anything watched or
  held (trigger); retention sized for the free tier (candles per `history_days`: 760 core / 400 others; daily RSI 40 d;
  research notes 10 d). Migration 27: `research_latest` gains `segment`, `mcap_rank`, `score_change`.
  Migration 28: `exact_sma` running sums computed in exact decimal arithmetic to prevent float rounding noise.
- App: header search is server-side (`/api/symbols`, ranked; stocks, ETFs, indices with last price); add-symbol and
  add-holding forms suggest as you type; ticker = indices + 30 largest; Markets and Research filter by segment, use the
  fixed sector list and paginate (100/page, `Pager`); Overview breadth counted in the database, leaders/laggards among
  the 500 largest; indices can't be held.
- Fixed mobile navigation and header overflow: Panel header text truncation on small screens, restored Zen Linen
  design tokens and icon sizes for mobile bottom bar, and fixed portfolio form accessibility/label associations
  with external datalists to prevent test timeouts and ensure full compliance.
- Retired symbols explain themselves: TATAMOTORS (demerged 14 Oct 2025) shows a note with links to TMPV and TMCV on
  its page and in watchlists, and adding it says what to use instead.
- News matching with 3,600 names: automatic name/ticker matching limited to the 500 largest + indices, a hit inside a
  longer matched name is dropped ("Bank of India" in "State Bank of India"), "Reserve Bank of India" isn't Bank of
  India; per-company search matches any size.
- Owner account (amandubey7977@gmail.com): Pro Plus until 3 Oct 2028 and platform admin, via `admin_activate_plan`.

### Fixed — repeated headlines; dropped ticker in the EOD job
- Google News search re-issues a new redirect URL for the same story, so URL-based dedupe let repeats in (16 of
  1,263). Migration 25 `news_story_dedupe`: `story_hash` (normalised headline + publish second, set by trigger,
  unique), existing repeats merged into the oldest row with their symbol links, and
  `svc_store_news_articles(jsonb)` (service_role) storing a batch with `on conflict do nothing` across both keys and
  returning an id for every input. `privileged/news.ts` stores through it. Test `supabase/tests/06_news_dedupe.sql`.
- `eod.py`: yfinance's threaded download sometimes drops a ticker ("database is locked" in its tz cache — TECHM on
  1 Oct marked that run failed); misses are now retried one at a time.
- Tests: `03_news_research.sql` no longer collides with real history on the live project.
- Verified: Bajaj Auto −7.62 %, Maruti −4.86 %, Infosys +4.11 % on 1 Oct match the day's headlines
  ("tumbles 8 %", "tanks 5 %", "jumps 4 %"); audit 0 failures; 2 Oct (Gandhi Jayanti) correctly has no candle.

### Added — market data accuracy audit + split/bonus handling
- `pipelines/eod/audit.py` (read-only): stored candles vs a fresh Yahoo download (exact), sanity checks (OHLC,
  duplicates, gaps, >18 % one-day moves, stale symbols, `HISTORY_FROM`), and independent pandas recomputation of
  everything the app shows — `market_snapshot` (last, prev close, change, change %, 52-week high/low, RSI), Wilder RSI
  history, every SMA 20/50 and RSI-reversal signal, SIP backtests. Runs after each `market-eod.yml` load; a mismatch
  fails the run. First run on live data: **1,678 checks, 0 failures**.
- `eod.py`: Yahoo rescales a stock's whole history after a split/bonus; the daily run now detects that
  (`split_symbols`, "Stock Splits" column) and re-fetches `FULL_HISTORY_DAYS` (800) for that stock, then rewrites its RSI.
- GitHub Actions secrets set by the owner; `market-eod.yml` and `news-ingest.yml` verified green on GitHub.

### Changed — real end-of-day prices from Yahoo Finance (ADR-026)
- New `pipelines/eod/eod.py` (yfinance 1.7): daily NSE candles for every active symbol → `market_candles`, then
  `svc_refresh_market_analytics` → `svc_refresh_research` → `svc_run_eod_notifier`. Skips today's bar until 15:45 IST,
  rejects inconsistent OHLC, refuses to write if more than half the universe returns nothing. Unit tests
  `pipelines/eod/test_eod.py` (in CI). Scheduled by `.github/workflows/market-eod.yml` (17:00 + 20:00 IST, Mon–Fri).
- Migration 24 `market_analytics`: `private.refresh_market_analytics(days)` — **Wilder** RSI(14) (was a simple
  14-day mean), SMA 20/50 crosses, RSI reversals, monthly-SIP ledgers — one implementation for real and dev data
  (the dev seed now calls it). Signals get a natural unique key and are append-only (notifier ledger keys stay
  valid). `svc_refresh_market_analytics`, `svc_run_eod_notifier` (service_role only). pg_cron passes moved after
  the pipeline as backstops (analytics 17:55, notifier 18:00, research 18:05 IST).
- Universe is reference data now: `supabase/seed/ref_market_symbols.sql` (prod-safe). Tata Motors demerger:
  `TATAMOTORS` inactive; `TMPV` and `TMCV` added (aliases too). Yahoo files pre-demerger prices under TMPV, so the
  pipeline ignores TMPV history before 14 Oct 2025 (`HISTORY_FROM`).
- Live project: synthetic candles/signals/RSI/ledgers/notes purged (signal id sequence kept), ~2 years backfilled
  (22,106 candles, 43 symbols), analytics + research rebuilt. `NEXT_PUBLIC_MARKET_DATA_MODE=live`.
- UI: price source shown on Markets and symbol pages (`PRICE_SOURCE` in `lib/market.ts`); landing FAQ and Terms
  describe the data. e2e "sample prices" test is mode-aware.
- Tests: `supabase/tests/05_market_analytics.sql` (Wilder reference values, idempotency, grants, broker objects gone).

### Removed — broker connections (ADR-025, supersedes ADR-007)
- Migration 23 `remove_broker`: drops `broker_connections`, `private.broker_credentials`, `svc_put/get_broker_credentials`,
  enum `broker_code`, `portfolios.broker_connection_id`, `'broker'` holding/portfolio source, consent purpose
  `broker_data_access`, plan feature `broker_connect`; `export_my_data()` rewritten without brokers.
- Web: Integrations is AI keys only; broker form/actions, `connectBroker`, broker consent (welcome + settings), portfolio
  broker badge, deletion step and copy (landing, legal, workspace privacy matrix) removed. Holdings are entered by hand.

### Fixed — email confirmation on production
- Diagnosed: Supabase rejected the production redirect and fell back to its Site URL (`localhost:3000`) — the
  Auth URL allow-list needs the production domain (owner action in the dashboard).
- Expired/used links (`otp_expired`) now land on a clear sign-in message with a **Resend confirmation email** form;
  signing in before confirming offers the same. `resendConfirmation` action (no account enumeration, rate-limit aware).
- E2E: expired-link and unconfirmed sign-in flows covered (auth suite 9/9).

### Deployed — Vercel (2026-10-01)
- Production: **https://quantplus-ten.vercel.app** (Vercel project `quantplus`, root directory `web`).
- Functions pinned to **icn1 (Seoul)**, next to the Supabase project (ap-northeast-2); the project default was iad1 and
  overrode `vercel.json` under Fluid compute, so it was changed via the API (`resourceConfig.functionDefaultRegions`).
- Env vars set for production + preview (secrets as *sensitive*); `NEXT_PUBLIC_SITE_URL` = production URL.
- `web/vercel.json`: region + daily cron `/api/cron/news` (04:30 UTC = 10:00 IST; Hobby allows daily — the 30-min
  schedule stays in GitHub Actions). `.vercelignore` keeps secrets and non-app folders out of uploads (patterns anchored
  with `/` — an unanchored `supabase/` also removed `web/src/lib/supabase/` and broke the first build).
- Verified on production: full Playwright suite **83 passed** (`E2E_BASE_URL=https://quantplus-ten.vercel.app`),
  cron endpoint ingest OK (115 new headlines, 42 notes, 8 s), HSTS on, bundle secret check passed in the Vercel build.

### Fixed — full code & logic review (2026-10-01)
Three parallel reviews (SQL, server, UI) + PGlite probes; every confirmed issue fixed and covered by a test.

**Security**
- Open redirect: `next=/\evil.com` and `/\t/evil.com` escaped the old prefix check. New `lib/safe-next.ts` (URL-API
  based) used by sign-in, sign-up, email confirm and onboarding. Unit + e2e tests.
- Single active device now enforced in `requireSession()` for every page **and server action** (was layout-only, so a
  displaced device kept working until reload); new `/device` page; export route returns 403. Device registration is one
  transaction (`svc_register_device`) — concurrent sign-ins no longer collide.
- Admins could remove co-admins (only the owner may): RLS policy tightened.
- `authenticated` no longer holds TRUNCATE/REFERENCES/TRIGGER (TRUNCATE bypasses RLS and the audit-log trigger).
- Symbol-limit bypass via UPDATE of `symbol`: column no longer updatable (holdings: only quantity/avg price).
- Suspended organisations: invites can't be accepted; the access-token hook skips suspended tenants.
- Secret scanners strip quotes around env values; bundle check also scans prerendered HTML/RSC.

**Logic**
- EOD notifier rewritten: sections isolated (one bad row can't cancel the day's alerts); alerts only count prices after
  the alert was set/edited; expired plans don't fire alerts (and can't re-arm them); exit-signal window covers weekends;
  plan-expiry reminders for anything ending within 7 days; dedupe in `private.notification_ledger` so deleting a
  notification doesn't resend it.
- Research refresh: active symbols only, no division by zero, safe numeric casts, ledger-deduped stance notifications.
- `my_entitlements`, member directory and admin search prefer the live subscription over a later-ending cancelled one.
- Account deletion refuses (owned organisations) **before** revoking brokers or deleting files.
- News: ingest is idempotent and race-safe (upsert on `url_hash`), links are stored for every candidate, failures still
  record feed health and refresh research; relink pages past the 1000-row cap and never leaves articles unlinked;
  per-stock feeds and AI facts return the *newest* headlines (aliased inner-embed filter, 14-day window).
- AI: Gemini invalid-key (400 `API_KEY_INVALID`) handled; `effort` only sent to models that accept it.
- Holding edits validated (blank no longer saves 0); admin rename/owner leave no longer report false success.

**UI**
- Phones can reach every page (bottom-bar "More" sheet) and have stock search.
- "Mark all read" no longer hides later notifications; research stance counts stay correct while filtered; News filters
  reset the pagination cursor; portfolio and invite-role selects keep their value after an error; role select reverts
  on failure; holding edit shows errors; new-list and rename forms keep text.
- Invite → sign-up → onboarding → back to the invite (`next` carried through).
- Overview note: the named holding moved in the portfolio's direction; exact signal count.
- Copy matches the code: no broker-sync or "instant" claims, sample-price disclosure in the FAQ, billing says "plan ends".
- Accessibility: factor chips have glyphs + labels, chart readout no longer floods screen readers, search combobox
  announces the active option, ticker can be paused (button + focus), compact ₹ units round correctly, true minus signs.

### Tests
- `supabase/tests/04_hardening.sql` (16 checks); `00_verify` now asserts (incl. dangerous grants, security_invoker views).
- E2E fixtures now pass the project's device settings (mobile tests really run at 390px); new e2e for redirects,
  device takeover blocking actions, phone navigation, stance counts. **83 passed**, 1 skipped (phone-only test on desktop).

### Verified
- Access-token hook enabled by the owner: full Playwright suite **81 passed, 0 skipped**, including all write flows
  (radar add/remove, Basic 10-symbol limit, portfolio weighted-average merge, alerts, export, organisation + invite).
- `DB_confi` removed by the owner; keys and DB password unchanged and working.

### Fixed
- Forms lost what the user typed when the server returned an error (React 19 resets forms after each action).
  New `components/ui/use-echo-action.ts` restores non-secret fields after an error; used by alert, radar, holding,
  portfolio, organisation, invite, broker, AI-key and profile forms. Covered by `writes.spec.ts`.
- E2E: wait for the radar server action before navigating; exact label matching; scope alerts to `main` (Next's route
  announcer also has `role="alert"`).
- CI `tsc` failed on a clean checkout: Next route types (`PageProps`, `LayoutProps`) are generated, not committed.
  Added `npm run typecheck` (`next typegen && tsc --noEmit`) and use it in CI and the docs.

## [0.2.0] — 2026-10-01

### Added — live database
- All migrations applied to Supabase project `lrjedvwzmeunxvkezffw` (Seoul, PG 17) via the session pooler;
  synthetic market seed + reference aliases loaded; all DB test suites pass **on the live project**.
- `supabase/scripts/apply.mjs` (`migrate | status | seed ref|dev | test`) — records versions in
  `supabase_migrations.schema_migrations` (Supabase-CLI compatible). Credentials from gitignored `supabase/.env`.

### Added — news & research
- 17 `news_research`: `news_sources` (10 feeds), `news_articles`, `news_article_symbols`, `news_symbol_aliases`,
  `news_search_cursor`, `research_notes`; view `symbol_news_stats`; `private.refresh_research_notes()` (5 weighted,
  explained factors -> constructive/neutral/cautious) + `svc_refresh_research()`; stance-change notifications;
  cron `research-notes`, `retention-news`, `retention-research`.
- 18 disable feeds that block automated readers (Moneycontrol x2, Business Standard, NSE filings) — ADR-014.
- 19 view `research_latest`. 20 members may read `news_sources.is_active`.
- `web/src/lib/news/{feed,match,tone}.ts` (RSS/Atom parser, company matcher with sibling-entity guard, published
  tone lexicon) + unit tests; `server/privileged/news.ts` (`ingestNews`, `relinkRecentArticles`, `newsSourceHealth`);
  `npm run ingest:news` (+ `--relink`); `/api/cron/news` (Bearer `CRON_SECRET`); admin "Fetch news now" + feed health.
- Pages `/app/research` (Research desk) and `/app/news`; research note + headlines on every stock page; stance column
  and headlines panel on Overview; sidebar items.
- BYOK AI research read (`server/privileged/ai.ts`): Anthropic SDK (`claude-opus-5-5` default, server-side refusal
  fallbacks), OpenAI and Gemini via REST; metering only in `ai_usage_logs`, prompts/answers never stored.
- "Sample prices" label while `NEXT_PUBLIC_MARKET_DATA_MODE=synthetic`.

### Added — security
- `scripts/secret-scan.mjs` + `.githooks/pre-commit` (formats + exact local secret values); history scan clean.
- `web/scripts/check-bundle-secrets.mjs` as `postbuild`. `docs/SECURITY.md`.
- DB URL removed from the web app env (web never needs the superuser password).
- 21 `user_delete_cleanup`: deleting a user deletes their personal workspace (found 32 orphans from test runs; cleaned).

### Added — testing & CI
- Playwright suite `web/e2e/*` (desktop 1440 + mobile 390, system Chrome): public site, auth, onboarding consents,
  single-device takeover, every page renders with no console errors or sideways scroll, research/news/markets
  behaviour, outside-in security checks, axe WCAG 2.1 AA. Result: **74 passed, 7 skipped** (write flows need the
  access-token hook).
- `.github/workflows/ci.yml` (secret scan, types, lint, unit, build, DB harness) and `news-ingest.yml` (schedule).

### Fixed
- Matching linked "NTPC Green" to NTPC (sibling-entity guard). Digit class lost in tone regexes. Factor scores rendered
  as raw floats. Mobile page widened to 925px by an `sr-only` label escaping its scroll container (TableWrap now
  `relative`).
- Contrast: split gain/loss into *mark* (charts) and *ink* (text) tokens; `coral-ink` for coral text; neutral badge and
  sidebar chip text. ARIA: `role="img"` on labelled bars, `aria-current` instead of `aria-pressed` on links, valid
  `<dl>` in the chart readout, focusable scroll regions. Plan-gate grammar and container-query layout.
- Isolation test made PG16+-compatible (`grant analytics_reader to current_user` inside the rolled-back tx).

### Decided
- Plan limits confirmed by the owner: Basic 10 radar / 0 portfolio, Pro 15 / 15, Pro Plus unlimited (ADR-019).

## [0.1.0] — 2026-10-01

### Added — database (`supabase/`)
- Migrations 01–13: the spec (§5.1–5.13) as ordered files — tenancy, identity/billing, user financial data,
  BYOK/contract notes, analytics/audit, market data, entitlements, RLS, signup trigger + JWT hook, admin/tenant
  RPCs, storage, `analytics_reader` role.
- 14 `app_support`: `market_snapshot` view, `my_entitlements()`, `track_event()`, realtime publication, §8 retention cron jobs.
- 15 `service_rpcs`: `svc_*` bridge to the private schema (ADR-003).
- 16 `eod_notifier`: `private.run_eod_notifier()` + cron (ADR-006).
- `seed/dev_market_data.sql`: synthetic 2-year EOD data for 42 NSE names, RSI, SMA cross + RSI reversal signals, SIP backtests.
- `tests/01_isolation.sql`: all 18 spec §9 cases plus RPC/BYOK/service-bridge checks; `tests/02_eod_notifier.sql`.
- `tests/harness`: PGlite runner with Supabase shim (ADR-009).

### Changed — vs. the spec (marked `[QP change]` in SQL)
- Enabled `pg_cron` in foundations (spec used `cron.schedule` without it).
- Symbol limits count distinct symbols; existing symbols don't consume slots (ADR-005).
- Unique keys on `holdings` / `watchlist_items` include `user_id, tenant_id` — closes an existence oracle (ADR-004).
- `analytics_reader` role creation made re-runnable.

### Added — web app (`web/`)
- Next.js 16 app, Zen Linen theme (ADR-002), Inter / Playfair Display / JetBrains Mono, Phosphor icons.
- Auth: sign in, sign up with consent, password reset, `/auth/confirm`; proxy session refresh and route gating.
- Onboarding (`/app/welcome`) recording versioned consents.
- App shell: sidebar + mobile nav, workspace switcher, symbol search ("/"), NSE session clock, realtime
  notifications, theme toggle, ticker tape, single-active-device takeover (ADR-011), missing-hook banner.
- Pages: Overview, Markets screener, Symbol (candles + signal markers, levels, signal history, backtest),
  Market Radar, Portfolio, Alerts, Signals, Workspace (members, invites, roles, usage, audit), Integrations
  (brokers ADR-007, BYOK keys), Plan & billing, Settings (profile, password, consents, devices, export, delete),
  Platform admin console, invite acceptance, legal drafts, landing page.
- Privileged layer: service-role client confined by ESLint; AES-256-GCM `seal/open`; guards; audit writer;
  tenants, secrets, admin, account modules.

### Added — project
- `.claude/skills/` (ui-ux-pro-max set), `.mcp.json` for 21st.dev MCP (gitignored), design system `MASTER.md`.
- Docs: `AGENTS.md`, `CLAUDE.md`, `PLAYBOOK.md`, `docs/{BRD,ARCHITECTURE,CODEMAP,DECISIONS,ROADMAP}.md`, `README.md`.
