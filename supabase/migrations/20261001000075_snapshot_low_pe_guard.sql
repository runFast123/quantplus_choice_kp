-- Markets' value filters leave out a P/E under 3 (ADR-082, 16 Dec 2026).
-- A P/E under 3 means the price is under three years of last year's profit: a one-off gain, a company in trouble or bad
-- figures. Pulse Value assumes steady profits, so the value list (Research) already leaves those companies out
-- (LOW_PE in web/src/lib/valuation.ts), but Markets' "Most below Pulse Value" sort and its "Below Pulse Value" and
-- "Passes 5+ value checks" filters read market_snapshot, which had no P/E and let them lead the list.
-- market_snapshot now returns no value margin and no value checks for a company with a P/E above 0 and under 3 (the
-- same test as the value list, on the same rounded P/E), so they sort last and fall out of both filters. Same columns
-- in the same order and types; the company's own value check (market_valuation) is untouched and still shows its note.

create or replace view public.market_snapshot
with (security_invoker = true) as
with mv as materialized (
  select v.symbol, v.exchange, v.margin_pct, v.checks_met, v.pe from public.market_valuation v
)
select s.symbol, s.exchange, s.name, s.sector,
       q.as_of, q.last_price, q.prev_close, q.change, q.change_pct, q.volume,
       q.high_52w, q.low_52w, q.rsi, q.last_signal, q.last_signal_strategy, q.last_signal_at,
       s.segment, s.mcap_rank,
       coalesce(q.setups, '{}') as setups,
       case when mv.pe > 0 and mv.pe < 3 then null else mv.margin_pct end as value_margin_pct,
       case when mv.pe > 0 and mv.pe < 3 then null else mv.checks_met end as value_checks
from public.market_symbols s
left join public.market_quotes q on q.symbol = s.symbol and q.exchange = s.exchange
left join mv on mv.symbol = s.symbol and mv.exchange = s.exchange
where s.is_active;

revoke all on public.market_snapshot from anon, public;
grant select on public.market_snapshot to authenticated;
