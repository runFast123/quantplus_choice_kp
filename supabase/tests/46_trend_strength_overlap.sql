-- Trend Strength trades stand on their own (migration 81, ADR-089): several buys can be open on one stock, every exit
-- names the buy it closes (payload.entry_day), and the trade views and rule_open follow that link. An exit stored before
-- the link existed (no entry_day) still closes the buy right before it. Rolled back.
begin;
-- [078] fixture signals stand for ones the signal checker confirmed (see supabase_shim.sql)
create trigger qp_confirm before insert on public.trading_signals for each row execute function test_support.auto_verify();
update public.rule_settings set status = 'live';

create schema qp_t46;
create function qp_t46.check(p_ok boolean, p_label text) returns void language plpgsql as $$
begin
  if not coalesce(p_ok, false) then raise exception 'FAIL [%]', p_label; end if;
  raise notice 'PASS [%]', p_label;
end $$;

create function qp_t46.sig(p_symbol text, p_type text, p_at text, p_payload jsonb) returns bigint
language sql as $$
  insert into public.trading_signals (symbol, exchange, strategy, signal_type, payload, generated_at)
  values (p_symbol, 'NSE', 'ma200_trend', p_type, p_payload, (p_at || '+05:30')::timestamptz) returning id
$$;
create function qp_t46.graded(p_id bigint, p_entry_day date, p_price numeric) returns void
language sql as $$
  insert into public.signal_outcomes (signal_id, symbol, exchange, strategy, side, signal_day, entry_day, entry_price)
  select id, symbol, exchange, strategy, 'long', (generated_at at time zone 'Asia/Kolkata')::date, p_entry_day, p_price
  from public.trading_signals where id = p_id
$$;

-- QPOV: three buys; the middle one ends first, the first one later; the third is still open. Two exits share a close
-- (stored a second apart, both stamped on that session).
select qp_t46.graded(qp_t46.sig('QPOV', 'buy', '2026-02-02 00:15', '{"close": 50, "stop": 47}'), '2026-02-02', 50);
select qp_t46.graded(qp_t46.sig('QPOV', 'buy', '2026-02-16 00:15', '{"close": 52, "stop": 50}'), '2026-02-16', 52);
select qp_t46.sig('QPOV', 'exit', '2026-02-20 00:15',
                  '{"exit_price": 49, "entry_fill": 52, "level": 50, "pnl_pct": -5.77, "result": "SWING_LOW", "entry_day": "2026-02-16", "label": "Trend Strength: safety level broken"}');
select qp_t46.graded(qp_t46.sig('QPOV', 'buy', '2026-03-02 00:15', '{"close": 55, "stop": 51}'), '2026-03-02', 55);
select qp_t46.sig('QPOV', 'exit', '2026-03-10 00:15',
                  '{"exit_price": 46, "entry_fill": 50, "level": 47, "pnl_pct": -8.0, "result": "SWING_LOW", "entry_day": "2026-02-02"}');
select qp_t46.sig('QPOV', 'exit', '2026-03-10 00:15:01',
                  '{"exit_price": 46, "entry_fill": 55, "level": 51, "pnl_pct": -16.36, "result": "SWING_LOW", "entry_day": "2026-03-02"}');
-- QPOV is now closed everywhere; a fourth buy stays open.
select qp_t46.graded(qp_t46.sig('QPOV', 'buy', '2026-04-01 00:15', '{"close": 60, "stop": 56}'), '2026-04-01', 60);

-- QPOLD: exits stored before the link existed: the exit closes the buy right before it, as it always did.
select qp_t46.graded(qp_t46.sig('QPOLD', 'buy', '2026-02-02 00:15', '{"close": 50, "stop": 47}'), '2026-02-02', 50);
select qp_t46.graded(qp_t46.sig('QPOLD', 'buy', '2026-02-16 00:15', '{"close": 52, "stop": 50}'), '2026-02-16', 52);
select qp_t46.sig('QPOLD', 'exit', '2026-02-20 00:15', '{"exit_price": 49, "entry_fill": 52, "result": "SWING_LOW", "pnl_pct": -5.77}');

-- rule_trades: each exit sits with its own buy, never the one before it.
select qp_t46.check((select count(*) = 4 from public.rule_trades where symbol = 'QPOV'), 'rule_trades: four trades');
select qp_t46.check((select exit_day = '2026-03-10' and exit_entry_fill = 50 and exit_price = 46 from public.rule_trades
                      where symbol = 'QPOV' and entry_day = '2026-02-02'),
                    'rule_trades: the first buy closes with the exit that names it, over the buys in between');
select qp_t46.check((select exit_day = '2026-02-20' and exit_entry_fill = 52 from public.rule_trades
                      where symbol = 'QPOV' and entry_day = '2026-02-16'),
                    'rule_trades: the second buy closes first, on its own exit');
select qp_t46.check((select exit_day = '2026-03-10' and exit_entry_fill = 55 from public.rule_trades
                      where symbol = 'QPOV' and entry_day = '2026-03-02'),
                    'rule_trades: two exits on one close each go to their own buy');
select qp_t46.check((select exit_day is null from public.rule_trades where symbol = 'QPOV' and entry_day = '2026-04-01'),
                    'rule_trades: a buy with no exit that names it is open');
select qp_t46.check((select exit_day is null from public.rule_trades where symbol = 'QPOLD' and entry_day = '2026-02-02')
                and (select exit_day = '2026-02-20' from public.rule_trades where symbol = 'QPOLD' and entry_day = '2026-02-16'),
                    'rule_trades: an exit with no link still closes the buy right before it');

