-- Repaired daily bars that a re-download from the vendor must not undo (ADR-066).
--
-- On 27 Nov 2026 6,406 wrong Yahoo bars were rewritten from Choice FinX (checked against NSE's bhavcopy). Yahoo still
-- serves the wrong copies, so a long backfill (eod.py --days 800+), a per-stock --repair or the daily ten-day re-fetch
-- would write them back. Each repaired bar is kept here, in the adjustment the stored history had on `basis_date`;
-- whatever writes market_candles, the stored row for that day takes these values, divided by any split or bonus recorded
-- in corporate_actions after the basis (prices / factor, volume x factor), as Yahoo rescales the rest of the history.
-- Market data, not user data: no tenant; service role only (RLS on, no policies).

create table public.candle_overrides (
  symbol     text not null,
  exchange   public.exchange_code not null,
  interval   text not null default '1d' check (interval = '1d'),
  ts         timestamptz not null,
  open       numeric(14,4) not null,
  high       numeric(14,4) not null,
  low        numeric(14,4) not null,
  close      numeric(14,4) not null,
  volume     bigint not null check (volume >= 0),
  basis_date date not null,                 -- the stored history's adjustment these prices are in
  source     text not null,                 -- where the bar came from, e.g. 'choice'
  reason     text not null check (reason in ('placeholder', 'short_run', 'ohlc', 'manual')),
  created_at timestamptz not null default now(),
  primary key (symbol, exchange, interval, ts),
  check (low > 0 and low <= least(open, close) and high >= greatest(open, close))
);
alter table public.candle_overrides enable row level security;
revoke all on public.candle_overrides from public, anon, authenticated;
grant all on public.candle_overrides to service_role;

-- The factor a bar on `p_ts` (an override kept in the adjustment of `p_basis`) is divided by today: every split or bonus
-- recorded after the basis whose ex-date is after the bar's day.
create or replace function private.candle_override_factor(p_symbol text, p_exchange public.exchange_code, p_ts timestamptz,
                                                          p_basis date) returns numeric
language sql stable security definer set search_path = '' as $$
  select coalesce(exp(sum(ln(a.factor))), 1)
  from public.corporate_actions a
  where a.symbol = p_symbol and a.exchange = p_exchange
    and a.ex_date > p_basis and a.ex_date > (p_ts at time zone 'Asia/Kolkata')::date
$$;
revoke all on function private.candle_override_factor(text, public.exchange_code, timestamptz, date) from public, anon, authenticated;

-- The overrides as the stored history should show them now (scaled).
create or replace function private.candle_overrides_now(p_symbols text[], p_since timestamptz)
returns table (symbol text, exchange public.exchange_code, ts timestamptz, open numeric, high numeric, low numeric,
               close numeric, volume bigint)
language sql stable security definer set search_path = '' as $$
  select o.symbol, o.exchange, o.ts,
         round(o.open / f.f, 2), round(o.high / f.f, 2), round(o.low / f.f, 2), round(o.close / f.f, 2),
         round(o.volume * f.f)::bigint
  from public.candle_overrides o
  cross join lateral (select private.candle_override_factor(o.symbol, o.exchange, o.ts, o.basis_date) as f) f
  where (p_symbols is null or o.symbol = any(p_symbols)) and o.ts >= coalesce(p_since, '-infinity'::timestamptz)
$$;
revoke all on function private.candle_overrides_now(text[], timestamptz) from public, anon, authenticated;

-- Whatever writes a day that has an override, the override's values are stored.
create or replace function private.market_candles_override() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v public.candle_overrides%rowtype;
  v_f numeric;
begin
  if new.interval <> '1d' then
    return new;
  end if;
  select * into v from public.candle_overrides o
  where o.symbol = new.symbol and o.exchange = new.exchange and o.interval = '1d' and o.ts = new.ts;
  if not found then
    return new;
  end if;
  v_f := private.candle_override_factor(v.symbol, v.exchange, v.ts, v.basis_date);
  new.open   := round(v.open / v_f, 2);
  new.high   := round(v.high / v_f, 2);
  new.low    := round(v.low / v_f, 2);
  new.close  := round(v.close / v_f, 2);
  new.volume := round(v.volume * v_f)::bigint;
  return new;
end $$;
revoke all on function private.market_candles_override() from public, anon, authenticated;

create trigger trg_market_candles_override before insert or update on public.market_candles
  for each row execute function private.market_candles_override();

-- After a stock's history is deleted and reloaded (eod.py --repair, a split re-fetch), Yahoo's placeholder for a repaired
-- day is dropped and nothing is inserted for it: put those days back. Only days inside the reloaded history (on or after
-- its first stored bar), so the retention trim stays in force.
create or replace function public.svc_restore_candle_overrides(p_symbols text[]) returns integer
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_n integer;
begin
  insert into public.market_candles (symbol, exchange, interval, ts, open, high, low, close, volume)
  select o.symbol, o.exchange, '1d', o.ts, o.open, o.high, o.low, o.close, o.volume
  from private.candle_overrides_now(p_symbols, null) o
  where o.ts >= (select min(c.ts) from public.market_candles c
                 where c.symbol = o.symbol and c.exchange = o.exchange and c.interval = '1d')
  on conflict (symbol, exchange, interval, ts) do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end $$;
revoke all on function public.svc_restore_candle_overrides(text[]) from public, anon, authenticated;
grant execute on function public.svc_restore_candle_overrides(text[]) to service_role;

-- The audit reads the overrides as stored (audit.py: a repaired day is checked against its override, not Yahoo).
create or replace function public.svc_candle_overrides(p_symbols text[], p_since timestamptz)
returns table (symbol text, exchange public.exchange_code, ts timestamptz, open numeric, high numeric, low numeric,
               close numeric, volume bigint)
language sql stable security definer set search_path = '' as $$
  select * from private.candle_overrides_now(p_symbols, p_since)
$$;
revoke all on function public.svc_candle_overrides(text[], timestamptz) from public, anon, authenticated;
grant execute on function public.svc_candle_overrides(text[], timestamptz) to service_role;
