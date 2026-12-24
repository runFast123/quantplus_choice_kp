# Decision log (ADRs)

Newest last. Don't silently reverse one — add a new entry that supersedes it.

---

### ADR-001 · Next.js is the Node backend
**Date** 2026-10-01 · **Status** accepted
The spec calls for a Node backend. Server Actions + Route Handlers in `web/` fill that role (per-request RLS client,
privileged modules, encryption). One deployable, one auth cookie, no CORS. A separate worker service is still
expected for market pipelines, broker sync and live alert matching.

### ADR-002 · Zen Linen theme (21st.dev) as the visual base
**Date** 2026-10-01 · **Status** accepted
Owner chose 21st.dev "Zen Linen" (serafimcloud). Tokens copied verbatim; the theme's `@theme inline` font/radius
mapping bug fixed. Added finance tokens `--gain/--loss` validated with the dataviz palette checker
(light `#0F7B5C/#C2410C`, dark `#2BA383/#E0663F`). The ui-ux-pro-max generator's slate/green palette was rejected as generic.

### ADR-003 · Service-only RPC bridge to the `private` schema
**Date** 2026-10-01 · **Status** accepted
`private` must stay unexposed (spec §5.1), which also hides it from the service role over PostgREST. Narrow
`svc_*` SECURITY DEFINER functions, executable only by `service_role`, are the bridge (same pattern as
`admin_activate_plan`). Alternative (direct Postgres connection from Node) rejected: second credential, pooling.

### ADR-004 · Unique keys on child rows include `user_id, tenant_id`
**Date** 2026-10-01 · **Status** accepted
With the spec's `unique (portfolio_id, symbol, exchange)`, Postgres checks uniqueness before the ownership FK, so
inserting into another user's portfolio returned *duplicate key* vs *foreign key* — revealing whether they hold a
symbol. Keys widened to `(portfolio_id, user_id, tenant_id, symbol, exchange)` (same for watchlist items). Same
semantics because the composite FK pins user/tenant. Caught by isolation test 3.

### ADR-005 · Symbol limits count distinct symbols
**Date** 2026-10-01 · **Status** accepted
Spec counted watchlist rows. A symbol already tracked (in another list, or an upsert) no longer consumes a slot.

### ADR-006 · End-of-day notifier in SQL
**Date** 2026-10-01 · **Status** accepted (interim)
No tick worker exists yet. `private.run_eod_notifier()` via pg_cron evaluates alerts on the daily high/low, notifies
holders of exit signals and sends plan-expiry reminders. To be complemented (not replaced) by a live tick worker.

### ADR-007 · Broker connect = manual token paste for now
**Date** 2026-10-01 · **Status** superseded by ADR-025
Per-broker OAuth flows (Kite Connect, SmartAPI, Upstox…) are separate integrations. The storage, encryption, status
and expiry model is built; the UI asks for a client ID + access token. Replace per broker with OAuth.

