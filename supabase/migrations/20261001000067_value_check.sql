-- 67: the Pulse Value check (ADR-070). Yearly company financials from Yahoo (pipelines/eod/fundamentals.py) and a view
-- that weighs each stock's price against what the business is worth and how strong it is. Research only: these are
-- today's restated figures, not what was known at the time, so nothing here is a tested signal.
--
-- Pulse Value = sqrt(22.5 x EPS x book value per share), the classic value-investing yardstick (a fair P/E of 15 times a
-- fair P/B of 1.5); shown only when both are positive. The checklist has seven tests, adapted to the years Yahoo has
-- (about four): big company, strong finances, profit every year, dividend every year, profit growth, P/E <= 15,
-- P/B <= 1.5 or P/E x P/B <= 22.5. Banks and other financial companies have no current ratio and borrow by design,
-- so their "strong finances" test is left out (null), not failed.

create table if not exists public.company_financials (
  symbol text not null,
  exchange public.exchange_code not null default 'NSE',
  fiscal_year_end date not null,
  revenue numeric,
  net_income numeric,
  equity numeric,
  shares numeric,
  eps numeric,
  book_value_per_share numeric,
  total_debt numeric,
  current_assets numeric,
  current_liabilities numeric,
  operating_cf numeric,
  capex numeric,
  dividends_paid numeric,
  source text not null default 'yahoo',
  fetched_at timestamptz not null default now(),
  primary key (symbol, exchange, fiscal_year_end),
  constraint company_financials_shares_positive check (shares is null or shares > 0)
);
alter table public.company_financials enable row level security;
drop policy if exists company_financials_read on public.company_financials;
create policy company_financials_read on public.company_financials for select to authenticated using (true);
revoke all on public.company_financials from anon, public;
revoke insert, update, delete, truncate, references, trigger on public.company_financials from authenticated;
grant select on public.company_financials to authenticated;
grant all on public.company_financials to service_role;

create or replace view public.market_valuation
with (security_invoker = true) as
with fy as (
  select f.*,
         row_number() over (partition by f.symbol, f.exchange order by f.fiscal_year_end desc) as rn,
         count(*) over (partition by f.symbol, f.exchange) as years
  from public.company_financials f
),
agg as (
  select symbol, exchange, max(years)::int as years,
         bool_and(net_income > 0) as profit_every_year,
         bool_and(coalesce(dividends_paid, 0) > 0) as dividend_every_year,
         avg(net_income / nullif(equity, 0)) filter (where equity > 0) as avg_roe,
         count(*) filter (where operating_cf - coalesce(capex, 0) > 0)::int as fcf_positive_years,
         max(eps) filter (where rn = years) as first_eps
  from fy
  group by symbol, exchange
),
v as (
  select l.symbol, l.exchange, l.fiscal_year_end, a.years,
         l.eps, l.book_value_per_share as bvps,
         q.last_price, q.as_of, s.mcap_rank,
         (s.sector = 'Financial Services') as financial,
         a.profit_every_year, a.dividend_every_year, a.avg_roe, a.fcf_positive_years, a.first_eps,
         l.current_assets / nullif(l.current_liabilities, 0) as current_ratio,
         l.total_debt / nullif(l.equity, 0) as debt_to_equity,
         case when l.eps > 0 and l.book_value_per_share > 0 then sqrt(22.5 * l.eps * l.book_value_per_share) end as pulse_value,
         case when l.eps > 0 then q.last_price / l.eps end as pe,
         case when l.book_value_per_share > 0 then q.last_price / l.book_value_per_share end as pb
  from fy l
  join agg a on a.symbol = l.symbol and a.exchange = l.exchange
  join public.market_symbols s on s.symbol = l.symbol and s.exchange = l.exchange and s.is_active
  left join public.market_quotes q on q.symbol = l.symbol and q.exchange = l.exchange
  where l.rn = 1
),
c as (
  select v.*,
         -- a value more than 50x away from the price is a data error, not a bargain
         case when v.pulse_value is not null and v.last_price > 0 and v.pulse_value / v.last_price between 0.02 and 50
              then round(((v.pulse_value - v.last_price) / v.pulse_value * 100)::numeric, 1) end as margin_pct,
         coalesce(v.mcap_rank <= 500, false) as c_size,
         case when v.financial then null else coalesce(v.current_ratio >= 2, false) end as c_finances,
         coalesce(v.profit_every_year, false) as c_profit,
         coalesce(v.dividend_every_year, false) as c_dividend,
         coalesce(v.first_eps > 0 and v.eps > v.first_eps, false) as c_growth,
         coalesce(v.pe <= 15, false) as c_pe,
         coalesce(v.pb <= 1.5 or v.pe * v.pb <= 22.5, false) as c_pb
  from v
)
select c.symbol, c.exchange, c.fiscal_year_end, c.years, c.as_of, c.last_price,
       round(c.eps::numeric, 2) as eps, round(c.bvps::numeric, 2) as bvps,
       round(c.pulse_value::numeric, 2) as pulse_value, c.margin_pct,
       round(c.pe::numeric, 1) as pe, round(c.pb::numeric, 2) as pb,
       c.c_size, c.c_finances, c.c_profit, c.c_dividend, c.c_growth, c.c_pe, c.c_pb,
       (c.c_size::int + coalesce(c.c_finances, false)::int + c.c_profit::int + c.c_dividend::int + c.c_growth::int
        + c.c_pe::int + c.c_pb::int) as checks_met,
       (case when c.c_finances is null then 6 else 7 end) as checks_total,
       round((c.avg_roe * 100)::numeric, 1) as avg_roe_pct,
       round(c.debt_to_equity::numeric, 2) as debt_to_equity,
       c.fcf_positive_years, c.financial,
       -- business strength: return on equity, debt and cash, the long-term quality side
       case
         when c.avg_roe >= 0.15 and c.fcf_positive_years >= c.years - 1 and (c.financial or coalesce(c.debt_to_equity, 0) <= 0.5) then 'strong'
         when c.avg_roe >= 0.08 and c.fcf_positive_years >= c.years / 2.0 and (c.financial or coalesce(c.debt_to_equity, 0) <= 1.5) then 'fair'
         else 'weak'
       end as strength
from c;
revoke all on public.market_valuation from anon, public;
grant select on public.market_valuation to authenticated;

-- The Markets list filters and sorts by value: the snapshot carries the margin and the checks met (new columns last,
-- so create or replace keeps every reader of the earlier columns working).
create or replace view public.market_snapshot
with (security_invoker = true) as
select s.symbol, s.exchange, s.name, s.sector,
       q.as_of, q.last_price, q.prev_close, q.change, q.change_pct, q.volume,
       q.high_52w, q.low_52w, q.rsi, q.last_signal, q.last_signal_strategy, q.last_signal_at,
       s.segment, s.mcap_rank,
       coalesce(q.setups, '{}') as setups,
       mv.margin_pct as value_margin_pct,
       mv.checks_met as value_checks
from public.market_symbols s
left join public.market_quotes q on q.symbol = s.symbol and q.exchange = s.exchange
left join public.market_valuation mv on mv.symbol = s.symbol and mv.exchange = s.exchange
where s.is_active;
revoke all on public.market_snapshot from anon, public;
grant select on public.market_snapshot to authenticated;
