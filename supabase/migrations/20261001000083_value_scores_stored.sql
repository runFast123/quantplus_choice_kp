-- The value scores in market_snapshot are stored, not worked out on every read (ADR-092, 22 Dec 2026).
-- market_snapshot joined a value check computed over every company's yearly figures (migrations 67, 71, 75). Postgres did
-- that work for each read, whatever was asked: one stock's price line read about 14,300 pages (112 MB). Every page reads
-- this view and only the Markets value sort and filters use the two columns. Now they sit in a small table the database
-- refreshes every 30 minutes, writing only what changed (prices change once a day, the figures once a week).
-- Same columns in the same order and types, same P/E-under-3 rule, same security_invoker and grants.
create table public.market_value_scores as
  select v.symbol, v.exchange, v.margin_pct, v.checks_met from public.market_valuation v with no data;
alter table public.market_value_scores add primary key (symbol, exchange);
alter table public.market_value_scores enable row level security;
create policy market_value_scores_read on public.market_value_scores for select to authenticated using (true);
revoke all on public.market_value_scores from public, anon, authenticated;
grant select on public.market_value_scores to authenticated;
grant select on public.market_value_scores to service_role;

create or replace function private.refresh_value_scores() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_n integer;
  v_d integer;
begin
  -- A P/E above 0 and under 3 has no score (migration 75, LOW_PE in web/src/lib/valuation.ts).
  create temp table qp_scores on commit drop as
    select v.symbol, v.exchange, v.margin_pct, v.checks_met from public.market_valuation v
     where not (coalesce(v.pe, 0) > 0 and v.pe < 3);
  insert into public.market_value_scores as t (symbol, exchange, margin_pct, checks_met)
  select n.symbol, n.exchange, n.margin_pct, n.checks_met from pg_temp.qp_scores n
  on conflict (symbol, exchange) do update set margin_pct = excluded.margin_pct, checks_met = excluded.checks_met
    where (t.margin_pct, t.checks_met) is distinct from (excluded.margin_pct, excluded.checks_met);
  get diagnostics v_n = row_count;
  delete from public.market_value_scores t
   where not exists (select 1 from pg_temp.qp_scores n where n.symbol = t.symbol and n.exchange = t.exchange);
  get diagnostics v_d = row_count;
  drop table pg_temp.qp_scores;
  return v_n + v_d;
end $$;
revoke all on function private.refresh_value_scores() from public, anon, authenticated;

create or replace view public.market_snapshot
with (security_invoker = true) as
select s.symbol, s.exchange, s.name, s.sector,
       q.as_of, q.last_price, q.prev_close, q.change, q.change_pct, q.volume,
       q.high_52w, q.low_52w, q.rsi, q.last_signal, q.last_signal_strategy, q.last_signal_at,
       s.segment, s.mcap_rank,
       coalesce(q.setups, '{}') as setups,
       v.margin_pct as value_margin_pct,
       v.checks_met as value_checks
from public.market_symbols s
left join public.market_quotes q on q.symbol = s.symbol and q.exchange = s.exchange
left join public.market_value_scores v on v.symbol = s.symbol and v.exchange = s.exchange
where s.is_active;
revoke all on public.market_snapshot from anon, public;
grant select on public.market_snapshot to authenticated;

select private.refresh_value_scores();
select cron.schedule('value-scores', '7,37 * * * *', $$ select private.refresh_value_scores() $$);

-- The date the records start (a holding's page, Compare): the earliest of all graded trades was found by sorting every one
-- of them, each checked against its signal: 3.6 s from disk on 22 Dec 2026, over the API's 8 s limit under load, and the
-- page showed an error. In date order the first match ends the search.
create index if not exists signal_outcomes_first_idx on public.signal_outcomes (entry_day) where side = 'long';