### ADR-008 · Joining an organisation starts a Basic trial in that workspace
**Date** 2026-10-01 · **Status** accepted (pending spec Open Decision #4)
Subscriptions are per user per tenant; without one, a new member has no features in the org. Mirrors signup.

### ADR-009 · Database tests run on PGlite with a Supabase shim
**Date** 2026-10-01 · **Status** accepted
No Docker on the dev machine. `supabase/tests/harness` stubs `auth`, `storage`, `cron`, roles and default grants,
then runs the real migrations and plain-SQL tests. The same test files run on staging.

### ADR-010 · npm registry mirror
**Date** 2026-10-01 · **Status** accepted (environmental)
`registry.npmjs.org` times out on the office network; `.npmrc` points to `registry.yarnpkg.com` (same packages).

### ADR-011 · Single active device via hashed random cookie
**Date** 2026-10-01 · **Status** accepted
A random `qp_did` cookie (httpOnly) identifies the browser; only its SHA-256 is stored. No fingerprinting.
Registering happens on sign-in/confirm; another device sees a "use this device" takeover screen.

### ADR-012 · Consent withdrawal side-effects run across all workspaces
**Date** 2026-10-01 · **Status** accepted (broker part removed by ADR-025)
Withdrawing `ai_processing` deletes the user's AI keys in every tenant (privileged) — RLS alone would only reach the
active tenant.

### ADR-013 · News from public RSS, linked by rules, toned by a published word list
**Date** 2026-10-01 · **Status** accepted
Owner asked for RSS-driven news feeding research. Feeds are fetched by a service-role pipeline, deduped by normalised
URL hash, matched to stocks by name / curated alias / ticker (with a sibling-entity guard: "NTPC Green" is not NTPC),
and scored with a transparent lexicon whose matched terms are shown to users. Only headline, <=600-char summary and
link are kept — never article bodies.

### ADR-014 · Identify honestly; don't defeat bot protection
**Date** 2026-10-01 · **Status** accepted
User-agent is `QuantsPulseBot`. Moneycontrol and Business Standard return 403 to crawlers and NSE's archive drops
non-browser clients; these sources are disabled (migration 18) rather than spoofing a browser. NSE filings need a
licensed data feed or written permission.

### ADR-015 · Research notes are rule-based and self-explaining
**Date** 2026-10-01 · **Status** accepted
`refresh_research_notes()` scores five factors (trend 30, momentum 20, range 10, signal 15, news 25; filings shown,
unweighted) on -2..+2, composite -100..+100, stance at +/-25. Every factor stores the sentence that produced it. AI is
optional on top (BYOK), never the source of the stance.

### ADR-016 · BYOK AI: Anthropic via the official SDK; nothing stored
**Date** 2026-10-01 · **Status** accepted
Default model `claude-opus-5-5` with `fallbacks: "default"` (refusal-fallback beta), `effort: low`. OpenAI/Gemini need
the user to set a default model. Headlines are passed as delimited data. Only metering goes to `ai_usage_logs`; a
rejected key is marked `invalid`.

### ADR-017 · Mark vs ink colour tokens
**Date** 2026-10-01 · **Status** accepted (supersedes part of ADR-002)
Validated chart colours (`--gain/--loss`) stay for marks; text and badges use darker `--gain-ink/--loss-ink` (light
`#0B6A4E/#A8380B`) and `--coral-ink`, which clear 4.5:1 on linen. Tailwind `text-gain` maps to ink. Found by axe.

### ADR-018 · Secrets: split by blast radius, scanned at commit, build and CI
**Date** 2026-10-01 · **Status** accepted
The web runtime gets no DB password (migrations use `supabase/.env`). Pre-commit hook checks formats and exact local
values; postbuild scans the browser bundle; CI scans history. See `docs/SECURITY.md`.

### ADR-019 · Plan limits confirmed
**Date** 2026-10-01 · **Status** accepted (resolves spec Open Decision #1)
Basic: 10 radar symbols, no portfolio. Pro: 15 / 15. Pro Plus: unlimited. Enforced by `enforce_symbol_limit` and RLS
feature gates; covered by isolation test 12 and e2e `writes.spec.ts`.

### ADR-020 · E2E on the system Chrome; write tests gated on the auth hook
**Date** 2026-10-01 · **Status** accepted
Playwright uses `channel: "chrome"` (no browser download on this network). Disposable users are created and deleted
via the admin API. Tests that write tenant-scoped data skip with an explicit reason until the access-token hook is on.

### ADR-021 · Device rule lives in requireSession()
**Date** 2026-10-01 · **Status** accepted (supersedes the layout-only check in ADR-011)
Layouts don't re-render on client navigation and server actions never run the layout, so a displaced device kept
working. `requireSession()` now redirects inactive devices to `/device`; route handlers check `deviceActive`.

### ADR-022 · Notification dedupe in a private ledger
**Date** 2026-10-01 · **Status** accepted
Dedupe keyed on rows users can delete re-sent notifications. `private.notification_ledger (user, tenant, kind, ref)`
records what was sent; notifier and research refresh insert there first (`on conflict do nothing`).

### ADR-023 · Alerts count prices from the session after they're set
**Date** 2026-10-01 · **Status** accepted
EOD candles carry only the day's high/low, not when they happened. An alert is evaluated against a candle only if that
session opened (close − 6h15m = 09:15 IST) after the alert's `updated_at`; alerts created mid-session start with the next
session. Expired plans neither fire nor re-arm alerts.

### ADR-024 · Redirect targets go through safeNext()
**Date** 2026-10-01 · **Status** accepted
Prefix checks (`startsWith("/") && !startsWith("//")`) let `/\evil.com` and `/\t/evil.com` through. All user-supplied
redirect targets are parsed with the URL API against a sentinel origin (`lib/safe-next.ts`).

### ADR-025 · No broker connections
**Date** 2026-10-01 · **Status** accepted · supersedes ADR-007
Owner changed the plan: QuantsPulse does not connect to brokers. Holdings are entered by hand (or imported later).
Migration 23 drops the tables, secrets, RPCs, enum, consent purpose and plan feature; the app has no broker code. This
also removes the only reason to hold third-party trading credentials. Reintroducing brokers needs a new ADR.

### ADR-026 · End-of-day prices from Yahoo Finance via yfinance (interim)
**Date** 2026-10-01 · **Status** accepted (interim — replace with a licensed feed before charging for data)
- **Why:** owner asked for real data now. GreekSoft was evaluated: it is an enterprise broker platform with no public
  or free API tier (access via a sales demo or through a broker that licenses it), so it can't be used today.
- **How:** `pipelines/eod/eod.py` runs after the close on GitHub Actions with the service role. Indicators are SQL
  (`private.refresh_market_analytics`) so real and dev data share one implementation. Candles stamped 10:00 UTC
  (15:30 IST); split-adjusted `Close`, not dividend-adjusted. Today's bar ignored before 15:45 IST.
- **Risks, accepted for now:** yfinance is unofficial (scrapes Yahoo, can break or be rate-limited); Yahoo's terms
  permit personal, non-commercial use only — **not** a paid product. Corporate actions Yahoo doesn't adjust (e.g. the
  Tata Motors demerger) need a `HISTORY_FROM` cut-off. Only `fetch()` touches the vendor, so moving to NSE bhavcopy
  under licence, a data vendor (TrueData, Global Datafeeds) or GreekSoft (if licensed) is a one-function change.

### ADR-027 · Cover the whole NSE market, sized for the free tier
**Date** 2026-10-03 · **Status** accepted
- **What:** every NSE equity Yahoo's screener lists (main board + SME), curated ETFs and NSE indices (~3,600).
  Derivatives (F&O), currency and commodities are not covered — Yahoo has no NSE data for them.
- **Shape:** quotes are materialised in `market_quotes` by the analytics refresh rather than computed per request;
  analytics and research run per symbol batch (PostgREST 8 s limit); lists are paginated and search is server-side.
- **Storage:** core symbols keep 760 days of candles, others 400 (enough for the 52-week range, SMA 200 and a one-year
  SIP backtest); daily RSI rows 40 days; research notes 10 days. Target < 250 MB on the 500 MB free tier.
- **News:** automatic headline matching only for the 500 largest companies and indices; the long tail is reached by
  per-company search (top 300 + anything a user watches or holds) and curated aliases, to keep false links out.
- **Sectors:** Yahoo's eleven sectors for every symbol (one filter vocabulary), replacing the hand-written labels.

### ADR-028 · Public Syndication for Moneycontrol, Business Standard & Corporate Filings
**Date** 2026-10-09 · **Status** accepted
- **Context:** Direct legacy XML endpoints for Moneycontrol were deprecated by the publisher in mid-2024, Business Standard returned Akamai 403 to non-browser UAs, and NSE's archive dropped non-browser TLS connections (ADR-014).
- **Decision:** Use Google News public RSS syndication queries targeted to the publishers' domains and Indian market tags (`site:moneycontrol.com`, `site:business-standard.com`, and Indian exchange announcements). These endpoints cleanly identify `QuantsPulseBot`, return up-to-the-minute articles, and avoid browser spoofing or bot circumvention while delivering 100% live feeds for all sources.

### ADR-029 · Chrome extension signs in through the website's cookie session
**Date** 2026-10-29 · **Status** accepted
- **Context:** the site keeps the Supabase session in cookies (`@supabase/ssr`), so the extension can't read it from
  `localStorage`, and it must not run its own refresh-token flow (rotating the same refresh token from two places would
  revoke the user's web session).
- **Decision:** the extension's background worker calls `GET /api/extension/session` with the site's cookies. `proxy.ts`
  refreshes the session as for any request, and the route returns the current access token — only when the `Origin` is
  `chrome-extension://…` (a page can't forge it, and other origins get no CORS access). The worker keeps the token in
  `chrome.storage.local`, renews it shortly before expiry or after a 401, and is the only place that fetches quotes.
- **Amended 2026-10-30:** the worker asks with **POST**. Chrome leaves the `Origin` header off an extension's GET to a
  host it has permissions for (measured: GET has none, POST carries `chrome-extension://…`), so with GET the route never
  returned a token and the extension could not sign in. GET still answers the sign-in check.
- **Limits:** tokens go only to the production site or localhost (allowlist in the extension). Content scripts can still
  read the stored token; moving it to `chrome.storage.session` is a follow-up. A dedicated, revocable extension token
  (pairing flow) would replace this if the extension ships on the Chrome Web Store.

### ADR-030 · Alerts leave the app as browser push (Web Push), not email — for now
**Date** 2026-10-29 · **Status** accepted
- **Context:** alerts, exit signals and stance changes only showed in the in-app bell. Email needs a provider account and a
  verified sending domain, and the app has no custom domain yet (BRD open decision 7).
- **Decision:** standard Web Push with VAPID keys (env, server-only private key) via the `web-push` library — no third-party
  account. The database keeps writing `notifications` as before; `svc_claim_push_batch` hands each one out once
  (`FOR UPDATE SKIP LOCKED`), and `privileged/push.ts` sends it to the owner's browsers after the EOD and news jobs and on a
  Vercel cron after the pg_cron notifier. Payloads are encrypted per browser by the protocol.
- **Limits:** push arrives after the close (prices are EOD). iPhone needs the app added to the Home Screen first
  (`app/manifest.ts`). Email can be added later as a second channel on the same claim function.

### ADR-031 · Daily setup scanner: rule tags on the last close, computed in the database
**Date** 2026-10-29 · **Status** accepted
- **What:** each active symbol's latest daily close is tagged with the chart setups it matched — 20-day closing-high
  breakout, bull flag, reclaimed 20-day average, oversold (RSI < 30), oversold bounce — stored in `market_quotes.setups`
  and filterable in Markets. Rules adapted from the MIT-licensed scanner in
  https://github.com/Jakeschincariol/day-trader-skill (`trader-scanner`, daily mode); our own SQL, not their code.
- **Why in SQL:** it runs next to the RSI it needs, on candles already in the database, for all ~3,600 symbols per
  batch, through the same wrapper the EOD pipelines and the pg_cron backstop already call. No new data or vendor.
- **Choices:** RSI comes from the stored full-history series (more exact than a short window); no price/volume floor
  (the screener's segment filter does that job); fewer than 30 sessions → no tags. The skill's intraday
  opening-range scan is not used: QuantsPulse has end-of-day data only (ADR-026).
- **Copy:** a setup is "matched a rule", never a recommendation (AGENTS rule 13).

### ADR-032 · Odds before the trade: a daily-bar Time Machine in the browser
**Date** 2026-10-29 · **Status** accepted
- **What:** with a signal's trade view open, `TradeOdds` replays the next 5/10/20 sessions 10,000 times (seed 19, so
  repeatable) and re-runs the same rule on every earlier entry of it on that stock, then states one verdict.
- **Method:** adapted from the MIT-licensed Time Machine in https://github.com/Jakeschincariol/day-trader-skill
  (`trader-timemachine`), on daily bars instead of 5-minute ones (ADR-026: EOD only). Each simulated day is a real day
  drawn from the stock's own 250 sessions before the entry (no look-ahead), applied relative to the previous close; a
  day touching both sides counts as the stop; the verdict compares the target's share of decided paths with
  break-even at its R (1 / (1 + R)), with the original's 5 and 15 point thresholds. Our own TypeScript, not their code.
- **Why in the browser:** the chart already holds the candles and signals; 200k draws take milliseconds; nothing to store.
- **Copy:** a simulation, not a prediction; fewer than 10 past trades is flagged as too few; never advice.

### ADR-033 · Dry Run: the user's own plan on past prices, never a recommendation
**Date** 2026-10-30 · **Status** accepted
- **Context:** the owner wanted a "counselor" that tells a user with ₹2–3 lakh which stocks to buy and why. Telling people
  what to buy is investment advice / research under SEBI's Investment Adviser and Research Analyst regulations, which
  need registration; a disclaimer doesn't change what the feature does, and the BRD keeps personalised advice out of
  scope (AGENTS rule 13).
- **Decision:** build the practice version. The user chooses the amount and the stocks (the list is the day's fresh
  rule buys among the 500 largest companies, or any stock by search), and the page only does arithmetic on those
  choices: whole-share sizing after a cash share, the same amounts replayed from the first common day against the
  NIFTY 50, the worst day / week / fall, and seven general guardrails (concentration, sectors, stops, loss at stops,
  traded value, SME, cash). A disclosure gate must be accepted first (remembered in the browser), and the fixed
  disclosure sits at the top and bottom. Default order is newest match first, never "best".
- **Never:** "buy", "best stocks", a system-chosen split, return promises, or questions about income/goals.
- **Limits:** the replay looks back with stocks picked today (said on screen). Many stocks' history in the database
  starts 25 Sept 2025, which shortens the replay (also said on screen; backfill is on the roadmap). Legal review of
  the wording is still owed before launch (BRD open decision 8). Phase 2 (saved practice plans, weekly report) needs a
  user-data table with RLS and an isolation test.

### ADR-034 · Two years of history for the 500 largest companies (amends ADR-027)
**Date** 2026-10-30 · **Status** accepted
- **Context:** ADR-027 kept 760 days for ~80 core symbols and 400 days for the rest, with a nightly retention job deleting
  older candles. Dry Run replays (ADR-033) and the odds pool (ADR-032) were cut to ~13 months for most listed stocks.
  The database was 254 MB of the 500 MB free tier (candles 135 MB).
- **Decision:** 760 days for every symbol ranked in the top 500 by market cap: a trigger on `market_symbols` raises
  `history_days` when `mcap_rank` ≤ 500 (insert, rank change or the universe upsert) and never lowers it; the universe
  sync mirrors the rule; the top 500 were backfilled with `eod.py --days 760`. About +25 MB.
- **Not done:** two years for all ~3,600 symbols (~+165 MB, ~420 MB total) — too close to the free-tier limit.


### ADR-035 · Strong trend: the one tested rule with an edge, plus a grade for every signal
**Date** 2026-10-31 · **Status** accepted
- **Context:** the owner asked for signal rules that tell users which stocks to look at and when. Seven years of daily NSE
  prices (Jul 2019 – Oct 2026; rules chosen on 2019–23, checked on 2024–26; each year's 300 most traded stocks, so no
  hindsight about which companies later became big; 0.5 % round-trip cost; compared with random entries and with simply
  holding the same stocks) showed that the three existing rules have no reliable edge: SMA 20/50 did about as well as
  random picks, RSI reversal and KK (whose stored record also has a 20-year file) lost money after costs. Of ten
  candidate patterns, only momentum (a new 52-week high on heavy volume) kept beating the average stock in both periods.
  Market-condition filters, ATR stops and a walk-forward "signal checker" (gradient boosting retrained quarterly on
  graded signals) lowered the wrong-signal rate by 2–10 points at most, and not at all for RSI.
- **Decision:** add `strong_trend` (migration 33, SQL like the other rules): close above the previous 252 sessions' highest
  close, volume ≥ 2× the previous 50 sessions' average, close above the 50-day average, market weather "sunny"; the 500
  largest companies only (the tested universe was large, liquid stocks). Plan: next-open entry, safety stop 4 × ATR14
  below the close, review after 60 sessions, no fixed target (stops of 2–5 ATR and none were compared on 2019–23:
  wider stops won more often; 4 ATR kept a guard against collapses; taking profit at a target cut gains in half).
  The exit is stored as a signal, so the existing pairing, chart and notifier work unchanged.
- **Market weather** (`public.market_weather`): sunny = Nifty 50 above its 200-day average with the 50-day above it and
  India VIX ≤ 22; stormy = Nifty below with the 50-day below, or VIX > 22; else mixed. Shown on the Signals page.
- **Grading** (`public.signal_outcomes`, `public.strategy_scorecard`): every entry signal of every rule is graded from
  stored candles after 5, 20 and 60 sessions and against the Nifty 500 over the same sessions; nothing filtered, before
  costs. The Signals page shows the record next to the rules, with the tested record of Strong trend
  (`lib/strong-trend.ts`, from `research/strategies/record.py`).
- **Checked:** an independent Python implementation and the SQL produced the same 360 signals on a read-only copy of
  the live candles (`research/strategies/expect_live.py`, `pglite_live.mjs`).
- **Not done:** the signal checker (researched, not shown: its gains were too small to change what users see);
  improving RSI reversal and KK (next); KK's stored signals stop on 24 Aug 2026 (a one-off import).

### ADR-036 · RSI dip and KK dip replace RSI reversal and the KK breakout import
**Date** 2026-10-31 · **Status** accepted
- **Context:** graded on 2019–2026 prices (ADR-035's method), RSI reversal and the KK buys lost money after costs and
  were wrong 58–63 % of the time; KK's signals were also a one-off import that ended on 24 Aug 2026, and the chart
  recomputed the old KK rule in the browser for every other stock. The owner asked to fix both, not retire them.
- **Diagnosis:** both bought falling stocks (84 % of RSI reversal signals were under the 200-day average), bought
  strength after the bounce had started, and used fixed % levels that ignore each stock's normal daily move.
- **Decision (migration 35):** two "dip in an uptrend" rules, chosen on 2019–23 and confirmed on 2024–26 (every nearby
  setting was also profitable in both periods): `rsi_dip` (RSI(2) < 10) and `kk_dip` (a push 1 % under the 20-day
  low), both only above the 200-day average; buy the next session only at close − 1 × ATR14 (a limit, filled when the
  low trades 0.2 % through it); sell at the first close above the 5-day average or after 10 sessions; safety stop
  5 × ATR14. Tested: RSI dip 3,058 trades, 64 % made money, +0.67 % a trade; KK dip 1,070, 68 %, +0.77 %
  (2024–26: 60 % / +0.59 % and 67 % / +1.46 %), after a 0.5 % cost. The 500 largest companies only.
- **Stored** like every rule: the buy on the fill day (with `fill`, so the grader uses it) and the exit; the pending
  level in `public.signal_watch` (next session only). RSI reversal's block is removed from
  `refresh_market_analytics`; old RSI reversal and KK signals stay as history (labelled "(old rule)").
- **Checked:** the SQL and an independent Python version produce the same 987 buys and 975 exits on a read-only copy
  of the live candles (fills equal to the paisa).
- **Not done:** KK shorts. Shorting into a push over the 20-day high only in falling stocks, on a rally, covering on
  the first dip, cut the wrong rate from ~65 % to ~40 %, but no version made money after costs in either period
  (`research/strategies/improve_short.py`), and Indian cash shares can't be held short overnight. 90 % of KK dip
  signals coincide with an RSI dip on the same stock within 3 sessions: KK dip is the deeper subset.

### ADR-037 · SMA 20/50 trend replaces the plain 20/50 cross
**Date** 2026-10-31 · **Status** accepted
- **Context:** the owner asked to improve SMA 20/50, the weakest rule left. The old rule bought every 20/50 cross and sold on
  the cross back down: on 2019–26 prices (the ADR-035 method) 43 % of trades made money (37 % in 2024–26); on the stored
  live signals 29 %. It whipsawed, fired in falling stocks, and the cross-down exit gave back most gains.
- **Research:** 24 variants written down before running (`research/strategies/improve_sma.py`): 6 entry filters × 4 exits.
  The exit mattered most; a leader filter (6-month return in the top 30 %) helped next. Chosen on 2019–23 by the owner's
  goal, the fewest losing trades (≥ 150 a year, positive average): the leader's cross with Strong trend's plan. The
  average-trade criterion written in the script header would have picked the leader's cross with the old exit
  (+12.9 % a trade in 2019–23 but 53 % / 60 % of trades losing); both are reported.
- **Decision (migration 38):** `sma_trend` = the 20-day average closes above the 50-day (exact decimal averages) and the stock's
  126-session return ranks in the top 30 % of the 500 largest companies that day (`public.market_leaders`, cume_dist ≥ 0.7,
  ranked once per session); next-open entry, safety stop 4 × ATR14 under the close, review after 60 sessions. Tested:
  1,221 trades, 52 % made money, +5.6 % a trade (2024–26: 46 %, +2.3 %), after a 0.5 % cost. The old cross stops producing
  signals; its history stays ("(old rule)").
- **Checked:** the SQL and an independent Python version (integer-paise averages) produce the same 834 signals on a
  read-only copy of the live candles.
- **Limits:** about half of trend trades lose; they work because winners (~+22 %) are about twice the losers (~−11 %).
  2024–26, a flat-to-falling market, was weaker for every long-only trend rule.

### ADR-038 · Signal checks: the rules check their own record (display only), nothing auto-tunes
**Date** 2026-11-02 · **Status** accepted
- **Context:** the owner asked for the four rules to adapt to the market by themselves, to an industrial standard, and for
  a team of four agents to compete and agree. A shared dataset (7,337 trades of the four live rules, 2019-07–2026-10, each
  year's top 300, 0.5 % cost), one scorer (`research/strategies/team/evaluate.py`) and walk-forward rules (each quarter
  learns only from trades already finished) were fixed first (`team/BRIEF.md`).
- **Round 1 (one method each):** regime switching (pause a rule in market states where it lost), re-optimising settings
  quarterly, a rule × weather health card, and meta-labelling (a model of each signal's chance). No method beat the static
  rules on accuracy against a fair random-skip test. Two traps were found that affect any adaptive method: trades that
  finished recently are mostly stop-outs for the 60-session trend rules (9 % made money vs 54 % for the whole cohort), so
  only complete cohorts may be used; and evidence must be counted in episodes (months, years), not trades.
- **Rounds 2–3:** each member critiqued the others, re-tested on complete cohorts and on stocks ranked 301–500 (data none
  had used), and voted. The re-optimiser's one stable finding (5 × ATR, 90 sessions) failed a clean test chosen on
  2019–23 and checked on 2024–26: the rules keep 4 × ATR / 60. Market-state labels flipped between periods and forecast
  worse than a rule's own record. A look-ahead in the meta-label's same-day count (filled trades are known only the next
  day) was found and fixed; the result held.
- **Decision (D***, `team/FINAL.md`, all four agreed; migration 39):** two display-only checks, nothing hidden or skipped.
  *Strong trend*: tag *weak* when the last 30 finished trades in the same weather lost money over 20 sessions (t < −1).
  *RSI dip*: a logistic regression on 25 close-of-day features, refitted each quarter on complete cohorts with
  forward-only calibration (slope clipped ≥ 0, in force only above 1e-6), tags the top third. Only the tag with evidence is
  shown (High, Weak): a Low label covered ~80 % of 2025–26 dips that made the rule's usual rate. KK dip and SMA trend get
  no tag (inconclusive / no support). The public record names the years each tag was wrong; the 2025 RSI reversal and
  the Strong trend check's thin month count are shown, not hidden.
- **How it runs:** the database computes features and scores daily (`svc_refresh_signal_checks`, after every analytics
  batch); the refit is Python (`pipelines/eod/checks_refit.py`, a byte-for-byte copy of the team's `tier_model.py`) at
  each quarter start, reading the stored training set (research record + live trades closed since, with the features they
  were scored on). Checks are frozen once written. Parity on the live candles: 98.9 % same RSI dip label, 100 % Strong
  trend.
- **Not done, and why:** skipping Low RSI dips (+3–4 points per rule in research) waits for two live quarters of
  separation counted by month; automatic changes to rule settings stay out (past best settings barely kept winning:
  rank correlation 0.06–0.27); the 27-setting grid and the KK dip / SMA trend self-tests are a quarterly research job.
- **Known differences from the research:** live prices are split-adjusted only (research also dividend-adjusted, ≤ ~2 %
  on long ratios); `rs_rank` comes from `market_leaders` (ties and the ≥ 300-session rule differ slightly); the first
  RSI dips after the live history began (Jul–Aug 2025) lack a 200-day slope and use the training median, as the research
  does for missing values.

### ADR-101 · The landing page's video is drawn from code, from real past signals
**Date** 2026-12-24 · **Status** accepted · **Supersedes** ADR-074 (its video was taken down by ADR-097)
- **Context:** the page had no picture of the app moving since the old video went, because that one drew the averages behind the signals.
- **Decision:** `web/scripts/tour/film.html` sets the whole picture for any second; `render.mjs` photographs all 900 frames in Chrome and encodes them.
  Same fonts, colours and figures as the site, 1080p, two shapes (16:9, and 4:5 for phones). It is remade with one command.
- **What it may show:** a loss before a gain, both real and both in the trade log next to it; no indicator, average or rule condition; QuantGrowth only as
  a made-up illustration with no result, because its data is confidential and a rising total would read as a promise.
- **Trade-offs:** the log is a photograph from 24 Dec 2026 and the Titan prices are a copy (`titan-2026.json`), so neither follows later changes; the
  film is light in dark mode too. ffmpeg is not a dependency: pass `FFMPEG`.
- **Rejected:** 21st's video editor again (720p, other fonts, its own shadows and colour ramp); an animation in the page (heavier, and it can't be shared).

### ADR-100 · QuantGrowth's signal chart: one stock's prices reach the browser
**Date** 2026-12-23 · **Status** accepted · **Changes** ADR-096 ("the browser never receives prices")
- **Context:** the owner asked for a chart like the Markets page's, showing when each signal came for a chosen stock. A price chart cannot be drawn
  without its prices.
- **Decision:** `POST /api/wealth/chart` sends one stock, only between the plan's dates: the site's own daily candles where it has them (members see
  those on the stock's page anyway) and closing prices before that. Opens, volumes, other stocks and dates outside the plan stay on the server. Its
  own limit, 60 charts in 10 minutes per member.
- **One scale:** closes are divided by later bonuses and splits, then scaled to meet the first candle, because the candles also carry demergers and
  rights issues. Candles are used only when both sources keep one ratio over their newest 20 shared days.
- **Known limit:** a demerger before the first candle shows as a one-day fall; the chart names the day (`steps`).

### ADR-099 · QuantGrowth's nightly feed: Yahoo's figures, NSE's list as the second opinion
**Date** 2026-12-23 · **Status** accepted, nightly since 23 Dec · **Builds on** ADR-096
- **Decision:** `pipelines/wealth/feed.py` starts from the kit's last day on every run, so a figure Yahoo corrects later is corrected here. Yahoo's
  prices are turned back into traded prices (later splits undone), because the page spends real rupees. The kit's own days never change.
- **New opens and closes are NSE's own** (its daily files). Yahoo rewrites the days before a split on the day it happens (BOSCHLTD, 23 Dec) and scales them for a
  rights issue without saying so (OLAELEC); it has no weekend sessions. With NSE's files out of reach nothing is stored.
- NSE's corporate actions list is compared for every stock since 2015. A disagreement is a note on the stock and a line in the log; Yahoo's (or the
  kit's) figure stays in use. An ex-date the kit already announced is not paid twice.
- **It makes no signals.** The kit says a new one must come from the owner; `--signals` takes a file. The page shows the day signals end.
- **Not modelled:** demergers and rights issues. The parent's fall is counted and the new company's shares are not, so a stock like SIEMENS or VEDL
  looks worse than it was; the page notes it on the stock.

### ADR-098 · NSE's own daily files repair what Yahoo gets wrong
**Date** 2026-12-23 · **Status** accepted, live since 23 Dec · **Changes** the "never used to correct a price" rule in `nse_check.py`
- **Context:** someone rebuilding the rules on TradingView must get our signals. Rebuilt from the rule document on NSE's files, 404 of 3,295 stored
  Trend Strength signals were a day or more off. The rules' code was right; the prices were not: seven special sessions missing (1 Feb and 8 Nov 2026
  among them), rights issues and demergers unadjusted (ADANIENT, SIEMENS, VEDL …), and 63 real spikes set aside by the price guard.
- **Decision:** a missing session, a wrong bar or a wrong adjustment is repaired from NSE's published file, kept in `candle_overrides`
  (source `nse`). Rights use the standard formula and demergers NSE's opening price ÷ the previous close. TradingView's charts agree on rights;
  on demergers it uses its own factor for some stocks (SIEMENS 0.519, ours 0.497), so a 200-day average there can differ slightly for months.
- After the live repair the same check finds no difference: 3,424 Trend Strength, 4,793 Trend Acceleration, 43 Momentum Revival and 136
  Structural Momentum signals.

### ADR-097 · How the rules work is private
**Date** 2026-12-23 · **Status** accepted, live since 23 Dec · **Extends** ADR-085, ADR-090
- **Decision:** members and the public see a signal, its prices and its record, never what sets it off: not on a page, in a blog post, in an AI
  answer, in a notification, or in a row the browser can read. Platform admins still see everything.
- The blog compared our rules by name with well-known indicators, which gives them away, so all five posts were taken down; they are in git.
- **Not covered:** this repository is public and holds the rules. Rule keys such as `ma200_trend` still reach the browser; renaming is its own change.

### ADR-094 · The owner's revised rule text: a least-squares slope, and a smoothed monthly RSI
**Date** 2026-12-22 · **Status** accepted, live since 22 Dec · **Supersedes** the matching parts of ADR-086
- **Context:** the owner sent a revised signal document and asked for it "word by word".
- **Decision (migration 84):** "the 200-day average is flat or rising" is the sign of the ordinary least-squares slope of its latest 20
  values, the signal day included, >= 0 (was: today against 20 sessions back). Trend Strength and Trend Acceleration share it; for
  Trend Acceleration flat now counts. Structural Momentum = the 14-month average of the monthly RSI(14) crossing above 50
  (previous month <= 50, this month > 50; 29 finished months needed). Momentum Revival, exits and safety levels are unchanged.
- **Kept:** every Trend Strength signal is its own trade (ADR-089). The document still says "avoid duplicate short-term signals while
  active", as the first one did; the owner decided otherwise in December and has not withdrawn it.
- **Rounding:** a slope within a billionth of the average counts as flat, in the SQL and in the checker alike.
- **Checked:** SQL = checker on the fixtures (tests 42, 45, 49); a third, plain-Python calculation gives the same signals on the live
  candles of all 481 of the 500 largest that have enough history.
- **What it does (20 years, 300 largest of each year, after costs):** Trend Strength 12,878 signals (was 12,731), 3.0 in 100 closed trades
  positive (same), -7.92 % average (was -7.99). Trend Acceleration 18,150 trades (was 18,217 on the same footing), +1.65 % (same).
  Structural Momentum 648 signals (was 2,840), one year later 61 in 100 higher (was 63), +24.4 % on average (was +27.0).
  Rarer, better after one to six months, not after a year.

### ADR-096 · Wealth Creation's page: the owner's data stays on the server, in Storage, behind a switch
**Date:** 22 Dec 2026 · **Status:** accepted, live for platform admins since 22 Dec, for every member since 23 Dec; named QuantGrowth since ADR-097 · **Builds on** ADR-095, ADR-086

- **The simulation runs on the server.** The kit is confidential and may not be shipped to clients, so the browser never receives prices or
  the signal list as data, only one run's results. A run counter per member (60 in 10 minutes) keeps an account from copying the history.
  Signals shown in a result are still visible to whoever may open the page: that is the page's purpose, and the owner's call.
- **Files in a private Storage bucket, not tables.** The database is at its plan's size limit; the data is read whole per stock and never
  queried. The bucket has no policy at all, so only the service role reads it. Each delivery is its own snapshot folder and the
  pointer is written last, so a run always uses one complete delivery. Adjusted prices are not stored, only each signal's results.
- **Hidden until switched on** (`public.page_settings`, same rules as `rule_settings`): platform admins preview it first.
- **Prices end where the owner's delivery ends** and the page says so. Mixing in our own closes was rejected: they are adjusted, and the
  ledger needs the prices actually paid.
- **Tests use two made-up companies** (`web/src/lib/wealth-fixture.ts`, `WEALTH_DATA_DIR`, ignored on Vercel), never the owner's data.

### ADR-095 · Wealth Creation: the owner's portfolio simulator, matched to their developer kit
**Date** 2026-12-22 · **Status** engine built, no page yet
- **Context:** a separate document specifies a monthly-investment simulator that takes its buy signals from the owner's own feed. It
  excludes the signal formula on purpose, so the app never asks for it or guesses it.
- **Decision:** a pure function (`web/src/lib/wealth-sim.ts`), no database. The kit is confidential: it is git-ignored and nothing of it
  is in the repository.
- **Checked against the kit's own code:** 71 of 72 portfolios equal to the paisa, over 304,770 days. In the 72nd, 71,192 / 161.80 is exactly
  440 shares; the kit buys 439 because of binary rounding. Ours keeps 440 (final value differs by Rs 32.40).

### ADR-093 · A stock's headlines are read from the stock's links, not by walking the feed
**Date** 2026-12-22 · **Status** accepted
- **Context:** `getNews` walked the feed newest-first until enough headlines matched. 2,592 of 3,296 stocks have fewer than 12
  headlines, so their pages read all 54,000 articles: 3.2 s and 158,284 pages for RECLTD.
- **Decision:** up to 10 stocks are read from `news_article_symbols` (same rows; 8 ms and 25 pages for RECLTD). More stocks, or
  repeats that use up the read, still use the feed.
- **Consequences:** no database change. Any read can still stall for 1–2 s now and then on the small database server.

### ADR-092 · Value scores are stored; the chart shows only the signal; the database stays on Supabase
**Date** 2026-12-22 · **Status** accepted (changes ADR-078's once-per-read value check, ADR-084's card placement)
- **Context:** every page read the value check of all companies to show a price, flushing the small server's memory, so other
  reads came from disk (seconds, sometimes the 8 s limit). The owner also found too much written on the chart and pages.
- **Decision:** `market_value_scores` holds the two columns, refreshed by the database every 30 minutes; up to 30 minutes of
  lag after a load is fine for a yearly-figures score. The chart carries only Bullish/Bearish and a count; details wait in
  one closed bar and in the Trade logs rows. Moving off Supabase was weighed (own server: ~0.8–1 GB with 20 years) and
  declined by the owner.
- **Consequences:** the database is 524 MB; the free plan's cap is 500 MB.

### ADR-091 · The monthly history takes its scale from the candles, not from a file
**Date** 2026-12-22 · **Status** accepted (changes ADR-088's loader and ADR-089's split step)
- **Context:** a split rescales the candles, and the pre-candle monthly history must follow. Reloading it needs the owner's
  data file, which GitHub doesn't have; and the retention trims old candles while the history stopped at May 2023.
- **Decision:** `svc_sync_monthly_history` (migration 82) stores the first six completed candle months next to the older
  ones. Their ratio to the same months' candles is the rescale; after it the ratio is 1, so nightly repeats are safe and a
  run that died half-way is put right by the next. Trimmed months are already stored.
- **Alternatives rejected:** multiplying by the recorded split factor (the same split is seen ~20 times, and its date is
  not when the candles changed); committing the data file (licensed data, public repository).
- **Consequences:** the loader is a one-off tool on the owner's machine and calls the sync after a load.

### ADR-090 · The browser never receives rule keys; public copy names live rules only
**Date** 2026-12-21 · **Status** accepted (extends ADR-085)
- **Decision:** internal keys (`ma200_trend`, `supertrend_breakout`…) name the technique, so public pages get display
  slugs mapped on the server; public copy (method, `llms.txt`, blog, landing) describes the live rules only, with records
  from one source (`lib/method-rules.ts` over `strong-trend.ts`). Old `?strategy=` slugs stay as aliases.

### ADR-089 · Trend Strength follows every signal on its own
**Date** 2026-12-21 · **Status** accepted (changes ADR-086's one-trade-at-a-time for Trend Strength)
- **Context:** the owner compared with TradingView, which draws every crossing; we skipped new Trend Strength signals
  while an earlier one on the same stock was open (HDFCBANK 22 crossings vs our 2).
- **Decision:** migration 81: every fresh signal stands alone with its own safety level and exit; exits carry
  `payload.entry_day` and everything pairs by it. Trend Acceleration keeps its form (flips alternate, so nothing changes).
  Rules never block each other; they never did.
- **Consequences:** overlapping open trades on one stock; the 20-year record changes (3.0 % of closed trades made money):
  the un-trailed entry-day swing low closes only losers while winners stay open. Changing that exit is the owner's call.

### ADR-088 · Stitched 20-year monthly warm-up history, 2007–2026 empirical records, and chart/trade-log parity
**Date** 2026-12-18 · **Status** accepted (extends ADR-086, ADR-087)
- **Context:** Daily `market_candles` only begin in June 2023 (~870 bars / ~42 months), so `Structural Momentum` (`sma_trend` — Monthly RSI 14 crossing 50) agreed with a 20-year TradingView chart only ~33% of the time at 760 bars and ~72% at 1,250 bars (reaching 100.0% at 2,500+ bars). Separately, evaluating the four rewritten ADR-086 rules across the owner's 20-year Accord dataset (`2006–Aug 2026`, 500 companies) provided verified numbers to replace `NOT_TESTED_YET`, and inspection on `TCS` / `RECLTD` revealed chart auto-range and proximity-dedupe bugs hiding historical signals shown in `Trade logs`.
- **Decision:**
  1. **Pre-candle monthly warm-up (`migration 80`):** store pre-`market_candles` month-end closes in `private.market_monthly_history` (`svc_put_monthly_history` / `svc_get_monthly_history`, service-role only) rather than backfilling 20 years of daily candles (~5 MB vs GBs). `pipelines/eod/load_monthly_history.py` drops the `2010-02-06` Saturday spike and rescales pre-candle series by `live[min_ym] / accord[min_ym]` so split/demerger adjustments (`TECHM`, `SIEMENS`, `RELIANCE`, `ITC`) never inject phantom seam drops. Both `private.refresh_sma_trend` and `verify_signals.py` prepend those months strictly `< min(candle_months)` for Wilder RSI warm-up and emit/verify signals only in completed candle-backed months (`801 ok`, `17 data_suspect`, `0 mismatch`).
  2. **20-year PIT-top-300 records published honestly:** `public.rule_expectations`, `strong-trend.ts`, `head-start-data.ts`, `head-start.tsx`, `rule-health.tsx`, `signals/page.tsx`, `method/page.tsx`, and `(site)/page.tsx` publish verified `2007–Aug 2026` point-in-time top-300 results (disclosing surviving-500 dataset scope, `Trend Strength`'s 316 un-trailed open winners vs `-10.0%` closed-trade average and `+25.7%` 1-year average across all 1,671 signals, and 1-year forward outcomes for entry-only rules; `RuleHealthCard` omits closed-trade tracking on entry-only rules).
  3. **Chart vs Trade Logs alignment:** `PriceChart.chooseRule` fits from the earliest signal in stored candles (`show/total` badge when cropped), single-rule selection bypasses `"clean"` proximity suppression, `deduplicateChartSignals` groups in IST and preserves same-day opposite-direction pairs, `"See on chart"` resets `signalFilter` to `"all"`, and `tradeFor()` stops pairing across subsequent same-direction entries.

### ADR-087 · A signal reaches members only after an independent check agrees with it
**Date** 2026-12-18 · **Status** accepted
- **Context:** the owner found signals that didn't match the same indicators built on TradingView. The cause was our
  definitions (ADR-086), but nothing would have caught a future SQL bug, a bad candle or a shifted date before a member
  saw it or got a message.
- **Decision:** every live-rule signal carries `verify_status`. In the evening run, after the signals are made and before
  research and the notifier, `pipelines/eod/verify_signals.py --gate` recomputes each new signal from the candles with
  TradingView's formulas in Python (a second implementation, not the SQL) and checks the candles it needs (OHLC sanity,
  missing sessions, unexplained moves over 25 %, the newest bar against NSE). Agreement on rule, type, day and price
  (0.01 %) → `ok`; otherwise `mismatch` or `data_suspect` with a note. Members, the notifier, last-signal columns, notes
  and records read `ok` signals only; admins see all and review held-back ones in Strategies → Signal check. Any error
  marks nothing and skips the notifier (fail closed).
- **Alternatives rejected:** checking in SQL (the same logic checking itself); warning instead of holding back (a wrong
  signal would still go out).
- **Consequences:** a signal can't be shown before the gate has run; a gate outage means no messages that evening.
  `signal_watch` and `rule_expectations` are not gated (only hidden dip rules write the former).

### ADR-086 · Four rules on the owner's spec; any rule can be made live or hidden by a platform admin
**Date** 2026-12-18 · **Status** accepted (changes ADR-035/037/040/055/061 for these rules)
- **Context:** the owner's signal framework PDF defines four strategies; our SQL had drifted from them. The owner wants
  only those four in front of members, under our names, and a switch to bring rules in or out later.
- **Decision:** Bedrock = Trend Strength, Voyager = Trend Acceleration, Phoenix = Momentum Revival, Vanguard = Structural
  Momentum (monthly RSI 14 crossing 50), with the owner's choices for the PDF's open points: the 200-day average is
  compared with 20 sessions earlier, a swing low is a pivot with 2 bars each side, RSI length 14 (migration 77). Signals
  are stamped on the session that fired them, at its close; Bedrock and Voyager hold one trade at a time; Phoenix and
  Vanguard are entry only. `rule_settings` (migration 76) makes a rule live or hidden; hiding is enforced in the
  database (member read policies, notifier) and every member rule list; hidden rules keep computing for admins.
- **Alternatives rejected:** deleting the other rules (they may come back after testing); hiding only in the UI (the
  data and messages would still reach members).
- **Consequences:** the four rules have no tested record on their new definitions until re-tested (ideally on the
  owner's 20-year data); their old records are not shown. Past signals must be regenerated (`rebuild-rules.mjs --rules`).

### ADR-085 · The rules' logic stays on the server: no Pine Script, no rule recipes in public copy
**Date** 2026-12-17 · **Status** accepted (supersedes the Pine Script parts of earlier ADRs)
- **Context:** the signal rules are the product. The app offered TradingView Pine Scripts that reproduced each live rule
  bar by bar (stock page, Integrations, Backtest Lab, the Chrome extension), and the public method page and blog named
  each rule's technique and settings. Either was enough to rebuild the signals elsewhere.
- **Decision:** signals are computed only in the database (`private.refresh_*`) and reach members as results (Bullish /
  Bearish, dates, prices, tested records). Nothing the app serves contains a rule's conditions: no Pine Script or other
  code export of a rule, and public and member copy use the rule names and plain "why" lines (`lib/rules.ts`), never
  the technique, settings or exit rules. Tested results may be published as numbers. The extension ships no rule logic.
- **Alternatives rejected:** keeping Pine behind a paid plan (a script, once copied, can be shared freely); obfuscating
  the script (Pine is source code; it can't be hidden).
- **Consequences:** members who want our signals on their chart use the Chrome extension, which shows results only.
  The source repository holds every rule in SQL, research scripts and this log, so it must stay private for this to
  hold; earlier public copies (git history, installed extension 1.2.3 and older) can't be recalled.


### ADR-084 · Page data comes from server loaders; each trade shows its journey since the signal
**Date** 2026-12-16 · **Status** accepted (extends ADR-082)
- **Context:** the owner asked for frontend and backend kept apart and an efficient app, with the two reference PDFs
  (signal framework, UI developer reference) as the guide. Member pages queried Supabase inside `page.tsx` (133 reads
  across 42 app files), some one after another; the PDFs ask for each signal's "complete journey": signal price S, highest
  high H and lowest low L after it, current or exit price, distance below peak, days, benchmark (NIFTY 500) and the
  difference, frozen at exit for short-term trades.
- **Decision:** (1) a page's reads live in one server-only loader in `web/src/server/data/<page>.ts` that uses the caller's
  RLS client, runs independent reads in one `Promise.all` and selects only the columns used; `page.tsx` checks the session,
  calls the loader and renders. Done for the stock page, Signals, QuantsPulse Value, Overview and Markets; the rest move
  when next touched (ROADMAP). (2) `lib/trade-log.ts` adds `journey` to every trade row per the PDF's formulas, from the
  close on the bullish day, using only sessions after it, with NIFTY 500 closes as the benchmark; the rule's entry-based
  record (result, summary) is unchanged, so the journey is a reference view, not the trade result. The card shows it
  under the chart with "Peak upside is not realised profit." (3) `PageHeader` shows its one-sentence description; long
  text goes behind the "i" (`more`).
- **Alternatives rejected:** moving page reads into route handlers or a separate API service (an extra network hop for
  every page; server components already run on the server); computing the journey from the entry price (the PDF defines
  it from the signal close); caching market data across users (the cookie-bound client can't be cached, and a shared
  client would need the service role outside `privileged/`).
- **Consequences:** five pages keep one-line aliases where the markup read old variable names. Migrations 74 (SQL
  bullish/bearish wording) and 75 (Markets' P/E-under-3 guard) close two ADR-082 leftovers. The Signal Explorer and
  strategy dashboard from the PDFs need market-wide highs and lows in SQL and are in the ROADMAP.


### ADR-083 · Pulse Value figures: the currency that agrees with Yahoo, every company checked, demergers counted from their own first year
**Date** 2026-12-15 · **Status** accepted · amends ADR-070
- **Context:** the QuantsPulse Value list (ADR-082) sorts by widest margin first, which put broken figures on top.
  HCLTECH: Yahoo labels its statements USD (`financialCurrency`) but they are in rupees, so converting them stored EPS
  5,803 and book value/share 26,211 on a ₹1,521 share (P/E 0.3, Pulse Value ₹58,503). Converted companies also skipped
  ADR-070's check against Yahoo's own book value and trailing EPS, so nothing caught it. TMPV (Tata Motors Passenger
  Vehicles) keeps the old Tata Motors statements: FY2023–25 include the commercial vehicles business that left on
  14 Oct 2025, and FY2026 holds the Sep 2025 quarter's ₹76,170 cr profit from the split itself (EPS 223.7 on a ₹258 share,
  while Yahoo's last twelve months are a loss).
- **Decision:**
  - Statements labelled in another currency are read as they are or converted, whichever latest year is nearer
    Yahoo's own book value per share, else its trailing EPS (both in rupees for an NSE quote); with neither, whichever
    price-to-book is nearer 3. The two readings differ by the exchange rate (about 90× for USD), so the nearer one is
    clear. With nothing to judge by, the company is left out.
  - Every company's latest year gets that second opinion, converted or not. A profitable latest year is also not
    trusted when Yahoo's trailing twelve months are a loss: the far end of the existing 50 % EPS test.
  - A demerger (`DEMERGED` in `fundamentals.py`; TMPV from 14 Oct 2025) restarts the company's figures. A fiscal year
    counts only if it began on or after the ex-date (it ends at least a year later). Until there is one, the company
    has no Pulse Value. After, the stored years before it are deleted. Rejected: keeping the pre-demerger years
    (they describe a different company, and the growth and profit-every-year checks would compare the two). Also
    rejected: starting at the listing date (TMPV is the old listed company renamed, so its listing says nothing).
  - On a real run, a company the checks leave out loses its stored years, as INR companies already did. A failed fetch
    or a missing exchange rate leaves them alone. So does a missing reporting currency: it means Yahoo's company info
    didn't load (it turns requests away when busy), and reading the statements as rupees would store a USD reporter
    ~90× too small with nothing to check it against. The quote currency never stands in for it (INR for every NSE
    stock).
- **Consequences:** one-off gains are real figures and stay. A year carried by one quarter (a debt write-back, a stake
  sale: GAYAPROJ, KIRIINDUS, ASHOKA) still gives a Pulse Value far above the price, and a company with negative net
  worth still shows a P/E under 3. So a list sorted by margin still needs a guard against them (decided with ADR-082).
  Demergers are added by hand. Others are caught only when Yahoo's own figures disagree (VEDL and TMCV are left out
  on 15 Dec 2026).

### ADR-082 · Bullish and bearish, never buy or sell; a clean chart; Trade logs; one QuantsPulse Value page; Alerts hidden
**Date** 2026-12-15 · **Status** accepted (supersedes ADR-071 part 1; changes ADR-072's default and ADR-073's glance)
- **Context:** the owner asked for a calmer, more minimal app that doesn't sound like advice: no "buy", "sell" or
  "target" anywhere a member reads, no links to another charting site, a chart that starts empty, one place for a
  rule's past trades on a stock, and fewer pages (Alerts serves little; Research and the Value tab overlap).
- **Decision:**
  1. Signals are **Bullish** (a rule's entry) and **Bearish** (its exit), with ▲/▼ and colour (`lib/signal-words.ts`).
     Levels are **milestones** named for each rule (three names at +5/+10/+20 % from the entry); the old classic rules'
     R-based levels are **Pulse 1–3**. Stored data keeps its keys (`buy`/`exit`, `TARGET_1_HIT`): only words change.
  2. The stock page's chart is the **QuantsPulse chart**: our own lightweight-charts view only. The TradingView embed
     and the Charting Library view are removed (ADR-071 part 1). TradingView Lightweight Charts™ is credited in the
     public footer, as its licence asks.
  3. The chart opens with **no signals and no indicators**; a rule chosen on the chart or in the Trade logs shows on
     both (an in-memory store per symbol, so each visit opens clean).
  4. **Trade logs** replace the Signals Timeline, the Signal history tab and the Value tab: per rule, each trade's
     bullish and bearish days, result, highest and lowest after the entry, sessions, milestone and why it closed,
     worked out on the server from stored signals and candles (`lib/trade-log.ts`). "What usually happens next?" opens
     from a trade.
  5. **QuantsPulse Value** (`/app/research`) holds the research notes and the value check (ADR-070) together. Its
     list sorts by widest margin, so a P/E above 0 and under 3 (`LOW_PE`) stays out of it, with a footnote, and the
     company view says Pulse Value doesn't fit: such a year is a one-off gain, a company in trouble or bad figures,
     and Pulse Value assumes steady profits (ADR-083 fixed the bad figures it found).
  6. **Alerts is hidden**, not deleted: the route redirects, menus drop it, the stock page has no alert buttons, and
     copy no longer promises it. Members' alerts stay stored; an armed one still fires once and its notification opens
     the stock.
- **Alternatives rejected:** deleting alerts and their data (the owner may bring them back); renaming stored signal
  types (every query, the extension API and the SQL notifier read them); a "None" default stored per browser (a stored
  choice would bring signals back on the next visit, against "clean by default").
- **Consequences:** SQL-written notification and rule text still says "sold"/"exit" in places until a migration
  rewrites it; the public method and blog pages still describe buys and sells; the Backtest Lab (owner tool) keeps its
  BUY column. All three are in the ROADMAP.

### ADR-081 · A company that changes its NSE symbol keeps one record, under the new symbol
**Date** 2026-12-14 · **Status** accepted
- **Context:** Maharashtra Scooters became BAJAJNIV (Bajaj Nivesh) on 8 Dec 2026 (NSE's bhavcopy: MAHSCOOTER up to 7 Dec;
  BAJAJNIV's 8 Dec previous close is MAHSCOOTER's 7 Dec close). Yahoo serves the whole history under both tickers, so
  the universe sync kept MAHSCOOTER (3.5 years, 40 stored signals) and added BAJAJNIV as a new listing with the nine
  days Yahoo had when it first appeared. From 9 Dec the audit failed every run on the November days BAJAJNIV lacked.
  Re-fetching BAJAJNIV's history would have fixed the audit, but every rule would have replayed the company's past (a
  stock with no stored signal starts at session 0, ADR-043) and counted its 11 closed trades twice.
- **Decision:** migration 73 adds `private.move_symbol(old, new, exchange, note)`. The company's market data moves to the
  new symbol (where both have a row for the same key, the new ticker's is kept), so the rules continue after their last
  stored signal. The old symbol retires as TATAMOTORS did (inactive, a note, its successor), which the universe sync
  leaves alone and the watchlist, portfolio and stock pages already explain. Members' own rows are not moved: no member
  had either symbol. Applied once, MAHSCOOTER → BAJAJNIV; a rolled-back run on the live data moved 856 prices,
  40 signals and 742 leader rows, and kept the two Choice-repaired days.
- **Consequences:** a symbol change is noticed only when the audit fails on the new symbol (or a company shows twice);
  nothing reads NSE's list of symbol changes yet (ROADMAP). A change where members hold the old symbol also needs their
  holdings, trades, watchlists and alerts moved, which this function does not do.

### ADR-080 · The landing page's 3D piece shows the record: every closed trade, one tray per rule
**Date** 2026-12-11 · **Status** accepted
- **Context:** the owner wanted modern 3D motion. ADR-054 and ADR-057 allow 3D on the landing page where it explains
  something, and ADR-076 keeps `CloseScene` as the hero. Three directions from 21st.dev were offered (a field of the
  rules' trades, the money race in 3D, a skyline of NIFTY days); the owner picked the trade field.
- **Decision:** (1) it is a section, not the hero, and it opens "Built to be trusted."; (2) we draw it ourselves in SVG
  from a pure projection (`lib/trade-field.ts`), with no 3D library and no 21st code; (3) each rule gets its own tray,
  spaced so a loss hanging below a tray never reaches the tray in front. On one shared floor most losses hid behind
  the rule in front, which made the record look better than it is; (4) a column's height is its share of that rule's
  trades (the rules have 572 to 1,556 each), before costs, and the table under the figure gives every number;
  (5) the numbers are a generated snapshot (`npm run trade-field`), not a live read, because the landing page is
  prerendered and does not call the database. A rule with fewer than 30 closed trades is counted but not drawn;
  (6) motion is one growth as it comes into view and a turn toward the pointer. The growth is a CSS animation
  (`tf-rise`), because redrawing every shape in React on each frame dropped 7 frames on a 4×-slowed phone; in CSS it
  drops none. There is no growth with reduce motion or under test, and no turn on touch.
- **Consequences:** the snapshot ages until someone runs the script again (ROADMAP). When a rule is added or retired,
  the script's list and `RULE_KEYS` must agree, which a unit test checks.

### ADR-079 · Attempt limits in the app, browser locks on every response, packages checked against OSV
**Date** 2026-12-10 · **Status** accepted
- **Context:** a full security audit (database grants and policies, every route and action, packages, the live site
  from outside). The database held. Found: Next.js 16.3.8 with two critical remote-code advisories; no limit on
  sign-in, sign-up or email requests (Supabase Auth's per-address limits see only our server's address); no
  anti-framing or nosniff headers; unused write grants on views; the terms gate skipped by a sign-in link to any page
  but the dashboard. Dependabot is off and npm's audit service is blocked on the office network.
- **Decision:** (1) patch the packages and check them against OSV (`api.osv.dev`, public names and versions only)
  until Dependabot is on; (2) count attempts in Postgres (`private.rate_limits`, `svc_rate_limit_hit`, fixed window)
  per HMAC of the email and of the client address (`x-real-ip`, set by Vercel), and let the attempt through if the
  counter fails, since Supabase still has project-wide limits; (3) static headers in `next.config.ts`; the content
  policy covers framing, `base-uri`, `object-src` and `form-action` only; (4) the terms check runs once at sign-in,
  not in the `/app` layout, so pages keep their speed (ADR-078).
- **Not done, and why:** a nonce-based script policy (every inline script and JSON-LD block needs a nonce; its own
  change); pinning the extension's ID (the packaged extension has no `key`, so its ID differs per install); multi-factor
  sign-in and leaked-password checks (Supabase Auth settings: the owner's choice). On the ROADMAP.

### ADR-078 · Pages read only what they show; the value check is worked out once per read
**Date** 2026-12-07 · **Status** accepted
- **Context:** Dry Run took 2–3 s after a click and the stock page about 1 s. Timed on the live site (the server runs in
  `icn1` next to the database; one database round trip costs about 45 ms there) and query by query: Dry Run waited
  1.4 s on `market_snapshot`, which recomputed `market_valuation` for every matching stock when the planner expected
  one; the stock page and Dry Run read a year of rule health (316 kB, two reads in a row) to show the latest check.
- **Decision:** migration 71 makes `market_snapshot` compute the value check once per read (a materialized CTE, about
  40 ms; a single-stock read costs ~35 ms more, a filtered list 1.3 s less). Pages that show only each rule's latest
  health read `getLatestRuleHealth`; `getRuleHealth` (a year) stays for the Signals page, which draws the history.
- **Not changed:** prefetching the Markets rows on sight (ADR-037 found it queued the real click); a covering index or
  CLUSTER on `market_candles` (each stock's prices already sit on ~60 pages; a cold read is 56–76 ms).

### ADR-077 · Only the rules in use speak for a stock today; open trades are followed to their exit
**Date** 2026-12-07 · **Status** accepted
- **Context:** a data check on 7 Dec 2026 found three things. (1) Market Radar, the Overview, the Markets list and its
  Buy/Exit filter, the Watchlist and the extension showed a stock's newest signal from any rule, so stocks whose last
  signal came from a replaced rule (29–30 Oct) read "BUY Classic bounce (old rule)" as if it were today's research; the
  research note's Signals factor counted them too. (2) The six rules read only the 500 largest companies, so a stock that
  slipped below #500 kept its open trade "open" for good: seven trades, ATLANTAELE weeks past its safety stop. (3) TECHM's
  1:1 bonus (ex 30 Nov) re-scaled its prices, but its stored signals kept the old scale (entry ₹1,760 against a price of
  ₹914), because nothing rebuilds a stock's rule history after a split or bonus.
- **Decision:** (1) migration 68: `last_signal*` and the note read the seven rules in use only (`private.is_live_rule`);
  the Overview's signal list, Dry Run and the extension filter to `RULE_KEYS`. Replaced rules' signals stay stored and
  shown as history on the stock page and in the Signals page's "old rules" view. (2) migration 69: a stock outside the
  500 with an open trade of a rule is still read by that rule until the trade closes; no new buy there, so the tested
  universe is unchanged. (3) TECHM rebuilt with `rebuild-rules.mjs --symbols TECHM`; an automatic rebuild after each
  split or bonus is on the roadmap. (4) migration 70: the nightly candle trim also removes the price-guard flags
  (`candle_checks`) whose candle it trimmed; 42 were left over and the price audit failed on one.
- **Track records** stay one per rule (`strategy_scorecard`, `strategy_trade_summary`, `rule_health` group by strategy);
  the check found every rule's trades priced from its own stored candles except TECHM's ten.

### ADR-076 · The hero shows one evening after the close, instead of 3D product cards
**Date** 2026-12-07 · **Status** accepted
- **Context:** the owner asked for a hero like a 21st.dev "cold email" scene (a crowd walks past, a signal pops over one
  person, a line is typed, an email flies out and a reply comes back), made for QuantsPulse and our design system.
- **Decision:** an original scene of our own (`CloseScene`): NSE stock names drift past in two rows, a rule stops one
  and says why it fired in its own words (`ruleSentence`), the way out is typed under it, and later the closed trade
  comes back as the notice members get (wording from `STRONG_TREND_RESULTS` / `DIP_RESULTS`). Three examples (Bedrock,
  Recoil, Apex, one of them a safety stop hit). The names are real listings shown without prices; every pick is marked
  "Example" and the caption says so. One rAF loop writes transforms; React re-renders only between steps. It stops off
  screen, has a Pause button (WCAG 2.2.2), and with reduce motion, under test (`navigator.webdriver`) and in the server
  render it is the finished still frame. Tokens only; coral is the moving dot, as in the mark. The hero's line now
  says what the scene shows; the h1 is unchanged.
- **Alternatives rejected:** installing the original component (it loads images and fonts from someone else's storage,
  adds `motion`, and uses blurred gradient blobs and glows, which MASTER.md rules out); real signals from the database
  (a free public feed of member signals); fake prices on real stocks (false data).

### ADR-075 · The Overview in plain words: a sentence for the day, a radar list, the market in words
**Date** 2026-12-07 · **Status** accepted
- **Context:** the Overview spoke in ALL-CAPS labels and trader shorthand (A/D ratio, risk-off, OB/OS), showed ₹0.00
  three times to new members, and its radar table scrolled sideways on a phone.
- **Decision:** the same data, said plainly: the day in one sentence under the greeting; figures with sentence-case
  labels; an empty portfolio as one line with a link; Market Radar as one row per stock (`RadarList`), its RSI in
  words like the stock page; breadth as a sentence plus the rose/fell bar with ▲/▼. Inspired by 21st.dev "Market
  Watchlist" (ssych ui) and "Business Metrics Bar" (ShadcnSpace); built from our tokens, nothing installed.
- **Alternatives rejected:** a treemap of the market (colour-only meaning, unreadable on a phone); hiding the radar's
  signal and note on a phone (they are why the radar is there).

### ADR-074 · A short silent product tour on the landing page, made in 21st's video editor
**Date** 2026-12-07 · **Status** superseded by ADR-101
- **Context:** the landing page explained the Signals Chart and the stock page in words and drawings; visitors never saw
  the real screens working together.
- **Decision:** a 21-second, silent, 16:9 video built in 21st.dev's video editor from real screenshots (TCS chart and
  "At a glance"), brand colours, calm motion. Served from `web/public/video/` (2.1 MB, the index at the front so it
  streams). `ProductVideo` loads nothing until scrolled to (`preload="none"`), plays only while half visible, never
  with reduced motion, and has one play/pause button of our own (native controls put a black gradient over the
  poster). Silent, so no captions; a "What the video shows" list is the text alternative.
- **Limits:** the editor's renderer draws scene headings in a sans, not Playfair; the number and closing scenes have the
  blocks' soft shadows and a charcoal-to-coral ramp (a mild exception to MASTER.md, kept because they are calm). Export
  is 720p (1080p needs a paid 21st plan). Re-export and replace the file when the screens change.
- **Alternatives rejected:** autoplay on load (motion nobody asked for, data on phones); an embedded player from a
  video host (third-party cookies and scripts on the landing page); a GIF (larger and no pause).

### ADR-073 · The stock page's "At a glance": each answer with a small drawing of what it means
**Date** 2026-12-07 · **Status** accepted
- **Context:** five cards of ALL-CAPS labels and words; the numbers behind them (where the 200-day average is, where 30
  and 70 sit on RSI, the 52-week low and high) were not shown, so a beginner had to trust the word.
- **Decision (`components/market/at-a-glance.tsx`):** one hairline strip, sentence-case questions, the same five answers,
  each with a drawing: six months of price against the dashed 200-day average; RSI on a 0–100 track with the 30/70 zones
  shaded; the 52-week bar with its low and high; the rule's health chip and the research score inline. A phone shows one
  row per answer (words left, drawing right); from xl, five columns. Drawings use ink and `--sma-200` (as on the chart),
  never gain/loss colour; gain/loss stays on the answer with ▲/▼.
- **Inspired by** 21st.dev "Stats Band" (hairline grid, a small chart under each figure); built from our tokens, its
  count-up motion left out (no unprompted motion).
- **Alternatives rejected:** sparklines coloured green/red (colour-only meaning, and a falling 200-day average under a
  rising price would read as a contradiction); a horizontal scroll of cards on a phone (hides answers).

### ADR-072 · The Signals Chart's controls: two menus, a few tools and a key that is also the off switch
**Date** 2026-12-07 · **Status** accepted
- **Context:** after ADR-071 the chart had ~20 equal-weight buttons in four styles across two rows (on a phone about
  800 px before the chart), two different "Clean" buttons, and TradingView linked twice.
- **Decision:** one control bar (`price-chart.tsx` with `chart-controls.tsx`): **Signals** (a menu: All rules, each rule
  by brand name with its count, No signals; then Show all / ▲ Buys / ▼ Exits, "Merge signals close together", "Names
  on the chart"), **Indicators** (a menu that stays open while you tick: chart style, what sits on the price, what
  opens a panel below, each with a one-line plain hint and a swatch of how it is drawn), then Line, Replay, Table and
  the date range. Under the bar, a key lists what is drawn; clicking an entry hides it, and "Your lines (n)" clears
  your lines. On a phone the menus open as a sheet above the bottom bar.
- **Removed:** the "Plan / Strategy" row, the duplicate "TV Web" link (the header keeps "TradingView Web").
- **Alternatives rejected:** a horizontally scrolling chip row (hides choices on a phone); a settings drawer for
  everything (one more step for the common choice of rule).

### ADR-071 · Strategy logic on a TradingView chart: our signals as marks, not Pine; better studies on our own chart
**Date** 2026-12-04 · **Status** accepted; part 1 (the Charting Library view) superseded by ADR-082
- **Why:** the owner asked to show the rules' logic on the TradingView chart through Pine Script.
- **What is possible:** the free embed widget (`tradingview-widget.tsx`) shows TradingView's own data and can't load a
  script or take our signals. A Pine script would have to be published on TradingView, which puts the rules' logic in
  public view (against ADR-067), and it would draw TradingView's prices rather than ours.
- **Decision:** (1) TradingView's **Charting Library** (free, on approval, self-hosted): a JS datafeed
  (`lib/tv-datafeed.ts`) from the stock page's own candles and stored signals, with signals drawn as B/E marks under
  the brand names. The rules still run only on our server, and no Pine is involved. The library is offered only once its files are in
  `web/public/charting_library/` (gitignored; the licence forbids a public copy). (2) Our Signals Chart gets EMA 20,
  Bollinger Bands (20, 2), MACD (12, 26, 9) and RSI 14 panels (`lib/indicators.ts`) and per-browser price lines.
- **Limits:** the studies are drawing aids, never inputs to the rules. Until the library is installed and deployed, (1)
  does not appear. A deploy from git carries no library: it must be added in the deploy (PLAYBOOK §Q).

### ADR-070 · Pulse Value: Yahoo's yearly results for a research-only value check
**Date** 2026-12-02 · **Status** accepted
- **Why:** the owner wanted the value-investing method (price against intrinsic value, long-term business quality) in
  the product, under a platform name (members never see the method's author's name).
- **Decision:** yearly financials from Yahoo via yfinance (`pipelines/eod/fundamentals.py`, weekly) into
  `company_financials`; `market_valuation` works out Pulse Value = √(22.5 × EPS × book value per share), the margin of
  safety, seven checks (size, current ratio ≥ 2 except financials, profit every year, dividend every year, EPS growth,
  P/E ≤ 15, P/B ≤ 1.5 or P/E × P/B ≤ 22.5) and a strength grade (ROE, debt, free cash flow). Shown on the stock page
  and as a Markets filter, on every plan.
- **Limits:** Yahoo's terms are personal / non-commercial (ADR-026) and its figures are restated, not point-in-time,
  so the check makes no performance claim and is not a signal; a tested value rule needs NSE/BSE XBRL filings or a
  licensed feed (ROADMAP). Choice FinX has no fundamentals endpoint.

### ADR-069 · The landing page gets its own motion rules: depth, scroll motion and real product pieces
**Date** 2026-11-27 · **Status** accepted · amends ADR-054/057 for `/` only
- **Why:** the owner asked for a home page as smooth and engaging as Groww's, with 3D motion, short copy and no
  AI-generated look.
- **Decision:** `design-system/quantspulse/pages/landing.md` overrides MASTER's 150–200 ms rule for `/`: 500–700 ms
  entrances, CSS scroll-driven animations, pointer-led 3D on the hero, count-ups for marketing numbers. Every moving
  thing is a piece of the product (example signal card, the ₹1 lakh race from `SAME_MONEY`, a chart, the extension's
  bar); no gradients, glass, glow, blobs, particles, video or WebGL; no animation library; the page stays prerendered and
  everything stops with "reduce motion". The app itself keeps MASTER's rules.

### ADR-068 · "Am I too late?" answers with the stage and the same money against common indicators
**Date** 2026-11-27 · **Status** accepted · supersedes the table part of ADR-059's meter
- **Why:** the owner found the per-rule, per-band median table hard to read and silent on the USP: why follow a
  QuantsPulse signal rather than a normal indicator on another platform.
- **Research (decisions written before each run):** `research/strategies/head_start_plain.py` compared single trades
  by stage with three textbook indicators (golden cross 50/200, 20/50 crossover, RSI-30 bounce). No claim passed: the
  plain indicators hold far longer (median 162 / 41 / 69 sessions against our 10-60), so per-trade results are not a fair
  test. `portfolio_plain.py` puts every signal set through the same 10-slot portfolio (₹ in 10 equal slots, each year's
  300 most traded stocks, 0.5 % costs). The five trend rules beat all three indicators in both periods (2019-23 +48.7 %
  a year, worst fall -24.5 %; 2024-26 +18.5 %, -23.6 %); the two dip rules alone did not, so they are not claimed.
  Against the Nifty 50 there is no claim: in 2024-26 our worst fall was deeper (-23.6 % against -15.8 %).
- **Decision:** the meter shows the stage in one line, the tested answer ("not by itself": for most rules the average
  trade was higher the further the stock was above its 1-year low) and what ₹10 lakh became following our trend
  signals and each common indicator, both periods, with the method and worst falls behind an "i".

### ADR-067 · Brand names for the seven rules; members never see the technique
**Date** 2026-11-27 · **Status** accepted
- **Why:** the owner does not want members (or competitors) to infer the indicators behind the signals from their names
  or descriptions.
- **Decision:** members see Apex (strong_trend), Vanguard (sma_trend), Bedrock (ma200_trend), Phoenix (secular_trend),
  Voyager (supertrend_breakout), Recoil (rsi_dip) and Springboard (kk_dip); the replaced rules read "Classic crossover /
  bounce / breakout (old rule)". Names and plain reasons live in `lib/rules.ts` and `lib/format.ts`; the database names
  in `private.rule_label` (migration 66). Descriptions, tooltips, chart labels and the trade explainer say what the rule
  is for, never how it is computed; links use the brand slug (`?strategy=apex`). The chart no longer draws Bedrock's
  regression line, and the Pine script export (chart button, Integrations section) is off for members because it is
  each rule's code; `lib/pine-script.ts` stays for the owner.
- **Kept:** internal keys in the database, API and page data (renaming them would touch every table and history row);
  the admin console and research keep the real names. The public site's method page and blog still describe the rules:
  a separate decision for the owner.

### ADR-066 · Choice FinX as a second source to check and repair our Yahoo prices (not the feed)
**Date** 2026-11-27 · **Status** accepted
- **Context:** the owner set up Choice FinX market data (broker API, `iron_Condors` engine) and asked whether it is a
  better source than Yahoo (ADR-026). Compared on 905 stocks and every stored day: closes identical on 97.8 % of
  459,000 stock-days, volumes identical; every difference checked against NSE's bhavcopy sided with Choice on the
  prices of the day. But Choice leaves some splits and every demerger unadjusted, adjusted CONCOR's 2025 bonus twice,
  has only weeks of history for ~2 % of stocks (a new token after a series change), truncates some prices by a paisa,
  only answers from the IP its key is bound to (not Vercel or GitHub Actions), allows one session per account (a
  pipeline login would end the iron_Condors engine's session), and serving it to other users may need exchange
  vendor empanelment.
- **Decision (owner: "Yes, repair them"):** keep Yahoo as the feed with our own corporate-action adjustment, and use
  Choice from the owner's machine, through the engine's stored session (never a new login), to find and repair bad
  bars: placeholders, short wrong runs between agreeing stretches, wrong open/high/low; scaled to our adjustment; with
  a backup and a rollback. Done once on 27 Nov 2026 (CHANGELOG).
- **Rejected:** switching the feed to Choice (adjustments inconsistent, IP-bound, one session, licensing); copying
  Choice's history wholesale (it would undo our split adjustment and import its double-adjusted stretches).
- **Guard (migration 65, owner: "Yes, add the guard"):** the repaired bars are kept in `candle_overrides` and a trigger
  on `market_candles` stores them whatever any writer sends for that day (Yahoo's copy on the nightly re-fetch, a long
  backfill, `eod-sync.ts`), divided by splits recorded in `corporate_actions` after the repair; a reloaded history gets
  them back (`svc_restore_candle_overrides`); Yahoo's flat, zero-volume placeholders are never stored; the audit checks a
  repaired day against its override. Rejected: a list of repaired days in the repo (Choice-derived prices in git, and
  only eod.py would read it).
- **Limits:** a break `repair_series` fixes itself (a demerger Yahoo doesn't report) after the repair is not applied
  to an override; an override outlives a later Yahoo correction of the same day (remove it with `overrides.py
  --remove`). A stock that genuinely did not trade has no bar for that day (as on NSE and Choice), not a flat copy.

### ADR-065 · The owner's two strategy records, stored as they are in the admin console (no live signals)
**Date** 2026-11-26 · **Status** accepted
- **Context:** the owner brought two result files to add: *Monthly Breakout* (724 trades in 360 stocks, 2009–2026: buy at
  a Monday open, a stop 20 % below checked on the month's last close and sold at the next open, "success" = the high
  touching +20 % first, no target sale) and *Cycle Analysis* (a portfolio: Rs 1 lakh at the next open on every BUY_3 /
  BUY_1 / "BUY 50+200" signal in 468 stocks, never sold, dividends back into the same stock, XIRR 23.82 %). Neither file
  states its entry rule. The review (26 Nov 2026) found the arithmetic right and most prices matching Yahoo, a few data
  errors (Wipro's 2024 bonus, Berger Paints' 2015 split and Patanjali's 2019 restructuring missing; two Rs 6.40 buys one
  share short), and no edge: random Monday buys in the same stocks and years made money more often (57 % vs 50 %), and
  the portfolio's buys on random dates made 23.2–24.0 % a year (Nifty 500, same money: about 12.3 %). The closest simple
  entry rule (a weekly close above the previous month's high) gives about 100 times the file's buys, so the rule could
  not be rebuilt.
- **Decision (owner: "Build them as they are"):** store both records exactly as given (migration 64:
  `owner_strategies`, `owner_strategy_items`; RLS on, no policies, service role only) with the file's own totals and
  assumptions, the review's findings and yardsticks, and the per-stock problems the loader finds
  (`research/strategies/load_owner_strategies.py`). Show them in the admin console (*Owner strategies* tab), priced at
  today's close: Monthly Breakout's trades still held in the file are carried on with the stored month-end closes after
  the file's date (the same stop rule) and a held trade's result is today's close; Cycle Analysis is valued at today's
  closes (splits since the file applied) with the file's cash and dividends due, and its XIRR recomputed from every
  Rs 1 lakh put in (the method reproduces the file's 23.82 % exactly). The page says plainly that neither strategy makes
  new signals and why.
- **Rejected:** guessing an entry rule and running it as an eighth live rule (it would not be the owner's strategy, and
  the copy would not be true); showing the records to members before the owner decides (financial-research copy shown to
  users must be true and tested; ask before going live).
- **Limits:** no new buys until the owner gives the entry rules. Dividends after the file's date are not added. Stopped
  trades use the file's own loss (the month-end close below the stop), as the file does. HEG Ltd. has no NSE symbol here,
  so it keeps the file's price. The vendor codes are matched to NSE symbols by company name (467 of 468; checked against
  the review's map, plus nine names by hand).

### ADR-064 · The admin console streams its tabs, filters Signals in the browser and keeps its counts 60 seconds
**Date** 2026-11-19 · **Status** accepted (amends ADR-063: filters are no longer GET form posts)
- **Context:** each console tab and each Signals filter took 2–3 s: filters reloaded the page, a tab showed nothing until
  all of its data was read, the header read the whole database inventory on every tab, and the admin check ran 3 times.
- **Decision:**
  - Signals: the last ten sessions (a few hundred rows) are sent once; sessions and filters are applied in the browser
    and written to the URL with `history.replaceState`, so shared links still open the same view.
  - Every tab streams behind a `Suspense` skeleton keyed by tab; the shell needs one quick round trip. The clicked tab
    lights up at once and shows `useLinkStatus` pending.
  - Aggregate counts (inventory, platform stats) are cached 60 s with `unstable_cache` (tag `admin-counts`), after the
    admin check, which is never cached across requests; admin actions clear the tag with `updateTag`.
- **Rejected:** turning on Cache Components (`use cache`) app-wide for two admin reads; client-side fetching of the
  tabs (the server already holds the session and the service role); one SQL function for all counts (the database time
  is under 10 ms; the cost was round trips and waiting).
- **Still true:** a count on the console can be up to a minute old unless an admin action just ran.

### ADR-063 · Admin "Signals after the close": the seven rules' picks per session, read with the admin's own sign-in
**Date** 2026-11-19 · **Status** accepted
- **Context:** the Signals page shows a member's own stocks (or the newest 200 signals across all of them) and mixes
  sessions; the owner wanted to see, after each evening's run, every stock each rule picked on that close, counted per
  rule, and filter them.
- **Decision:**
  - A tab in the platform console (`/admin?tab=signals`), one session at a time (the last ten sessions = NIFTY candle
    days). A session's rows are its `trading_signals` buys and exits of the seven rules plus, for the latest close only,
    the dip-buy levels in `signal_watch` (they are rebuilt each run and not kept).
  - "What the rule does next" follows the tested plans: trend rules buy at the next open; a dip rule buys the next
    session only if the price trades at its level; a dip rule's stored buy is that fill.
  - The rules have run on a close once `market_weather` has that day (same run); until then the tab shows the last
    close they ran on and says the newest is pending.
  - Reads use the admin's own JWT: these are market tables every member may read, so the service role is not needed
    and nobody's watchlists or holdings are touched (golden rule 3).
  - Filters are plain GET parameters (works without JavaScript, links can be shared between admins).
- **Rejected:** a new table or view of "tomorrow's buys" (the stored signals already say it); showing it to members
  (signals are research, and the Signals page already covers their stocks).
- **Still true:** it lists what the rules did, not what will happen; many dip-buy levels are never reached.

### ADR-062 · News for every listed company: strict name matching, a fair search queue, a refresh on page view
**Date** 2026-11-19 · **Status** accepted (supersedes the News line of ADR-027)
- **Context:** ADR-027 matched headlines by name only for the 500 largest and left the rest to curated aliases and a
  per-company search. The search reached ~25 companies a day (retired symbols blocked the front of the queue; GitHub's
  schedule fires ~5 times a day, not 30), so 7 % of smaller companies had any news in 14 days and their research notes
  had no news factor.
- **Decision:**
  - Every listed company is matched by name, more strictly than the 500 largest: full name (any case); a one-word name
    only in its own capitals and not in a published common-word list; a shorter form only in its own capitals and only
    when no other listed company shares it or has it as a name; no tickers. Measured on 30 days of stored headlines
    before shipping: 2.4x the companies, and the links it drops were wrong before.
  - Quote, chart and machine-written price pages are not stored (`isQuotePage`).
  - `svc_claim_news_search` hands out the next stocks and stamps them in one statement: watched or held stocks first
    once 6 hours old, then never-searched, larger first; equity and SME only. It reads watchlists and holdings across
    users only to order the queue and returns symbols, never who holds them (service role only).
  - A stock page with no headline in 6 hours searches that stock in `after()`. The claim keeps this to one request per
    stock per 6 hours and none while 30 searches ran in the last minute.
- **Rejected:** a pg_cron job calling the news endpoint (needs the cron secret in the database); searching before the
  page renders (adds seconds to every stock page); keeping the 500-company limit and curating aliases for ~3,000
  companies by hand.
- **Still true:** headlines that call a small company by a nickname not in its listed name are only found by search or
  an alias; one-word names that are everyday words (`COMMON_ONE_WORD`) need an alias.

### ADR-061 · SuperTrend breakout: the owner's AmiBroker rule, added after it failed the house check
**Date** 2026-11-18 · **Status** accepted
- **Context:** the owner brought an AmiBroker rule: the 25-day linear-regression slope of the 195-day average above 0;
  SuperTrend (ATR 10, x3) turning up is the setup; a close at or above the setup day's high + 0.05 before SuperTrend
  turns down confirms; buy at the next open; sell at the next open after SuperTrend turns down; no stop or target.
- **Test** (the house method, owner's parameters unchanged): per trade it matched a random day with SuperTrend up and the
  same exit (2019-23 +8.3 % vs +8.1 %; 2024-26 +0.65 % vs +0.56 %); in 10 slots 2024-26 made 4.5 % a year against 7.4 % for
  random entries and 15.5 % for the live trend rules. Four pre-written changes (a safety stop, the 60-session plan, the
  200-day exit, leaders only) failed too. Stock by stock 2024-26: 41 % of stocks made money, profit factor 1.14. The
  owner's formula, ported line by line (`ab_check.py`), gives the same trades as the test (99.7 %).
- **Decision (owner: "Add it anyway"):** a seventh live rule, `supertrend_breakout`, exactly as the formula (migration
  62), on the 500 largest, with its own exit: no safety stop, no time limit. The record shown is the exact rule's
  (`record_supertrend.py`), with the weak 2024-26 numbers, the random-day yardstick and the sentence that it did not pass
  the check the other rules passed. Messages to holders are off by default. The Stay-in Plan is not offered after its
  buys (it was tested on the other four trend rules).
- **Limits:** the exit is recorded on the sale day (the open after the down close), so a holder's message comes that
  evening, not the evening before. With no stop, a trade can fall far before SuperTrend turns down. Signals start on
  2 May 2024 in the app (the stored prices). Research prices are dividend-adjusted, live prices split-adjusted only.

### ADR-060 · Stay-in Plan: an optional 200-day exit for trend-rule buys, with an off-by-default message
**Date** 2026-11-17 · **Status** accepted
- **Context:** the owner's motive is to stay in a trend from Rs 200 to Rs 400 rather than sell at Rs 230. The four trend
  rules sell at a safety stop or on the 60th session.
- **Test** (`research/strategies/stay_in.py`, written before the run): the four trend rules' buys pooled (each year's 300
  most traded), a 10-slot portfolio, 0.5 % costs; the same safety stop in every variant. Variants: a 3 x ATR and a
  5 x ATR chandelier stop, and the first close below the 200-day average. Rule: choose on 2019-07..2023-12 the best CAGR
  whose worst fall is within 5 points of the plan's; it passes if 2024-01..2026-10 has CAGR >= the plan's and a worst
  fall within 5 points. Result: 5 x ATR was best (36.8 %) but fell 33.7 % (too deep); the 200-day exit was chosen
  (30.5 % vs 24.2 %, worst fall -22.8 % vs -27.9 %) and **passed** the check (19.6 % vs 15.5 %, -25.2 % vs -22.4 %).
  Caveats shown with it: 74 portfolio trades in 2024-26, part of the gain in positions still open in October 2026, and
  only ~26 % of its trades made money (a few long winners carry it).
- **Decision (owner: "optional plan + alert"):** the rules' own plans and records are unchanged. The stock page shows a
  Stay-in Plan card for the latest trend-rule buy (`lib/stay-in.ts` `stayInState`, also after the rule's 60-session
  trade has closed): running or ended, the 200-day line and the stop, the tested record and its caveats. Holders can
  turn on a message in Settings (`notification_prefs.stay_in`, off by default); `private.run_eod_notifier` sends it once
  per buy (`notification_ledger` 'stay_in') on the first close below the 200-day average after the buy, or the stop if
  reached first, reading `private.trusted_candles`. Plan key `stay_in` on Pro and Pro Plus (migration 61).
- **Limits:** tested on trend-rule entries only, so it is offered only after a trend-rule buy, not for any holding. The
  card reads stored candles and the notifier trusted candles, so a day the price guard sets aside can differ.

### ADR-059 · Two paid features: "Am I too late?" and "Your trading habits"
**Date** 2026-11-17 · **Status** accepted
- **Context:** the owner asked for exclusive features to sell, around the motive "be in a long trend at Rs 200, not after
  the breakout at Rs 400", and chose a Head-start meter, a Behaviour mirror and (last) a Stay-in Plan.
- **The meter, tested first** (`research/strategies/head_start.py`, written before the run): the six rules' closed trades
  2019-07..2026-10 (each year's 300 most traded, own plans, 0.5 % costs), staged by where the signal close sat in its
  252-session range. Pre-set check: the top quarter against the bottom half, 1.5 points apart in both periods. All six:
  **little difference**. Measured by how far above the 1-year low instead (descriptive, shown by period): stocks more
  than double their low did better for the dip rules in both periods (RSI dip 72 % winners vs 54 % under 25 %); for the
  trend rules the periods disagree; SMA 20/50 trend's few low-stage trades did better. So being nearer the low did not
  make the trades better, and the meter does not say "early is better".
- **Decision:** the meter is "Am I too late?" on the stock page (`lib/head-start.ts`, numbers generated into
  `lib/head-start-data.ts` by `head_start.py --ts`): the price against its 1-year low and range, then each rule's trades
  from the same band, median per period next to the rule's own median ("better / about the same / worse", within 1 point
  = same, fewer than 30 trades = too few), and one sentence naming only rules that were steady in both periods.
- **The mirror** (`lib/behaviour-mirror.ts`, `/app/portfolio/mirror`): four habits from the user's own lots and sales,
  each fixed before any account was read: days kept for winners vs losers; the stock 60 sessions after each sale (in
  today's shares); purchases after a 10 %+ rise in the 20 sessions before, against the others; average win and loss and
  the share of winning rupees the three largest losses took back. At least 5 trades (3 a side) or it says too few.
  Descriptions of the past only; it reads existing RLS rows and adds no table.
- **Plans:** new keys `head_start` and `behaviour_mirror` (migration 60) on Pro and Pro Plus, which carry the same
  features today; the owner may move them to Pro Plus.

### ADR-058 · Public pages are prerendered: theme and sign-in move to the browser
**Date** 2026-11-16 · **Status** accepted
- **Context:** every public page rendered per request: the root layout read the `qp_theme` cookie, the site layout
  and the home page asked Supabase whether the visitor was signed in, and /pricing read `plans` with cookies. A cold
  serverless start on each visit slowed the first byte that search engines measure.
- **Decision:** the root layout reads nothing from the request. `THEME_SCRIPT` (`lib/theme.ts`, inline in `<head>`)
  puts the cookie's theme on `<html>` before the first paint (`suppressHydrationWarning`; `ThemeSync` re-applies it
  after hydration). The few signed-in differences on public pages are client islands (`AccountButtons`,
  `SessionButtonLink`, `useSignedIn`): the HTML shows the signed-out state, which is what crawlers should see, and the
  island swaps after hydration without moving anything. `useSignedIn` only checks that the Supabase session cookie
  exists; it is a hint, never an access check (`/app` stays guarded by the proxy and `requireSession`). /pricing reads
  `plans` through `supabasePublic()` (publishable key, no cookies, anon under RLS) and revalidates hourly, with
  `FALLBACK_PLANS` on failure. `/?deleted=1` is read in the browser (`DeletedBanner`).
- **Result:** `/`, `/about`, `/method`, `/chrome-extension`, `/faq`, `/blog`, every `/blog/<slug>`, `/llms.txt`,
  `/sitemap.xml` and the legal pages are prerendered; /pricing is ISR (1 h).

### ADR-057 · 3D depth and motion where they explain something; an About page; NSE as a second opinion on prices
**Date** 2026-11-16 · **Status** accepted (builds on ADR-054/056)
- **Landing:** a "What every signal is made of" section (`SignalLayers`): four planes in CSS 3D (price, rule, plan,
  record) that lift apart on a scroll-driven `view()` timeline. The base CSS is the lifted stack, so browsers without
  scroll timelines and "reduce motion" show a finished still. Transforms only; no text fades (axe samples contrast
  mid-animation). The Method page's rule cards tilt like the other public cards.
- **Signed-in app:** design rule 16 still applies (no glass, no 3D). Motion is functional and short: each section
  glides in 8 px (`app/app/template.tsx`, fill `backwards` so no transform is left on the wrapper), the desktop
  sidebar's highlight slides between items, the first 12 rows of the main tables settle once, and every section has a
  page-shaped loading skeleton so a slow page answers at once. Nothing loops; numbers never tween.
- **About page** (`/about`): how every rule is tested (stocks, years, costs, design vs check years, yardsticks, losing
  trades kept), where prices come from, and what QuantsPulse does not do; `AboutPage` JSON-LD. The research byline
  stays "QuantsPulse Research" until the owner names a person.
- **NSE second opinion:** NSE runs public MCP servers over its own bhavcopy (`mcp.nseindia.in`, no key). Verified from
  GitHub Actions on 14 and 16 Nov 2026 (the office network blocks the host): about 0.4–0.6 s an answer;
  `get_corporate_actions` was failing on NSE's side both days. Its terms say "for educational and research purposes
  only", so it is used ONLY to check our own stored numbers: `pipelines/eod/nse_check.py` runs after the accuracy audit
  in `market-eod.yml`, prints REVIEW lines, never fails the job, never stores or shows NSE's data, and never corrects a
  price from it. Yahoo stays the price source (ADR-026). Live intraday quotes from NSE's other server are not used:
  the terms rule out real-time trading use and the app is end-of-day by design.

### ADR-056 · "Method" not "How it works"; a home hero that claims only what is tested; SEO and GEO basics
**Date** 2026-11-12 · **Status** accepted (builds on ADR-055)
- **Context:** the owner found the home hero unprofessional ("How it works" did not read like a product page) and
  asked for the site to carry the USP "our rules flag a stock before the breakout, at a lower price, while a normal
  analyst buys the breakout", plus pages built for search and AI-answer engines.
- **The USP, tested first:** `research/strategies/early_entry.py`: every live rule precedes a 50-day breakout, but so
  do about 99% of random days in the same stocks; the head start is 3–11%, five of the six rules are no earlier than
  random days, Strong trend is itself a breakout, and the dip rules sell before any breakout. A rule built for the
  claim (`pre_breakout.py`, 14 pre-written variants) passed 2019-23 and failed the 2024-26 check. **So the site does
  not claim to be earlier than the breakout** (AGENTS rule 13: copy must be true). It says what is true instead: every
  signal comes with a safety stop, a plan and the rule's tested record, losing trades included.
- **Decision:** `/how-it-works` becomes `/method` (308 redirect) and lists the six rules by name (H3 each, linked to
  their research notes). The home hero is "NSE stock signals you can check before you trust them." with a two-line
  answer-first lead, two buttons, three dated figures and `SignalAnatomy` (an illustrative chart, labelled as such, in
  place of the 3D card). Every page has one H1, real H2s, an answer-first lead and structured data (Organization +
  WebSite on home, `SoftwareApplication` + `Offer`s on pricing and the extension, breadcrumb on Research); FAQ
  questions are headings; one `DEFINITION` (`lib/site.ts`) is reused in structured data and `/llms.txt`; a shared
  `opengraph-image`; sitemap dates. The Research charts animate in once, on view (transform/stroke only; the server
  HTML is the finished chart).
- **Not done here:** static rendering of the public pages (the root layout's theme cookie and the nav's sign-in check
  make every page per-request); an About page naming who runs the tests (E-E-A-T). See ROADMAP.

### ADR-055 · One page per topic on the public site; the glass and motion cover every public page
**Date** 2026-11-11 · **Status** accepted (widens ADR-054)
- **Context:** the owner asked for the landing motion on the Research pages too, and for separate pages instead of one
  long page, "for better SEO and ranking chances". On one page, How it works, the extension, pricing and the FAQ share
  one title, one description and one URL, so none can rank for its own searches ("QuantsPulse pricing", "Chrome
  extension for Zerodha signals").
- **Decision:** `/how-it-works`, `/chrome-extension`, `/pricing` and `/faq` are their own pages (`app/(site)/*`, sharing
  `app/(site)/layout.tsx`), each with one H1, its own title, description, canonical and Open Graph tags, a
  `BreadcrumbList` (and `FAQPage` on /faq), cards linking to the other pages, and a sitemap entry. The sections live in
  `components/marketing/sections.tsx`, so no copy is duplicated. Home keeps the hero, the ticker, a card per page, the
  privacy band and the first three questions. The glass navbar now links to pages and lights the current one from the
  URL (`aria-current="page"`), on every public page (home, the four, Research, legal); the footer lists the pages for
  phones, where the navbar is hidden. Research pages get the same motion: headings arrive line by line, cards tilt and
  rise in, and charts, tables and callouts in a note rise in while running text stays still. ADR-054's limits still
  apply: the signed-in app keeps design rule 16.
- **Old links:** a `#fragment` never reaches the server, so `components/marketing/legacy-hash.tsx` forwards `/#how`,
  `/#terminal`, `/#pricing` and `/#faq` in the browser.
- **Moving between pages (12 Nov 2026):** home, the four pages and Research all sit in `app/(site)` under one layout, so
  the header and navbar stay mounted; the navbar's items are `next/link` links (they were plain `<a>`, a full reload
  per click). The drop moves on click, before the next page has arrived, and `app/(site)/template.tsx` slides each new
  page up 14 px: movement only, never a fade, so axe's contrast check holds at every frame. Legal pages keep their own
  shell (they are not in the navbar).

### ADR-054 · The landing page may use liquid glass, 3D depth and motion; nowhere else
**Date** 2026-11-11 · **Status** accepted
- **Context:** the owner shared a liquid-glass navbar (21st.dev, "Waterline" by guglielmogiannattasio.it) to make the
  site feel more alive. Design rule 16 (AGENTS.md, MASTER.md) bans glass, gradients and glows. Its motion idea went into
  the app's phone bottom bar in Zen Linen colours first (no glass); the owner then chose the glass version for the
  public landing page.
- **Decision:** an exception for the landing page `/` only: its section nav is a floating liquid-glass pill
  (`components/ui/liquid-glass-navbar.tsx`, `components/marketing/landing-nav.tsx`) with a WebGL water drop that follows
  the section you read. Adapted: Phosphor icons, theme ink colours, the glass tinted 80 % with the page background so
  labels stay readable over the dark Privacy band, no sound, and the water animates only while something happens. The
  signed-in app, the blog and the legal pages keep rule 16.
- **Then (same day) the landing redesign:** the owner found the landing page plain and asked for 3D animation. Built in
  house with 21st.dev used for ideas only (no paid components): a 3D hero stage (`components/marketing/hero-scene.tsx`:
  the signal chart on a tilted plane with cards at different depths, leaning toward the pointer and flattening as it
  scrolls away), cards that tilt under the pointer (`tilt.tsx`), sections that rise in with a slight 3D turn and an
  extension "screen" that flattens as it scrolls in (CSS scroll-driven animations, shown plainly where unsupported), a
  moving dateline ticker. CSS 3D only, no new library; theme colours; everything still with "reduce motion"; headline
  motion never makes text transparent. Copy fixed to six rules.
- **Limits:** WebGL off or lost → a CSS drop. Refraction of the page behind the glass is Chromium only. The navbar is
  hidden on phones (as the old text nav was), and the hero's floating cards from 640 px up. Scroll-driven reveals need a
  browser that has them (Chrome, Edge, recent Safari); others show the page without them.

### ADR-053 · Price guard: a day that looks wrong counts only at its close until reviewed; every buy keeps its conditions
**Date** 2026-11-09 · **Status** accepted
- **Context:** the improvement review found trades ended by Yahoo prices that were almost certainly wrong (CLEANMAX
  6 Nov 2026: open and low ₹1,021.20 between closes of ₹1,276.50 and ₹1,259.70, an SMA 20/50 trend trade out at −29 %).
  The audit compares stored prices with Yahoo, so it cannot catch Yahoo's own errors, and NSE's archives block automated
  readers (ADR-014). Separately, learning which conditions a rule works in needs the conditions at each signal, and only
  the RSI dip check stored them.
- **Decision:** the rule, fixed before looking at any rule's result: a day whose open, low or high is more than 12 % away
  from both the close before and its own close is suspect (a real crash that closes low is not: its close is one of the
  two). Prices stay as Yahoo sent them; `candle_checks` flags them as they are written, and everything that decides a
  trade, a grade or an alert reads `private.trusted_candles`, where an unreviewed suspect day counts at its close only.
  An admin marks a day real (the stored price counts) or bad; either rebuilds that stock's rules when it changes what
  they read. A revision by Yahoo re-checks the day, and the next session, and resets an old review. Every live buy keeps
  `signal_conditions`, frozen, point in time.
- **Amended the same day (migration 58):** the rebuild preview showed real crashes set aside (4 Jun 2024: 9 of the 500
  largest flagged; 7 Apr 2025: 32). A bad price is one stock's, so a day with 3 or more of the 500 largest flagged is a
  market-wide move: its flags get status `market` and count as real. Chosen from those dates and the count of flags per
  day, not from any rule's result.
- **Amended again after the database review (migration 59):** a market-wide day also needs the NIFTY 50's low at least
  3 % under its close before (5 of 842 stored sessions), so a vendor glitch across a few stocks can't pass as the market;
  23 Jan 2024 (NIFTY −2.0 %) went back under the guard and its stocks were rebuilt.
- **Limits:** 12 % is a judgement, not a test result: a genuine intraday swing of more than 12 % that closes back near
  the day before is treated as suspect until reviewed (1,284 days are flagged across all stored history, 108 among the
  500 largest). The migration does not rewrite past signals; rebuilding the 33 stocks whose trades had a flagged day is
  a separate step. The chart, replay and Dry Run still draw the stored price. Conditions use today's 500 largest for
  breadth, as `market_breadth` does.

### ADR-052 · The Research list is kept in a small table, in step through triggers
**Date** 2026-11-09 · **Status** accepted
- **Context:** the health check found the Research page failing under load ("The notes didn't load"). Its six reads
  each ran the `research_latest` view, which finds the newest and previous note of all 2,900 stocks by reading the
  33 MB `research_notes` table: 3.2 s cold on the Free plan's small cache, past the 8 s limit when several ran at once.
- **Decision:** `research_list` holds the list's columns per stock, rebuilt for exactly the stocks a statement touched
  (triggers on `research_notes` and on the `market_symbols` columns the list shows), so it is never stale and needs no
  cron. The same approach as the kept records of ADR-042, but event-driven because notes change in batches during the
  evening. The view stays the one definition (a test checks the table equals it row for row) and serves one-stock reads.
- **Limits:** a statement that writes many notes also rebuilds their rows (all 2,878 in 1.7 s, inside the nightly job).

### ADR-051 · Secular trend: the owner's sixth rule, live from today without back history
**Date** 2026-11-09 · **Status** accepted
- **Context:** after the tests in ADR-049 the owner chose to add the rule: Pring's Special K renamed Secular trend,
  signal line 50/50, read against −150 with the cross below it (the "few signals" reading), the trend rules' plan (we may
  change the exit later), a full live rule.
- **Decision:** `private.refresh_secular_trend` (migration 55) computes Special K in SQL from the stored candles: the
  12 rates of change with Pring's smoothing and weights, the signal line as SMA 50 of SMA 50, each average only over a
  full window. Buy: the cross above the signal line, not lower than 5 sessions ago, below −150; entry next open, stop
  close − 4 × ATR14, out at the stop or the 60th session; the 500 largest; continues its record like the other rules
  (ADR-043). It is a trend rule in the app (plan, odds horizon, Pine template) and joins every list of live rules, but
  holders' exit messages stay off by default. Its tested record (`record_secular.py`) is shown as it is, including the
  weak recent years and the 2020 rebound.
- **Limits:** it needs 823 sessions; the 500 largest keep about 843 (1,250 days), so it signals from 9 Nov 2026 and has no
  earlier signals in the app (no chart history, comparison or health record yet). We keep 1,300 days from now and did
  not re-download (a full re-fetch rewrites every candle row, close to the Free plan's 500 MB). The research used
  dividend-adjusted prices, the live data split-adjusted only, so Secular trend's values differ slightly between them; the
  live check uses the live prices. Few signals: about 30 a year in the recent record.

### ADR-050 · Your trades next to the rules' trades: a fixed match, the rule's whole trade, past facts
**Date** 2026-11-09 · **Status** accepted
- **Context:** the owner wants people to see, from their own tradebook, what our rules did in the same stocks: "you
  bought at 1,100, the rule bought at 900: you would have made 200 more". Agreed in planning: Pro only, the wording
  "You would have made ₹X more", worked out on the rule's full trade; the match window below; oldest-first lots.
- **Decision:** a rule matches one of your buys when its trade was open on your buy date or it bought within the next 10
  trading sessions (NIFTY's sessions); a sale, when its trade was open that day. Every match is shown, never only the
  best, and wins and losses look the same. "Paid less" is the price gap in the shares of your buy day; "made more" puts
  your money through the rule's whole trade (to its sale, or the last close while open) less the same charges as your
  purchase, against that purchase's own result (FIFO, migration 51). The rules' trades come from a view
  (`public.rule_trades`, migration 54) over the graded entries and the stored exits, so there is no second copy to keep
  in step; matching runs in TypeScript (`lib/rule-compare.ts`, unit-tested with hand-worked numbers). Copy speaks of
  the past only and every card says "Past research, not advice".
- **Limits:** the rules' records start in December 2023 (2024 for some rules) and cover the 500 largest companies;
  earlier buys and opening balances are counted, not compared. The holding-period strip stands in for a price chart on
  each card; "See it on the chart" opens the stock's chart with the rules' markers.

### ADR-049 · Pring's Special K as a signal rule: tested, shelved
**Date** 2026-11-09 · **Status** superseded by ADR-051 (the owner chose to add it)
- **Context:** the owner proposed a rule from TradingView's Pring's Special K (signal lengths 50 and 50): signal when
  Special K crosses above its signal line while Special K is flat or rising.
- **Test** (`research/strategies/specialk.py`, the house method: pre-written variants, chosen on 2019-07..2023-12,
  checked on 2024-01..2026-10, point-in-time top 300, 0.5 % cost): 6 entries x 4 exits. The "flat or rising" filter
  keeps 95-98 % of crosses, so it changes almost nothing. Best variant (cross, flat or rising over 5 sessions, stock
  above a rising 200-day average; 4 x ATR stop or day 60): 2019-23 56.9 % made money, +6.29 % a trade; 2024-26 46.4 %,
  +1.90 %. A random day in an uptrend with the same plan: 56.9 %, +6.68 % and 43.1 %, +0.98 %. The live Strong trend
  (+3.28 %) and SMA 20/50 trend (+2.26 %) did better in 2024-26. The Special K cross-down exit averaged +18 % in
  2019-23 from a few 2020-21 rebound winners with 60 % of trades losing, and +0.4 % with 71 % losing in 2024-26.
- **Round 2, "Secular trend"** (owner, same day; `secular_trend.py`): the same indicator renamed, signal 50/50, the zero
  line moved to -150, both readings tested. Above -150 changes little (with the uptrend filter and the 60-session plan:
  2019-23 57.0 % made money, +6.26 %; 2024-26 46.2 %, +1.88 %; a random day with the same filters: +6.68 % and +0.97 %).
  Below -150 gives few signals (84 a year, then 33) but not mostly right ones: 2019-23 54.2 %, +7.49 % (216 of the 373
  trades in the 2020 rebound) against a random day below -150 at 58.7 %, +10.21 %; 2024-26 38.0 % made money, +0.92 %,
  against random 34.2 %, -0.50 %.
- **Decision:** not added. Pring himself calls Special K crossovers unreliable on their own. Untested idea left open:
  Special K above its signal line as a filter on an existing rule.

### ADR-048 · Chart replay: a separate chart that adds bars one at a time, with the rules' signals and practice trades
**Date** 2026-11-06 · **Status** accepted
- **Context:** the owner asked for a replay like TradingView's on the stock page, simple and smooth: see how a stock and
  the rules' trades unfolded, and practise.
- **Decision:** `ChartReplay` replaces the price chart while Replay is on (the main chart's many overlays stay as they
  are). It builds its own lightweight-charts instance and moves through time with `series.update` (forward),
  `series.pop` (back) and `setData` only for jumps over 40 bars; playback is paced by `requestAnimationFrame` with the
  leftover time carried (`barsDue`), capped at one second's bars after a hidden tab. Moving averages are computed once
  over the whole history (`computeSma`, one value per bar) and revealed with the bars, so no value uses a later day;
  rule markers come from the chart's rule bar and appear on their bar. Practice trades are long only, one at a time,
  whole shares of ₹1 lakh at the day's close, in memory only. Speeds are trading days a second (1, 2, 5, 10, 20).
- **Limits:** daily bars only (no intraday replay; we have no intraday data, ADR-026); no drawing tools, short selling or
  saved practice sessions; the 200-day trend's regression line and the main chart's trade view are not drawn in replay.

### ADR-047 · Tradebook import: read in the browser, matched by column name, checked by a dry run, saved in one go
**Date** 2026-11-05 · **Status** accepted
- **Context:** people already have years of trades at their broker; typing them in is not realistic, and the rule
  comparison (step D) needs them. Only Zerodha's tradebook columns could be confirmed (date, buy/sell, quantity,
  price, trade id in every version; their order has changed); Groww, Upstox, Angel One and Choice publish no format, and
  guides disagree on where their reports live.
- **Decision:** the file is read in the browser (CSV, or .xlsx with a small built-in reader; nothing is uploaded or
  stored). Columns are matched by name against the names brokers use, the header row is found below any title rows,
  and the person matches columns by hand only when a needed one is missing (remembered per broker on that device). The
  server matches each stock again (symbol, broker spelling, company name, a single successor for a renamed stock) and
  the database checks the whole file with a dry run that is rolled back, one stock at a time, so each stock's result
  or problem is shown before anything is saved. The import is one call, all or nothing; references (the broker's trade
  id, or a hash of the row with a count for identical fills) make a second import or an overlapping file add nothing.
  An opening balance entered by hand is replaced by the tradebook only when chosen (pre-chosen when the tradebook gives
  the same shares) and is kept on the import, so Undo restores it. Splits come from the stored history
  (`--splits-history` backfill).
- **Limits:** no ISINs in our list, so a file with only ISINs needs symbols or names; tradebooks rarely have charges;
  intraday short sales (sell then buy back) work within a day; no derivatives. A broker that changes its column names
  to ones we don't know falls back to matching by hand.

### ADR-046 · The portfolio ledger: dated trades, oldest-first lots, holdings worked out from them
**Date** 2026-11-05 · **Status** accepted
- **Context:** a holding was a quantity and an average price that five code paths overwrote, so the app could not
  say when someone bought, what they made on shares sold, or how their money grew; the contract note import deleted a
  holding sold in full, with its profit. The planned features (tradebook import, closed positions, growth, and setting
  each buy beside the rules' trades) all need dated buys and sells.
- **Decision:** migration 51. `portfolio_transactions` holds every opening balance, buy and sell; a statement trigger
  replays each touched position (`private.rebuild_position`) into `portfolio_lots`, `portfolio_realized` and the
  `holdings` row, which everything else keeps reading. Lots are matched **oldest first** (FIFO), the method of
  Zerodha Console's P&L and of Indian tax on demat shares, and the only one that gives each purchase its own result
  (needed for the rule comparison); the average shown is the price paid without charges, as brokers show it, and
  charges count in gains. Within a day: splits, opening balances, buys, sells (an intraday sell-then-buy-back is one
  lot). Splits are read from `corporate_actions` during the replay, not stored as trades, so trades can be entered in
  any order (a tradebook spanning a split imports at once); `private.corporate_action_ledger` records that a split was
  seen (announced once, ADR-045's rules) or undone. A sell larger than the shares held fails the write. Existing
  holdings become opening balances dated their last edit; an opening balance means "held as of that date" and the app
  must date it the day it is entered. The symbol limit still counts held stocks only (a closed position has no holding).
- **Limits:** splits only as Yahoo reports them (ADR-045); no dividends, rights issues or demergers; Pro still holds
  15 stocks at a time, which a large tradebook import must explain (step C). Since migration 52 clients only read
  holdings; the app records trades. A holdings CSV adds new stocks as opening balances and does not merge into a held
  one (it cannot know whether the file repeats shares already recorded).

### ADR-045 · Holdings you can trust: split and bonus adjustments with undo, exit messages that say what they are
**Date** 2026-11-05 · **Status** accepted
- **Context:** the first step of making QuantsPulse a place to keep a portfolio. Three things broke trust. (1) When a
  stock split or gave bonus shares, Yahoo's history was rescaled but the holding kept its old quantity and average, so
  the portfolio showed a large loss that never happened. (2) An exit message said "Exit signal on X … You hold this
  stock" and named only the retired rules (the live ones read "kk dip"); it read like an instruction to sell. (3) The
  dip rules close trades within ten sessions, so a long-term holder was messaged far too often.
- **Decision:** migration 50. The EOD pipeline stores every split or bonus Yahoo reports in `corporate_actions` (new
  shares per old share); the notifier rescales holdings last edited before that ex-date's session opened (an edit after
  it already has the new numbers), last 30 days only, keeping the money put in and whole shares whole, records the
  before and after in `holding_adjustments` and messages the owner, who can undo it once from the portfolio while the
  holding is unchanged. Exit messages name the rule and why its trade closed and end "This is the rule's own research
  trade, not advice. Your holding is unchanged." `notification_prefs` lets each person pick the rules that message them
  (Settings → Notifications); with no row, only the three trend rules do. Every plan gets this (no plan gate): it fixes
  numbers the person already has.
- **Limits:** only splits and bonuses Yahoo reports; a price break the pipeline repairs itself (ADR-043) is not applied
  to holdings, and demergers, rights issues and the cash paid for fractional bonus shares are not recorded. A holding
  entered after the ex-date with numbers from an old statement is not adjusted.

### ADR-044 · One Pine script per rule; research notes that test each rule against the usual way
**Date** 2026-11-05 · **Status** accepted
- **Context:** "Copy Pine script" on a stock page gave one script for the retired rules (golden cross + RSI 14 reversal,
  with a "fast swing" mode), whatever rule the chart showed. The owner asked for the chosen rule's script only, and for
  five plain-language blog posts that show why each rule is more reliable than the usual way of using its indicator.
- **Decision:** `lib/pine-script.ts` writes one Pine v6 script per live rule that follows the SQL bar by bar (signal,
  next-open or dip-limit entry, safety stop rounded to the paisa, 60-session / 10-session / bounce exit, one trade at a
  time); the copy button sits in the chart's rule bar and copies the chosen rule (a menu for All / Clean). Checked: a
  Python port of the scripts' state machines gave the same trades as the research code (= live SQL) on 150 stock-rule
  runs, and all five passed TradingView's own editor checks (0 errors, 0 warnings, as a guest). Two parts cannot be
  copied exactly and the scripts say so: market weather is read from NSE:NIFTY and NSE:INDIAVIX; the SMA 20/50 leader
  rank (top 30 % of the 500 largest) becomes "6-month return beats the Nifty 50's by 15 points or more" (an input;
  agreed with the rank on 90 % of crossover days, 2019–26). The blog (`/blog`) is static content in TS with every number
  read from `compare_blog.py`'s output: the usual version of each indicator was chosen before seeing results (Strong
  trend's second baseline, the common "sell under the 50-day" exit, was added after and the post says so), the same
  universe and costs as ADR-035, and where the usual way wins on a measure (the average trade of both moving-average
  rules, 2019–23) the post says it. SEO/GEO: a 40–90 word direct answer, H2 sections, comparison table, FAQ with
  `FAQPage` JSON-LD, `BlogPosting` + `BreadcrumbList`, canonical, OG image per post, sitemap and robots.
- **Limits:** a TradingView chart starts its history on another day, so the first signal or two can differ; the blog's
  numbers are research on past prices (re-run `compare_blog.py` + `blog_ts.py` to refresh them). URL slugs keep
  hyphens (search engines read them as word breaks); the reader-facing text has none (`posts.test.mts`).

### ADR-043 · Nightly reliability: rules continue their record, leaders ranked once, an on-time trigger
**Date** 2026-11-04 · **Status** accepted
- **Context:** a system review after ADR-040/041 found: (1) every busy-based rule rebuilt its trade chain from the oldest
  stored candle, which the nightly trim moves, so trades could be written again over stored ones (reproduced on the
  live-candle copy); (2) the 4 Nov pipeline timed out because `refresh_leaders` re-ranked the market in every batch on a
  partly loaded day; (3) RSI crossings from the Sep 2024 cold start survived ADR-041's longer history; (4) GitHub ran
  the Market EOD schedule 5–8 hours late every day from 28 Oct.
- **Decision:** migration 45 — each rule resumes after the stock's last stored signal (`private.rule_resume`; an open buy
  is followed to its exit) and writes only later rows; the record is append-only and what a rule buys and sells is
  unchanged (`rebuild_rule_signals` deletes first, so a rebuild still runs on everything). Migration 46 — leaders are
  ranked only while a ranked stock lacks the latest session's rank. Migration 47 — crossings of the 500 largest rebuilt.
  Migration 49 — the evening checks, kept records and research notes also run in the database cron after the late
  loads (they outgrew the API's 8 s limit on a cold cache); the pipeline's research step is batched and non-fatal.
  Migration 48 — no bare DELETE in a function (API sessions run `safeupdate`; test 18 checks every function). `eod.py`
  repairs every series a long backfill fetches (ADR-041's load had stored 7 stocks' unadjusted prices; repaired and
  rebuilt) and splits a batch that hits the statement limit. The schedule left :00/:30, and the app's Vercel crons can start
  the workflow through GitHub's dispatch API (optional token, Actions: write on this repository only).
- **Limits:** a candle revised by Yahoo inside an open trade can make the rerun miss that buy (then the next buy after it
  is written); the price audit and rule health would show it. Without the dispatch token the GitHub schedule (late) is
  still the only full load; the 17:00 cron loads the 33 benchmarks.

### ADR-042 · Fast reads: kept records, a one-stock research lookup, nightly clean-up
**Date** 2026-11-04 · **Status** accepted
- **Context:** the owner found pages slow. Measured on production: Signals 2.5–3.6 s, the stock page 2.6–3.8 s, Dry Run
  1.0–3.3 s, the rest under 0.9 s. The database answered from memory 99.7 % of the time, but two record views scanned
  every stored signal's JSON on each view (135–150 ms warm, 2.6 s cold) and research_latest probed all 3,627 symbols for
  one stock (955 ms cold).
- **Decision (migration 44):** the records are kept in `strategy_trade_summary` / `strategy_scorecard_summary`, refreshed
  once an evening by `svc_refresh_signal_checks` (the views stay live for the refresh and the tests); `research_latest`
  returns the symbol from `market_symbols` so a filter reaches the index; `private.retention_derived()` (02:55 UTC daily)
  deletes RSI crossings older than the stock's stored candles, leader ranks older than 1,260 days and rule health older
  than two years. Signals are never deleted: they are the record.
- **Not adopted:** an EMA version of 200-day trend with the stop counted on the close (tested 4 Nov 2026: 2024–26 41 in
  100 made money, +0.1 %, below a random day above the EMA; the SMA version 49 in 100, +2.3 %). The owner kept the live
  SMA rule (ADR-040) unchanged.

### ADR-041 · ~3.4 years of history for the 500 largest, and the five rules rebuilt on it
**Date** 2026-11-04 · **Status** accepted (live after the owner's go-ahead)
- **Context:** the owner saw stock charts with few or no past signals from the five rules (Strong trend and 200-day
  trend most of all) and asked for the past record to be shown, as evidence of how well the rules read the market. Two
  years were stored (ADR-034) and the rules spent the first of them warming up (200-day trend needs 300 sessions, Strong
  trend 252, the dips a 200-day average), so 200-day trend's first possible signal was January 2026, Strong trend's
  October 2025.
- **Decision (migration 43):** keep 1,250 days for the 500 largest companies and NIFTY, NIFTY500 and INDIAVIX (the trigger
  raises newcomers too; the cap on `history_days` goes from 1,000 to 2,000), back-fill once from Yahoo, and rebuild the
  five rules on everything stored (`private.rebuild_rule_signals` per 20 stocks via `supabase/scripts/rebuild-rules.mjs`):
  delete their signals, run every rule again, give rows written again their old ids (no second exit notification),
  grade, then the signal checks and a year of rule health. The old rules' signals are not touched.
- **Checked:** on PGlite with the live-candle copy the rebuild reproduces exactly the signals of a normal run (no row
  lost or added) in 51 s for 511 stocks; tests `09_history_top500`, `17_rule_history`.
- **Cost:** about +55 MB (candles, leaders, signals) on the free tier, 330 MB before. All seven years would not fit.
- **Alternatives rejected:** importing the research signals (2019–26) as stored signals — the chart can't draw a signal
  without its candles, and it would mix a research record with the stored-price one; seven years of candles — over the
  free tier.

### ADR-040 · 200-day trend: a fifth rule from a moving average and a linear-regression line
**Date** 2026-11-03 · **Status** accepted (live after the owner's go-ahead)
- **Context:** the owner asked for a rule that signals only when a stock closes above its 200-day average and the
  linear regression of that average is flat, rising or about to rise (TradingView's Linear Regression Channel), and for
  the rule count to be odd (five).
- **Research:** 48 variants written down before running (`research/strategies/improve_lr.py`): crossing vs first day
  all conditions hold; slope rising / flat (≥ −0.25 % per 20 sessions) / turning up; a 50- or 100-session line; with or
  without Pearson's R ≥ 0.5 on the last 100 closes; the 60-session plan or a sell-when-the-trend-turns exit. Chosen on
  2019–23 by the ADR-037 criterion (fewest losing trades, ≥ 150 a year, positive average). "About to rise" and "rising
  only" were no better than "flat or rising"; the R test added about 5 points; the trend exit won big in 2020–23 and lost
  since. A start-of-history artifact (a stock's first measurable day counting as a turn) was fixed before choosing.
- **Decision (migration 41):** `ma200_trend` = the first session on which close > 200-day average, the 100-session
  least-squares slope of that average × 20 ≥ −0.25 % of it, and corr(close, time) over 100 sessions ≥ 0.5, after a
  measurable session on which they did not all hold; 500 largest companies; next-open entry, safety stop 4 × ATR14,
  review after 60 sessions (shared with the other trend rules). Tested Mar 2020 – Oct 2026 (needs 300 sessions):
  1,906 trades, 56 % made money, +5.9 % a trade; 2024–26 47 % (+1.7 %) vs 42 % (+0.75 %) for a random entry on days above
  the 200-day average and 42 % for the bare 200-day cross. Only 11 % of its buys fall within a week of a Strong trend or
  SMA trend buy in the same stock. It joins rule health with its tested rate; it has no signal check.
- **Checked:** the SQL and an independent Python version produce the same 666 signals on the live-candle copy.
- **Not chosen:** adding the market-leader filter (better in 2024–26, ~50 %, worse in 2019–23, 60 %) — for the quarterly
  review, not switched on after the fact.
- **Limits:** the edge over a random day is small and was nil in the 2020, 2021 and 2024 rallies; about half of recent
  trades lose; winners (~+18 %) carry it. In TradingView's script `trend = sign(start − end)` is negative when the line
  rises; QuantsPulse uses the plain slope.

### ADR-039 · Rule health: each rule is checked daily against its tested record; drift is flagged, never auto-fixed
**Date** 2026-11-02 · **Status** accepted
- **Context:** the owner asked for the rules to "find their mistakes and improve day by day". ADR-038 showed that no
  automatic filter or re-tuning beat the fixed rules when tested fairly, so improving means noticing drift early and
  explaining it, with any change still going through a pre-registered test.
- **Decision (migration 40):** after every close, for each of the four rules, the last 40 finished trades are compared
  with the rule's tested made-money rate (`rule_expectations`, Jul 2019 – Oct 2026). The normal range is the 90 %
  binomial band for that many trades (a control chart). Status: below / within / above / too_few (< 20 trades). Every
  losing trade gets one plain cause from the Nifty 500 over the same days: whole market fell (≥ 3 %), stock fell on its
  own, or a small loss (under 1.5 % after costs). History is kept per day (`rule_health`) so drift is visible over time.
- **What it does not do:** it never changes, pauses or hides a rule. A rule below its range for two checks in a row goes
  on the quarterly review (PLAYBOOK §S); a fix needs the same pre-registered, out-of-sample test as ADR-038.
- **Caveats shown to users:** trades that finish on the same days share one market move, so the band is a guide, not a
  verdict; a run better than usual is not a reason to expect more. Expectations are the long-run tested rate, not the
  2024–26 rate, so a weak market shows up as *below* rather than being absorbed into the baseline.
- **Alternatives rejected:** auto-pausing a rule below range (round 1 of ADR-038: pausing by market state lost to the
  static rule); a rolling expectation (it would hide slow decay); win/loss streak alarms (too noisy at 40 trades).

