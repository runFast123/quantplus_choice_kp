-- 79: Descriptive display names for the four live strategies (owner's request, 2026-12-18).
-- Keys (ma200_trend, supertrend_breakout, secular_trend, sma_trend) stay unchanged; only member/SQL display labels change.

create or replace function private.rule_label(p_strategy text) returns text
language sql immutable set search_path = '' as $$
  select case p_strategy
    when 'strong_trend'        then 'Apex'
    when 'sma_trend'           then 'Structural Momentum'
    when 'ma200_trend'         then 'Trend Strength'
    when 'secular_trend'       then 'Momentum Revival'
    when 'supertrend_breakout' then 'Trend Acceleration'
    when 'rsi_dip'             then 'Recoil'
    when 'kk_dip'              then 'Springboard'
    when 'sma_20_50_cross'     then 'Classic crossover (old rule)'
    when 'rsi_reversal'        then 'Classic bounce (old rule)'
    when 'kk_breakout'         then 'Classic breakout (old rule)'
    else replace(p_strategy, '_', ' ') end
$$;
revoke all on function private.rule_label(text) from public, anon, authenticated;

-- ------------------------------------------------------------------ 1. Trend Strength
create or replace function private.refresh_ma200_trend(p_symbols text[] default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  sym        record;
  v_ts       timestamptz[];
  v_l        numeric[];
  v_c        numeric[];
  v_sma      float8[];
  v_lvl      numeric[];
  n          integer;
  i          integer;
  p          integer;
  t          integer;
  v_from     integer;
  v_last_at  timestamptz;
  v_last_typ text;
  v_last_pay jsonb;
  v_open     boolean;
  v_stop     numeric;
  v_entry    numeric;
  v_entry_i  integer;
  v_ok       boolean;
  v_prev     boolean;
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
    continue when n < 222;                          -- SMA200, 20 sessions back, and the day before

    -- the latest confirmed pivot low as of each session: low[p] under the 2 lows before and the 2 after, known at p + 2
    v_lvl := array_fill(null::numeric, array[n]);
    for i in 5..n loop
      p := i - 2;
      v_lvl[i] := v_lvl[i - 1];
      if v_l[p] < v_l[p - 2] and v_l[p] < v_l[p - 1] and v_l[p] < v_l[p + 1] and v_l[p] < v_l[p + 2] then
        v_lvl[i] := v_l[p];
      end if;
    end loop;

    -- Continue from the last stored signal: after an exit, from the next session; after a buy, holding it.
    v_from := 1; v_open := false; v_stop := null; v_entry := null; v_entry_i := null;
    select s.generated_at, s.signal_type, s.payload into v_last_at, v_last_typ, v_last_pay
      from public.trading_signals s
     where s.symbol = sym.symbol and s.exchange = sym.exchange and s.strategy = 'ma200_trend'
     order by s.generated_at desc limit 1;
    if v_last_at is not null then
      select count(*) into t from unnest(v_ts) as u(ts) where u.ts <= v_last_at;
      v_from := t + 1;
      if v_last_typ = 'buy' then
        v_stop := private.try_numeric(v_last_pay ->> 'stop');
        v_entry := private.try_numeric(v_last_pay ->> 'close');
        v_open := v_stop is not null and v_entry is not null;
        v_entry_i := greatest(t, 1);
      end if;
    end if;

    g_type := '{}'; g_pay := '{}'; g_at := '{}';
    for i in greatest(v_from, 2)..n loop
      if v_open then
        if v_c[i] < v_stop then                     -- the first later close under the safety level
          g_type := g_type || 'exit'::text;
          g_pay := g_pay || jsonb_build_object(
            'action', 'exit', 'direction', 'buy', 'label', 'Trend Strength: safety level broken',
            'close', v_c[i], 'exit_price', v_c[i], 'entry_fill', v_entry, 'result', 'SWING_LOW', 'level', v_stop,
            'pnl_pct', round((v_c[i] / v_entry - 1) * 100, 2), 'bars_held', i - v_entry_i);
          g_at := g_at || (v_ts[i] + interval '15 minutes');
          v_open := false;
        end if;
      elsif sym.in_cap then
        v_ok := case when i > 20 and v_sma[i] is not null and v_sma[i - 20] is not null
                     then v_c[i]::float8 > v_sma[i] and v_sma[i] >= v_sma[i - 20] end;
        v_prev := case when i > 21 and v_sma[i - 1] is not null and v_sma[i - 21] is not null
                       then v_c[i - 1]::float8 > v_sma[i - 1] and v_sma[i - 1] >= v_sma[i - 21] end;
        if coalesce(v_ok, false) and v_prev is not null and not v_prev and v_lvl[i] is not null then
          g_type := g_type || 'buy'::text;
          g_pay := g_pay || jsonb_build_object(
            'action', 'buy', 'direction', 'buy', 'label', 'Trend Strength',
            'close', v_c[i], 'fill', v_c[i], 'stop', v_lvl[i], 'sma200', round(v_sma[i]::numeric, 2));
          g_at := g_at || (v_ts[i] + interval '15 minutes');
          v_open := true; v_stop := v_lvl[i]; v_entry := v_c[i]; v_entry_i := i;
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
    continue when n < 222;                          -- SMA200, 20 sessions back, and the day before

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
      continue when v_a[i - 1] is null or v_sma[i] is null or i <= 20 or v_sma[i - 20] is null;
      if v_d[i] = -1 and v_d[i - 1] = 1 then        -- Supertrend turned bullish on this close
        if not v_in and sym.in_cap and (v_cf[i] > v_sma[i] or v_sma[i] > v_sma[i - 20]) then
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

-- ------------------------------------------------------------------ 3. Momentum Revival (entry only)
create or replace function private.refresh_secular_trend(p_symbols text[] default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  sym     record;
  v_ts    timestamptz[];
  v_c     numeric[];
  v_k     float8[];
  v_sig   float8[];
  n       integer;
  i       integer;
  g_type  text[];
  g_pay   jsonb[];
  g_at    timestamptz[];
  v_cnt   integer;
  n_sig   integer := 0;
begin
  for sym in
    select s.symbol, s.exchange from public.market_symbols s
    where s.is_active and s.segment = 'equity' and s.mcap_rank <= 500       -- entry only: no open trade to follow
      and (p_symbols is null or s.symbol = any(p_symbols))
    order by s.symbol
  loop
    select array_agg(q.ts order by q.ts), array_agg(q.close order by q.ts), array_agg(q.sk order by q.ts),
           array_agg(q.sig order by q.ts)
      into v_ts, v_c, v_k, v_sig
      from (
        select z.*, case when count(z.k1) over w50 = 50 then avg(z.k1) over w50 end as sig
        from (
          select y.*, case when count(y.sk) over w50 = 50 then avg(y.sk) over w50 end as k1
          from (
            select x.ts, x.close,
                   case when count(x.r10) over w10 = 10 and count(x.r15) over w10 = 10 and count(x.r20) over w10 = 10
                         and count(x.r30) over w15 = 15 and count(x.r40) over w50 = 50 and count(x.r65) over w65 = 65
                         and count(x.r75) over w75 = 75 and count(x.r100) over w100 = 100
                         and count(x.r195) over w130 = 130 and count(x.r265) over w130 = 130
                         and count(x.r390) over w130 = 130 and count(x.r530) over w195 = 195 then
                          1 * avg(x.r10) over w10  + 2 * avg(x.r15) over w10  + 3 * avg(x.r20) over w10  + 4 * avg(x.r30) over w15
                        + 1 * avg(x.r40) over w50  + 2 * avg(x.r65) over w65  + 3 * avg(x.r75) over w75  + 4 * avg(x.r100) over w100
                        + 1 * avg(x.r195) over w130 + 2 * avg(x.r265) over w130 + 3 * avg(x.r390) over w130 + 4 * avg(x.r530) over w195
                   end as sk
            from (
              select t.ts, t.close,
                     (100 * (t.close / nullif(lag(t.close, 10)  over o, 0) - 1))::float8 as r10,
                     (100 * (t.close / nullif(lag(t.close, 15)  over o, 0) - 1))::float8 as r15,
                     (100 * (t.close / nullif(lag(t.close, 20)  over o, 0) - 1))::float8 as r20,
                     (100 * (t.close / nullif(lag(t.close, 30)  over o, 0) - 1))::float8 as r30,
                     (100 * (t.close / nullif(lag(t.close, 40)  over o, 0) - 1))::float8 as r40,
                     (100 * (t.close / nullif(lag(t.close, 65)  over o, 0) - 1))::float8 as r65,
                     (100 * (t.close / nullif(lag(t.close, 75)  over o, 0) - 1))::float8 as r75,
                     (100 * (t.close / nullif(lag(t.close, 100) over o, 0) - 1))::float8 as r100,
                     (100 * (t.close / nullif(lag(t.close, 195) over o, 0) - 1))::float8 as r195,
                     (100 * (t.close / nullif(lag(t.close, 265) over o, 0) - 1))::float8 as r265,
                     (100 * (t.close / nullif(lag(t.close, 390) over o, 0) - 1))::float8 as r390,
                     (100 * (t.close / nullif(lag(t.close, 530) over o, 0) - 1))::float8 as r530
              from (
                select c.ts, c.close
                from private.trusted_candles c
                where c.symbol = sym.symbol and c.exchange = sym.exchange and c.interval = '1d'
              ) t
              window o as (order by t.ts)
            ) x
            window w10 as (order by x.ts rows 9 preceding), w15 as (order by x.ts rows 14 preceding),
                   w50 as (order by x.ts rows 49 preceding), w65 as (order by x.ts rows 64 preceding),
                   w75 as (order by x.ts rows 74 preceding), w100 as (order by x.ts rows 99 preceding),
                   w130 as (order by x.ts rows 129 preceding), w195 as (order by x.ts rows 194 preceding)
          ) y
          window w50 as (order by y.ts rows 49 preceding)
        ) z
        window w50 as (order by z.ts rows 49 preceding)
      ) q;
    n := coalesce(cardinality(v_ts), 0);
    continue when n < 824;                          -- the signal line needs 823 sessions, the cross one more

    g_type := '{}'; g_pay := '{}'; g_at := '{}';
    for i in 2..n loop
      if v_k[i] is not null and v_sig[i] is not null and v_k[i - 1] is not null and v_sig[i - 1] is not null
         and v_k[i] > v_sig[i] and v_k[i - 1] <= v_sig[i - 1]    -- crosses above its signal line
         and v_k[i] < -150 and v_sig[i] < -150 then               -- both under the owner's line
        g_type := g_type || 'buy'::text;
        g_pay := g_pay || jsonb_build_object(
          'action', 'buy', 'direction', 'buy', 'label', 'Momentum Revival',
          'close', v_c[i], 'fill', v_c[i],
          'secular', round(v_k[i]::numeric, 1), 'secular_signal', round(v_sig[i]::numeric, 1), 'line', -150);
        g_at := g_at || (v_ts[i] + interval '15 minutes');
      end if;
    end loop;

    insert into public.trading_signals (symbol, exchange, strategy, signal_type, payload, generated_at)
    select sym.symbol, sym.exchange, 'secular_trend', x.t, x.p, x.at
    from unnest(g_type, g_pay, g_at) as x(t, p, at)
    where not exists (select 1 from public.trading_signals o
                      where o.symbol = sym.symbol and o.exchange = sym.exchange and o.strategy = 'secular_trend'
                        and o.generated_at >= x.at)
    on conflict (symbol, exchange, strategy, signal_type, generated_at) do nothing;
    get diagnostics v_cnt = row_count;
    n_sig := n_sig + v_cnt;
  end loop;
  return n_sig;
end $$;
revoke all on function private.refresh_secular_trend(text[]) from public, anon, authenticated;

-- ------------------------------------------------------------------ 4. Structural Momentum (entry only, monthly RSI)
create or replace function private.refresh_sma_trend(p_symbols text[] default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  sym     record;
  v_ts    timestamptz[];
  v_c     numeric[];
  v_ym    text[];
  n       integer;
  m       integer;
  v_d     float8;
  v_up    float8;
  v_dn    float8;
  v_su    float8;
  v_sd    float8;
  v_au    float8;
  v_ad    float8;
  v_r     float8;
  v_pr    float8;
  g_type  text[];
  g_pay   jsonb[];
  g_at    timestamptz[];
  v_cnt   integer;
  n_sig   integer := 0;
begin
  for sym in
    select s.symbol, s.exchange from public.market_symbols s
    where s.is_active and s.segment = 'equity' and s.mcap_rank <= 500       -- entry only: no open trade to follow
      and (p_symbols is null or s.symbol = any(p_symbols))
    order by s.symbol
  loop
    -- Monthly candles from the daily ones: a month's close is its last stored session's close, and it counts only once
    -- that session is stored: a later month exists, or the last session is the month's last weekday.
    select array_agg(x.ts order by x.ym), array_agg(x.close order by x.ym), array_agg(to_char(x.ym, 'YYYY-MM') order by x.ym)
      into v_ts, v_c, v_ym
      from (
        select m.ym, m.ts, m.close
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
        if v_pr is not null and v_r > 50 and v_pr <= 50 then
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

-- Update stored signal payload labels in place without clearing verify_status (rule, type, day and price are unchanged).
alter table public.trading_signals disable trigger trading_signals_clear_verdict;
update public.trading_signals
   set payload = jsonb_set(
         payload,
         '{label}',
         to_jsonb(case
           when strategy = 'ma200_trend' and signal_type = 'exit' then 'Trend Strength: safety level broken'
           when strategy = 'ma200_trend' then 'Trend Strength'
           when strategy = 'supertrend_breakout' and signal_type = 'exit' then 'Trend Acceleration: trend turned down'
           when strategy = 'supertrend_breakout' then 'Trend Acceleration'
           when strategy = 'secular_trend' then 'Momentum Revival'
           when strategy = 'sma_trend' then 'Structural Momentum'
           else payload->>'label'
         end),
         false
       )
 where strategy in ('ma200_trend', 'supertrend_breakout', 'secular_trend', 'sma_trend')
   and payload ? 'label';
alter table public.trading_signals enable trigger trading_signals_clear_verdict;

select private.refresh_research_notes(coalesce((select array_agg(distinct t.symbol) from public.trading_signals t where t.strategy in ('ma200_trend', 'supertrend_breakout', 'secular_trend', 'sma_trend')), array[]::text[]));
