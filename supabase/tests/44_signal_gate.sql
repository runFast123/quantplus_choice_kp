-- Signal sanity gate (migration 78, ADR-087): a member sees a signal, and everything made from it, only after the
-- independent checker has confirmed it (verify_status = 'ok'). A platform admin reads every signal and its status. The
-- EOD notifier and the Stay-in Plan use confirmed signals only. The verdict RPC is service-only. Rolled back.
begin;

-- Earlier tests stand in for the checker with this trigger; this test is about the gate itself.
drop trigger if exists qp_confirm on public.trading_signals;

create schema qp_t44;
create function qp_t44.check(p_ok boolean, p_label text) returns void language plpgsql as $$
begin
  if not coalesce(p_ok, false) then raise exception 'FAIL [%]', p_label; end if;
  raise notice 'PASS [%]', p_label;
end $$;
create function qp_t44.login(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated',
    'app_tenant_id', (select default_tenant_id from public.profiles where user_id = p_user))::text, true);
end $$;
-- Rows of a table (or view) for one stock or rule, as the current role sees them.
create function qp_t44.n(p_table text, p_where text default 'true') returns bigint language plpgsql as $$
declare v bigint;
begin
  execute format('select count(*) from public.%I where %s', p_table, p_where) into v;
  return v;
end $$;
-- Daily candles ending today (IST): today closes at p_last, every earlier day at p_flat.
create function qp_t44.candles(p_symbol text, p_flat numeric, p_last numeric) returns void language sql as $$
  insert into public.market_candles (symbol, exchange, interval, ts, open, high, low, close, volume)
  select p_symbol, 'NSE', '1d', ((now() at time zone 'Asia/Kolkata')::date - k)::timestamp at time zone 'Asia/Kolkata',
         x.c, x.c, x.c, x.c, 1000
  from generate_series(259, 0, -1) as k, lateral (select case when k = 0 then p_last else p_flat end as c) x
$$;
create function qp_t44.sig(p_symbol text, p_strategy text, p_type text, p_ago interval, p_payload jsonb) returns bigint
language sql as $$
  insert into public.trading_signals (symbol, exchange, strategy, signal_type, payload, generated_at)
  values (p_symbol, 'NSE', p_strategy, p_type, p_payload, now() - p_ago) returning id
$$;
create function qp_t44.graded(p_id bigint) returns void language sql as $$
  insert into public.signal_outcomes (signal_id, symbol, exchange, strategy, side, signal_day, entry_day, entry_price)
  select id, symbol, exchange, strategy, 'long', (generated_at at time zone 'Asia/Kolkata')::date,
         (generated_at at time zone 'Asia/Kolkata')::date + 1, 100
  from public.trading_signals where id = p_id
$$;
grant usage on schema qp_t44 to authenticated;
grant execute on all functions in schema qp_t44 to authenticated;

insert into auth.users (id, email) values
  ('44444444-0000-4000-8000-00000000000a', 'member@t44.test'),
  ('44444444-0000-4000-8000-00000000000d', 'admin@t44.test');
insert into private.platform_admins (user_id, note) values ('44444444-0000-4000-8000-00000000000d', 'test');

-- Three stocks the member holds. Today QPG1 and QPG2 close under their 200-day average.
insert into public.market_symbols (symbol, exchange, name, is_active, segment, mcap_rank) values
  ('QPG1', 'NSE', 'Gate fixture one', true, 'equity', 11),
  ('QPG2', 'NSE', 'Gate fixture two', true, 'equity', 12),
  ('QPG3', 'NSE', 'Gate fixture three', true, 'equity', 13);
insert into public.market_quotes (symbol, exchange, as_of, last_price)
  select s, 'NSE', now(), 100 from unnest(array['QPG1', 'QPG2', 'QPG3']) s;
select qp_t44.candles('QPG1', 150, 90);
select qp_t44.candles('QPG2', 150, 90);
select qp_t44.candles('QPG3', 100, 100);
update public.subscriptions set plan_code = 'pro', status = 'active' where user_id = '44444444-0000-4000-8000-00000000000a';
insert into public.portfolios (id, tenant_id, user_id)
  select '44444444-0000-4000-8000-000000000101', default_tenant_id, user_id from public.profiles
  where user_id = '44444444-0000-4000-8000-00000000000a';
