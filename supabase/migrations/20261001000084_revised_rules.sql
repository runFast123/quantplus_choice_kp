-- The owner's revised rule text (22 Dec 2026, ADR-094). Three of the four live rules change; Momentum Revival does not.
--
--  1. ma200_trend, Trend Strength: "the 200-day average is flat or rising" is now the sign of the ordinary least-squares
--     slope of its latest 20 daily values, the signal day included (was: today's value against the one 20 sessions back).
--  2. supertrend_breakout, Trend Acceleration: the same slope test, and flat counts (was: strictly higher than 20 sessions
--     back). The close above the average is still enough on its own.
--  3. sma_trend, Structural Momentum: the 14-month average of the monthly RSI(14) crosses above 50 (was: the RSI itself).
-- Exits, safety levels, stamps, names and grants are unchanged, and so is Trend Strength's "every fresh signal is its own
-- trade" (ADR-089). The slope needs 20 values of the average: 219 closes; Trend Strength's change of state needs one more.
-- After applying: supabase/scripts/rebuild-rules.mjs --rules ma200_trend,supertrend_breakout,sma_trend, then
-- pipelines/eod/verify_signals.py --gate --recheck --all --write. Functions are the newest earlier ones (81, 79, 80).

-- The sign of b in y = a + b x over the values given, x = 0, 1, ...: b has the sign of sum((x - mean x) y), summed here in
-- mirrored pairs so that equal values give exactly 0. Rounding noise counts as flat. Null when a value is missing.
create or replace function private.line_not_falling(p_y float8[]) returns boolean
language plpgsql immutable set search_path = '' as $$
declare
  n   integer := cardinality(p_y);
  lo  integer := array_lower(p_y, 1);
  s   float8 := 0;
begin
  for k in 0..n / 2 - 1 loop
    s := s + ((n - 1) / 2.0 - k) * (p_y[lo + n - 1 - k] - p_y[lo + k]);
  end loop;
  return s >= -1e-9 * abs(p_y[lo + n - 1]);
end $$;
revoke all on function private.line_not_falling(float8[]) from public, anon, authenticated;

-- ------------------------------------------------------------------ 1. Trend Strength
create or replace function private.refresh_ma200_trend(p_symbols text[] default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  sym        record;
  r          record;
  v_ts       timestamptz[];
  v_l        numeric[];
  v_c        numeric[];
  v_sma      float8[];
  v_lvl      numeric[];
  n          integer;
  i          integer;
  p          integer;
  t          integer;
  k          integer;
  v_from     integer;
  v_last_at  timestamptz;
  v_stop     numeric;
  v_entry    numeric;
  v_ok       boolean;
  v_prev     boolean;
  o_stop     numeric[];                             -- the open trades, side by side (a closed one has a null stop)
  o_entry    numeric[];
  o_i        integer[];
  o_day      text[];
  v_nexit    integer;                               -- exits already written on this session
  g_type     text[];
  g_pay      jsonb[];
  g_at       timestamptz[];
  v_cnt      integer;
  n_sig      integer := 0;
begin
  for sym in
    select s.symbol, s.exchange, coalesce(s.mcap_rank <= 500, false) as in_cap from public.market_symbols s
    where s.is_active and s.segment = 'equity'
      and (s.mcap_rank <= 500 or private.rule_open(s.symbol, s.exchange, 'ma200_trend'))   -- or an open trade to follow to its exit
      and (p_symbols is null or s.symbol = any(p_symbols))
    order by s.symbol
  loop
    select array_agg(x.ts order by x.ts), array_agg(x.low order by x.ts), array_agg(x.close order by x.ts),
           array_agg(x.sma200 order by x.ts)
      into v_ts, v_l, v_c, v_sma
      from (
        select c.ts, c.low, c.close,
               case when count(*) over w200 = 200 then avg(c.close::float8) over w200 end as sma200
        from private.trusted_candles c
        where c.symbol = sym.symbol and c.exchange = sym.exchange and c.interval = '1d'
        window w200 as (order by c.ts rows 199 preceding)
      ) x;
    n := coalesce(cardinality(v_ts), 0);
    continue when n < 220;                          -- 20 values of SMA200, and the day before

    -- the latest confirmed pivot low as of each session: low[p] under the 2 lows before and the 2 after, known at p + 2
    v_lvl := array_fill(null::numeric, array[n]);
    for i in 5..n loop
      p := i - 2;
      v_lvl[i] := v_lvl[i - 1];
      if v_l[p] < v_l[p - 2] and v_l[p] < v_l[p - 1] and v_l[p] < v_l[p + 1] and v_l[p] < v_l[p + 2] then
        v_lvl[i] := v_l[p];
      end if;
    end loop;

    -- Continue from the last stored signal: from the session after it, holding every buy no exit has closed.
    v_from := 1;
    o_stop := '{}'; o_entry := '{}'; o_i := '{}'; o_day := '{}';
    select max(s.generated_at) into v_last_at
      from public.trading_signals s
     where s.symbol = sym.symbol and s.exchange = sym.exchange and s.strategy = 'ma200_trend';
    if v_last_at is not null then
      select count(*) into t from unnest(v_ts) as u(ts) where u.ts <= v_last_at;
      v_from := t + 1;
      for r in select b.generated_at, b.payload from private.rule_open_buys(sym.symbol, sym.exchange, 'ma200_trend') b loop
        v_stop := private.try_numeric(r.payload ->> 'stop');
        v_entry := private.try_numeric(r.payload ->> 'close');
        if v_stop is not null and v_entry is not null then
          select count(*) into t from unnest(v_ts) as u(ts) where u.ts <= r.generated_at;
          o_stop := o_stop || v_stop; o_entry := o_entry || v_entry; o_i := o_i || greatest(t, 1);
          o_day := o_day || to_char((r.generated_at at time zone 'Asia/Kolkata')::date, 'YYYY-MM-DD');
        end if;
      end loop;
    end if;

    g_type := '{}'; g_pay := '{}'; g_at := '{}';
    for i in greatest(v_from, 2)..n loop
      v_nexit := 0;
      -- every open trade ends on the first later close under its own safety level
      for k in 1..coalesce(cardinality(o_stop), 0) loop
        if o_stop[k] is not null and v_c[i] < o_stop[k] then
          g_type := g_type || 'exit'::text;
          g_pay := g_pay || jsonb_build_object(
            'action', 'exit', 'direction', 'buy', 'label', 'Trend Strength: safety level broken',
            'close', v_c[i], 'exit_price', v_c[i], 'entry_fill', o_entry[k], 'result', 'SWING_LOW', 'level', o_stop[k],
            'pnl_pct', round((v_c[i] / o_entry[k] - 1) * 100, 2), 'bars_held', i - o_i[k], 'entry_day', o_day[k]);
          g_at := g_at || (v_ts[i] + interval '15 minutes' + v_nexit * interval '1 second');
          v_nexit := v_nexit + 1;
          o_stop[k] := null;
        end if;
      end loop;
      -- a fresh transition is a signal of its own, whatever else is open
      if sym.in_cap then
        v_ok := case when i > 219 then v_c[i]::float8 > v_sma[i] and private.line_not_falling(v_sma[i - 19 : i]) end;
        v_prev := case when i > 219 then v_c[i - 1]::float8 > v_sma[i - 1] and private.line_not_falling(v_sma[i - 20 : i - 1]) end;
        if coalesce(v_ok, false) and v_prev is not null and not v_prev and v_lvl[i] is not null then
          g_type := g_type || 'buy'::text;
          g_pay := g_pay || jsonb_build_object(
            'action', 'buy', 'direction', 'buy', 'label', 'Trend Strength',
            'close', v_c[i], 'fill', v_c[i], 'stop', v_lvl[i], 'sma200', round(v_sma[i]::numeric, 2));
          g_at := g_at || (v_ts[i] + interval '15 minutes');
          o_stop := o_stop || v_lvl[i]; o_entry := o_entry || v_c[i]; o_i := o_i || i;
          o_day := o_day || to_char(((v_ts[i] + interval '15 minutes') at time zone 'Asia/Kolkata')::date, 'YYYY-MM-DD');
        end if;
      end if;
    end loop;

    insert into public.trading_signals (symbol, exchange, strategy, signal_type, payload, generated_at)
    select sym.symbol, sym.exchange, 'ma200_trend', x.t, x.p, x.at
    from unnest(g_type, g_pay, g_at) as x(t, p, at)
    where not exists (select 1 from public.trading_signals o
                      where o.symbol = sym.symbol and o.exchange = sym.exchange and o.strategy = 'ma200_trend'
                        and o.generated_at >= x.at)
    on conflict (symbol, exchange, strategy, signal_type, generated_at) do nothing;
    get diagnostics v_cnt = row_count;
    n_sig := n_sig + v_cnt;
  end loop;
  return n_sig;
end $$;
revoke all on function private.refresh_ma200_trend(text[]) from public, anon, authenticated;

-- ------------------------------------------------------------------ 2. Trend Acceleration
create or replace function private.refresh_supertrend_breakout(p_symbols text[] default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  sym        record;
  v_ts       timestamptz[];
  v_h        float8[];
  v_l        float8[];
  v_c        numeric[];
  v_cf       float8[];
  v_sma      float8[];
  v_a        float8[];
  v_fub      float8[];
  v_flb      float8[];
  v_d        integer[];
  n          integer;
  i          integer;
  t          integer;
  tr         float8;
  v_sum      float8;
  v_ub       float8;
  v_lb       float8;
  v_pu       float8;
  v_pl       float8;
  v_from     integer;
  v_last_at  timestamptz;
  v_last_typ text;
  v_last_pay jsonb;
  v_in       boolean;
  v_entry    numeric;
  v_entry_i  integer;
  g_type     text[];
  g_pay      jsonb[];
  g_at       timestamptz[];
  v_cnt      integer;
  n_sig      integer := 0;
begin
  for sym in
    select s.symbol, s.exchange, coalesce(s.mcap_rank <= 500, false) as in_cap from public.market_symbols s
    where s.is_active and s.segment = 'equity'
      and (s.mcap_rank <= 500 or private.rule_open(s.symbol, s.exchange, 'supertrend_breakout'))   -- or an open trade to follow to its exit
      and (p_symbols is null or s.symbol = any(p_symbols))
    order by s.symbol
  loop
    select array_agg(x.ts order by x.ts), array_agg(x.high::float8 order by x.ts), array_agg(x.low::float8 order by x.ts),
           array_agg(x.close order by x.ts), array_agg(x.close::float8 order by x.ts), array_agg(x.sma200 order by x.ts)
      into v_ts, v_h, v_l, v_c, v_cf, v_sma
      from (
        select c.ts, c.high, c.low, c.close,
               case when count(*) over w200 = 200 then avg(c.close::float8) over w200 end as sma200
        from private.trusted_candles c
        where c.symbol = sym.symbol and c.exchange = sym.exchange and c.interval = '1d'
        window w200 as (order by c.ts rows 199 preceding)
      ) x;
    n := coalesce(cardinality(v_ts), 0);
    continue when n < 219;                          -- 20 values of SMA200

    -- Supertrend as Pine ta.supertrend(2, 21): ATR 21 by RMA (seeded with the mean of the first 21 true ranges).
    v_a := array_fill(null::float8, array[n]);
    v_fub := array_fill(null::float8, array[n]); v_flb := array_fill(null::float8, array[n]);
    v_d := array_fill(1, array[n]);                 -- 1 = bearish, -1 = bullish (Pine's convention)
    v_sum := 0;
    for t in 1..n loop
      if t = 1 then tr := v_h[1] - v_l[1];
      else tr := greatest(v_h[t] - v_l[t], abs(v_h[t] - v_cf[t - 1]), abs(v_l[t] - v_cf[t - 1])); end if;
      if t <= 21 then
        v_sum := v_sum + tr;
        if t = 21 then v_a[t] := v_sum / 21; end if;
      else
        v_a[t] := (tr + 20 * v_a[t - 1]) / 21;
      end if;
    end loop;
    for t in 1..n loop
      v_pu := case when t = 1 then 0 else coalesce(v_fub[t - 1], 0) end;
      v_pl := case when t = 1 then 0 else coalesce(v_flb[t - 1], 0) end;
      v_ub := case when v_a[t] is null then null else (v_h[t] + v_l[t]) / 2 + 2 * v_a[t] end;
      v_lb := case when v_a[t] is null then null else (v_h[t] + v_l[t]) / 2 - 2 * v_a[t] end;
      v_flb[t] := case when v_lb is not null and (v_lb > v_pl or (t > 1 and v_cf[t - 1] < v_pl)) then v_lb else v_pl end;
      v_fub[t] := case when (v_ub is not null and v_ub < v_pu) or (t > 1 and v_cf[t - 1] > v_pu) then v_ub else v_pu end;
      if t = 1 or v_a[t - 1] is null then
        v_d[t] := 1;
      elsif v_d[t - 1] = 1 then
        v_d[t] := case when v_cf[t] > v_fub[t] then -1 else 1 end;
      else
        v_d[t] := case when v_cf[t] < v_flb[t] then 1 else -1 end;
      end if;
    end loop;

    -- Continue from the last stored signal: after an exit, from the next session; after a buy, holding it.
    v_from := 2; v_in := false; v_entry := null; v_entry_i := null;
    select s.generated_at, s.signal_type, s.payload into v_last_at, v_last_typ, v_last_pay
      from public.trading_signals s
     where s.symbol = sym.symbol and s.exchange = sym.exchange and s.strategy = 'supertrend_breakout'
     order by s.generated_at desc limit 1;
    if v_last_at is not null then
      select count(*) into t from unnest(v_ts) as u(ts) where u.ts <= v_last_at;
      v_from := t + 1;
      if v_last_typ = 'buy' then
        v_entry := private.try_numeric(v_last_pay ->> 'close');
        v_in := v_entry is not null;
        v_entry_i := greatest(t, 1);
      end if;
    end if;

    g_type := '{}'; g_pay := '{}'; g_at := '{}';
    for i in greatest(v_from, 2)..n loop
      continue when i < 219;
      if v_d[i] = -1 and v_d[i - 1] = 1 then        -- Supertrend turned bullish on this close
        if not v_in and sym.in_cap and (v_cf[i] > v_sma[i] or private.line_not_falling(v_sma[i - 19 : i])) then
          g_type := g_type || 'buy'::text;
          g_pay := g_pay || jsonb_build_object(
            'action', 'buy', 'direction', 'buy', 'label', 'Trend Acceleration',
            'close', v_c[i], 'fill', v_c[i], 'supertrend', round(v_flb[i]::numeric, 2),
            'sma200', round(v_sma[i]::numeric, 2), 'exit_rule', 'supertrend_down');
          g_at := g_at || (v_ts[i] + interval '15 minutes');
          v_in := true; v_entry := v_c[i]; v_entry_i := i;
        end if;
      elsif v_d[i] = 1 and v_d[i - 1] = -1 and v_in then   -- turned bearish on this close: the trade ends at it
        g_type := g_type || 'exit'::text;
        g_pay := g_pay || jsonb_build_object(
          'action', 'exit', 'direction', 'buy', 'label', 'Trend Acceleration: trend turned down',
          'close', v_c[i], 'exit_price', v_c[i], 'entry_fill', v_entry, 'result', 'ST_RED',
          'pnl_pct', round((v_c[i] / v_entry - 1) * 100, 2), 'bars_held', i - v_entry_i);
        g_at := g_at || (v_ts[i] + interval '15 minutes');
        v_in := false;
      end if;
    end loop;

    insert into public.trading_signals (symbol, exchange, strategy, signal_type, payload, generated_at)
    select sym.symbol, sym.exchange, 'supertrend_breakout', x.t, x.p, x.at
    from unnest(g_type, g_pay, g_at) as x(t, p, at)
    where not exists (select 1 from public.trading_signals o
                      where o.symbol = sym.symbol and o.exchange = sym.exchange and o.strategy = 'supertrend_breakout'
                        and o.generated_at >= x.at)
    on conflict (symbol, exchange, strategy, signal_type, generated_at) do nothing;
    get diagnostics v_cnt = row_count;
    n_sig := n_sig + v_cnt;
  end loop;
  return n_sig;
end $$;
revoke all on function private.refresh_supertrend_breakout(text[]) from public, anon, authenticated;

-- ------------------------------------------------------------------ 3. Structural Momentum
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
  v_rsi    float8[];
  v_avg    float8;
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
    continue when n < 29;                           -- 14 changes seed the RSI, 14 RSI values its average, the cross needs one more

    g_type := '{}'; g_pay := '{}'; g_at := '{}';
    v_su := 0; v_sd := 0; v_au := null; v_ad := null; v_pr := null; v_rsi := '{}';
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
        v_rsi := v_rsi || v_r;
        continue when m < 28;                       -- fewer than 14 RSI values yet
        select avg(u.x) into v_avg from unnest(v_rsi[m - 27 : m - 14]) as u(x);     -- v_rsi[1] is month 15
        if v_candle[m] and v_pr is not null and v_avg > 50 and v_pr <= 50 then
          g_type := g_type || 'buy'::text;
          g_pay := g_pay || jsonb_build_object(
            'action', 'buy', 'direction', 'buy', 'label', 'Structural Momentum',
            'close', v_c[m], 'fill', v_c[m], 'rsi', round(v_r::numeric, 1), 'month', v_ym[m]);
          g_at := g_at || (v_ts[m] + interval '15 minutes');
        end if;
        v_pr := v_avg;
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

-- ------------------------------------------------------------------ 4. the tested record the health check compares with
-- research/strategies/records_independent.py on the revised rules (Jan 2007 - Aug 2026, each year's 300 largest).
update public.rule_expectations set made_pct = 3.0, avg_pct = -7.92, period = 'Jan 2007 – Aug 2026', trades = 10616 where strategy = 'ma200_trend';
update public.rule_expectations set made_pct = 40.0, avg_pct = 1.65, period = 'Jan 2007 – Aug 2026', trades = 18150 where strategy = 'supertrend_breakout';
select private.refresh_rule_health();
