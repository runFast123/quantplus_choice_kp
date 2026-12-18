-- Four rules rewritten to the owner's written spec (ADR-086, 18 Dec 2026).
-- The independent checker (pipelines/eod/verify_signals.py) recomputes the spec from the stored candles; this migration
-- makes the SQL follow it exactly, and supabase/tests/42_pdf_rules.sql proves it on fixed candles.
--
-- Shared: daily trusted candles, confirmed closes only, no look-ahead. A signal is stamped on the session whose close
-- fired it (generated_at = that session + 15 minutes, as before) and its price S is that close: payload.close and
-- payload.fill (the grader enters at a stored fill instead of the next open).
--
--  1. ma200_trend, Bedrock (short term). Buy on the first session where (close > SMA200 and SMA200 >= SMA200 twenty
--     sessions earlier) turns true after being false, when no Bedrock trade is open on the stock. The stop is the most
--     recent confirmed pivot low (2 bars each side; a pivot is confirmed two sessions later) on or before the signal
--     session, stored in payload.stop. No pivot yet: no signal. Exit: the first LATER session whose close is below the
--     stop, stamped that session, price E = its close, result SWING_LOW, pnl_pct = (E / S - 1) x 100. The old 4 x ATR
--     stop and the 60-session review are gone. A trade closed on a session blocks a new buy on that same session.
--  2. supertrend_breakout, Voyager (short term). Buy on the session Supertrend (ATR 21 by RMA, factor 2: Pine
--     ta.supertrend(2, 21)) turns bullish AND (close > SMA200 or SMA200 > SMA200 twenty sessions earlier) on that same
--     session; one trade at a time. Exit: the session Supertrend turns bearish, price E = its close, result ST_RED.
--     The setup/confirmation/next-open logic (migration 62) is gone.
--  3. secular_trend, Phoenix (long term, entry only). Buy when Special K crosses above its signal line (the double
--     50-session average, unchanged) with both Special K and the signal line below -150 at the cross. The "rising"
--     test, the stop, the review and every exit are dropped: each fresh qualifying cross is one signal, never closed.
--  4. sma_trend, Vanguard (long term, entry only; was SMA 20/50). Monthly candles = calendar months of daily bars; a
--     month counts once its last session is stored (a later month exists, or the last session is the month's last
--     weekday). RSI(14), Wilder, on monthly closes crosses above 50 (previous month <= 50, this month > 50). The
--     signal is stamped on that month's last session, S = its close. No exits.
-- Entry-only rules have no open trade to follow, so they read only the 500 largest companies (rule_open is for
-- Bedrock and Voyager). Every rule still writes only rows later than its last stored signal (the guard on insert) and
-- Bedrock and Voyager resume from their last stored signal. Stored signals of the old definitions are replaced by
-- running supabase/scripts/rebuild-rules.mjs --rules ma200_trend,supertrend_breakout,secular_trend,sma_trend.
--  5. private.rebuild_rule_signals(symbols, strategies): the rebuild of migration 62 limited to the named rules.
-- Functions are the newest earlier ones (migration 69) with the logic above; grants and security are unchanged.

-- ------------------------------------------------------------------ 1. Bedrock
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
            'action', 'exit', 'direction', 'buy', 'label', 'Bedrock: safety level broken',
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
            'action', 'buy', 'direction', 'buy', 'label', 'Bedrock',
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