insert into public.holdings (tenant_id, user_id, portfolio_id, symbol, quantity, avg_price)
  select p.default_tenant_id, p.user_id, '44444444-0000-4000-8000-000000000101', s, 10, 100
  from public.profiles p, unnest(array['QPG1', 'QPG2', 'QPG3']) s where p.user_id = '44444444-0000-4000-8000-00000000000a';
insert into public.notification_prefs (user_id, tenant_id, stay_in)
  select user_id, default_tenant_id, true from public.profiles where user_id = '44444444-0000-4000-8000-00000000000a';

-- Signals, none checked yet. QPG1 and QPG2: a 200-day-trend buy 30 days ago, closed 2 hours ago. QPG3: a trend buy 10 days
-- ago and a newer one 2 days ago. A hidden rule's signal on QPG3 (it will be confirmed, and still stay out of sight).
create temp table ids as
select 'g1buy'  as k, qp_t44.sig('QPG1', 'ma200_trend', 'buy',  interval '30 days', '{"close": 150, "stop": 50}') as id
union all select 'g1exit', qp_t44.sig('QPG1', 'ma200_trend', 'exit', interval '2 hours',
                                      '{"close": 90, "exit_price": 90, "result": "SWING_LOW", "pnl_pct": -40}')
union all select 'g2buy',  qp_t44.sig('QPG2', 'ma200_trend', 'buy',  interval '30 days', '{"close": 150, "stop": 50}')
union all select 'g2exit', qp_t44.sig('QPG2', 'ma200_trend', 'exit', interval '2 hours',
                                      '{"close": 90, "exit_price": 90, "result": "STOP_HIT", "pnl_pct": -40}')
union all select 'g3old',  qp_t44.sig('QPG3', 'sma_trend', 'buy', interval '10 days', '{"close": 95}')
union all select 'g3new',  qp_t44.sig('QPG3', 'ma200_trend', 'buy', interval '2 days', '{"close": 99, "stop": 80}')
union all select 'g3hid',  qp_t44.sig('QPG3', 'strong_trend', 'buy', interval '1 day', '{"close": 98}');
select qp_t44.graded(id) from ids where k in ('g1buy', 'g2buy', 'g3old', 'g3new', 'g3hid');
create function qp_t44.id(p_k text) returns bigint language sql stable as $$ select id from ids where k = p_k $$;

select qp_t44.check((select count(*) = 7 and bool_and(verify_status is null and verified_at is null and verify_note is null)
                       from public.trading_signals where symbol like 'QPG_'), 'a new signal has no verdict');

-- 1. Nothing is confirmed: a member sees no signal and nothing made from one.
select private.refresh_last_signal(array['QPG1', 'QPG2', 'QPG3']);
select private.refresh_research_notes(array['QPG1', 'QPG2', 'QPG3']);
select private.refresh_record_summaries();
select qp_t44.login('44444444-0000-4000-8000-00000000000a');
set local role authenticated;
select qp_t44.check(qp_t44.n('trading_signals', $$symbol like 'QPG_'$$) = 0, 'member: unchecked signals are not read');
select qp_t44.check(qp_t44.n('signal_outcomes', $$symbol like 'QPG_'$$) = 0 and qp_t44.n('rule_trades', $$symbol like 'QPG_'$$) = 0
                    and qp_t44.n('signal_trades', $$symbol like 'QPG_'$$) = 0, 'member: their graded outcomes and trade views are not read either');
select qp_t44.check((select bool_and(last_signal is null and last_signal_strategy is null) from public.market_quotes where symbol like 'QPG_'),
                    'member: no stock shows a last signal');
select qp_t44.check((select bool_and(f ->> 'detail' like 'No rule signal%')
                       from public.research_notes n, jsonb_array_elements(n.factors) f
                      where n.symbol like 'QPG_' and f ->> 'key' = 'signal') and (select count(*) = 3 from public.research_notes where symbol like 'QPG_'),
                    'member: no research note has a Signals line');
select qp_t44.check((select count(*) = 0 from public.strategy_trade_summary where strategy = 'ma200_trend' and trades > 0),
                    'member: the kept trade record counts no unchecked exit');
