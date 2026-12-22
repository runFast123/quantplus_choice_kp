-- Migration 74 (bullish/bearish wording written by the database) and migration 75 (Markets' value columns leave out a
-- P/E under 3, ADR-082). Rolled back.
begin;

create schema qp_t41;
create function qp_t41.check(p_ok boolean, p_label text) returns void language plpgsql as $$
begin
  if not coalesce(p_ok, false) then raise exception 'FAIL [%]', p_label; end if;
  raise notice 'PASS [%]', p_label;
end $$;
grant usage on schema qp_t41 to authenticated, anon;
grant execute on function qp_t41.check(boolean, text) to authenticated, anon;

-- ---------------------------------------------------------------- wording (behaviour is checked in tests 16 and 20)
select qp_t41.check(pg_get_functiondef('private.run_eod_notifier()'::regprocedure) !~ 'sells here|sold on the bounce|closed its trade in|rule''s buy',
                    'notifier: no sells, sold, closed its trade or buy in what a member reads');
select qp_t41.check(pg_get_functiondef('private.run_eod_notifier()'::regprocedure) like '%turned bearish on%'
                and pg_get_functiondef('private.run_eod_notifier()'::regprocedure) like '%turns bearish here%',
                    'notifier: says bearish');
select qp_t41.check(pg_get_functiondef('private.refresh_research_notes(text[])'::regprocedure) !~ 'upper\(f\.signal_type\)'
                and pg_get_functiondef('private.refresh_research_notes(text[])'::regprocedure) like '%''Bullish''%',
                    'research note: the Signals line is bullish or bearish');
select qp_t41.check(not has_function_privilege('authenticated', 'private.run_eod_notifier()', 'execute')
                and not has_function_privilege('anon', 'private.refresh_research_notes(text[])', 'execute'),
                    'both stay closed to members and visitors');

-- ---------------------------------------------------------------- the low P/E guard
insert into public.market_symbols (symbol, exchange, name, sector, is_active, segment, mcap_rank) values
  ('QPLP1', 'NSE', 'Low P/E fixture', 'Technology', true, 'equity', 10),
  ('QPLP2', 'NSE', 'Ordinary P/E fixture', 'Technology', true, 'equity', 11);
insert into public.market_quotes (symbol, exchange, as_of, last_price) values
  ('QPLP1', 'NSE', now(), 20),    -- P/E 2.0 on an EPS of 10: under three years of profit
  ('QPLP2', 'NSE', now(), 150);   -- P/E 6.3 on an EPS of 24
insert into public.company_financials
  (symbol, exchange, fiscal_year_end, revenue, net_income, equity, shares, eps, book_value_per_share, total_debt,
   current_assets, current_liabilities, operating_cf, capex, dividends_paid) values
  ('QPLP1', 'NSE', '2025-03-31', 1000, 100, 1500, 10, 10, 100, 100, 280, 100, 260, 60, 80),
  ('QPLP1', 'NSE', '2026-03-31', 1200, 100, 1600, 10, 10, 100, 100, 300, 100, 300, 70, 90),
  ('QPLP2', 'NSE', '2025-03-31', 1000, 200, 1500, 10, 20, 150, 100, 280, 100, 260, 60, 80),
  ('QPLP2', 'NSE', '2026-03-31', 1200, 240, 1600, 10, 24, 160, 100, 300, 100, 300, 70, 90);

select private.refresh_value_scores();   -- stored since migration 83; the database cron runs it every 30 minutes
select qp_t41.check((select v.pe > 0 and v.pe < 3 and v.margin_pct > 0 from public.market_valuation v where v.symbol = 'QPLP1'),
                    'fixture: the value check itself still works out a low P/E and a margin');
select qp_t41.check((select s.value_margin_pct is null and s.value_checks is null and s.last_price = 20
                       from public.market_snapshot s where s.symbol = 'QPLP1'),
                    'a P/E under 3: no margin and no checks in the snapshot, the quote still there');
select qp_t41.check((select s.value_margin_pct = v.margin_pct and s.value_checks = v.checks_met and s.value_margin_pct > 0
                       from public.market_snapshot s join public.market_valuation v using (symbol, exchange)
                      where s.symbol = 'QPLP2'),
                    'an ordinary P/E: the same value numbers as the value check');
select qp_t41.check((select count(*) = 1 from public.market_snapshot where symbol like 'QPLP%' and value_margin_pct > 0),
                    'the "below Pulse Value" filter keeps only the ordinary one');
select qp_t41.check((select (array_agg(symbol order by value_margin_pct desc nulls last))[1] = 'QPLP2'
                       from public.market_snapshot where symbol like 'QPLP%'),
                    'the "most below Pulse Value" sort puts the low P/E last');

set local role authenticated;
select qp_t41.check((select count(*) = 2 from public.market_snapshot where symbol like 'QPLP%'), 'members still read the snapshot');
reset role;
select qp_t41.check(not has_table_privilege('anon', 'public.market_snapshot', 'select'), 'visitors still cannot read it');
select qp_t41.check((select coalesce(reloptions, '{}') @> array['security_invoker=true'] from pg_class
                      where oid = 'public.market_snapshot'::regclass), 'still read with the caller''s rights');

rollback;
