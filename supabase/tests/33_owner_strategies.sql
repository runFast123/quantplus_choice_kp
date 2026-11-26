-- The owner's strategy records (migration 64): stored rows are readable by the service role only; signed-in users and
-- anonymous visitors can neither read nor write them. Rolled back.
begin;

delete from public.owner_strategies where key = 'monthly_breakout';   -- a loaded record is set aside (rolled back)
insert into public.owner_strategies (key, name, kind, valuation_date, summary)
values ('monthly_breakout', 'Monthly Breakout', 'signal', '2026-08-24', '{"total_buys": 1}');
insert into public.owner_strategy_items (strategy_key, item_type, seq, symbol, data)
values ('monthly_breakout', 'trade', 1, 'QPOS1', '{"buy_price": 100}');

do $$ begin
  if (select count(*) from public.owner_strategy_items where strategy_key = 'monthly_breakout') <> 1 then
    raise exception 'FAIL [the loader''s role stores items]';
  end if;
  raise notice 'PASS [the loader''s role stores items]';
end $$;

do $$ begin
  insert into public.owner_strategies (key, name, kind, valuation_date) values ('other', 'Other', 'signal', '2026-08-24');
  raise exception 'FAIL [only the two known strategies]';
exception when check_violation then raise notice 'PASS [only the two known strategies]';
end $$;

set local role authenticated;
do $$ begin
  perform 1 from public.owner_strategy_items limit 1;
  raise exception 'FAIL [a signed-in user cannot read the items]';
exception when insufficient_privilege then raise notice 'PASS [a signed-in user cannot read the items]';
end $$;
do $$ begin
  perform 1 from public.owner_strategies limit 1;
  raise exception 'FAIL [a signed-in user cannot read the strategies]';
exception when insufficient_privilege then raise notice 'PASS [a signed-in user cannot read the strategies]';
end $$;
do $$ begin
  insert into public.owner_strategy_items (strategy_key, item_type, seq, data) values ('monthly_breakout', 'trade', 2, '{}');
  raise exception 'FAIL [a signed-in user cannot write items]';
exception when insufficient_privilege then raise notice 'PASS [a signed-in user cannot write items]';
end $$;
reset role;
set local role anon;
do $$ begin
  perform 1 from public.owner_strategies limit 1;
  raise exception 'FAIL [anonymous visitors cannot read the strategies]';
exception when insufficient_privilege then raise notice 'PASS [anonymous visitors cannot read the strategies]';
end $$;
reset role;

do $$ begin raise notice 'OWNER STRATEGY TESTS PASSED'; end $$;
rollback;
