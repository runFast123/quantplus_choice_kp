-- The four rules of the owner's spec (migration 77) against the independent checker (pipelines/eod/verify_signals.py).
-- tests/fixtures/42_pdf_rules.json holds made-up daily candles for a few stocks and the signals the checker expects from
-- them (written by tests/fixtures/make_pdf_rules_fixtures.py). The SQL rules must give exactly those: the same rule,
-- type, session and price (a Trend Strength exit also names the buy it closes). The harness hands the file in as the
-- setting test.fixture. Rolled back.
begin;

create schema qp_t42;
create function qp_t42.check(p_ok boolean, p_label text) returns void language plpgsql as $$
begin
  if not coalesce(p_ok, false) then raise exception 'FAIL [%]', p_label; end if;
  raise notice 'PASS [%]', p_label;
end $$;

create table qp_t42.fx as select current_setting('test.fixture')::jsonb as j;

create function qp_t42.load(p_symbol text, p_from integer, p_to integer) returns void language sql as $$
  insert into public.market_candles (symbol, exchange, interval, ts, open, high, low, close, volume)
  select p_symbol, 'NSE', '1d', ((q.s -> 'days' ->> (i - 1))::date)::timestamp at time zone 'Asia/Kolkata',
         (q.s -> 'o' ->> (i - 1))::numeric, (q.s -> 'h' ->> (i - 1))::numeric,
         (q.s -> 'l' ->> (i - 1))::numeric, (q.s -> 'c' ->> (i - 1))::numeric, 1000000
  from (select f.j -> 'stocks' -> p_symbol as s from qp_t42.fx f) q, generate_series(p_from, p_to) i
$$;

delete from public.trading_signals where strategy in ('ma200_trend', 'supertrend_breakout', 'secular_trend', 'sma_trend');
insert into public.market_symbols (symbol, exchange, name, is_active, segment, mcap_rank)
select s.key, 'NSE', 'Fixture ' || s.key, true, 'equity', (s.value ->> 'rank')::int
from qp_t42.fx f, jsonb_each(f.j -> 'stocks') s;

-- Stocks with a cut are loaded in two nightly runs; the others at once.
select qp_t42.load(s.key, 1, coalesce((s.value ->> 'cut')::int, jsonb_array_length(s.value -> 'days')))
from qp_t42.fx f, jsonb_each(f.j -> 'stocks') s;

create function qp_t42.run(p_all boolean default true) returns integer language sql as $$
  select private.refresh_ma200_trend(array(select key from qp_t42.fx f, jsonb_each(f.j -> 'stocks')))
       + private.refresh_supertrend_breakout(array(select key from qp_t42.fx f, jsonb_each(f.j -> 'stocks')))
       + private.refresh_secular_trend(array(select key from qp_t42.fx f, jsonb_each(f.j -> 'stocks')))
       + private.refresh_sma_trend(array(select key from qp_t42.fx f, jsonb_each(f.j -> 'stocks')))
$$;
select qp_t42.run();

-- Second night: the rest of the candles (and one company slips out of the 500 largest).
update public.market_symbols set mcap_rank = 900
 where symbol in (select s.key from qp_t42.fx f, jsonb_each(f.j -> 'stocks') s where (s.value ->> 'rank_after') is not null);
select qp_t42.load(s.key, (s.value ->> 'cut')::int + 1, jsonb_array_length(s.value -> 'days'))
from qp_t42.fx f, jsonb_each(f.j -> 'stocks') s where (s.value ->> 'cut') is not null;
select qp_t42.run();

create table qp_t42.exp as
select s.key as sym, e ->> 'rule' as rule, e ->> 'type' as typ, (e ->> 'day')::date as day, (e ->> 'price')::numeric as price,
       (e ->> 'stop')::numeric as stop, (e ->> 'pnl')::numeric as pnl, (e ->> 'entry_day')::date as entry_day