reset role;

-- 2. A platform admin reads every signal, with its (missing) status.
select qp_t44.login('44444444-0000-4000-8000-00000000000d');
set local role authenticated;
select qp_t44.check(qp_t44.n('trading_signals', $$symbol like 'QPG_'$$) = 7
                    and qp_t44.n('trading_signals', $$symbol like 'QPG_' and verify_status is null$$) = 7, 'admin: every signal, unchecked ones too');
select qp_t44.check(qp_t44.n('signal_outcomes', $$symbol like 'QPG_'$$) = 5, 'admin: every graded outcome');
reset role;

-- 3. Nothing is sent for an unchecked signal.
create temp table r0 as select private.run_eod_notifier() as r;
select qp_t44.check((select (r ->> 'exit_signals')::int = 0 and (r ->> 'stay_in')::int = 0 and jsonb_array_length(r -> 'errors') = 0 from r0),
                    'notifier: no exit message and no Stay-in message for unchecked signals');

-- 4. The verdict RPC is for the service role only, and refuses odd input.
select qp_t44.check(not has_function_privilege('anon', 'public.svc_set_signal_verification(jsonb)', 'execute')
                    and not has_function_privilege('authenticated', 'public.svc_set_signal_verification(jsonb)', 'execute')
                    and has_function_privilege('service_role', 'public.svc_set_signal_verification(jsonb)', 'execute')
                    and not has_function_privilege('authenticated', 'public.svc_refresh_record_summaries()', 'execute')
                    and has_function_privilege('service_role', 'public.svc_refresh_record_summaries()', 'execute'),
                    'grants: the verdict RPC and the summaries refresh are service-only');
select qp_t44.login('44444444-0000-4000-8000-00000000000a');
set local role authenticated;
do $$ begin
  begin perform public.svc_set_signal_verification('[]'::jsonb); raise exception 'FAIL [member called the verdict RPC]';
  exception when others then
    if sqlerrm not ilike '%permission denied%' then raise; end if;
    raise notice 'PASS [a member cannot call the verdict RPC] (%)', sqlerrm;
  end;
  begin update public.trading_signals set verify_status = 'ok' where symbol = 'QPG1'; raise exception 'FAIL [member wrote a verdict]';
  exception when others then
    if sqlerrm not ilike '%permission denied%' then raise; end if;
    raise notice 'PASS [a member cannot write a verdict] (%)', sqlerrm;
  end;
end $$;
reset role;
do $$ begin
  begin perform public.svc_set_signal_verification('{"id": 1}'::jsonb); raise exception 'FAIL [an object was accepted]';
  exception when others then if sqlerrm <> 'INVALID_INPUT' then raise; end if; end;
  begin perform public.svc_set_signal_verification('[{"id": 1, "status": "maybe"}]'::jsonb); raise exception 'FAIL [odd status accepted]';
  exception when others then if sqlerrm <> 'INVALID_INPUT' then raise; end if; end;
  begin perform public.svc_set_signal_verification('[{"status": "ok"}]'::jsonb); raise exception 'FAIL [a row with no id accepted]';
  exception when others then if sqlerrm <> 'INVALID_INPUT' then raise; end if; end;
  begin perform public.svc_set_signal_verification('[{"id": "x1", "status": "ok"}]'::jsonb); raise exception 'FAIL [a non-numeric id accepted]';
  exception when others then if sqlerrm <> 'INVALID_INPUT' then raise; end if; end;
  raise notice 'PASS [the RPC refuses a non-array, an odd status, a missing id and a non-numeric id]';
end $$;
select qp_t44.check((select count(*) = 0 from public.trading_signals where verify_status is not null), 'the refused calls changed nothing');

