-- Monthly history warm-up (migration 80, ADR-088): pre-candle monthly closes warm up the 14-month average of Wilder RSI(14) for
-- Structural Momentum (29 months are needed, migration 84) without emitting signals for pre-candle months, and updated 20-year rule_expectations.
-- Rolled back.
begin;

create schema qp_t45;
create function qp_t45.check(p_ok boolean, p_label text) returns void language plpgsql as $$
begin
  if not coalesce(p_ok, false) then raise exception 'FAIL [%]', p_label; end if;
  raise notice 'PASS [%]', p_label;
end $$;

-- Warm-up closes: up 4, down 4.2, over and over. The 14-month average of the monthly RSI sits a little under 50
-- (49.98 at month 28, 49.34 after September 2026), so one strong month (150) lifts it to 50.80.
create function qp_t45.warm(i integer) returns numeric language sql as $$ select 110 - (i / 2) * 0.2 + case when i % 2 = 1 then 4 else 0 end $$;

insert into public.market_symbols (symbol, exchange, name, is_active, segment, mcap_rank) values
  ('QPMH1', 'NSE', 'Monthly warmup crosses in Oct', true, 'equity', 21),
  ('QPMH2', 'NSE', 'Warmup cross never emits early', true, 'equity', 22);

-- Only 4 completed months of daily candles + 1 day in Nov to close Oct. Without monthly history, n = 4 (< 29) -> 0 signals.
insert into public.market_candles (symbol, exchange, interval, ts, open, high, low, close, volume)
values
  ('QPMH1', 'NSE', '1d', date '2026-07-31'::timestamp at time zone 'Asia/Kolkata', 108, 108, 108, 108, 1000),
  ('QPMH1', 'NSE', '1d', date '2026-08-31'::timestamp at time zone 'Asia/Kolkata', 107, 107, 107, 107, 1000),
  ('QPMH1', 'NSE', '1d', date '2026-09-30'::timestamp at time zone 'Asia/Kolkata', 106, 106, 106, 106, 1000),
  ('QPMH1', 'NSE', '1d', date '2026-10-30'::timestamp at time zone 'Asia/Kolkata', 150, 150, 150, 150, 1000),
  ('QPMH1', 'NSE', '1d', date '2026-11-02'::timestamp at time zone 'Asia/Kolkata', 150, 150, 150, 150, 1000),
  ('QPMH2', 'NSE', '1d', date '2026-07-31'::timestamp at time zone 'Asia/Kolkata', 155, 155, 155, 155, 1000),
  ('QPMH2', 'NSE', '1d', date '2026-08-31'::timestamp at time zone 'Asia/Kolkata', 150, 150, 150, 150, 1000),
  ('QPMH2', 'NSE', '1d', date '2026-09-30'::timestamp at time zone 'Asia/Kolkata', 145, 145, 145, 145, 1000),
  ('QPMH2', 'NSE', '1d', date '2026-10-30'::timestamp at time zone 'Asia/Kolkata', 140, 140, 140, 140, 1000),
  ('QPMH2', 'NSE', '1d', date '2026-11-02'::timestamp at time zone 'Asia/Kolkata', 140, 140, 140, 140, 1000);

select qp_t45.check(private.refresh_sma_trend(array['QPMH1', 'QPMH2']) = 0,
                    'without pre-candle monthly history, 4 candle months are too few');

-- Load 30 warm-up months (2024-01..2026-06) plus an overlapping 2026-07 row that must be ignored cleanly via ym < min_ym.
select public.svc_put_monthly_history(
  (
    with q1 as (
      select jsonb_build_object(
        'symbol', 'QPMH1', 'exchange', 'NSE',
        'ym', (date '2024-01-01' + (i || ' months')::interval)::date::text,
        'close', qp_t45.warm(i)
      ) as row
      from generate_series(0, 30) i
    ), q2 as (
      -- QPMH2 jumps in May 2026: its average crosses 50 inside the warm-up (49.98 -> 51.27), before the candles start
      select jsonb_build_object(
        'symbol', 'QPMH2', 'exchange', 'NSE',
        'ym', (date '2024-01-01' + (i || ' months')::interval)::date::text,
        'close', case when i < 28 then qp_t45.warm(i) else 150 + (i - 28) * 10 end
      ) as row
      from generate_series(0, 29) i
    )
    select jsonb_agg(row) from (select row from q1 union all select row from q2) all_rows
  ),
  true
);

select qp_t45.check((select count(*) = 31 and min(ym) = date '2024-01-01' and max(ym) = date '2026-07-01'
                     from public.svc_get_monthly_history('QPMH1', 'NSE')),
                    'svc_put/get_monthly_history stores and orders ascending months');

-- Replace with 30 clean pre-candle months (p_replace drops 2026-07 cleanly).
select public.svc_put_monthly_history(
  (
    select jsonb_agg(jsonb_build_object(
      'symbol', 'QPMH1', 'exchange', 'NSE',
      'ym', (date '2024-01-01' + (i || ' months')::interval)::date::text,
      'close', qp_t45.warm(i)
    ))
    from generate_series(0, 29) i
  ),
  true
);
select qp_t45.check((select count(*) = 30 and max(ym) = date '2026-06-01'
                     from public.svc_get_monthly_history('QPMH1', 'NSE')),
                    'p_replace removes stale months for touched symbols');

-- Run Structural Momentum with warm-up history: QPMH1 emits 2026-10; QPMH2 (whose cross occurred in warm-up) emits 0.
select qp_t45.check(private.refresh_sma_trend(array['QPMH1', 'QPMH2']) = 1,
                    'warm-up triggers Oct candle cross on QPMH1 and never emits pre-candle QPMH2 signals');
select qp_t45.check((select to_char(generated_at at time zone 'Asia/Kolkata', 'YYYY-MM') = '2026-10' and not payload ? 'month' and (payload ->> 'close')::numeric = 150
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
select qp_t45.check((select made_pct = 3.0 and avg_pct = -7.92 and trades = 10616
                     from public.rule_expectations where strategy = 'ma200_trend')
                and (select made_pct = 40.0 and avg_pct = 1.65 and trades = 18150
                     from public.rule_expectations where strategy = 'supertrend_breakout'),
                    'rule_expectations reflects verified 20-year PIT-top-300 closed-trade results');

do $$ begin raise notice 'MONTHLY HISTORY & 20Y RECORD TESTS PASSED'; end $$;
rollback;
