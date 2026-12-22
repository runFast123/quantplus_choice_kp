-- The monthly history follows the candles (migration 82, ADR-091): a split rescales it once however often the evening
-- run repeats, one bad bar does not, and a month trimmed by the retention is still there. Rolled back.
begin;

create schema qp_t47;
create function qp_t47.check(p_ok boolean, p_label text) returns void language plpgsql as $$
begin
  if not coalesce(p_ok, false) then raise exception 'FAIL [%]', p_label; end if;
  raise notice 'PASS [%]', p_label;
end $$;
-- a stock's stored months as {YYYY-MM: close}
create function qp_t47.hist(p_symbol text) returns jsonb language sql as $$
  select jsonb_object_agg(to_char(h.ym, 'YYYY-MM'), round(h.close, 2))
  from private.market_monthly_history h where h.symbol = p_symbol $$;

insert into public.market_symbols (symbol, exchange, name, is_active, segment, mcap_rank) values
  ('QPMS1', 'NSE', 'Splits', true, 'equity', 31),
  ('QPMS2', 'NSE', 'No split', true, 'equity', 32),
  ('QPMS3', 'NSE', 'Outside the 500', true, 'equity', 501);

-- Nine months of candles, Jan to Sep 2025: a mid-month and a month-end bar each (month-end closes 100, 110 … 180).
insert into public.market_candles (symbol, exchange, interval, ts, open, high, low, close, volume)
select s, 'NSE', '1d', d::timestamp at time zone 'Asia/Kolkata' + interval '15 hours 30 minutes', p, p, p, p, 1000
from (values ('QPMS1'), ('QPMS2'), ('QPMS3')) v(s)
cross join generate_series(0, 8) m
cross join lateral (values
  ((date '2025-01-15' + make_interval(months => m))::date, 95 + 10 * m),
  ((date '2025-02-01' + make_interval(months => m) - interval '1 day')::date, 100 + 10 * m)) b(d, p);

select public.svc_put_monthly_history(jsonb_build_array(
  jsonb_build_object('symbol', 'QPMS1', 'ym', '2024-11-01', 'close', 80),
  jsonb_build_object('symbol', 'QPMS1', 'ym', '2024-12-01', 'close', 90),
  jsonb_build_object('symbol', 'QPMS2', 'ym', '2024-12-01', 'close', 70)), true);

-- 1. The first run only copies.
select qp_t47.check(public.svc_sync_monthly_history(array['QPMS1', 'QPMS2', 'QPMS3']) = '{"rescaled": {}, "copied": 12}'::jsonb,
                    'the first run copies six months of each top-500 stock and rescales nothing');
select qp_t47.check(qp_t47.hist('QPMS1') = '{"2024-11": 80, "2024-12": 90, "2025-01": 100, "2025-02": 110, "2025-03": 120,
                    "2025-04": 130, "2025-05": 140, "2025-06": 150}'::jsonb, 'month-end closes, after the older months');
select qp_t47.check(qp_t47.hist('QPMS3') is null, 'a stock outside the 500 is left alone');
select qp_t47.check(public.svc_sync_monthly_history(array['QPMS1', 'QPMS2']) = '{"rescaled": {}, "copied": 0}'::jsonb,
                    'with nothing new, a second run writes nothing');

-- 2. A 1:1 bonus: every stored candle halves; the run repeats twice a day for ten days.
update public.market_candles set open = open / 2, high = high / 2, low = low / 2, close = close / 2 where symbol = 'QPMS1';
select qp_t47.check(public.svc_sync_monthly_history(array['QPMS1', 'QPMS2']) = '{"rescaled": {"QPMS1": 0.5}, "copied": 6}'::jsonb,
                    'a bonus rescales that stock by exactly its ratio');
select qp_t47.check(qp_t47.hist('QPMS1') = '{"2024-11": 40, "2024-12": 45, "2025-01": 50, "2025-02": 55, "2025-03": 60,
                    "2025-04": 65, "2025-05": 70, "2025-06": 75}'::jsonb, 'the older months halve with the candles');
do $$
begin
  for i in 1..20 loop
    if public.svc_sync_monthly_history(array['QPMS1', 'QPMS2']) <> '{"rescaled": {}, "copied": 0}'::jsonb then
      raise exception 'FAIL [run % changed something]', i;
    end if;
  end loop;
end $$;
select qp_t47.check((qp_t47.hist('QPMS1') ->> '2024-12')::numeric = 45, 'twenty more runs change nothing');
select qp_t47.check((qp_t47.hist('QPMS2') ->> '2024-12')::numeric = 70, 'the stock that did not split is untouched');

-- 3. One bad month-end bar (Yahoo's single unadjusted days) is not a split.
update public.market_candles set open = 240, high = 240, low = 240, close = 240
 where symbol = 'QPMS2' and (ts at time zone 'Asia/Kolkata')::date = date '2025-03-31';
select qp_t47.check(public.svc_sync_monthly_history(array['QPMS2']) -> 'rescaled' = '{}'::jsonb
                    and (qp_t47.hist('QPMS2') ->> '2024-12')::numeric = 70, 'one bad bar does not rescale the history');

-- 4. The retention trims January and February: their closes stay, the window moves on, and a later split still works.
delete from public.market_candles where symbol = 'QPMS1' and ts < timestamp '2025-03-01' at time zone 'Asia/Kolkata';
select qp_t47.check(public.svc_sync_monthly_history(array['QPMS1']) = '{"rescaled": {}, "copied": 2}'::jsonb,
                    'after a trim the next two months are copied');
select qp_t47.check((select count(*) = 10 and max(ym) = date '2025-08-01' and min(ym) = date '2024-11-01'
                     from private.market_monthly_history where symbol = 'QPMS1'), 'no month is missing between the history and the candles');
update public.market_candles set open = open / 5, high = high / 5, low = low / 5, close = close / 5 where symbol = 'QPMS1';
select public.svc_sync_monthly_history(array['QPMS1']);
select qp_t47.check(qp_t47.hist('QPMS1') @> '{"2024-11": 8, "2025-01": 10, "2025-02": 11, "2025-03": 12, "2025-08": 17}'::jsonb,
                    'a split after a trim rescales the trimmed months too');

-- 5. Service only.
select qp_t47.check(has_function_privilege('service_role', 'public.svc_sync_monthly_history(text[])', 'execute')
                    and not has_function_privilege('authenticated', 'public.svc_sync_monthly_history(text[])', 'execute')
                    and not has_function_privilege('anon', 'public.svc_sync_monthly_history(text[])', 'execute'),
                    'members and visitors cannot run it');

do $$ begin raise notice 'MONTHLY HISTORY SYNC TESTS PASSED'; end $$;
rollback;
