-- The Pulse Value check (migration 67, ADR-070): the value, the margin of safety and the seven checks from fixture
-- financials; a bank skips the current-ratio test; a loss-maker gets no value; members read, nobody else writes.
-- Rolled back.
begin;

create schema qp_t35;
create function qp_t35.check(p_ok boolean, p_label text) returns void language plpgsql as $$
begin
  if not coalesce(p_ok, false) then raise exception 'FAIL [%]', p_label; end if;
  raise notice 'PASS [%]', p_label;
end $$;
grant usage on schema qp_t35 to authenticated, anon;
grant execute on function qp_t35.check(boolean, text) to authenticated, anon;

insert into public.market_symbols (symbol, exchange, name, sector, is_active, segment, mcap_rank) values
  ('QPVC1', 'NSE', 'Value one', 'Technology', true, 'equity', 10),
  ('QPVC2', 'NSE', 'Value bank', 'Financial Services', true, 'equity', 20),
  ('QPVC3', 'NSE', 'Value loss', 'Industrials', true, 'equity', 900);
insert into public.market_quotes (symbol, exchange, as_of, last_price) values
  ('QPVC1', 'NSE', now(), 150), ('QPVC2', 'NSE', now(), 500), ('QPVC3', 'NSE', now(), 40);

insert into public.company_financials
  (symbol, exchange, fiscal_year_end, revenue, net_income, equity, shares, eps, book_value_per_share, total_debt,
   current_assets, current_liabilities, operating_cf, capex, dividends_paid) values
  ('QPVC1', 'NSE', '2025-03-31', 1000, 200, 1500, 10, 20, 150, 100, 280, 100, 260, 60, 80),
  ('QPVC1', 'NSE', '2026-03-31', 1200, 240, 1600, 10, 24, 160, 100, 300, 100, 300, 70, 90),
  ('QPVC2', 'NSE', '2026-03-31', 900, 100, 1000, 10, 10, 100, 5000, null, null, 150, 10, 30),
  ('QPVC3', 'NSE', '2026-03-31', 500, -50, 300, 10, -5, 30, 50, 90, 60, 20, 30, 0);

-- 1. Value, margin, P/E and P/B: sqrt(22.5 x 24 x 160) = 293.94; (293.94 - 150) / 293.94 = 49.0 %.
select qp_t35.check((select pulse_value = 293.94 and margin_pct = 49.0 and pe = 6.3 and pb = 0.94
                       from public.market_valuation where symbol = 'QPVC1'), 'value, margin of safety, P/E and P/B');
-- 2. All seven checks pass; ROE averages 14.2 % with low debt and positive cash: fair, not strong.
select qp_t35.check((select checks_met = 7 and checks_total = 7 and c_growth and c_finances and avg_roe_pct = 14.2
                            and strength = 'fair' and years = 2
                       from public.market_valuation where symbol = 'QPVC1'), 'seven checks and business strength');
-- 3. A bank has no current ratio: that test is left out, not failed.
select qp_t35.check((select c_finances is null and checks_total = 6 from public.market_valuation where symbol = 'QPVC2'),
                    'a bank skips the strong-finances test');
-- 4. A loss-maker gets no value and fails the profit test.
select qp_t35.check((select pulse_value is null and margin_pct is null and not c_profit and not c_size
                       from public.market_valuation where symbol = 'QPVC3'), 'no value without a profit');

-- 5. Members read; members and visitors cannot write.
set local role authenticated;
select qp_t35.check((select count(*) = 3 from public.market_valuation where symbol like 'QPVC%'), 'members can read the check');
do $$ begin
  insert into public.company_financials (symbol, exchange, fiscal_year_end) values ('QPVC1', 'NSE', '2020-03-31');
  raise exception 'FAIL [a member cannot write financials]';
exception when insufficient_privilege then raise notice 'PASS [a member cannot write financials]';
end $$;
reset role;
set local role anon;
do $$ begin
  perform 1 from public.company_financials limit 1;
  raise exception 'FAIL [a visitor cannot read financials]';
exception when insufficient_privilege then raise notice 'PASS [a visitor cannot read financials]';
end $$;
reset role;

do $$ begin raise notice 'VALUE CHECK TESTS PASSED'; end $$;
rollback;
