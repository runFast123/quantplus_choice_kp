-- Live or Hidden (migration 76, ADR-086): a hidden rule's signals and everything made from them are out of a member's
-- reach (tables and views), a platform admin still reads them; only a platform admin switches a rule; the EOD notifier
-- and the Stay-in Plan skip a hidden rule; a stock's last signal and research note follow the setting. Rolled back.
begin;

-- [078] fixture signals stand for ones the signal checker confirmed (see supabase_shim.sql)
create trigger qp_confirm before insert on public.trading_signals for each row execute function test_support.auto_verify();
create schema qp_t42;
create function qp_t42.check(p_ok boolean, p_label text) returns void language plpgsql as $$
begin
  if not coalesce(p_ok, false) then raise exception 'FAIL [%]', p_label; end if;
  raise notice 'PASS [%]', p_label;
end $$;
create function qp_t42.login(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated',
    'app_tenant_id', (select default_tenant_id from public.profiles where user_id = p_user))::text, true);
end $$;
-- Rows of a table (or view) for one rule, as the current role sees them.
create function qp_t42.n(p_table text, p_rule text) returns bigint language plpgsql as $$
declare v bigint;
begin
  execute format('select count(*) from public.%I where strategy = %L', p_table, p_rule) into v;
  return v;
end $$;
grant usage on schema qp_t42 to authenticated;
grant execute on all functions in schema qp_t42 to authenticated;

insert into auth.users (id, email) values
  ('42424242-0000-4000-8000-00000000000a', 'member@t42.test'),
  ('42424242-0000-4000-8000-00000000000d', 'admin@t42.test');
insert into private.platform_admins (user_id, note) values ('42424242-0000-4000-8000-00000000000d', 'test');

-- The seed: four live rules, three hidden.
select qp_t42.check((select count(*) filter (where status = 'live') = 4 and count(*) filter (where status = 'hidden') = 3
                       and bool_and(status = 'live') filter (where key in ('ma200_trend', 'secular_trend', 'supertrend_breakout', 'sma_trend'))
                     from public.rule_settings), 'seed: four live, three hidden');

-- A made-up stock with a live rule (ma200_trend) and a hidden one (strong_trend), each buy graded and closed, and a
-- replaced rule's row. One row of each record table per rule.
insert into public.market_symbols (symbol, exchange, name, is_active) values ('QPRS1', 'NSE', 'Rule settings fixture', true);
insert into public.market_quotes (symbol, exchange, as_of, last_price) values ('QPRS1', 'NSE', now(), 100);
create function qp_t42.sig(p_strategy text, p_type text, p_at text, p_payload jsonb) returns bigint
language sql as $$
  insert into public.trading_signals (symbol, exchange, strategy, signal_type, payload, generated_at)
  values ('QPRS1', 'NSE', p_strategy, p_type, p_payload, (p_at || ' 16:00+05:30')::timestamptz) returning id
$$;
create function qp_t42.graded(p_id bigint, p_entry_day date, p_price numeric) returns void language sql as $$
  insert into public.signal_outcomes (signal_id, symbol, exchange, strategy, side, signal_day, entry_day, entry_price)
  select id, symbol, exchange, strategy, 'long', (generated_at at time zone 'Asia/Kolkata')::date, p_entry_day, p_price
  from public.trading_signals where id = p_id
$$;
select qp_t42.graded(qp_t42.sig('ma200_trend', 'buy', '2026-02-02', '{"close": 50}'), '2026-02-03', 50.5);
select qp_t42.sig('ma200_trend', 'exit', '2026-02-20', '{"exit_price": 55, "entry_fill": 50.5, "result": "REVIEW_60"}');
select qp_t42.graded(qp_t42.sig('strong_trend', 'buy', '2026-03-02', '{"close": 60}'), '2026-03-03', 60.5);
select qp_t42.sig('strong_trend', 'exit', '2026-03-20', '{"exit_price": 66, "entry_fill": 60.5, "result": "REVIEW_60"}');
select qp_t42.sig('sma_20_50_cross', 'buy', '2026-01-02', '{"close": 40}');
insert into public.signal_watch (symbol, exchange, strategy, signal_day, limit_price, stop)
  select 'QPRS1', 'NSE', k, '2026-03-02', 10, 9 from unnest(array['ma200_trend', 'strong_trend']) k;
