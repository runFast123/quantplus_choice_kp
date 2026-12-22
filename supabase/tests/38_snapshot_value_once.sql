-- market_snapshot works the value check out once per read (migration 71, ADR-078): the same value numbers as
-- market_valuation, null for a stock without financials, the Dry Run filter still answers, members only. Rolled back.
begin;
-- [078] fixture signals stand for ones the signal checker confirmed (see supabase_shim.sql)
create trigger qp_confirm before insert on public.trading_signals for each row execute function test_support.auto_verify();
-- Migration 76: every rule is live for this test (it checks the rules, not which ones members see).
update public.rule_settings set status = 'live';

create schema qp_t38;
create function qp_t38.check(p_ok boolean, p_label text) returns void language plpgsql as $$
begin
  if not coalesce(p_ok, false) then raise exception 'FAIL [%]', p_label; end if;
  raise notice 'PASS [%]', p_label;
end $$;
grant usage on schema qp_t38 to authenticated, anon;
grant execute on function qp_t38.check(boolean, text) to authenticated, anon;

insert into public.market_symbols (symbol, exchange, name, sector, is_active, segment, mcap_rank) values
  ('QPSV1', 'NSE', 'Snapshot value', 'Technology', true, 'equity', 10),
  ('QPSV2', 'NSE', 'Snapshot no financials', 'Technology', true, 'equity', 11);
insert into public.market_quotes (symbol, exchange, as_of, last_price, last_signal, last_signal_strategy, last_signal_at) values
  ('QPSV1', 'NSE', now(), 150, 'buy', 'sma_trend', now()),
  ('QPSV2', 'NSE', now(), 80, 'buy', 'rsi_dip', now());
insert into public.company_financials
  (symbol, exchange, fiscal_year_end, revenue, net_income, equity, shares, eps, book_value_per_share, total_debt,
   current_assets, current_liabilities, operating_cf, capex, dividends_paid) values
  ('QPSV1', 'NSE', '2025-03-31', 1000, 200, 1500, 10, 20, 150, 100, 280, 100, 260, 60, 80),
  ('QPSV1', 'NSE', '2026-03-31', 1200, 240, 1600, 10, 24, 160, 100, 300, 100, 300, 70, 90);

select private.refresh_value_scores();   -- stored since migration 83; the database cron runs it every 30 minutes
select qp_t38.check((select s.value_margin_pct = v.margin_pct and s.value_checks = v.checks_met and s.value_margin_pct = 49.0
                       from public.market_snapshot s join public.market_valuation v using (symbol, exchange)
                      where s.symbol = 'QPSV1'), 'the same value numbers as the value check');
select qp_t38.check((select value_margin_pct is null and value_checks is null and last_price = 80
                       from public.market_snapshot where symbol = 'QPSV2'), 'no financials: no value, the quote still there');
select qp_t38.check((select count(*) = 2 from public.market_snapshot
                      where symbol like 'QPSV%' and segment = 'equity' and last_signal = 'buy'
                        and last_signal_at >= now() - interval '21 days' and mcap_rank <= 500),
                    'the Dry Run filter finds both buys');

set local role authenticated;
select qp_t38.check((select count(*) = 2 from public.market_snapshot where symbol like 'QPSV%'), 'members read the snapshot');
reset role;
select qp_t38.check(not has_table_privilege('anon', 'public.market_snapshot', 'select'), 'visitors cannot read it');
select qp_t38.check((select coalesce(reloptions, '{}') @> array['security_invoker=true'] from pg_class
                      where oid = 'public.market_snapshot'::regclass), 'still read with the caller''s rights');

rollback;