from qp_t42.fx f, jsonb_each(f.j -> 'stocks') s, jsonb_array_elements(s.value -> 'expected') e;
create table qp_t42.act as
select t.symbol as sym, t.strategy as rule, t.signal_type as typ, (t.generated_at at time zone 'Asia/Kolkata')::date as day,
       (t.payload ->> 'close')::numeric as price, (t.payload ->> 'stop')::numeric as stop,
       (t.payload ->> 'pnl_pct')::numeric as pnl, (t.payload ->> 'entry_day')::date as entry_day, t.payload
from public.trading_signals t
where t.symbol like 'PDF%' and t.strategy in ('ma200_trend', 'supertrend_breakout', 'secular_trend', 'sma_trend');

select qp_t42.check((select count(*) from qp_t42.exp where rule = 'ma200_trend' and typ = 'buy') >= 4
                and (select count(*) from qp_t42.exp where rule = 'ma200_trend' and typ = 'exit') >= 4
                and (select count(*) from qp_t42.exp where rule = 'supertrend_breakout' and typ = 'buy') >= 4
                and (select count(*) from qp_t42.exp where rule = 'supertrend_breakout' and typ = 'exit') >= 4
                and (select count(*) from qp_t42.exp where rule = 'secular_trend') >= 1
                and (select count(*) from qp_t42.exp where rule = 'sma_trend') >= 3,
                'fixture: the checker expects several signals of every rule, entries and exits');

-- The parity: every expected signal is stored with the same rule, type, session, price (and the Bedrock stop), and
-- nothing else is stored.
select qp_t42.check(not exists (select sym, rule, typ, day, price, stop, entry_day from qp_t42.exp
                                 except select sym, rule, typ, day, price, stop, entry_day from qp_t42.act),
                    'parity: every signal the checker expects is stored');
select qp_t42.check(not exists (select sym, rule, typ, day, price, stop, entry_day from qp_t42.act
                                 except select sym, rule, typ, day, price, stop, entry_day from qp_t42.exp),
                    'parity: no signal is stored that the checker does not expect');
select qp_t42.check((select count(*) from qp_t42.exp) = (select count(*) from qp_t42.act),
                    'parity: the same number of signals');
select qp_t42.check(not exists (select 1 from qp_t42.exp e join qp_t42.act a
                                   on a.sym = e.sym and a.rule = e.rule and a.typ = e.typ and a.day = e.day
                                  and a.entry_day is not distinct from e.entry_day
                                 where e.typ = 'exit' and abs(e.pnl - a.pnl) > 0.011),
                    'exits: the result is (exit close / signal close - 1) x 100');

-- Per rule.
select qp_t42.check(not exists (select 1 from qp_t42.act where rule in ('secular_trend', 'sma_trend') and typ <> 'buy'),
                    'Phoenix and Vanguard (long term): entries only, never an exit');
select qp_t42.check(not exists (select 1 from qp_t42.act where typ = 'buy' and (payload ->> 'fill')::numeric is distinct from price),
                    'every entry: the price is the signal session''s close (also stored as its fill)');
select qp_t42.check(not exists (select 1 from qp_t42.act where rule = 'ma200_trend' and typ = 'buy'
                                  and (stop is null or payload ? 'review_sessions')),
                    'Bedrock: the stop (a swing low) is stored, no 4 x ATR stop and no 60-session review');
select qp_t42.check(not exists (select 1 from qp_t42.act where rule = 'ma200_trend' and typ = 'exit'
                                  and (payload ->> 'result' <> 'SWING_LOW' or price >= (payload ->> 'level')::numeric
                                       or (payload ->> 'entry_fill')::numeric is null)),
                    'Bedrock: an exit is a close under the stop, result SWING_LOW, with the signal close as its entry');
