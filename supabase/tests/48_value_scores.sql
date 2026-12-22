-- The stored value scores behind market_snapshot (migration 83, ADR-092) follow the value check. Rolled back.
begin;
create schema qp_t48;
create function qp_t48.check(p_ok boolean, p_label text) returns void language plpgsql as $$
begin
  if not coalesce(p_ok, false) then raise exception 'FAIL [%]', p_label; end if;
  raise notice 'PASS [%]', p_label;
end $$;
grant usage on schema qp_t48 to authenticated;
grant execute on function qp_t48.check(boolean, text) to authenticated;

insert into public.market_symbols (symbol, exchange, name, sector, is_active, segment, mcap_rank) values
  ('QPVS1', 'NSE', 'Scored', 'Technology', true, 'equity', 10);
insert into public.market_quotes (symbol, exchange, as_of, last_price) values ('QPVS1', 'NSE', now(), 150);
insert into public.company_financials
  (symbol, exchange, fiscal_year_end, revenue, net_income, equity, shares, eps, book_value_per_share, total_debt,
   current_assets, current_liabilities, operating_cf, capex, dividends_paid) values
  ('QPVS1', 'NSE', '2025-03-31', 1000, 200, 1500, 10, 20, 150, 100, 280, 100, 260, 60, 80),
  ('QPVS1', 'NSE', '2026-03-31', 1200, 240, 1600, 10, 24, 160, 100, 300, 100, 300, 70, 90);

select private.refresh_value_scores();
select qp_t48.check((select s.value_margin_pct = 49.0 and s.value_margin_pct = v.margin_pct and s.value_checks = v.checks_met
                       from public.market_snapshot s join public.market_valuation v using (symbol, exchange) where symbol = 'QPVS1'),
                    'the snapshot shows the value check''s numbers');
select qp_t48.check(private.refresh_value_scores() = 0, 'nothing changed: nothing is written');
update public.market_quotes set last_price = 200 where symbol = 'QPVS1';
select qp_t48.check(private.refresh_value_scores() = 1, 'a new price rewrites that one stock');
select qp_t48.check((select s.value_margin_pct = v.margin_pct and s.value_margin_pct < 49 from public.market_snapshot s
                           join public.market_valuation v using (symbol, exchange) where symbol = 'QPVS1'), 'a new price moves the score');
update public.market_quotes set last_price = 48 where symbol = 'QPVS1';      -- P/E 2: no score
select private.refresh_value_scores();
select qp_t48.check((select value_margin_pct is null and value_checks is null and last_price = 48 from public.market_snapshot where symbol = 'QPVS1'),
                    'a P/E under 3 loses its score and keeps its price');
update public.market_quotes set last_price = 150 where symbol = 'QPVS1';
select private.refresh_value_scores();
delete from public.company_financials where symbol = 'QPVS1';
select private.refresh_value_scores();
select qp_t48.check(not exists (select 1 from public.market_value_scores where symbol = 'QPVS1')
                    and (select last_price = 150 from public.market_snapshot where symbol = 'QPVS1'), 'no figures left: the score goes, the stock stays');

select qp_t48.check(has_table_privilege('authenticated', 'public.market_value_scores', 'select')
                    and not has_table_privilege('authenticated', 'public.market_value_scores', 'insert,update,delete')
                    and not has_table_privilege('anon', 'public.market_value_scores', 'select')
                    and not has_function_privilege('authenticated', 'private.refresh_value_scores()', 'execute'),
                    'members can read it, nobody outside the database can change it');
rollback;
