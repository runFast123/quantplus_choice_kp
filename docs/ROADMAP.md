# Roadmap, stubs and known gaps

Check here before claiming a feature works, and before building something — it may be planned differently.
Requirement IDs refer to `docs/BRD.md`.

## Blocking for first real users
- [x] Apply migrations to Supabase project `lrjedvwzmeunxvkezffw` (done 2026-10-01; 21 migrations, tests pass live).
- [x] Custom Access Token Hook enabled (2026-10-01) — all 81 e2e tests pass incl. write flows.
- [x] Secret scanning + Push protection (owner, 2026-10-01).
- [x] GitHub Actions secrets set (owner, 2026-10-01); `market-eod.yml` + `news-ingest.yml` verified on GitHub.
- [ ] Rotate the service-role key and 21st key (shared in chat during setup) — docs/SECURITY.md §3.
      As of 2026-10-01 the original service-role key still authenticates, so it has not been rotated yet.
- [x] Real EOD market data: `pipelines/eod` (Yahoo/yfinance) + `market-eod.yml`, ~2 years backfilled (2026-10-01).
- [ ] Licensed market-data feed before charging for data (Yahoo is personal/non-commercial — ADR-026). Options: NSE
      data licence, TrueData / Global Datafeeds, or GreekSoft via a broker/licence (no free tier).
- [ ] Legal review of Terms/Privacy drafts (SEBI positioning deprioritised by owner; copy stays non-advice).
- [ ] Transactional email (invites, auth emails from a custom domain).

## Deployment
- [x] Vercel production at https://quantplus-ten.vercel.app (icn1), env vars set, daily cron, e2e green on production.
- [ ] Supabase Auth → URL Configuration: Site URL `https://quantplus-ten.vercel.app`, redirect `https://quantplus-ten.vercel.app/**`
      (owner action; until then auth emails link to localhost).
- [ ] Custom domain (then update `NEXT_PUBLIC_SITE_URL`, Supabase URL config, and redeploy).

## Next
- [x] Public pages served from cache (ADR-058, 16 Nov 2026): every public page renders per request (the root layout reads the
      theme cookie, the site layout checks sign-in for the header buttons). Move both to the client so the pages can
      be static; faster first byte for search engines.
- [x] An About page saying how the tests are run (ADR-057; a named person can be added when the owner wants one), linked from every research note (search trust, ADR-056).
- [ ] From the 14 Nov 2026 audit, not done yet: one free trial per user (`server/privileged/tenants.ts` starts a new
      3-month trial with every new workspace); the in-app sync's browser-like User-Agent to Yahoo
      (`eod-sync.ts`, against rule 18); a per-user limit and RLS reads on `/api/extension/quote`; strip localhost from
      the packaged extension and narrow its broker-page observer; a dedicated pepper for audit IP hashes; show the
      access-token-hook banner's setup text to platform admins only. (Writes that ignored errors in `integrations`,
      `workspace`, `settings` and `welcome` were fixed 16 Nov 2026; `markNotificationsRead` and analytics events stay
      best-effort.)
- [ ] The landing page's trade field (ADR-080) is a snapshot: refresh it with `cd supabase/scripts && npm run trade-field`
      after a rule change or every few months, or add that to a weekly workflow that opens a pull request.
- [ ] From the 10 Dec 2026 audit (ADR-079): a nonce-based Content-Security-Policy for scripts (every inline script and
      JSON-LD block needs the nonce); pin the extension's ID with a manifest `key` and accept only that origin; owner:
      turn on Dependabot alerts, Supabase leaked-password protection and multi-factor sign-in.
- [ ] Owner: set `GITHUB_DISPATCH_TOKEN` (fine-grained, this repo, Actions: read and write) and `GITHUB_REPO` in
      Vercel, so the 17:00 IST cron starts the full price load on time (ADR-043); until then GitHub's schedule runs it
      5-8 h late.
- [x] Paid features (ADR-059/060, 17 Nov 2026): "Am I too late?", "Your trading habits", Stay-in Plan (optional exit +
      off-by-default message). Next: decide whether any of the three moves to Pro Plus only (today Pro and Pro Plus carry
      the same features); add the habits to the weekly report once Dry Run phase 2 exists.
