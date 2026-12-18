-- Monthly history warm-up for Structural Momentum (sma_trend) + verified 20-year rule expectations (ADR-088).
-- Live market_candles only hold ~860 trading days (~42 months), which is too short for Wilder Monthly RSI(14) to
-- agree 100% with 20-year charts. Prepending stitched Accord monthly closes strictly before each symbol's earliest
-- candle month brings Monthly RSI(14) warm-up to 20-year parity while emitting signals for completed candle months only.

-- ------------------------------------------------------------------ 1. pre-candle monthly history (service-only)
create table private.market_monthly_history (
  symbol    text                 not null,
  exchange  public.exchange_code not null default 'NSE',
  ym        date                 not null check (ym = date_trunc('month', ym)::date),
  close     numeric              not null check (close > 0),
  source    text                 not null default 'accord_20y',
  loaded_at timestamptz          not null default now(),
  primary key (symbol, exchange, ym)
);
revoke all on table private.market_monthly_history from public, anon, authenticated;

create or replace function public.svc_put_monthly_history(p_rows jsonb, p_replace boolean default false)
returns integer
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_cnt integer;
begin
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'p_rows must be a json array';
  end if;

  if p_replace then
    delete from private.market_monthly_history h
    using (
      select distinct r ->> 'symbol' as symbol, coalesce(r ->> 'exchange', 'NSE')::public.exchange_code as exchange
      from jsonb_array_elements(p_rows) r
      where r ->> 'symbol' is not null
    ) s
    where h.symbol = s.symbol and h.exchange = s.exchange;
  end if;

  insert into private.market_monthly_history (symbol, exchange, ym, close, source, loaded_at)
  select r ->> 'symbol',
         coalesce(r ->> 'exchange', 'NSE')::public.exchange_code,
         (r ->> 'ym')::date,
         (r ->> 'close')::numeric,
         coalesce(r ->> 'source', 'accord_20y'),
         now()
  from jsonb_array_elements(p_rows) r
  on conflict (symbol, exchange, ym) do update set
    close     = excluded.close,
    source    = excluded.source,
    loaded_at = excluded.loaded_at;

  get diagnostics v_cnt = row_count;
  return v_cnt;
end $$;
revoke execute on function public.svc_put_monthly_history(jsonb, boolean) from public, anon, authenticated;
grant  execute on function public.svc_put_monthly_history(jsonb, boolean) to service_role;

create or replace function public.svc_get_monthly_history(p_symbol text, p_exchange text default 'NSE')
returns table (ym date, close numeric)
language sql stable security definer set search_path = '' as $$
  select h.ym, h.close
  from private.market_monthly_history h
  where h.symbol = p_symbol and h.exchange = coalesce(p_exchange, 'NSE')::public.exchange_code
  order by h.ym asc
$$;
revoke execute on function public.svc_get_monthly_history(text, text) from public, anon, authenticated;
grant  execute on function public.svc_get_monthly_history(text, text) to service_role;