insert into public.signal_checks (strategy, symbol, exchange, signal_day, label, version)
  select k, 'QPRS1', 'NSE', '2026-03-02', 'weak', 'v1' from unnest(array['ma200_trend', 'strong_trend']) k;
insert into public.signal_check_models (strategy, valid_from, version, model)
  select k, '2026-01-01', 'v1', '{}' from unnest(array['ma200_trend', 'strong_trend']) k;
insert into public.signal_conditions (strategy, symbol, exchange, signal_day, top300, features, version)
  select k, 'QPRS1', 'NSE', '2026-03-02', true, '{}', 'v1' from unnest(array['ma200_trend', 'strong_trend']) k;
insert into public.rule_expectations (strategy, made_pct, avg_pct, period, trades)
  select k, 50, 1, '2020-2025', 100 from unnest(array['ma200_trend', 'strong_trend']) k on conflict do nothing;
delete from public.rule_health;
insert into public.rule_health (strategy, day, trades, made, expected_pct, low_pct, high_pct, status)
  select k, current_date, 10, 5, 50, 30, 70, 'within' from unnest(array['ma200_trend', 'strong_trend']) k;
insert into public.strategy_trade_summary (strategy, side, trades) select k, 'long', 5 from unnest(array['ma200_trend', 'strong_trend']) k;
insert into public.strategy_scorecard_summary (strategy) select k from unnest(array['ma200_trend', 'strong_trend']) k;

-- 1. A member: live rule's rows yes, hidden rule's and replaced rule's rows no, in every table and view made from signals.
select qp_t42.login('42424242-0000-4000-8000-00000000000a');
set local role authenticated;
select qp_t42.check(qp_t42.n('trading_signals', 'ma200_trend') = 2, 'member: a live rule''s signals are read');
select qp_t42.check(qp_t42.n('trading_signals', 'strong_trend') = 0 and qp_t42.n('trading_signals', 'sma_20_50_cross') = 0,
                    'member: a hidden rule''s signals (and a replaced rule''s) are not read');
select qp_t42.check((select count(*) = 2 from public.trading_signals where symbol = 'QPRS1'), 'member: two rows of the stock, not five');
select qp_t42.check((select count(*) = 1 from public.signal_outcomes where strategy = 'ma200_trend')
                    and qp_t42.n('signal_outcomes', 'strong_trend') = 0, 'member: graded outcomes follow');
select qp_t42.check(qp_t42.n('rule_trades', 'ma200_trend') = 1 and qp_t42.n('rule_trades', 'strong_trend') = 0, 'member: rule_trades view follows');
select qp_t42.check(qp_t42.n('signal_trades', 'ma200_trend') > 0 and qp_t42.n('signal_trades', 'strong_trend') = 0, 'member: signal_trades view follows');
select qp_t42.check(qp_t42.n('strategy_trade_results', 'strong_trend') = 0 and qp_t42.n('strategy_scorecard', 'strong_trend') = 0,
                    'member: strategy_trade_results and strategy_scorecard views show no hidden rule');
select qp_t42.check(qp_t42.n('rule_mistakes', 'strong_trend') = 0, 'member: rule_mistakes view follows');
select qp_t42.check(qp_t42.n('signal_check_record', 'strong_trend') = 0, 'member: signal_check_record view follows');
select qp_t42.check((select bool_and(n.live_n = 1 and n.hid_n = 0) from (
         select t, qp_t42.n(t, 'ma200_trend') as live_n, qp_t42.n(t, 'strong_trend') as hid_n
         from unnest(array['signal_watch', 'signal_checks', 'rule_expectations',
                           'rule_health', 'strategy_trade_summary', 'strategy_scorecard_summary']) t) n),
                    'member: watch levels, checks, expectations, health and both record summaries follow');