- [ ] An early-entry rule the site could honestly advertise (ADR-056): `research/strategies/early_entry.py` and
      `pre_breakout.py` found none so far; no "before the breakout" copy until one passes its check years.
- [x] Dry Run phase 1 (ADR-033): pick, plan, replay vs NIFTY 50, bad-day test, guardrail score.
- [ ] Dry Run phase 2: save a plan as a practice portfolio (new table + RLS + isolation test), update after each EOD
      load, weekly push report card.
- [ ] Dry Run phase 3: share card (guardrail score and weeks practised; no stock names, no returns).
- [x] Two years of daily candles for the 500 largest companies (ADR-034, migration 32; backfilled 2026-10-30).
- [x] Strong trend signal, market weather, every signal graded + Track record on the Signals page (ADR-035, migration 33).
- [x] RSI and KK fixed: RSI dip and KK dip replace the old rules (ADR-036, migration 35); KK's stale import ends with it.
- [x] SMA 20/50 fixed: SMA 20/50 trend (leaders, 60-session plan) replaces the plain cross (ADR-037, migration 38).
- [ ] KK shorts: no tested version made money after costs (`research/strategies/improve_short.py`); revisit with
      futures data (cash shares can't be held short overnight).
- [ ] Backtest Lab still offers the classic rules (SMA, RSI reversal, KK breakout); add the four current rules.
- [ ] Signal checker (walk-forward model on graded signals): researched, gains too small to show; revisit once
      `signal_outcomes` has a year of live grades.
- [ ] Two years for the rest (~3,100 symbols) only after moving off the free tier (~+165 MB).
- [ ] Legal review of Dry Run wording before launch (with the Terms/Privacy review).
- [ ] Payment gateway (Razorpay/Cashfree) checkout + webhook → `admin_activate_plan`-style RPC (FR-9.4).
- [ ] Live tick worker for intraday alerts and prices (FR-3.5, FR-7.6); keep `run_eod_notifier` as the EOD pass.
- [x] News (RSS) ingestion, symbol matching, tone, research notes, BYOK AI research read (0.2.0).
- [ ] NSE / BSE corporate filings via a licensed feed (public archive blocks automated readers — ADR-014).
- [ ] More news sources that allow automated reading; aliases for small companies whose one-word name is an everyday word (`COMMON_ONE_WORD`, ADR-062) or that headlines call by a nickname.
- [ ] BYOK AI: chat per symbol, contract-note parsing (`contract_note_imports` + `contract-notes` bucket), metering in `ai_usage_logs` (FR-8.4, FR-6.4).
- [ ] Email/push notification channels (FR-7.7).
- [ ] NSE holiday calendar for `nseSession()` and cron schedules (the EOD job runs on holidays harmlessly — no new bar).
- [ ] Corporate-action handling beyond `HISTORY_FROM` cut-offs (dividend-adjusted series for backtests).
- [ ] Generated Supabase types (`supabase gen types`) to replace hand-written `lib/types.ts`.
- [x] CI: secret scan, `tsc`, ESLint, unit tests, `next build` (+ bundle secret check), DB harness (`.github/workflows/ci.yml`).
- [ ] Run the Playwright e2e suite in CI against a staging Supabase project (needs staging secrets).
- [x] Signal words in SQL (ADR-082; migration 74, ADR-084). Left: dip-rule signal payloads store the label "sold on the bounce" (members never see it).
      Was: notification and rule text written by the database (EOD notifier, research
      stance) still says "sold"/"exit" in places; rewrite in a new migration so it reads bullish/bearish.
- [x] Public method and blog pages reworded to bullish/bearish (ADR-084). Left: they still name techniques (SuperTrend, RSI dip, KK dip, Strong trend) instead of the rule names; owner's call.
- [ ] Alerts is hidden (ADR-082): decide to bring it back (with intraday prices) or retire its tables.
- [x] Markets' "Most below Pulse Value" sort has the P/E-under-3 guard (migration 75, ADR-084). Was: no guard (ADR-082): `market_snapshot` carries no P/E, so it
      needs a migration on migration 71's margin column. The value list has the guard.
- [ ] Signal Explorer and strategy dashboard (owner's UI reference PDF): tabs Fresh / Short-term active / Short-term closed /
      Long-term history / My watchlist, sort by peak upside or current return, and per rule 1M/3M/6M/1Y forward returns vs
      NIFTY 500. Needs per-signal highs and lows across the market in SQL (a view or nightly table). Journey per trade exists (ADR-084).
- [x] The PDFs' rules are live as written (ADR-086, ADR-088): Structural Momentum is the monthly RSI 14 crossing 50 and
      Momentum Revival is entry only, with no exit (the old Phoenix exit is gone). Their 2007–Aug 2026 records are published.
- [ ] Pages not yet on `server/data/` loaders (ADR-084): Portfolio, a holding's page, Dry Run, Watchlist, News, Settings.
- [ ] Rule confidentiality (ADR-085): the GitHub repository is public, so every rule's SQL, the research scripts, the
      decision log and the old Pine generator (git history) can be read. Make it private (owner's call; scheduled Actions
      then use paid minutes, ~2,900/month now). Older installed extensions (≤ 1.2.3) still carry the Pine generator.
- [ ] Research notes (/blog) still pair a common technique with the member rule built for the same situation; retire
      them if even that hint is too much. `lib/blog/data.ts` is generated: regenerating it brings back older wording.
- [ ] Re-test Bedrock, Voyager, Phoenix and Vanguard on their ADR-086 definitions (the owner's 20-year data), then
      restore their tested records, the Stay-in Plan record, the landing trade field (`npm run trade-field`) and head-start.
- [ ] The blog's Structural Momentum and 200-day notes (and the three notes on hidden rules) test the old definitions; the
      blog index and sitemap still list notes on hidden rules (the method page, llms.txt and the landing copy now name live rules only). `signal_watch` and `rule_expectations` are not gated (ADR-087).
- [ ] Measure the gate's nightly incremental runtime (backfill measured 18 Dec 2026: 12,086 signals across 480 stocks took 12m20s dry run, 15m01s write).
- [ ] Trend Strength exit (ADR-089): the entry-day swing low never moves, so only losers close (3.0 % of closed trades made
      money in 20 years). A trailing level is the owner's call.
- [ ] Blog: posts on hidden rules remain; the Trend Strength / Structural Momentum posts test older definitions
      (`blog/data.ts`, `compare_blog.py`); retire or re-run. `trade-field-data.ts` needs `npm run trade-field` after the replay.
- [ ] Daily history is 2.5 years in the database (owner, 21 Dec: keep for now); 20 years would need ~300 MB more and the
      database is already 521 MB (Supabase free plan cap 500 MB).
- [ ] Stay-in Plan: its card shows a record tested on the old rules and calls a trade "ended" on an intraday low while the
      rule (closing prices) keeps it open. Hide it or re-test it for the ADR-086 rules (owner's call).
- [ ] When Yahoo publishes late, stocks sit on two dates (21 Dec 2026: 637 of ~3,600 had the new day) and the Overview's
      rose/fell line mixes them; count one session only.
- [ ] The landing page's product tour video (ADR-074) still shows the older stock page (Signals Chart, five answers, buy/exit marks); record it again.
- [ ] The database stalls now and then: a read that takes under a second can take almost 8 (its plan has 224 MB of cache for 535 MB of data;
  about 1 trade edit in 27 took 13 s under test). Needs a bigger plan or less stored data
- [ ] QuantGrowth's feed (ADR-099) makes no signals, they end 24 Aug 2026 until the owner sends more; demergers and rights issues are noted, not modelled
- [ ] QuantGrowth (ADR-096): prices and signals end at the owner's last delivery (24 Aug 2026); a dated, authenticated feed from the owner
      would keep it current. 34 unexplained price changes and 233 recorded actions in that data still need a check.

## Known limitations (by design for now)
- NSE symbol changes are handled by hand (ADR-081): noticed when the audit fails on the new symbol, then moved by a
  migration calling `private.move_symbol`. Nothing reads NSE's symbol-change list yet, and members' rows under an old
  symbol are not moved (none existed for MAHSCOOTER → BAJAJNIV).
- Signal checks (ADR-038) only tag; they never skip a signal. Skipping Low RSI dips waits for two live quarters showing
  the tags separate when each month is counted once. KK dip, SMA trend and 200-day trend have no check; rule settings never change
  automatically (a change needs a pre-registered re-test, PLAYBOOK §S). The Strong trend check's evidence is thin.
- Past signals start where the stored history allows (ADR-041): ~3.4 years kept for the 500 largest, minus each rule's
  warm-up (up to 300 sessions), so the charts show about two years of the five rules. The tested record (2019–26) is on the
  Signals page and in the research reports, not on the per-stock charts.
- Rule health (ADR-039) flags drift and sorts losses by cause; it never pauses or changes a rule. Its range assumes
  trades are independent, which trades finishing on the same days are not, so it is a guide. Causes use the Nifty 500
  only (no sector move yet).
- A stock's rule history is not rebuilt by itself after a split or bonus: its stored signals keep the old price scale
  until `supabase/scripts/rebuild-rules.mjs --symbols X` runs (TECHM, 7 Dec 2026, ADR-077). To do: run it from the EOD
  pipeline for each new `corporate_actions` row of a stock in the 500 largest.
- Pulse Value (ADR-070, ADR-083) uses the latest fiscal year's profit as reported. A year carried by a one-off gain (a
  debt write-back, a stake sale) or a company with negative net worth gives a P/E under 3. On 15 Dec 2026, 15
  companies had one, and every one matched Yahoo's own figures. A list sorted by margin needs a guard against them
  (ADR-082). Not built: a version on recurring or average earnings.
  Demergers are listed by hand (`DEMERGED`: TMPV). Another demerged company keeps a year that straddles its split
  until its next full year, unless Yahoo's own figures disagree.
- Holdings follow splits and bonus issues that Yahoo reports (ADR-045), within 30 days of the ex-date. Demergers, rights
  issues, dividends and the cash paid for fractional bonus shares are not recorded.
- The portfolio ledger (ADR-046) has buys, sells, realized gains and tradebook import (ADR-047); the comparison with
  the rules' trades (step D) and a money-weighted growth view are not built yet.
- Chart replay (ADR-048) is daily bars only; practice trades are long only and not saved; no drawing tools in replay.
- Secular trend (ADR-051) has no signals before 9 Nov 2026 in the app (it needs ~3.5 years of prices; the database keeps ~3.4, growing to 1,300 days); its exit is the trend rules' plan for now.
- SuperTrend breakout (ADR-061) did not pass the house check and is live at the owner's choice. It has no safety stop; its exit is recorded on the sale day, so a holder's message comes the evening after the open it sold at (no warning the evening before yet). Its signals start on 2 May 2024 (stored prices).
- Stay-in Plan (ADR-060) is offered only after a trend-rule buy (that is what was tested); its 2024-26 check rests on 74
  portfolio trades and partly on positions still open. "Your trading habits" use stored closes, so trades in stocks outside
  the 500 largest older than ~13 months are not counted.
- Trades next to the rules (ADR-050) cover the rules' records only (from December 2023, the 500 largest companies); each card shows a holding-period strip, not a price chart.
- Tradebook import reads columns by name. Only Zerodha's tradebook format is known; Groww, Upstox, Angel One and Choice
  files are matched by column name and, failing that, by hand. Tradebooks rarely list charges, so imported gains are
  before charges. Old binary .xls files must be saved as .xlsx or CSV. Stocks are matched by symbol or company name
  (our list has no ISINs).
- Splits and bonuses come from Yahoo, which can record part of an event: Bajaj Finance's 16 Jun 2025 bonus with a split
  showed as x2 instead of x10 (corrected by hand, `source = 'manual'`). The import checks each stock's prices against the
  market close on those days and warns when they are far apart; other gaps would show there or as a holding that looks off.
- No derivatives (F&O), currency or commodity data — Yahoo has none for NSE; needs a licensed feed (ADR-027).
- BSE-only listings aren't covered (NSE universe only).
- Symbols outside the core keep ~13 months of candles (free-tier storage); upgrade the DB to keep more.
- Invite links are shown to the inviter to copy; nothing is emailed.
- Price guard (ADR-053): a flagged day counts at its close for the rules until an admin reviews it or
  NSE's file shows the same price (ADR-098). The chart, replay and Dry Run draw the stored price.
- Signal conditions (ADR-053) are stored for every live buy; no research or app feature uses them yet.
- Prices are end-of-day only; Yahoo can be late or revise a bar (the 20:00 IST re-run picks that up). Signals already
  issued are not rewritten.