-- 5. The checker's verdicts: QPG1 confirmed; QPG2's buy does not match, its exit's candles are suspect; QPG3's older buy and
-- the hidden rule's signal are confirmed, its newer buy is left unchecked.
create temp table r1 as
select public.svc_set_signal_verification(jsonb_build_array(
  jsonb_build_object('id', qp_t44.id('g1buy'),  'status', 'ok', 'note', 'ignored for ok'),
  jsonb_build_object('id', qp_t44.id('g1exit'), 'status', 'ok'),
  jsonb_build_object('id', qp_t44.id('g2buy'),  'status', 'mismatch', 'note', 'the recompute finds no 200-day trend buy on this day'),
  jsonb_build_object('id', qp_t44.id('g2exit'), 'status', 'data_suspect', 'note', repeat('x', 400)),
  jsonb_build_object('id', qp_t44.id('g3old'),  'status', 'ok'),
  jsonb_build_object('id', qp_t44.id('g3hid'),  'status', 'ok'),
  jsonb_build_object('id', 999999999,           'status', 'ok'))) as r;
select qp_t44.check((select r = '{"updated": 6, "ok": 4, "mismatch": 1, "data_suspect": 1}'::jsonb from r1), 'the RPC counts what it changed (an unknown id is skipped)');
select qp_t44.check((select count(*) filter (where verify_status = 'ok' and verified_at is not null and verify_note is null) = 4
                            and count(*) filter (where verify_status = 'mismatch' and verify_note like 'the recompute finds no%') = 1
                            and count(*) filter (where verify_status = 'data_suspect' and char_length(verify_note) = 300) = 1
                            and count(*) filter (where verify_status is null) = 1
                       from public.trading_signals where symbol like 'QPG_'), 'verdicts, times and notes are stored; a note is cut at 300 characters; ok keeps none');
do $$ begin
  begin update public.trading_signals set verify_status = 'fine' where symbol = 'QPG1'; raise exception 'FAIL [odd status stored]';
  exception when others then if sqlerrm not ilike '%check constraint%' then raise; end if; end;
  raise notice 'PASS [the table refuses an unknown status]';
end $$;

-- 6. A member now reads the confirmed signals of live rules, and only those.
select qp_t44.login('44444444-0000-4000-8000-00000000000a');
set local role authenticated;
select qp_t44.check(qp_t44.n('trading_signals', $$symbol = 'QPG1'$$) = 2 and qp_t44.n('trading_signals', $$symbol = 'QPG2'$$) = 0
                    and qp_t44.n('trading_signals', $$symbol = 'QPG3'$$) = 1
                    and (select strategy = 'sma_trend' and verify_status = 'ok' from public.trading_signals where symbol = 'QPG3'),
                    'member: confirmed signals of live rules only (not a mismatch, a suspect one, an unchecked one or a hidden rule''s)');
select qp_t44.check(qp_t44.n('signal_outcomes', $$symbol = 'QPG1'$$) = 1 and qp_t44.n('signal_outcomes', $$symbol = 'QPG2'$$) = 0
                    and qp_t44.n('signal_outcomes', $$symbol = 'QPG3'$$) = 1, 'member: graded outcomes follow their signal');
select qp_t44.check(qp_t44.n('rule_trades', $$symbol = 'QPG1' and exit_day is not null and result = 'CLOSED'$$) = 1
                    and qp_t44.n('rule_trades', $$symbol in ('QPG2')$$) = 0, 'member: the trade log shows the confirmed trade, closed, and not the withheld one');
select qp_t44.check((select last_signal = 'exit' and last_signal_strategy = 'ma200_trend' from public.market_quotes where symbol = 'QPG1')
                    and (select last_signal is null from public.market_quotes where symbol = 'QPG2')
                    and (select last_signal = 'buy' and last_signal_strategy = 'sma_trend' from public.market_quotes where symbol = 'QPG3'),
                    'member: a stock''s last signal is its newest confirmed one (set by the RPC, not the newer unchecked buy)');
reset role;

-- 7. The two stored copies made from signals: the research note's Signals line and the kept record.
select private.refresh_research_notes(array['QPG1', 'QPG2', 'QPG3']);
select private.refresh_record_summaries();
select qp_t44.check((select f ->> 'detail' like 'Bullish on%95.00%' and f ->> 'detail' not like '%99.00%'
                       from public.research_notes n, jsonb_array_elements(n.factors) f where n.symbol = 'QPG3' and f ->> 'key' = 'signal')
                    and (select f ->> 'detail' like 'No rule signal%' from public.research_notes n, jsonb_array_elements(n.factors) f
                          where n.symbol = 'QPG2' and f ->> 'key' = 'signal'),
                    'research note: the Signals line reads the confirmed signal (QPG3''s 95, not the newer unchecked 99); a withheld one is none');