select qp_t42.check((select bool_and(qp_t42.n(t, 'ma200_trend') = 0) from unnest(array['signal_check_models', 'signal_conditions']) t),
                    'member: check models and conditions are private, even a live rule''s (migration 86)');
select qp_t42.check((select count(*) = 4 and bool_and(status = 'live') from public.rule_settings), 'member: the setting lists only live rules');

-- 2. Nobody but a platform admin switches a rule; a member cannot write the table either.
do $$ begin
  begin perform public.set_rule_status('strong_trend', 'live'); raise exception 'FAIL [member switched a rule]';
  exception when others then
    if sqlerrm <> 'NOT_AUTHORIZED' then raise; end if;
    raise notice 'PASS [member cannot call set_rule_status] (%)', sqlerrm;
  end;
  begin update public.rule_settings set status = 'hidden' where key = 'ma200_trend'; raise exception 'FAIL [member wrote the table]';
  exception when others then
    if sqlerrm not ilike '%permission denied%' then raise; end if;
    raise notice 'PASS [member cannot write rule_settings] (%)', sqlerrm;
  end;
end $$;
reset role;
select qp_t42.check((select status = 'hidden' from public.rule_settings where key = 'strong_trend'), 'the failed switch changed nothing');

-- 3. A platform admin reads everything and switches.
select qp_t42.login('42424242-0000-4000-8000-00000000000d');
set local role authenticated;
select qp_t42.check(qp_t42.n('trading_signals', 'strong_trend') = 2 and qp_t42.n('trading_signals', 'sma_20_50_cross') = 1
                    and qp_t42.n('trading_signals', 'ma200_trend') = 2, 'admin: every rule''s signals, hidden and replaced too');
select qp_t42.check(qp_t42.n('rule_trades', 'strong_trend') = 1 and qp_t42.n('signal_outcomes', 'strong_trend') = 1
                    and qp_t42.n('signal_watch', 'strong_trend') = 1 and qp_t42.n('signal_checks', 'strong_trend') = 1
                    and qp_t42.n('rule_health', 'strong_trend') = 1 and qp_t42.n('strategy_trade_summary', 'strong_trend') = 1,
                    'admin: the derived tables and views too');
select qp_t42.check((select count(*) = 7 from public.rule_settings), 'admin: the setting lists all seven');
do $$ begin
  begin perform public.set_rule_status('strong_trend', 'sometimes'); raise exception 'FAIL [odd status accepted]';
  exception when others then
    if sqlerrm <> 'INVALID_INPUT' then raise; end if;
    raise notice 'PASS [an unknown status is refused] (%)', sqlerrm;
  end;
  begin perform public.set_rule_status('no_such_rule', 'live'); raise exception 'FAIL [unknown rule accepted]';
  exception when others then
    if sqlerrm <> 'NOT_FOUND' then raise; end if;
    raise notice 'PASS [an unknown rule is refused] (%)', sqlerrm;
  end;
end $$;
select public.set_rule_status('strong_trend', 'live');
reset role;
select qp_t42.check((select status = 'live' and updated_by = '42424242-0000-4000-8000-00000000000d' from public.rule_settings where key = 'strong_trend'),
                    'admin: the switch is saved with who made it');
select qp_t42.check((select count(*) = 1 and bool_and(actor_user_id = '42424242-0000-4000-8000-00000000000d' and target_id = 'strong_trend'
                                                       and metadata = '{"status": "live"}'::jsonb and tenant_id is null)
                     from public.audit_log where action = 'rule.status'), 'the audit row holds the rule and status only');

-- 4. The switch reaches a member at once, through the same policies.
select qp_t42.login('42424242-0000-4000-8000-00000000000a');
set local role authenticated;
select qp_t42.check(qp_t42.n('trading_signals', 'strong_trend') = 2 and qp_t42.n('rule_trades', 'strong_trend') = 1
                    and (select count(*) = 5 from public.rule_settings), 'member: a rule made live is read at once');
