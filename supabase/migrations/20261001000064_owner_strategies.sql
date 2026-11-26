-- =====================================================================
-- 64 · The owner's two strategy records, stored as they are (ADR-065)
--      The owner brought two result files: "Monthly Breakout" (724 trades: buy at a Monday open, a stop 20 % below
--      checked on the month-end close, "success" = the high reaching +20 %) and "Cycle Analysis" (Rs 1 lakh at the
--      next open on every BUY_3 / BUY_1 / "BUY 50+200" signal, never sells, dividends back into the same stock).
--      Neither file states its entry rule, so no new signals can be made from them: the records are stored as given
--      and shown in the admin console, priced at today's closes. Loaded by research/strategies/load_owner_strategies.py
--      with the service role.
--      Read only through the service role (server/privileged/owner-strategies.ts, after the platform-admin check):
--      RLS on, no policies, no grants to anon or authenticated.
-- =====================================================================

create table public.owner_strategies (
  key            text primary key check (key in ('monthly_breakout', 'cycle_analysis')),
  name           text not null,
  kind           text not null check (kind in ('signal', 'portfolio')),
  valuation_date date not null,
  summary        jsonb not null default '{}'::jsonb,   -- the file's own totals, as given
  notes          jsonb not null default '{}'::jsonb,   -- the file's assumptions, and what the review of 26 Nov 2026 found
  item_count     integer not null default 0,
  loaded_at      timestamptz not null default now()
);

create table public.owner_strategy_items (
  strategy_key text not null references public.owner_strategies (key) on delete cascade,
  item_type    text not null check (item_type in ('trade', 'holding', 'buy')),
  seq          integer not null,
  symbol       text,                                    -- NSE symbol when known (Cycle Analysis uses vendor codes)
  data         jsonb not null,
  primary key (strategy_key, item_type, seq)
);
create index owner_strategy_items_symbol_idx on public.owner_strategy_items (symbol) where symbol is not null;

alter table public.owner_strategies enable row level security;
alter table public.owner_strategy_items enable row level security;
revoke all on public.owner_strategies from public, anon, authenticated;
revoke all on public.owner_strategy_items from public, anon, authenticated;
grant all on public.owner_strategies to service_role;
grant all on public.owner_strategy_items to service_role;