-- signal_trades: the same pairing, with the result.
select qp_t46.check((select result_pct = -8.0 and exit_day = '2026-03-10' from public.signal_trades
                      where symbol = 'QPOV' and signal_day = '2026-02-02'), 'signal_trades: the first buy gets its own result');
select qp_t46.check((select result_pct = -5.77 and exit_day = '2026-02-20' from public.signal_trades
                      where symbol = 'QPOV' and signal_day = '2026-02-16'), 'signal_trades: the second buy gets its own result');
select qp_t46.check((select result_pct = -16.36 from public.signal_trades where symbol = 'QPOV' and signal_day = '2026-03-02')
                and (select result_pct is null and exit_day is null from public.signal_trades where symbol = 'QPOV' and signal_day = '2026-04-01'),
                    'signal_trades: the third buy its own, the fourth open');
select qp_t46.check((select count(*) = 2 and count(*) filter (where result_pct is null) = 1 from public.signal_trades where symbol = 'QPOLD'),
                    'signal_trades: an unlinked exit closes only the buy right before it');

-- rule_open / rule_open_buys.
select qp_t46.check(private.rule_open('QPOV', 'NSE', 'ma200_trend')
                and (select count(*) = 1 and bool_and(((generated_at at time zone 'Asia/Kolkata')::date) = '2026-04-01')
                       from private.rule_open_buys('QPOV', 'NSE', 'ma200_trend')),
                    'rule_open_buys: only the buy no exit names is open');
select qp_t46.sig('QPOV', 'exit', '2026-04-08 00:15', '{"exit_price": 55, "entry_fill": 60, "result": "SWING_LOW", "pnl_pct": -8.33, "entry_day": "2026-04-01"}');
select qp_t46.check(not private.rule_open('QPOV', 'NSE', 'ma200_trend'), 'rule_open: false once every buy has its exit');
select qp_t46.check(private.rule_open('QPOLD', 'NSE', 'ma200_trend')
                and (select count(*) = 1 from private.rule_open_buys('QPOLD', 'NSE', 'ma200_trend')),
                    'rule_open: an unlinked exit closes the buy before it; the earlier one stays open');
-- A buy followed by a later exit of ANOTHER trade is still open (the old test "the last signal is a buy" says closed).
select qp_t46.sig('QPOPEN', 'buy', '2026-02-02 00:15', '{"close": 50, "stop": 47}');
select qp_t46.sig('QPOPEN', 'buy', '2026-02-16 00:15', '{"close": 52, "stop": 50}');
select qp_t46.sig('QPOPEN', 'exit', '2026-02-20 00:15', '{"exit_price": 49, "entry_fill": 52, "result": "SWING_LOW", "pnl_pct": -5.77, "entry_day": "2026-02-16"}');
select qp_t46.check(private.rule_open('QPOPEN', 'NSE', 'ma200_trend'),
                    'rule_open: the last signal is an exit, yet the first trade is still open');
-- The other rules keep the old meaning.
insert into public.trading_signals (symbol, exchange, strategy, signal_type, payload, generated_at)
values ('QPOPEN', 'NSE', 'supertrend_breakout', 'buy', '{"close": 50}', '2026-02-02 00:15+05:30'),
       ('QPOPEN', 'NSE', 'supertrend_breakout', 'exit', '{"exit_price": 49, "entry_fill": 50, "result": "ST_RED"}', '2026-02-09 00:15+05:30');
select qp_t46.check(not private.rule_open('QPOPEN', 'NSE', 'supertrend_breakout'), 'rule_open: Trend Acceleration, a closed trade, is not open');

-- Access is as before: the helper and rule_open are not callable by members or anonymous visitors.
select qp_t46.check(not has_function_privilege('authenticated', 'private.rule_open_buys(text, public.exchange_code, text)', 'execute')
                and not has_function_privilege('authenticated', 'private.rule_open(text, public.exchange_code, text)', 'execute')
                and not has_function_privilege('anon', 'private.rule_open_buys(text, public.exchange_code, text)', 'execute'),
                    'grants: the open-trade helpers are closed to members and anonymous visitors');
select qp_t46.check(not has_function_privilege('authenticated', 'private.refresh_ma200_trend(text[])', 'execute'),
                    'grants: the Trend Strength refresh is still closed to members');

select qp_t46.check(not has_function_privilege('authenticated', 'public.svc_rebuild_rule_signals(text[], text[])', 'execute')
                and not has_function_privilege('anon', 'public.svc_rebuild_rule_signals(text[], text[])', 'execute')
                and has_function_privilege('service_role', 'public.svc_rebuild_rule_signals(text[], text[])', 'execute'),
                    'grants: svc_rebuild_rule_signals is for the service role only');
select qp_t46.check((select p.prosecdef and p.proconfig @> array['search_path=""'] from pg_proc p
                      where p.oid = 'public.svc_rebuild_rule_signals(text[], text[])'::regprocedure),
                    'svc_rebuild_rule_signals: security definer with an empty search_path');
do $$ begin
  perform public.svc_rebuild_rule_signals(array[]::text[], array['ma200_trend']);
  raise exception 'FAIL [an empty symbol list was accepted]';
exception when others then
  if sqlerrm like 'FAIL%' then raise; end if;
  raise notice 'PASS [svc_rebuild_rule_signals: an empty symbol list is refused (%)]', sqlerrm;
end $$;

rollback;