select qp_t42.check(not exists (select 1 from qp_t42.act where rule = 'supertrend_breakout' and typ = 'exit'
                                  and payload ->> 'result' <> 'ST_RED'),
                    'Voyager: an exit is the session Supertrend turned bearish, result ST_RED');
select qp_t42.check(not exists (select 1 from (
                                  select typ, lag(typ) over (partition by sym, rule order by day, typ) as prev
                                  from qp_t42.act where rule = 'supertrend_breakout') x
                                where x.typ = 'buy' and x.prev = 'buy'),
                    'Voyager: one trade at a time changes nothing, its flips alternate (a buy never follows a buy)');
-- Bedrock (ADR-089): every fresh transition is its own trade; each exit closes the buy it names.
select qp_t42.check(exists (select 1 from qp_t42.act b join qp_t42.act x
                              on x.sym = b.sym and x.rule = b.rule and x.typ = 'exit' and x.entry_day = b.day
                            join qp_t42.act b2 on b2.sym = b.sym and b2.rule = b.rule and b2.typ = 'buy'
                             and b2.day > b.day and b2.day < x.day
                           where b.rule = 'ma200_trend' and b.typ = 'buy'),
                    'Bedrock: a buy is made while an earlier trade is still open (trades overlap)');
select qp_t42.check(not exists (select 1 from qp_t42.act x
                                 where x.rule = 'ma200_trend' and x.typ = 'exit'
                                   and not exists (select 1 from qp_t42.act b
                                                    where b.sym = x.sym and b.rule = x.rule and b.typ = 'buy'
                                                      and b.day = x.entry_day and b.day < x.day
                                                      and (x.payload ->> 'entry_fill')::numeric = b.price
                                                      and (x.payload ->> 'level')::numeric = b.stop)),
                    'Bedrock: every exit names an earlier buy of its own day and carries that buy''s price and safety level');
select qp_t42.check(not exists (select sym, entry_day from qp_t42.act where rule = 'ma200_trend' and typ = 'exit'
                                 group by sym, entry_day having count(*) > 1),
                    'Bedrock: a buy is closed by at most one exit');
select qp_t42.check(not exists (select 1 from qp_t42.act x join public.market_candles c
                                    on c.symbol = x.sym and c.exchange = 'NSE' and c.interval = '1d'
                                   and (c.ts at time zone 'Asia/Kolkata')::date > x.entry_day and (c.ts at time zone 'Asia/Kolkata')::date < x.day
                                 where x.rule = 'ma200_trend' and x.typ = 'exit' and c.close < (x.payload ->> 'level')::numeric),
                    'Bedrock: an exit is the FIRST later close under its own buy''s safety level');
select qp_t42.check(exists (select 1 from qp_t42.act where rule = 'ma200_trend' and typ = 'exit' group by sym, day having count(*) > 1),
                    'Bedrock: two trades whose levels break on one close both get their exit (stored a second apart)');
select qp_t42.check(not exists (select 1 from qp_t42.act x
                                 where x.rule = 'ma200_trend' and x.typ = 'exit'
                                   and not exists (select 1 from public.market_candles c
                                                    where c.symbol = x.sym and c.exchange = 'NSE' and c.interval = '1d'
                                                      and (c.ts at time zone 'Asia/Kolkata')::date = x.day)),
                    'Bedrock: a second exit on a session is still stamped on that session''s day');
select qp_t42.check(not exists (select 1 from qp_t42.act where sym = 'PDFF'), 'a company outside the 500 largest: no signal');
select qp_t42.check((select count(*) from qp_t42.act where sym = 'PDFD' and rule = 'sma_trend' and typ = 'buy') >=
                    (select count(*) from qp_t42.act where sym = 'PDFE' and rule = 'sma_trend' and typ = 'buy') + 1,
                    'Vanguard: a month counts only once its last session is stored (the same prices, ending mid-month, give one fewer)');
