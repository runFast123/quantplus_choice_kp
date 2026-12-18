-- A company changes its NSE symbol (migration 73, ADR-081): private.move_symbol carries its market data to the new
-- symbol (the new ticker's row wins where both have one), the rules continue after their last stored signal instead
-- of replaying the past, and the old symbol retires with a note and its successor. Members cannot call it. Rolled back.
begin;
-- [078] fixture signals stand for ones the signal checker confirmed (see supabase_shim.sql)
create trigger qp_confirm before insert on public.trading_signals for each row execute function test_support.auto_verify();
-- Migration 76: every rule is live for this test (it checks the rules, not which ones members see).
update public.rule_settings set status = 'live';

create schema qp_t40;
create function qp_t40.check(p_ok boolean, p_label text) returns void language plpgsql as $$
begin
  if not coalesce(p_ok, false) then raise exception 'FAIL [%]', p_label; end if;
  raise notice 'PASS [%]', p_label;
end $$;
create function qp_t40.ts(p_day date) returns timestamptz language sql immutable as $$
  select (p_day::timestamp + interval '10 hours') at time zone 'UTC'
$$;
create function qp_t40.close(p_symbol text, p_day date) returns numeric language sql stable as $$
  select close from public.market_candles
   where symbol = p_symbol and exchange = 'NSE' and interval = '1d' and ts = qp_t40.ts(p_day)
$$;
grant usage on schema qp_t40 to authenticated, anon;
grant execute on all functions in schema qp_t40 to authenticated, anon;

-- Ranks past 500, so private.history_for_rank leaves the history lengths as given.
insert into public.market_symbols (symbol, exchange, name, sector, is_active, segment, mcap_rank, history_days) values
  ('QPOLD', 'NSE', 'Old name Ltd', 'Financial Services', true, 'equity', 601, 760),
  ('QPNEW', 'NSE', 'New name Ltd', 'Financial Services', true, 'equity', 602, 400);

-- A repaired day under the old symbol, then the old history (3 days) and the new ticker's (the shared last day, one more).
insert into public.candle_overrides (symbol, exchange, ts, open, high, low, close, volume, basis_date, source, reason)
values ('QPOLD', 'NSE', qp_t40.ts('2026-12-01'), 100, 102, 99, 101.5, 900, '2026-12-01', 'choice', 'placeholder');
insert into public.market_candles (symbol, exchange, interval, ts, open, high, low, close, volume) values
  ('QPOLD', 'NSE', '1d', qp_t40.ts('2026-12-01'), 100, 100, 100, 100, 0),
  ('QPOLD', 'NSE', '1d', qp_t40.ts('2026-12-02'), 101, 103, 100, 102, 1000),
  ('QPOLD', 'NSE', '1d', qp_t40.ts('2026-12-03'), 102, 104, 101, 103, 1100),
  ('QPNEW', 'NSE', '1d', qp_t40.ts('2026-12-03'), 102, 104, 101, 103.5, 1100),
  ('QPNEW', 'NSE', '1d', qp_t40.ts('2026-12-04'), 103, 105, 102, 104, 1200);
select qp_t40.check(qp_t40.close('QPOLD', '2026-12-01') = 101.5, 'the repaired day is stored under the old symbol');

-- A stored buy and its grade under the old symbol; a quote and a news cursor under both.
insert into public.trading_signals (symbol, exchange, strategy, signal_type, payload, generated_at)
values ('QPOLD', 'NSE', 'strong_trend', 'buy', '{"action":"buy"}', qp_t40.ts('2026-12-02'));
insert into public.signal_outcomes (signal_id, symbol, exchange, strategy, side, signal_day, entry_day, entry_price)
select id, 'QPOLD', 'NSE', 'strong_trend', 'long', '2026-12-02', '2026-12-03', 102
  from public.trading_signals where symbol = 'QPOLD';
insert into public.market_quotes (symbol, exchange, as_of, last_price) values
  ('QPOLD', 'NSE', qp_t40.ts('2026-12-03'), 103), ('QPNEW', 'NSE', qp_t40.ts('2026-12-04'), 104);
insert into public.news_search_cursor (symbol, exchange) values ('QPOLD', 'NSE'), ('QPNEW', 'NSE');

-- Before the move a rule on the new symbol would start at session 0 (it has no stored signal): the double count.
select qp_t40.check(private.rule_resume('QPNEW', 'NSE', 'strong_trend',
                      array[qp_t40.ts('2026-12-01'), qp_t40.ts('2026-12-02'), qp_t40.ts('2026-12-03'), qp_t40.ts('2026-12-04')], 1) = 0,
                    'before the move the new symbol has no record to continue');

-- 1. The move.
select qp_t40.check((select private.move_symbol('QPOLD', 'QPNEW', 'NSE', 'Old name Ltd changed its NSE symbol to QPNEW.')
                     ->> 'market_candles') = '2', 'the two days only the old symbol had are moved');
select qp_t40.check((select count(*) from public.market_candles where symbol = 'QPNEW') = 4
                    and not exists (select 1 from public.market_candles where symbol = 'QPOLD'),
                    'the new symbol has the whole history; the old has none');
select qp_t40.check(qp_t40.close('QPNEW', '2026-12-03') = 103.5, 'where both had a day, the new ticker''s copy is kept');
select qp_t40.check(qp_t40.close('QPNEW', '2026-12-01') = 101.5
                    and exists (select 1 from public.candle_overrides where symbol = 'QPNEW' and ts = qp_t40.ts('2026-12-01'))
                    and not exists (select 1 from public.candle_overrides where symbol = 'QPOLD'),
                    'the repaired day and its override move with it');
select qp_t40.check((select count(*) from public.trading_signals where symbol = 'QPNEW' and strategy = 'strong_trend') = 1
                    and (select o.symbol from public.signal_outcomes o
                          join public.trading_signals t on t.id = o.signal_id where t.symbol = 'QPNEW') = 'QPNEW',
                    'the stored signal and its grade move, keeping their id');
select qp_t40.check((select last_price from public.market_quotes where symbol = 'QPNEW') = 104
                    and not exists (select 1 from public.market_quotes where symbol = 'QPOLD')
                    and (select count(*) from public.news_search_cursor where symbol in ('QPOLD', 'QPNEW')) = 1,
                    'one-row-per-symbol tables keep the new ticker''s row');

-- 2. The rules continue the record: an open buy is followed again, nothing before it is replayed.
select qp_t40.check(private.rule_resume('QPNEW', 'NSE', 'strong_trend',
                      array[qp_t40.ts('2026-12-01'), qp_t40.ts('2026-12-02'), qp_t40.ts('2026-12-03'), qp_t40.ts('2026-12-04')], 1) = 1,
                    'after the move the rule resumes at the open buy, not at session 0');

-- 3. The old symbol retires like TATAMOTORS; the new one keeps the longer history.
select qp_t40.check((select not is_active and mcap_rank is null and successors = '{QPNEW}'
                            and status_note = 'Old name Ltd changed its NSE symbol to QPNEW.'
                       from public.market_symbols where symbol = 'QPOLD'),
                    'the old symbol is retired with its note and successor');
select qp_t40.check((select history_days from public.market_symbols where symbol = 'QPNEW') = 760
                    and (select is_active from public.market_symbols where symbol = 'QPNEW'),
                    'the new symbol stays listed and keeps the longer history');

-- 4. Bad calls change nothing.
do $$ begin
  perform private.move_symbol('QPNEW', 'QPNEW', 'NSE', 'x');
  raise exception 'FAIL [the same symbol twice is refused]';
exception when raise_exception then
  if sqlerrm <> 'INVALID_INPUT' then raise; end if;
  raise notice 'PASS [the same symbol twice is refused]';
end $$;
do $$ begin
  perform private.move_symbol('QPNOPE', 'QPNEW', 'NSE', 'x');
  raise exception 'FAIL [an unknown symbol is refused]';
exception when raise_exception then
  if sqlerrm <> 'NOT_FOUND' then raise; end if;
  raise notice 'PASS [an unknown symbol is refused]';
end $$;

-- 5. Members and visitors cannot call it.
set local role authenticated;
do $$ begin
  perform private.move_symbol('QPNEW', 'QPOLD', 'NSE', 'x');
  raise exception 'FAIL [a member cannot move a symbol]';
exception when insufficient_privilege then raise notice 'PASS [a member cannot move a symbol]';
end $$;
reset role;
set local role anon;
do $$ begin
  perform private.move_symbol('QPNEW', 'QPOLD', 'NSE', 'x');
  raise exception 'FAIL [a visitor cannot move a symbol]';
exception when insufficient_privilege then raise notice 'PASS [a visitor cannot move a symbol]';
end $$;
reset role;

do $$ begin raise notice 'SYMBOL CHANGE TESTS PASSED'; end $$;
rollback;
