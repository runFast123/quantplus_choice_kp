-- Monthly history warm-up (migration 80, ADR-088): pre-candle monthly closes warm up Wilder RSI(14) for
-- Structural Momentum without emitting signals for pre-candle months, and updated 20-year rule_expectations.
-- Rolled back.
begin;

create schema qp_t45;
create function qp_t45.check(p_ok boolean, p_label text) returns void language plpgsql as $$
begin
  if not coalesce(p_ok, false) then raise exception 'FAIL [%]', p_label; end if;
  raise notice 'PASS [%]', p_label;
end $$;

insert into public.market_symbols (symbol, exchange, name, is_active, segment, mcap_rank) values
  ('QPMH1', 'NSE', 'Monthly warmup crosses in Oct', true, 'equity', 21),
  ('QPMH2', 'NSE', 'Warmup cross never emits early', true, 'equity', 22);

-- Only 4 completed months of daily candles + 1 day in Nov to close Oct. Without monthly history, n = 4 (< 16) -> 0 signals.
insert into public.market_candles (symbol, exchange, interval, ts, open, high, low, close, volume)
values
  ('QPMH1', 'NSE', '1d', date '2026-07-31'::timestamp at time zone 'Asia/Kolkata', 105, 105, 105, 105, 1000),
  ('QPMH1', 'NSE', '1d', date '2026-08-31'::timestamp at time zone 'Asia/Kolkata', 100, 100, 100, 100, 1000),
  ('QPMH1', 'NSE', '1d', date '2026-09-30'::timestamp at time zone 'Asia/Kolkata',  95,  95,  95,  95, 1000),
  ('QPMH1', 'NSE', '1d', date '2026-10-30'::timestamp at time zone 'Asia/Kolkata', 150, 150, 150, 150, 1000),
  ('QPMH1', 'NSE', '1d', date '2026-11-02'::timestamp at time zone 'Asia/Kolkata', 150, 150, 150, 150, 1000),
  ('QPMH2', 'NSE', '1d', date '2026-07-31'::timestamp at time zone 'Asia/Kolkata',  80,  80,  80,  80, 1000),
  ('QPMH2', 'NSE', '1d', date '2026-08-31'::timestamp at time zone 'Asia/Kolkata',  75,  75,  75,  75, 1000),
  ('QPMH2', 'NSE', '1d', date '2026-09-30'::timestamp at time zone 'Asia/Kolkata',  70,  70,  70,  70, 1000),
  ('QPMH2', 'NSE', '1d', date '2026-10-30'::timestamp at time zone 'Asia/Kolkata',  65,  65,  65,  65, 1000),
  ('QPMH2', 'NSE', '1d', date '2026-11-02'::timestamp at time zone 'Asia/Kolkata',  65,  65,  65,  65, 1000);

select qp_t45.check(private.refresh_sma_trend(array['QPMH1', 'QPMH2']) = 0,
                    'without pre-candle monthly history, 4 candle months are too few');

-- Load 18 warm-up months (2025-01..2026-06) plus an overlapping 2026-07 row that must be ignored cleanly via ym < min_ym.
select public.svc_put_monthly_history(
  (
    with q1 as (
      select jsonb_build_object(
        'symbol', 'QPMH1', 'exchange', 'NSE',
        'ym', (date '2025-01-01' + (i || ' months')::interval)::date::text,
        'close', 150 - i * 2
      ) as row
      from generate_series(0, 18) i
    ), q2 as (
      -- QPMH2 rises sharply in warm-up (2025-01..2026-03 falling, then spikes in 2026-04 to cross >50 before candles)
      select jsonb_build_object(
        'symbol', 'QPMH2', 'exchange', 'NSE',
        'ym', (date '2025-01-01' + (i || ' months')::interval)::date::text,
        'close', case when i <= 15 then 200 - i * 3 else 250 end
      ) as row
      from generate_series(0, 17) i
    )
    select jsonb_agg(row) from (select row from q1 union all select row from q2) all_rows
  ),
  true
);

select qp_t45.check((select count(*) = 19 and min(ym) = date '2025-01-01' and max(ym) = date '2026-07-01'
                     from public.svc_get_monthly_history('QPMH1', 'NSE')),
                    'svc_put/get_monthly_history stores and orders ascending months');

-- Replace with 18 clean pre-candle months (p_replace drops 2026-07 cleanly).
select public.svc_put_monthly_history(
  (
    select jsonb_agg(jsonb_build_object(
      'symbol', 'QPMH1', 'exchange', 'NSE',
      'ym', (date '2025-01-01' + (i || ' months')::interval)::date::text,
      'close', 150 - i * 2
    ))
    from generate_series(0, 17) i
  ),
  true
);
select qp_t45.check((select count(*) = 18 and max(ym) = date '2026-06-01'
                     from public.svc_get_monthly_history('QPMH1', 'NSE')),
                    'p_replace removes stale months for touched symbols');

-- Run Structural Momentum with warm-up history: QPMH1 emits 2026-10; QPMH2 (whose cross occurred in warm-up) emits 0.
select qp_t45.check(private.refresh_sma_trend(array['QPMH1', 'QPMH2']) = 1,
                    'warm-up triggers Oct candle cross on QPMH1 and never emits pre-candle QPMH2 signals');
select qp_t45.check((select payload ->> 'month' = '2026-10' and (payload ->> 'close')::numeric = 150
                     from public.trading_signals where symbol = 'QPMH1' and strategy = 'sma_trend'),
                    'QPMH1 signal records 2026-10 month and close 150');

-- Security checks: private table + service-only RPCs.
select qp_t45.check(not has_table_privilege('authenticated', 'private.market_monthly_history', 'select')
                    and not has_table_privilege('anon', 'private.market_monthly_history', 'select')
                    and not has_function_privilege('authenticated', 'public.svc_put_monthly_history(jsonb, boolean)', 'execute')
                    and not has_function_privilege('anon', 'public.svc_put_monthly_history(jsonb, boolean)', 'execute')
                    and not has_function_privilege('authenticated', 'public.svc_get_monthly_history(text, text)', 'execute')
                    and not has_function_privilege('anon', 'public.svc_get_monthly_history(text, text)', 'execute'),
                    'grants: monthly history table and RPCs are closed to members and anon');

-- 20-year empirical rule_expectations values.
select qp_t45.check((select made_pct = 3.4 and avg_pct = -10.02 and trades = 1355
                     from public.rule_expectations where strategy = 'ma200_trend')
                and (select made_pct = 39.9 and avg_pct = 1.62 and trades = 17329
                     from public.rule_expectations where strategy = 'supertrend_breakout'),
                    'rule_expectations reflects verified 20-year PIT-top-300 closed-trade results');

do $$ begin raise notice 'MONTHLY HISTORY & 20Y RECORD TESTS PASSED'; end $$;
rollback;