select qp_t44.check((select trades = 1 from public.strategy_trade_summary where strategy = 'ma200_trend' and side = 'long'),
                    'the kept trade record counts the confirmed exit only (one of two)');

-- 8. A platform admin still reads everything, and each status.
select qp_t44.login('44444444-0000-4000-8000-00000000000d');
set local role authenticated;
select qp_t44.check(qp_t44.n('trading_signals', $$symbol like 'QPG_'$$) = 7
                    and qp_t44.n('trading_signals', $$symbol like 'QPG_' and verify_status = 'ok'$$) = 4 and qp_t44.n('trading_signals', $$symbol like 'QPG_' and verify_status = 'mismatch'$$) = 1
                    and qp_t44.n('trading_signals', $$symbol like 'QPG_' and verify_status = 'data_suspect'$$) = 1 and qp_t44.n('trading_signals', $$symbol like 'QPG_' and verify_status is null$$) = 1,
                    'admin: every signal with its status');
reset role;

-- 9. The notifier: the confirmed exit is sent (with Bedrock's own wording), the withheld one is not; the Stay-in Plan starts
-- from a confirmed buy only (QPG2's buy did not match).
create temp table r2 as select private.run_eod_notifier() as r;
select qp_t44.check((select (r ->> 'exit_signals')::int = 1 and (r ->> 'stay_in')::int = 1 and jsonb_array_length(r -> 'errors') = 0 from r2),
                    'notifier: one exit message, one Stay-in message, no errors');
select qp_t44.check((select count(*) = 1 and bool_and(data ->> 'symbol' = 'QPG1' and body like 'It closed its trade at ₹90.00. This is the rule''s own research trade%')
                       from public.notifications where data ->> 'symbol' like 'QPG_' and type = 'exit_signal' and data ? 'signal_id' and not data ? 'plan'),
                    'notifier: QPG1''s confirmed exit, "It closed its trade"');
select qp_t44.check((select count(*) = 1 and bool_and(data ->> 'symbol' = 'QPG1') from public.notifications where data ->> 'symbol' like 'QPG_' and data ->> 'plan' = 'stay_in'),
                    'stay-in: QPG1 only; QPG2''s unconfirmed buy starts no plan');

-- 10. A later verdict releases what was held back, once.
select public.svc_set_signal_verification(jsonb_build_array(
  jsonb_build_object('id', qp_t44.id('g2buy'), 'status', 'ok'), jsonb_build_object('id', qp_t44.id('g2exit'), 'status', 'ok')));
create temp table r3 as select private.run_eod_notifier() as r;
select qp_t44.check((select (r ->> 'exit_signals')::int = 1 and (r ->> 'stay_in')::int = 1 from r3)
                    and (select count(*) = 2 from public.notifications where data ->> 'symbol' like 'QPG_' and type = 'exit_signal'
                         and data ->> 'plan' is distinct from 'stay_in' and data ? 'signal_id')
                    and (select count(*) = 2 from public.notifications where data ->> 'symbol' like 'QPG_' and data ->> 'plan' = 'stay_in'),
                    'notifier: once confirmed, the held exit and Stay-in message go out (and nothing is sent twice)');
select qp_t44.check((select count(*) = 1 from public.notifications where data ->> 'symbol' = 'QPG2' and body like 'It closed its trade%'),
                    'notifier: a live rule''s exit never says what closed it (migration 86)');

-- 11. A signal rewritten after its check loses the verdict.
update public.trading_signals set payload = payload || '{"close": 151}' where id = qp_t44.id('g1buy');
select qp_t44.check((select verify_status is null and verified_at is null from public.trading_signals where id = qp_t44.id('g1buy')),
                    'a signal whose content changes goes back to unchecked');
update public.trading_signals set verify_note = null where id = qp_t44.id('g1exit');
select qp_t44.check((select verify_status = 'ok' from public.trading_signals where id = qp_t44.id('g1exit')), 'a change that is not to the signal keeps its verdict');

do $$ begin raise notice 'SIGNAL GATE TESTS PASSED'; end $$;
rollback;
