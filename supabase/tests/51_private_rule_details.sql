-- How a rule decides stays private (migration 86, ADR-097): a member reads a signal's prices, safety level and result, never
-- the numbers a rule compares, what closed a trade, or the conditions and check models. Rolled back.
begin;
create schema qp_t51;
create function qp_t51.check(p_ok boolean, p_label text) returns void language plpgsql as $$
begin
  if not coalesce(p_ok, false) then raise exception 'FAIL [%]', p_label; end if;
  raise notice 'PASS [%]', p_label;
end $$;
create function qp_t51.login(p_user uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
end $$;
grant usage on schema qp_t51 to authenticated;
grant execute on all functions in schema qp_t51 to authenticated;
insert into auth.users (id, email) values
  ('51515151-0000-4000-8000-00000000000a', 'member@t51.test'), ('51515151-0000-4000-8000-00000000000d', 'admin@t51.test');
insert into private.platform_admins (user_id, note) values ('51515151-0000-4000-8000-00000000000d', 'test');
insert into public.market_symbols (symbol, exchange, name) values ('QPPV1', 'NSE', 'Private test');
delete from public.signal_conditions where symbol = 'QPPV1';

insert into public.trading_signals (symbol, exchange, strategy, signal_type, payload, generated_at) values
  ('QPPV1', 'NSE', 'ma200_trend', 'buy', '{"action":"buy","direction":"buy","label":"Trend Strength","close":77.1,"fill":77.1,"stop":73.56,"sma200":77.07}', now() - interval '9 days'),
  ('QPPV1', 'NSE', 'ma200_trend', 'exit', '{"action":"exit","direction":"buy","label":"Trend Strength: safety level broken","close":70,"exit_price":70,"entry_fill":77.1,"entry_day":"2026-12-01","pnl_pct":-9.21,"bars_held":4,"result":"SWING_LOW","level":73.56}', now() - interval '3 days'),
  ('QPPV1', 'NSE', 'supertrend_breakout', 'buy', '{"action":"buy","close":10,"fill":10,"sma200":9,"supertrend":8,"exit_rule":"supertrend_down"}', now() - interval '8 days'),
  ('QPPV1', 'NSE', 'supertrend_breakout', 'exit', '{"action":"exit","close":12,"exit_price":12,"result":"ST_RED","label":"Trend Acceleration: trend turned down"}', now() - interval '2 days'),
  ('QPPV1', 'NSE', 'secular_trend', 'buy', '{"action":"buy","close":10,"fill":10,"line":-150,"secular":-249.3,"secular_signal":-256.9}', now() - interval '7 days'),
  ('QPPV1', 'NSE', 'sma_trend', 'buy', '{"action":"buy","close":10,"fill":10,"rsi":60,"month":"2026-11"}', now() - interval '6 days'),
  ('QPPV1', 'NSE', 'rsi_dip', 'buy', '{"action":"buy","close":10,"rsi":28}', now() - interval '5 days');
update public.trading_signals set verify_status = 'ok', verified_at = now() where symbol = 'QPPV1';
insert into public.signal_conditions (strategy, symbol, exchange, signal_day, top300, features, version)
values ('ma200_trend', 'QPPV1', 'NSE', current_date - 9, false, '{"d200": 0.01}', 't');

select qp_t51.check((select payload = '{"action":"buy","direction":"buy","label":"Trend Strength","close":77.1,"fill":77.1,"stop":73.56}'
                       from public.trading_signals where symbol = 'QPPV1' and strategy = 'ma200_trend' and signal_type = 'buy'),
                    'a bullish signal keeps its price and safety level only');
select qp_t51.check((select payload = '{"action":"exit","direction":"buy","label":"Trend Strength: bearish","close":70,"exit_price":70,"entry_fill":77.1,"entry_day":"2026-12-01","pnl_pct":-9.21,"bars_held":4,"result":"CLOSED"}'
                       from public.trading_signals where symbol = 'QPPV1' and strategy = 'ma200_trend' and signal_type = 'exit'),
                    'a bearish signal keeps its result, not what closed it');
select qp_t51.check((select payload ? 'rsi' from public.trading_signals where symbol = 'QPPV1' and strategy = 'rsi_dip'),
                    'a rule members cannot see is stored as before');
-- Writing the dropped fields again changes nothing, so the verdict stands; a changed price still clears it.
update public.trading_signals set payload = payload || '{"sma200": 77.07}' where symbol = 'QPPV1' and strategy = 'ma200_trend' and signal_type = 'buy';
select qp_t51.check((select verify_status = 'ok' and not payload ? 'sma200' from public.trading_signals
                      where symbol = 'QPPV1' and strategy = 'ma200_trend' and signal_type = 'buy'), 'a dropped field cannot come back, and the verdict stands');
update public.trading_signals set payload = payload || '{"close": 78}' where symbol = 'QPPV1' and strategy = 'ma200_trend' and signal_type = 'buy';
select qp_t51.check((select verify_status is null from public.trading_signals
                      where symbol = 'QPPV1' and strategy = 'ma200_trend' and signal_type = 'buy'), 'a changed price clears the verdict, as before');
update public.trading_signals set verify_status = 'ok', verified_at = now() where symbol = 'QPPV1';

select qp_t51.login('51515151-0000-4000-8000-00000000000a');
set local role authenticated;
select qp_t51.check((select count(*) = 6 from public.trading_signals where symbol = 'QPPV1'), 'a member reads the live rules'' signals');
select qp_t51.check(not exists (select 1 from public.trading_signals s, lateral jsonb_each_text(s.payload) e
                                 where s.symbol = 'QPPV1' and (e.key ~* '(sma|ema|rsi|super|secular|line|level|month|rule)'
                                       or (e.key in ('label', 'result') and e.value ~* '(swing|st_red|safety|turned|sma|rsi)'))),
                    'nothing in them says how a rule decides');
select qp_t51.check((select count(*) = 0 from public.signal_conditions) and (select count(*) = 0 from public.signal_check_models),
                    'conditions and check models are not for members');
reset role;
select qp_t51.login('51515151-0000-4000-8000-00000000000d');
set local role authenticated;
select qp_t51.check((select count(*) = 1 from public.signal_conditions where symbol = 'QPPV1'), 'a platform admin still reads conditions');
reset role;
rollback;