-- ------------------------------------------------------------------ 2. Structural Momentum (migration 79's + warm-up history)
create or replace function private.refresh_sma_trend(p_symbols text[] default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  sym      record;
  v_ts     timestamptz[];
  v_c      numeric[];
  v_ym     text[];
  v_candle boolean[];
  n        integer;
  m        integer;
  v_d      float8;
  v_up     float8;
  v_dn     float8;
  v_su     float8;
  v_sd     float8;
  v_au     float8;
  v_ad     float8;
  v_r      float8;
  v_pr     float8;
  g_type   text[];
  g_pay    jsonb[];
  g_at     timestamptz[];
  v_cnt    integer;
  n_sig    integer := 0;
begin
  for sym in
    select s.symbol, s.exchange from public.market_symbols s
    where s.is_active and s.segment = 'equity' and s.mcap_rank <= 500       -- entry only: no open trade to follow
      and (p_symbols is null or s.symbol = any(p_symbols))
    order by s.symbol
  loop
    -- Prepend pre-candle monthly closes for Wilder RSI(14) warm-up; only emit signals in completed candle months.
    select array_agg(x.ts order by x.ym),
           array_agg(x.close order by x.ym),
           array_agg(to_char(x.ym, 'YYYY-MM') order by x.ym),
           array_agg(x.from_candles order by x.ym)
      into v_ts, v_c, v_ym, v_candle
      from (
        with candle_months as (
          select m.ym::date as ym, m.ts, m.close
          from (
            select date_trunc('month', d.day::timestamp) as ym, max(d.day) as last_day, max(d.ts) as ts,
                   (array_agg(d.close order by d.ts desc))[1] as close
            from (
              select c.ts, c.close, (c.ts at time zone 'Asia/Kolkata')::date as day
              from private.trusted_candles c
              where c.symbol = sym.symbol and c.exchange = sym.exchange and c.interval = '1d'
            ) d
            group by 1
          ) m
          where m.ym < (select date_trunc('month', max((c2.ts at time zone 'Asia/Kolkata')::date)::timestamp)
                          from private.trusted_candles c2
                         where c2.symbol = sym.symbol and c2.exchange = sym.exchange and c2.interval = '1d')
             or date_trunc('month', (m.last_day + case extract(isodow from m.last_day)::int when 5 then 3 when 6 then 2 else 1 end)::timestamp) <> m.ym
        ),
        min_ym as (
          select min(ym) as ym from candle_months
        )
        select (h.ym::timestamp at time zone 'Asia/Kolkata') as ts, h.close, h.ym, false as from_candles
        from private.market_monthly_history h, min_ym
        where h.symbol = sym.symbol and h.exchange = sym.exchange
          and min_ym.ym is not null
          and h.ym < min_ym.ym
        union all
        select cm.ts, cm.close, cm.ym, true as from_candles
        from candle_months cm
      ) x;

    n := coalesce(cardinality(v_ts), 0);
    continue when n < 16;                           -- 14 monthly changes seed the average, the cross needs one more

    g_type := '{}'; g_pay := '{}'; g_at := '{}';
    v_su := 0; v_sd := 0; v_au := null; v_ad := null; v_pr := null;
    for m in 2..n loop
      v_d := v_c[m]::float8 - v_c[m - 1]::float8;
      v_up := greatest(v_d, 0); v_dn := greatest(-v_d, 0);
      if m <= 15 then                               -- seed: the mean of the first 14 gains and losses
        v_su := v_su + v_up; v_sd := v_sd + v_dn;
        if m = 15 then v_au := v_su / 14; v_ad := v_sd / 14; end if;
      else                                          -- Wilder: (x + 13 x previous) / 14
        v_au := (v_up + 13 * v_au) / 14; v_ad := (v_dn + 13 * v_ad) / 14;
      end if;
      if m >= 15 then
        v_r := case when v_ad = 0 then 100 when v_au = 0 then 0 else 100 - 100 / (1 + v_au / v_ad) end;
        if v_candle[m] and v_pr is not null and v_r > 50 and v_pr <= 50 then
          g_type := g_type || 'buy'::text;
          g_pay := g_pay || jsonb_build_object(
            'action', 'buy', 'direction', 'buy', 'label', 'Structural Momentum',
            'close', v_c[m], 'fill', v_c[m], 'rsi', round(v_r::numeric, 1), 'month', v_ym[m]);
          g_at := g_at || (v_ts[m] + interval '15 minutes');
        end if;
        v_pr := v_r;
      end if;
    end loop;

    insert into public.trading_signals (symbol, exchange, strategy, signal_type, payload, generated_at)
    select sym.symbol, sym.exchange, 'sma_trend', x.t, x.p, x.at
    from unnest(g_type, g_pay, g_at) as x(t, p, at)
    where not exists (select 1 from public.trading_signals o
                      where o.symbol = sym.symbol and o.exchange = sym.exchange and o.strategy = 'sma_trend'
                        and o.generated_at >= x.at)
    on conflict (symbol, exchange, strategy, signal_type, generated_at) do nothing;
    get diagnostics v_cnt = row_count;
    n_sig := n_sig + v_cnt;
  end loop;
  return n_sig;
end $$;
revoke all on function private.refresh_sma_trend(text[]) from public, anon, authenticated;

-- ------------------------------------------------------------------ 3. 20-year PIT-top-300 empirical expectations
-- Point-in-time top 300 from Jan 2007 to Aug 2026 (surviving 500 NSE equities, ex-glitch symbols, 0.5% closed cost):
--   ma200_trend (Trend Strength):       1,355 closed trades, 3.4% positive, -10.02% avg (316 un-trailed winners open)
--   supertrend_breakout (Trend Accel.): 17,329 closed trades, 39.9% positive, +1.62% avg
insert into public.rule_expectations (strategy, made_pct, avg_pct, period, trades) values
  ('ma200_trend',          3.4, -10.02, 'Jan 2007 – Aug 2026',  1355),
  ('supertrend_breakout', 39.9,   1.62, 'Jan 2007 – Aug 2026', 17329)
on conflict (strategy) do update set
  made_pct = excluded.made_pct,
  avg_pct  = excluded.avg_pct,
  period   = excluded.period,
  trades   = excluded.trades;

select private.refresh_rule_health();
