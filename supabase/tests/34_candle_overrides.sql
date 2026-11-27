-- Repaired bars (migration 65, ADR-066): whatever writes a day that has an override stores the override, rescaled by a
-- split recorded after its basis; a reloaded history gets its repaired days back; members and visitors see nothing.
-- Rolled back.
begin;

create schema qp_t34;
create function qp_t34.check(p_ok boolean, p_label text) returns void language plpgsql as $$
begin
  if not coalesce(p_ok, false) then raise exception 'FAIL [%]', p_label; end if;
  raise notice 'PASS [%]', p_label;
end $$;
create function qp_t34.ts(p_day date) returns timestamptz language sql immutable as $$
  select (p_day::timestamp + interval '10 hours') at time zone 'UTC'
$$;
create function qp_t34.close(p_day date) returns numeric language sql stable as $$
  select close from public.market_candles where symbol = 'QPOV1' and exchange = 'NSE' and interval = '1d' and ts = qp_t34.ts(p_day)
$$;
create function qp_t34.volume(p_day date) returns bigint language sql stable as $$
  select volume from public.market_candles where symbol = 'QPOV1' and exchange = 'NSE' and interval = '1d' and ts = qp_t34.ts(p_day)
$$;
grant usage on schema qp_t34 to authenticated, anon;
grant execute on all functions in schema qp_t34 to authenticated, anon;

insert into public.market_symbols (symbol, exchange, name, sector, is_active, segment) values
  ('QPOV1', 'NSE', 'Override one', 'Tech', true, 'equity');

-- The repaired 18 Mar 2025 (Yahoo had a flat, zero-volume copy of the day before).
insert into public.candle_overrides (symbol, exchange, ts, open, high, low, close, volume, basis_date, source, reason)
values ('QPOV1', 'NSE', qp_t34.ts('2025-03-18'), 5216.95, 5425.00, 5216.95, 5410.90, 508165, '2026-11-27', 'choice', 'placeholder');

-- 1. Yahoo's placeholder inserted: the override is stored instead.
insert into public.market_candles (symbol, exchange, interval, ts, open, high, low, close, volume) values
  ('QPOV1', 'NSE', '1d', qp_t34.ts('2025-03-17'), 5160.00, 5218.45, 5101.00, 5187.65, 276511),
  ('QPOV1', 'NSE', '1d', qp_t34.ts('2025-03-18'), 5187.65, 5187.65, 5187.65, 5187.65, 0);
select qp_t34.check(qp_t34.close('2025-03-18') = 5410.90 and qp_t34.volume('2025-03-18') = 508165,
                    'an insert of a repaired day stores the override');
select qp_t34.check(qp_t34.close('2025-03-17') = 5187.65, 'a day without an override is stored as sent');

-- 2. The same upsert PostgREST runs (a long backfill): still the override.
insert into public.market_candles (symbol, exchange, interval, ts, open, high, low, close, volume)
values ('QPOV1', 'NSE', '1d', qp_t34.ts('2025-03-18'), 5187.65, 5187.65, 5187.65, 5187.65, 0)
on conflict (symbol, exchange, interval, ts) do update
  set open = excluded.open, high = excluded.high, low = excluded.low, close = excluded.close, volume = excluded.volume;
select qp_t34.check(qp_t34.close('2025-03-18') = 5410.90, 'an upsert of a repaired day keeps the override');
update public.market_candles set close = 1 where symbol = 'QPOV1' and ts = qp_t34.ts('2025-03-18');
select qp_t34.check(qp_t34.close('2025-03-18') = 5410.90, 'an update of a repaired day keeps the override');

-- 3. A 1:1 bonus after the basis (Yahoo halves the earlier history): the override is halved too, volume doubled.
insert into public.corporate_actions (symbol, exchange, ex_date, factor) values ('QPOV1', 'NSE', '2026-12-10', 2);
update public.market_candles set close = 1 where symbol = 'QPOV1' and ts = qp_t34.ts('2025-03-18');
select qp_t34.check(qp_t34.close('2025-03-18') = 2705.45 and qp_t34.volume('2025-03-18') = 1016330,
                    'a split after the basis rescales the override');
-- A split before the basis was already in the override's prices: not applied again.
delete from public.corporate_actions where symbol = 'QPOV1';
insert into public.corporate_actions (symbol, exchange, ex_date, factor) values ('QPOV1', 'NSE', '2026-01-05', 2);
update public.market_candles set close = 1 where symbol = 'QPOV1' and ts = qp_t34.ts('2025-03-18');
select qp_t34.check(qp_t34.close('2025-03-18') = 5410.90, 'a split before the basis is not applied twice');
delete from public.corporate_actions where symbol = 'QPOV1';

-- 4. A reloaded history (delete, then Yahoo's rows without the dropped placeholder): the repaired day comes back.
delete from public.market_candles where symbol = 'QPOV1';
insert into public.market_candles (symbol, exchange, interval, ts, open, high, low, close, volume) values
  ('QPOV1', 'NSE', '1d', qp_t34.ts('2025-03-17'), 5160.00, 5218.45, 5101.00, 5187.65, 276511),
  ('QPOV1', 'NSE', '1d', qp_t34.ts('2025-03-19'), 5432.60, 5512.80, 5346.75, 5475.60, 580679);
select qp_t34.check(public.svc_restore_candle_overrides(array['QPOV1']) = 1, 'the restore puts one repaired day back');
select qp_t34.check(qp_t34.close('2025-03-18') = 5410.90, 'the restored day has the override');
select qp_t34.check(public.svc_restore_candle_overrides(array['QPOV1']) = 0, 'a second restore adds nothing');
-- Not before the stored history starts (the retention trim stays in force).
delete from public.market_candles where symbol = 'QPOV1' and ts <= qp_t34.ts('2025-03-18');
select qp_t34.check(public.svc_restore_candle_overrides(array['QPOV1']) = 0, 'no repaired day before the first stored bar');
select qp_t34.check((select count(*) from public.svc_candle_overrides(array['QPOV1'], null)) = 1, 'the audit reads the override');

-- 5. Members and visitors: no access.
set local role authenticated;
do $$ begin
  perform 1 from public.candle_overrides limit 1;
  raise exception 'FAIL [a signed-in user cannot read the overrides]';
exception when insufficient_privilege then raise notice 'PASS [a signed-in user cannot read the overrides]';
end $$;
do $$ begin
  perform public.svc_restore_candle_overrides(array['QPOV1']);
  raise exception 'FAIL [a signed-in user cannot run the restore]';
exception when insufficient_privilege then raise notice 'PASS [a signed-in user cannot run the restore]';
end $$;
do $$ begin
  perform 1 from public.svc_candle_overrides(null, null);
  raise exception 'FAIL [a signed-in user cannot read the overrides through the audit function]';
exception when insufficient_privilege then raise notice 'PASS [a signed-in user cannot read the overrides through the audit function]';
end $$;
reset role;
set local role anon;
do $$ begin
  insert into public.candle_overrides (symbol, exchange, ts, open, high, low, close, volume, basis_date, source, reason)
  values ('QPOV1', 'NSE', now(), 1, 1, 1, 1, 0, current_date, 'x', 'manual');
  raise exception 'FAIL [a visitor cannot write an override]';
exception when insufficient_privilege then raise notice 'PASS [a visitor cannot write an override]';
end $$;
reset role;

do $$ begin raise notice 'CANDLE OVERRIDE TESTS PASSED'; end $$;
rollback;
