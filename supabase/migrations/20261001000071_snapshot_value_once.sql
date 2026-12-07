-- The value check is worked out once per read of market_snapshot (ADR-078, 7 Dec 2026).
-- Migration 67 joined market_valuation (window functions over every company's yearly figures) to market_snapshot. When
-- a filter left few stocks in the planner's estimate (Dry Run: buys of the last 21 days among the 500 largest), Postgres
-- worked the whole value check out again for each matching stock: 98 times, 1.4 s, the Dry Run page waiting on it.
-- Now the value check is computed once (a materialized CTE, about 40 ms) and joined by symbol. Same columns in the same
-- order, same rows (checked against the live view: 0 differ), same security_invoker and grants.

create or replace view public.market_snapshot
with (security_invoker = true) as
with mv as materialized (
  select v.symbol, v.exchange, v.margin_pct, v.checks_met from public.market_valuation v
)
select s.symbol, s.exchange, s.name, s.sector,
       q.as_of, q.last_price, q.prev_close, q.change, q.change_pct, q.volume,
       q.high_52w, q.low_52w, q.rsi, q.last_signal, q.last_signal_strategy, q.last_signal_at,
       s.segment, s.mcap_rank,
       coalesce(q.setups, '{}') as setups,
       mv.margin_pct as value_margin_pct,
       mv.checks_met as value_checks
from public.market_symbols s
left join public.market_quotes q on q.symbol = s.symbol and q.exchange = s.exchange
left join mv on mv.symbol = s.symbol and mv.exchange = s.exchange
where s.is_active;

revoke all on public.market_snapshot from anon, public;
grant select on public.market_snapshot to authenticated;
