-- 81: Trend Strength (ma200_trend) trades stand on their own (owner's request, 2026-12-21; ADR-089).
--
-- Until now Trend Strength held "one trade at a time" per stock: a fresh bullish signal was skipped while the stock's
-- previous Trend Strength trade (its un-trailed pivot-low stop) had not closed. The owner removed that rule: every fresh
-- transition (close above the 200-day average and the average no lower than 20 sessions earlier, after being false) is a
-- bullish signal, whether or not an earlier trade is still open. Each signal keeps its own stop (the latest confirmed
-- 2/2 pivot low at its own session) and gets its own bearish signal on the first later close below THAT stop.
--
--   1. private.rule_open_buys: a rule's buys on a stock that no exit has closed yet (several can be open at once).
--   2. private.rule_open: for ma200_trend, "some buy is still open" (the other rules: the last stored signal is a buy).
--   3. private.refresh_ma200_trend: migration 79's, with the open trades followed side by side. An exit carries
--      payload.entry_day (the IST day of the bullish signal it closes, YYYY-MM-DD) so it pairs with its own entry.
--      Two trades stopped by the same close store two exits on that session, one second apart (the natural key allows
--      one exit per timestamp); both read as that session's day.
--   4. public.signal_trades, public.rule_trades: an exit with payload.entry_day belongs to the buy of that day; an exit
--      without it (every other rule) belongs to the buy before it with no other buy between, as before.
--   5. public.svc_rebuild_rule_signals(p_symbols, p_strategies): service role only, a thin wrapper of
--      private.rebuild_rule_signals; eod.py calls it after a split or bonus has been adjusted in the candles.
--   6. public.rule_expectations for ma200_trend: the 20-year record re-run with independent trades
--      (research/strategies/records_independent.py): was 1,355 closed, 3.4 in 100 positive, -10.02% average.
-- Trend Acceleration (supertrend_breakout) is unchanged: Supertrend flips alternate, so a bullish flip can never arrive
-- while its own earlier trade is open and the "one trade at a time" guard never removed a signal (verified, tests 42).
-- Momentum Revival and Structural Momentum are entry-only and unchanged. Keys, grants and the gate (migration 78) are
-- as before; past Trend Strength signals must be regenerated (rebuild-rules.mjs --rules ma200_trend), then re-checked
-- (verify_signals.py --gate --all --write).

-- ------------------------------------------------------------------ 1. open buys
create or replace function private.rule_open_buys(p_symbol text, p_exchange public.exchange_code, p_strategy text)
returns table (generated_at timestamptz, payload jsonb)
language sql stable security definer set search_path = '' as $$
  select b.generated_at, b.payload
  from public.trading_signals b
  where b.symbol = p_symbol and b.exchange = p_exchange and b.strategy = p_strategy and b.signal_type = 'buy'
    and not exists (
      select 1 from public.trading_signals e
      where e.symbol = b.symbol and e.exchange = b.exchange and e.strategy = b.strategy and e.signal_type = 'exit'
        and e.generated_at > b.generated_at
        and (e.payload ->> 'entry_day' = to_char((b.generated_at at time zone 'Asia/Kolkata')::date, 'YYYY-MM-DD')
             or (e.payload ->> 'entry_day' is null          -- an exit stored before the link existed closes the buy before it
                 and not exists (select 1 from public.trading_signals n
                                 where n.symbol = b.symbol and n.exchange = b.exchange and n.strategy = b.strategy
                                   and n.signal_type = 'buy' and n.generated_at > b.generated_at and n.generated_at < e.generated_at)))
    )
  order by b.generated_at
$$;
revoke all on function private.rule_open_buys(text, public.exchange_code, text) from public, anon, authenticated;

-- ------------------------------------------------------------------ 2. a trade is open
create or replace function private.rule_open(p_symbol text, p_exchange public.exchange_code, p_strategy text)
returns boolean language sql stable security definer set search_path = '' as $$
  select case when p_strategy = 'ma200_trend'
              then exists (select 1 from private.rule_open_buys(p_symbol, p_exchange, p_strategy))
              else coalesce((select t.signal_type = 'buy' from public.trading_signals t
                              where t.symbol = p_symbol and t.exchange = p_exchange and t.strategy = p_strategy
                              order by t.generated_at desc limit 1), false) end
$$;
revoke all on function private.rule_open(text, public.exchange_code, text) from public, anon, authenticated;

-- ------------------------------------------------------------------ 3. Trend Strength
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

-- ------------------------------------------------------------------ 4. views: an exit pairs with its own buy
-- Migration 78's columns. A gated rule's rows count only when confirmed (verify_status = 'ok').
create or replace view public.signal_trades
with (security_invoker = true) as
select x.strategy, x.symbol, x.exchange, x.signal_day,
       case when x.next_type = 'exit' and x.next_pnl ~ '^-?[0-9]+(\.[0-9]+)?$' then x.next_pnl::numeric end as result_pct,
       case when x.next_type = 'exit' then x.next_day end as exit_day,
       case when x.next_type = 'exit' then x.next_result end as exit_reason
from (
  select t.strategy, t.symbol, t.exchange, t.signal_type,
         coalesce(case when t.payload->>'signal_day' ~ '^\d{4}-\d{2}-\d{2}$' then (t.payload->>'signal_day')::date end,
                  (t.generated_at at time zone 'Asia/Kolkata')::date) as signal_day,
         lead(t.signal_type) over w as next_type,
         lead(t.payload->>'pnl_pct') over w as next_pnl,
         ((lead(t.generated_at) over w) at time zone 'Asia/Kolkata')::date as next_day,
         lead(t.payload->>'result') over w as next_result
  from public.trading_signals t
  where t.strategy in ('strong_trend', 'rsi_dip', 'kk_dip', 'sma_trend', 'secular_trend', 'supertrend_breakout')
    and (t.verify_status = 'ok' or t.strategy not in ('supertrend_breakout', 'secular_trend', 'sma_trend'))
  window w as (partition by t.strategy, t.symbol, t.exchange order by t.generated_at)
) x
where x.signal_type = 'buy'
union all
-- Trend Strength: trades overlap, so each buy looks for the exit that names its own day.
select b.strategy, b.symbol, b.exchange, (b.generated_at at time zone 'Asia/Kolkata')::date as signal_day,
       case when x.pnl ~ '^-?[0-9]+(\.[0-9]+)?$' then x.pnl::numeric end as result_pct,
       (x.at at time zone 'Asia/Kolkata')::date as exit_day,
       x.result as exit_reason
from public.trading_signals b
left join lateral (
  select e.generated_at as at, e.payload->>'pnl_pct' as pnl, e.payload->>'result' as result
  from public.trading_signals e
  where e.symbol = b.symbol and e.exchange = b.exchange and e.strategy = b.strategy and e.signal_type = 'exit'
    and e.verify_status = 'ok' and e.generated_at > b.generated_at
    and (e.payload->>'entry_day' = to_char((b.generated_at at time zone 'Asia/Kolkata')::date, 'YYYY-MM-DD')
         or (e.payload->>'entry_day' is null
             and not exists (select 1 from public.trading_signals n
                             where n.symbol = b.symbol and n.exchange = b.exchange and n.strategy = b.strategy
                               and n.signal_type = 'buy' and n.verify_status = 'ok'
                               and n.generated_at > b.generated_at and n.generated_at < e.generated_at)))
  order by e.generated_at
  limit 1
) x on true
where b.strategy = 'ma200_trend' and b.signal_type = 'buy' and b.verify_status = 'ok';

create or replace view public.rule_trades
with (security_invoker = true) as
select o.signal_id,
       o.strategy,
       o.symbol,
       o.exchange,
       o.signal_day,
       o.entry_day,
       o.entry_price,
       x.exit_day,
       x.exit_price,
       x.exit_entry_fill,
       x.result,
       x.label as exit_label
from public.signal_outcomes o
join public.trading_signals b on b.id = o.signal_id and (b.verify_status = 'ok' or b.strategy not in ('ma200_trend', 'supertrend_breakout', 'secular_trend', 'sma_trend'))
left join lateral (
  select (t.generated_at at time zone 'Asia/Kolkata')::date as exit_day,
         case when t.payload->>'exit_price' ~ '^[0-9]+(\.[0-9]+)?$' then (t.payload->>'exit_price')::numeric end as exit_price,
         case when t.payload->>'entry_fill' ~ '^[0-9]+(\.[0-9]+)?$' then (t.payload->>'entry_fill')::numeric end as exit_entry_fill,
         t.payload->>'result' as result,
         t.payload->>'label' as label
  from public.trading_signals t
  where (t.verify_status = 'ok' or t.strategy not in ('ma200_trend', 'supertrend_breakout', 'secular_trend', 'sma_trend')) and t.symbol = o.symbol and t.exchange = o.exchange and t.strategy = o.strategy
    and t.signal_type = 'exit' and t.generated_at > b.generated_at
    and (t.payload->>'entry_day' = to_char((b.generated_at at time zone 'Asia/Kolkata')::date, 'YYYY-MM-DD')   -- [081] its own exit
         or (t.payload->>'entry_day' is null
             and not exists (
               select 1 from public.trading_signals n
               where (n.verify_status = 'ok' or n.strategy not in ('ma200_trend', 'supertrend_breakout', 'secular_trend', 'sma_trend')) and n.symbol = o.symbol and n.exchange = o.exchange and n.strategy = o.strategy
                 and n.signal_type = 'buy' and n.generated_at > b.generated_at and n.generated_at < t.generated_at
             )))
  order by t.generated_at
  limit 1
) x on true
where o.side = 'long'
  and o.strategy in ('strong_trend', 'sma_trend', 'ma200_trend', 'secular_trend', 'supertrend_breakout', 'rsi_dip', 'kk_dip');

-- ------------------------------------------------------------------ 5. rebuild after a candle fix (service role only)
create or replace function public.svc_rebuild_rule_signals(p_symbols text[], p_strategies text[]) returns jsonb
language sql volatile security definer set search_path = '' as $$
  select private.rebuild_rule_signals(p_symbols, p_strategies)
$$;
revoke execute on function public.svc_rebuild_rule_signals(text[], text[]) from public, anon, authenticated;
grant  execute on function public.svc_rebuild_rule_signals(text[], text[]) to service_role;

-- ------------------------------------------------------------------ 6. the published record of Trend Strength
-- Point-in-time top 300, Jan 2007 - Aug 2026, 0.5% round-trip cost, every signal its own trade: 10,483 closed (3.0%
-- positive, -7.99% average) and 2,248 still open. Trend Acceleration's record is unchanged.
update public.rule_expectations
   set made_pct = 3.0, avg_pct = -7.99, period = 'Jan 2007 – Aug 2026', trades = 10483
 where strategy = 'ma200_trend';
select private.refresh_rule_health();
