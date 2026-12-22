-- The monthly history follows the candles by itself (ADR-091, 22 Dec 2026).
-- private.market_monthly_history (migration 80) holds month-end closes from before a stock's first stored candle; they
-- warm up Structural Momentum's monthly RSI. Two things broke its link to the candles:
--   * a split or bonus rescales every stored candle but not these rows. The evening run reloaded them from a data file
--     that exists only on the owner's machine, so on GitHub the step failed on every run while a split was recent;
--   * the nightly retention (history_days) trims the oldest candles, so from Jan 2027 the months between May 2023 and the
--     first candle left would have been in neither place: a hole in the RSI that grows by a month every month.
-- svc_sync_monthly_history keeps the closes of each stock's first six completed candle months here as well. Nothing reads
-- them while their candles exist (the rule and its checker use rows before the first candle month only), and:
--   1. comparing them with the same months' candles gives the exact ratio of a rescale, whatever caused it. The older
--      rows take the same ratio. The median of the months decides, so one bad bar can't; and once the copies are
--      refreshed the ratio is 1, so running it again (a split stays in the evening window for ten days) changes nothing;
--   2. when retention trims a month, its close is already here.
create or replace function public.svc_sync_monthly_history(p_symbols text[] default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_rescaled jsonb;
  v_copied   integer;
begin
  drop table if exists pg_temp.qp_first_months;
  create temp table qp_first_months on commit drop as
  select f.symbol, f.exchange, m.ym, m.close
  from (
    select s.symbol, s.exchange, x.first_ts,
           date_trunc('month', x.first_ts at time zone 'Asia/Kolkata') as first_ym,
           date_trunc('month', x.last_ts at time zone 'Asia/Kolkata')  as last_ym
    from public.market_symbols s
    cross join lateral (
      select (select c.ts from public.market_candles c
               where c.symbol = s.symbol and c.exchange = s.exchange and c.interval = '1d' order by c.ts limit 1) as first_ts,
             (select c.ts from public.market_candles c
               where c.symbol = s.symbol and c.exchange = s.exchange and c.interval = '1d' order by c.ts desc limit 1) as last_ts
    ) x
    where s.is_active and s.segment = 'equity' and s.mcap_rank <= 500 and x.first_ts is not null
      and (p_symbols is null or s.symbol = any(p_symbols))
  ) f
  cross join lateral (
    select date_trunc('month', c.ts at time zone 'Asia/Kolkata')::date as ym,
           (array_agg(c.close order by c.ts desc))[1] as close
    from public.market_candles c
    where c.symbol = f.symbol and c.exchange = f.exchange and c.interval = '1d'
      and c.ts >= f.first_ts
      -- six months from the first one, never the month still running
      and c.ts < (least(f.first_ym + interval '6 months', f.last_ym) at time zone 'Asia/Kolkata')
    group by 1
  ) m
  where m.close > 0;

  with ratio as (
    select t.symbol, t.exchange, percentile_cont(0.5) within group (order by (t.close / h.close)::float8) as r
    from pg_temp.qp_first_months t
    join private.market_monthly_history h on h.symbol = t.symbol and h.exchange = t.exchange and h.ym = t.ym
    group by t.symbol, t.exchange
  ), moved as (
    update private.market_monthly_history h
       set close = round(h.close * r.r::numeric, 6), loaded_at = now()
      from ratio r
     where h.symbol = r.symbol and h.exchange = r.exchange and abs(r.r - 1) > 0.005
       and h.ym < (select min(t.ym) from pg_temp.qp_first_months t where t.symbol = r.symbol and t.exchange = r.exchange)
    returning h.symbol, r.r
  )
  select coalesce(jsonb_object_agg(x.symbol, round(x.r::numeric, 4)), '{}'::jsonb) into v_rescaled
  from (select distinct symbol, r from moved) x;

  insert into private.market_monthly_history as h (symbol, exchange, ym, close, source, loaded_at)
  select t.symbol, t.exchange, t.ym, t.close, 'candles', now() from pg_temp.qp_first_months t
  on conflict (symbol, exchange, ym) do update
    set close = excluded.close, source = excluded.source, loaded_at = excluded.loaded_at
    where h.close is distinct from excluded.close;
  get diagnostics v_copied = row_count;

  drop table if exists pg_temp.qp_first_months;
  return jsonb_build_object('rescaled', v_rescaled, 'copied', v_copied);
end $$;
revoke all on function public.svc_sync_monthly_history(text[]) from public, anon, authenticated;
grant execute on function public.svc_sync_monthly_history(text[]) to service_role;

-- Every stored row matched today's candles before this ran (365 of 365 stocks, 22 Dec 2026): take the first copies now.
select public.svc_sync_monthly_history();