select qp_t42.check((select count(*) from qp_t42.act where sym = 'PDFI' and typ = 'buy') =
                    (select count(*) from qp_t42.exp where sym = 'PDFI' and typ = 'buy'),
                    'outside the 500 later: the open trade is followed to its exit and no new buy is made');
select qp_t42.check(not exists (select 1 from qp_t42.act a join qp_t42.act b using (sym, rule)
                                 where a.sym in ('PDFG', 'PDFH', 'PDFJ', 'PDFK') and a.typ = b.typ and a.day = b.day
                                   and a.entry_day is not distinct from b.entry_day and a.ctid <> b.ctid),
                    'two nightly runs: nothing is written twice');
select qp_t42.check((select count(*) from qp_t42.act where sym = 'PDFK' and rule = 'ma200_trend' and typ = 'buy') =
                    (select count(*) from qp_t42.exp where sym = 'PDFK' and rule = 'ma200_trend' and typ = 'buy')
                and (select count(*) from qp_t42.act where sym = 'PDFK' and rule = 'ma200_trend' and typ = 'exit') =
                    (select count(*) from qp_t42.exp where sym = 'PDFK' and rule = 'ma200_trend' and typ = 'exit'),
                    'outside the 500 later, several Bedrock trades open: each is followed to its own exit and no buy is made');
select qp_t42.check((select count(*) from qp_t42.act where sym = 'PDFJ') = (select count(*) from qp_t42.act where sym = 'PDFB')
                and not exists (select a.rule, a.typ, a.day, a.entry_day, a.price from qp_t42.act a where a.sym = 'PDFJ'
                                except select b.rule, b.typ, b.day, b.entry_day, b.price from qp_t42.act b where b.sym = 'PDFB'),
                    'two runs through several open Bedrock trades give exactly the signals of one run');
select qp_t42.check(private.rule_open('PDFB', 'NSE', 'ma200_trend')
                and (select count(*) from private.rule_open_buys('PDFB', 'NSE', 'ma200_trend')) >= 2
                and not private.rule_open('PDFF', 'NSE', 'ma200_trend'),
                    'rule_open: several Bedrock buys can be open at once; each exit closes only its own');

select qp_t42.check(qp_t42.run() = 0, 'refresh: running it again adds nothing');
select qp_t42.check((select count(*) from public.trading_signals where symbol like 'PDF%'
                       and strategy in ('ma200_trend', 'supertrend_breakout', 'secular_trend', 'sma_trend')) = (select count(*) from qp_t42.exp),
                    'refresh: the stored record is unchanged by the second run');

-- Rebuilding only these rules: delete and write again, the same signals.
select private.rebuild_rule_signals(array['PDFA', 'PDFB', 'PDFC'], array['ma200_trend', 'supertrend_breakout', 'secular_trend', 'sma_trend']);
select qp_t42.check(not exists (select t.symbol, t.strategy, t.signal_type, (t.generated_at at time zone 'Asia/Kolkata')::date, (t.payload ->> 'close')::numeric
                                  from public.trading_signals t where t.symbol in ('PDFA', 'PDFB', 'PDFC')
                                   and t.strategy in ('ma200_trend', 'supertrend_breakout', 'secular_trend', 'sma_trend')
                                except select sym, rule, typ, day, price from qp_t42.exp where sym in ('PDFA', 'PDFB', 'PDFC'))
                and not exists (select sym, rule, typ, day, price from qp_t42.exp where sym in ('PDFA', 'PDFB', 'PDFC')
                                except select t.symbol, t.strategy, t.signal_type, (t.generated_at at time zone 'Asia/Kolkata')::date, (t.payload ->> 'close')::numeric
                                  from public.trading_signals t where t.symbol in ('PDFA', 'PDFB', 'PDFC')
                                   and t.strategy in ('ma200_trend', 'supertrend_breakout', 'secular_trend', 'sma_trend')),
                    'rebuild: deleting and regenerating these four rules from the stored candles gives the same signals');

rollback;
