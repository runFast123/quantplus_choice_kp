-- A stock that leaves the 500 largest keeps its open trade followed to the exit (migration 69, ADR-077); it gets no new
-- buy, and a small company without an open trade is still not read. Bedrock fixture of test 19. Rolled back.
begin;

-- [078] fixture signals stand for ones the signal checker confirmed (see supabase_shim.sql)
create trigger qp_confirm before insert on public.trading_signals for each row execute function test_support.auto_verify();
create schema qp_t37;
create function qp_t37.check(p_ok boolean, p_label text) returns void language plpgsql as $$
begin
  if not coalesce(p_ok, false) then raise exception 'FAIL [%]', p_label; end if;
  raise notice 'PASS [%]', p_label;
end $$;
create function qp_t37.day(p_d integer) returns timestamptz language sql immutable as $$
  select date_trunc('day', now()) - (400 - p_d + 1) * interval '1 day' + interval '10 hours'
$$;
-- 100 for 300 sessions, then up 0.5 a day with dips to 98 on days 304 and 310: Bedrock buys on day 311 (stop 97) and
-- closes on day 350, when the price falls to 90 and under
create function qp_t37.load(p_symbol text, p_from integer, p_to integer) returns void language sql as $$
  insert into public.market_candles (symbol, exchange, interval, ts, open, high, low, close, volume)
  select p_symbol, 'NSE', '1d', qp_t37.day(d), c, c + 1, c - 1, c, 1000000
  from generate_series(p_from, p_to) d, lateral (select (case when d <= 300 then 100 when d in (304, 310) then 98 when d >= 350 then 90 - 0.1 * (d - 350)
                                       else 100 + 0.5 * (d - 300) end)::numeric c) x
$$;

delete from public.trading_signals where strategy = 'ma200_trend';        -- only the fixtures' trades count (rolled back)
insert into public.market_symbols (symbol, exchange, name, is_active, segment, mcap_rank) values
  ('QPFO1', 'NSE', 'Leaves the 500 with a trade open', true, 'equity', 1),
  ('QPFO2', 'NSE', 'Small company, no trade', true, 'equity', 900);
select qp_t37.load('QPFO1', 1, 340);
select qp_t37.load('QPFO2', 1, 400);

select private.refresh_ma200_trend(array['QPFO1']);
select qp_t37.check((select count(*) filter (where signal_type = 'buy') = 1 and count(*) filter (where signal_type = 'exit') = 0
                       from public.trading_signals where symbol = 'QPFO1' and strategy = 'ma200_trend'),
                    'fixture: a buy, still open on day 340');
select qp_t37.check(private.rule_open('QPFO1', 'NSE', 'ma200_trend') and not private.rule_open('QPFO2', 'NSE', 'ma200_trend'),
                    'rule_open: the last signal is a buy');

-- the company slips to #900, and the next 60 sessions arrive (the price falls under the stop on day 350)
update public.market_symbols set mcap_rank = 900 where symbol = 'QPFO1';
select qp_t37.load('QPFO1', 341, 400);
select private.refresh_ma200_trend(array['QPFO1', 'QPFO2']);

select qp_t37.check((select count(*) = 1 and bool_and(payload->>'result' = 'SWING_LOW')
                       from public.trading_signals where symbol = 'QPFO1' and strategy = 'ma200_trend' and signal_type = 'exit'),
                    'outside the 500: the open trade still closes under its stop');
select qp_t37.check((select count(*) = 1 from public.trading_signals where symbol = 'QPFO1' and strategy = 'ma200_trend' and signal_type = 'buy'),
                    'outside the 500: no new buy');
select qp_t37.check(not private.rule_open('QPFO1', 'NSE', 'ma200_trend'), 'after the exit the stock is no longer read');
select qp_t37.check(not exists (select 1 from public.trading_signals where symbol = 'QPFO2' and strategy = 'ma200_trend'),
                    'a small company without an open trade gets nothing');
select qp_t37.check(private.refresh_ma200_trend(array['QPFO1', 'QPFO2']) = 0, 'refresh: re-running adds nothing');
select qp_t37.check(not has_function_privilege('authenticated', 'private.rule_open(text, public.exchange_code, text)', 'execute'),
                    'grants: rule_open is not for members');

rollback;