reset role;
select qp_t42.login('42424242-0000-4000-8000-00000000000d');
set local role authenticated;
select public.set_rule_status('strong_trend', 'hidden');
reset role;

-- 5. The stored copies follow after the refresh: a stock's last signal and its research note.
update public.market_quotes set last_signal = null, last_signal_strategy = null, last_signal_at = null where symbol = 'QPRS1';
select qp_t42.sig('strong_trend', 'buy', '2026-04-01', '{"close": 70}');   -- the newest signal of the stock, a hidden rule's
select private.refresh_last_signal(array['QPRS1']);
select qp_t42.check((select last_signal_strategy = 'ma200_trend' and last_signal = 'exit' from public.market_quotes where symbol = 'QPRS1'),
                    'last signal: the newest live rule''s, not the newer hidden one''s');
update public.rule_settings set status = 'hidden' where key = 'ma200_trend';
select public.svc_refresh_rule_visibility();
select qp_t42.check((select last_signal is null and last_signal_strategy is null from public.market_quotes where symbol = 'QPRS1'),
                    'last signal: none when every rule the stock has is hidden');
update public.rule_settings set status = 'live' where key = 'ma200_trend';
select public.svc_refresh_rule_visibility();
select qp_t42.check((select last_signal_strategy = 'ma200_trend' from public.market_quotes where symbol = 'QPRS1'), 'last signal: back when the rule is live again');
select qp_t42.check(not has_function_privilege('authenticated', 'public.svc_refresh_rule_visibility()', 'execute')
                    and has_function_privilege('service_role', 'public.svc_refresh_rule_visibility()', 'execute')
                    and not has_function_privilege('anon', 'public.set_rule_status(text, text)', 'execute'),
                    'grants: the refresh is service-only; anonymous visitors cannot switch');

-- 6. The EOD notifier: a holder is told of a live rule's exit, not a hidden rule's; the Stay-in Plan starts from live rules.
insert into public.market_symbols (symbol, exchange, name, is_active) values ('QPRS2', 'NSE', 'Notifier fixture', true);
update public.subscriptions set plan_code = 'pro', status = 'active' where user_id = '42424242-0000-4000-8000-00000000000a';
insert into public.portfolios (id, tenant_id, user_id)
  select '42424242-0000-4000-8000-000000000101', default_tenant_id, user_id from public.profiles where user_id = '42424242-0000-4000-8000-00000000000a';
insert into public.holdings (tenant_id, user_id, portfolio_id, symbol, quantity, avg_price)
  select default_tenant_id, user_id, '42424242-0000-4000-8000-000000000101', 'QPRS2', 10, 100 from public.profiles
  where user_id = '42424242-0000-4000-8000-00000000000a';
insert into public.trading_signals (symbol, exchange, strategy, signal_type, payload, generated_at) values
  ('QPRS2', 'NSE', 'strong_trend', 'exit', '{"close": 90, "result": "STOP_HIT"}', now() - interval '1 day'),   -- hidden
  ('QPRS2', 'NSE', 'ma200_trend',  'exit', '{"close": 91, "result": "STOP_HIT"}', now() - interval '1 day');   -- live
select private.run_eod_notifier();
select qp_t42.check((select count(*) = 1 and bool_and(data ->> 'strategy' = 'ma200_trend') from public.notifications
                     where user_id = '42424242-0000-4000-8000-00000000000a' and type = 'exit_signal'),
                    'notifier: the live rule''s exit is sent, the hidden rule''s is not');
-- Made live, the hidden rule's exit is sent too (the ledger had not seen it).
update public.rule_settings set status = 'live' where key = 'strong_trend';
select private.run_eod_notifier();
select qp_t42.check((select count(*) = 2 from public.notifications
                     where user_id = '42424242-0000-4000-8000-00000000000a' and type = 'exit_signal'),
                    'notifier: once live, the rule''s exit is sent');

rollback;