-- ------------------------------------------------------------------ 2. Voyager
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
            'action', 'buy', 'direction', 'buy', 'label', 'Voyager',
            'close', v_c[i], 'fill', v_c[i], 'supertrend', round(v_flb[i]::numeric, 2),
            'sma200', round(v_sma[i]::numeric, 2), 'exit_rule', 'supertrend_down');
          g_at := g_at || (v_ts[i] + interval '15 minutes');
          v_in := true; v_entry := v_c[i]; v_entry_i := i;
        end if;
      elsif v_d[i] = 1 and v_d[i - 1] = -1 and v_in then   -- turned bearish on this close: the trade ends at it
        g_type := g_type || 'exit'::text;
        g_pay := g_pay || jsonb_build_object(
          'action', 'exit', 'direction', 'buy', 'label', 'Voyager: trend turned down',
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

-- ------------------------------------------------------------------ 3. Phoenix (entry only)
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
          'action', 'buy', 'direction', 'buy', 'label', 'Phoenix',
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

-- ------------------------------------------------------------------ 4. Vanguard (entry only, monthly RSI)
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
            'action', 'buy', 'direction', 'buy', 'label', 'Vanguard',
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

-- ------------------------------------------------------------------ 5. rebuild only the named rules
-- Migration 62's rebuild, limited to p_strategies (null = every rule, as before): delete those rules' signals on the
-- symbols, run them again, keep each unchanged row's old id, refresh the latest signal and the grades.
create or replace function private.rebuild_rule_signals(p_symbols text[], p_strategies text[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_del  integer;
  v_kept integer;
  v_out  jsonb;
begin
  if p_symbols is null or cardinality(p_symbols) = 0 then
    raise exception 'rebuild_rule_signals needs a list of symbols';
  end if;
  drop table if exists pg_temp.rebuild_old;
  create temporary table rebuild_old on commit drop as
    select t.id, t.symbol, t.exchange, t.strategy, t.signal_type, t.generated_at
    from public.trading_signals t
    where t.symbol = any(p_symbols) and t.strategy in (select e.strategy from public.rule_expectations e)
      and (p_strategies is null or t.strategy = any(p_strategies));
  delete from public.trading_signals t using pg_temp.rebuild_old o where t.id = o.id;
  get diagnostics v_del = row_count;
  v_out := jsonb_build_object('deleted', v_del);
  if p_strategies is null or 'strong_trend' = any(p_strategies) then
    v_out := v_out || jsonb_build_object('strong_trend', private.refresh_strong_trend(p_symbols));
  end if;
  if p_strategies is null or 'sma_trend' = any(p_strategies) then
    v_out := v_out || jsonb_build_object('sma_trend', private.refresh_sma_trend(p_symbols));
  end if;
  if p_strategies is null or 'ma200_trend' = any(p_strategies) then
    v_out := v_out || jsonb_build_object('ma200_trend', private.refresh_ma200_trend(p_symbols));
  end if;
  if p_strategies is null or 'secular_trend' = any(p_strategies) then
    v_out := v_out || jsonb_build_object('secular_trend', private.refresh_secular_trend(p_symbols));
  end if;
  if p_strategies is null or 'supertrend_breakout' = any(p_strategies) then
    v_out := v_out || jsonb_build_object('supertrend_breakout', private.refresh_supertrend_breakout(p_symbols));
  end if;
  if p_strategies is null or 'rsi_dip' = any(p_strategies) or 'kk_dip' = any(p_strategies) then
    v_out := v_out || jsonb_build_object('dips', private.refresh_dip_rules(p_symbols));
  end if;

  -- Written again: the same row under its old id.
  drop table if exists pg_temp.rebuild_same;
  create temporary table rebuild_same on commit drop as
    select o.id as old_id, n.id as new_id, n.symbol, n.exchange, n.strategy, n.signal_type, n.payload, n.generated_at
    from public.trading_signals n
    join pg_temp.rebuild_old o
      on o.symbol = n.symbol and o.exchange = n.exchange and o.strategy = n.strategy
     and o.signal_type = n.signal_type and o.generated_at = n.generated_at
    where n.symbol = any(p_symbols);
  delete from public.trading_signals t using pg_temp.rebuild_same s where t.id = s.new_id;
  insert into public.trading_signals (id, symbol, exchange, strategy, signal_type, payload, generated_at)
  overriding system value
  select s.old_id, s.symbol, s.exchange, s.strategy, s.signal_type, s.payload, s.generated_at from pg_temp.rebuild_same s;
  get diagnostics v_kept = row_count;
  v_out := v_out || jsonb_build_object('same_id', v_kept);
  v_out := v_out || jsonb_build_object('last_signal', private.refresh_last_signal(p_symbols));
  v_out := v_out || jsonb_build_object('graded', private.grade_signals(p_symbols, null));
  return v_out;
end $$;
revoke all on function private.rebuild_rule_signals(text[], text[]) from public, anon, authenticated;

create or replace function private.rebuild_rule_signals(p_symbols text[]) returns jsonb
language sql security definer set search_path = '' as $$
  select private.rebuild_rule_signals(p_symbols, null::text[])
$$;
revoke all on function private.rebuild_rule_signals(text[]) from public, anon, authenticated;
