-- Live or Hidden: the platform admin decides, rule by rule, which signal rules every member sees (ADR-086).
-- A hidden rule keeps running: its signals are still computed and stored, and platform admins still read them (the
-- console watches it). No member sees it or anything made from it. Enforced here, not only in the app:
--   1. public.rule_settings (key, status live/hidden). Members read live rows only, platform admins read all, nobody
--      writes directly. A rule with no row is hidden (the three replaced rules, and any new key until it is inserted:
--      adding a rule is one insert).
--   2. public.set_rule_status(key, status): platform admins only, audit row (rule key and status, never a symbol).
--   3. private.rule_is_live(key); private.is_live_rule (migration 68) now reads it, so migration 68's refresh_last_signal
--      and migration 74's refresh_research_notes count live rules only, as before, but the list is the table's.
--   4. The member read policies of every table made from signals now show a live rule's rows (a platform admin: all):
--      trading_signals, signal_outcomes, signal_watch, signal_checks, signal_check_models, signal_conditions,
--      rule_expectations, rule_health, strategy_trade_summary, strategy_scorecard_summary. The security_invoker views
--      over them (rule_trades, signal_trades, rule_mistakes, signal_check_record, strategy_trade_results,
--      strategy_scorecard) follow. The predicate is `strategy in (select key ... live)`: one hashed set per query.
--   5. private.run_eod_notifier: migration 74's, two lines added [076]: exit messages and the Stay-in Plan skip hidden rules.
--   6. public.svc_refresh_rule_visibility(): after a switch, re-reads every stock's last signal and research note.
-- Seed: live = ma200_trend, secular_trend, supertrend_breakout, sma_trend; hidden = strong_trend, rsi_dip, kk_dip.

-- ------------------------------------------------------------------ 1. the table
create table public.rule_settings (
  key        text primary key,
  status     text not null check (status in ('live', 'hidden')),
  updated_at timestamptz not null default now(),
  updated_by uuid
);
alter table public.rule_settings enable row level security;
-- Policies run as the caller; the caller needs to ask "am I a platform admin" (returns a boolean about themselves).
grant execute on function private.is_platform_admin() to authenticated;
create policy rule_settings_read on public.rule_settings for select to authenticated
  using (status = 'live' or (select private.is_platform_admin()));
revoke all on public.rule_settings from anon, authenticated;
grant select on public.rule_settings to authenticated;

insert into public.rule_settings (key, status) values
  ('ma200_trend', 'live'), ('secular_trend', 'live'), ('supertrend_breakout', 'live'), ('sma_trend', 'live'),
  ('strong_trend', 'hidden'), ('rsi_dip', 'hidden'), ('kk_dip', 'hidden');

-- ------------------------------------------------------------------ 2. the helpers
create or replace function private.rule_is_live(p_key text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.rule_settings s where s.key = p_key and s.status = 'live')
$$;
revoke all on function private.rule_is_live(text) from public, anon, authenticated;

-- Migration 68's list of seven, now the table's live rows (a replaced rule has no row, so it is not live).
create or replace function private.is_live_rule(p_strategy text) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.rule_is_live(p_strategy)
$$;
revoke all on function private.is_live_rule(text) from public, anon, authenticated;

-- ------------------------------------------------------------------ 3. the switch
create or replace function public.set_rule_status(p_key text, p_status text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null or not private.is_platform_admin() then
    raise exception 'NOT_AUTHORIZED' using errcode = '42501';
  end if;
  if p_status is null or p_status not in ('live', 'hidden') then
    raise exception 'INVALID_INPUT' using errcode = '22023';
  end if;
  update public.rule_settings set status = p_status, updated_at = now(), updated_by = v_uid where key = p_key;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  insert into public.audit_log (tenant_id, actor_user_id, action, target_type, target_id, metadata)
  values (null, v_uid, 'rule.status', 'rule', p_key, jsonb_build_object('status', p_status));
  return jsonb_build_object('key', p_key, 'status', p_status);
end $$;
revoke execute on function public.set_rule_status(text, text) from public, anon;
grant  execute on function public.set_rule_status(text, text) to authenticated;

-- After a switch the stored copies (each quote's last signal, each research note's Signals line) are read again.
create or replace function public.svc_refresh_rule_visibility() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  return jsonb_build_object('last_signal', private.refresh_last_signal(), 'notes', private.refresh_research_notes());
end $$;
revoke execute on function public.svc_refresh_rule_visibility() from public, anon, authenticated;
grant  execute on function public.svc_refresh_rule_visibility() to service_role;

-- ------------------------------------------------------------------ 4. what members may read
do $$
declare t text;
begin
  foreach t in array array['trading_signals', 'signal_outcomes', 'signal_watch', 'signal_checks', 'signal_check_models',
                           'signal_conditions', 'rule_expectations', 'rule_health', 'strategy_trade_summary',
                           'strategy_scorecard_summary'] loop
    execute format('drop policy %I on public.%I', t || '_read', t);
    execute format($p$create policy %I on public.%I for select to authenticated
                      using (strategy in (select s.key from public.rule_settings s where s.status = 'live')
                             or (select private.is_platform_admin()))$p$, t || '_read', t);
  end loop;
end $$;

-- ------------------------------------------------------------------ 5. the notifier
create or replace function private.run_eod_notifier()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_alerts  integer := 0;
  v_signals integer := 0;
  v_expiry  integer := 0;
  v_adjust  integer := 0;
  v_stay    integer := 0;
  v_errors  text[]  := '{}';
begin
  begin
    v_adjust := private.ledger_maintenance();
  exception when others then
    v_errors := v_errors || ('corporate_actions: ' || sqlerrm);
  end;

  begin
    with latest as (
      select distinct on (c.symbol, c.exchange) c.symbol, c.exchange, c.high, c.low, c.close, c.ts
      from private.trusted_candles c
      where c.interval = '1d' and c.ts > now() - interval '7 days'
      order by c.symbol, c.exchange, c.ts desc
    ),
    hit as (
      update public.price_alerts a
         set status = 'triggered',
             triggered_at = now(),
             triggered_price = case when a.condition = 'above' then greatest(a.trigger_price, l.close)
                                    else least(a.trigger_price, l.close) end
        from latest l
       where a.status = 'armed'
         and l.symbol = a.symbol and l.exchange = a.exchange
         and l.ts - interval '6 hours 15 minutes' > a.updated_at
         and ((a.condition = 'above' and l.high >= a.trigger_price)
           or (a.condition = 'below' and l.low  <= a.trigger_price))
         and coalesce((select (p.features ->> 'alerts')::boolean from public.plans p
                        where p.code = private.effective_plan(a.user_id, a.tenant_id)), false)
      returning a.id, a.tenant_id, a.user_id, a.symbol, a.condition, a.trigger_price, l.close
    ),
    ins as (
      insert into public.notifications (tenant_id, user_id, type, title, body, data)
      select h.tenant_id, h.user_id, 'price_alert',
             h.symbol || ' crossed ' || case when h.condition = 'above' then 'above ' else 'below ' end
               || '₹' || to_char(h.trigger_price, 'FM999G99G99G990D00'),
             'Closed at ₹' || to_char(h.close, 'FM999G99G99G990D00') || '. The alert is now off; set a new level if you still care.',
             jsonb_build_object('alert_id', h.id, 'symbol', h.symbol)
      from hit h
      returning 1
    )
    select count(*) into v_alerts from ins;
  exception when others then
    v_errors := v_errors || ('price_alerts: ' || sqlerrm);
  end;

  begin
    with recent as (
      select s.id, s.symbol, s.exchange, s.strategy, s.payload ->> 'result' as how,
             private.try_numeric(s.payload ->> 'close') as at
      from public.trading_signals s
      where s.signal_type = 'exit' and s.generated_at > now() - interval '4 days'
        and private.rule_is_live(s.strategy)                  -- [076] a hidden rule messages no one
    ),
    holders as (
      select distinct h.tenant_id, h.user_id, r.id as signal_id, r.symbol, r.strategy, r.how, r.at
      from recent r
      join public.holdings h on h.symbol = r.symbol and h.exchange = r.exchange and h.quantity > 0
      left join public.notification_prefs p on p.user_id = h.user_id and p.tenant_id = h.tenant_id
      where r.strategy = any (coalesce(p.exit_rules, array['strong_trend', 'sma_trend', 'ma200_trend']))
    ),
    fresh as (
      insert into private.notification_ledger (user_id, tenant_id, kind, ref)
      select x.user_id, x.tenant_id, 'exit_signal', x.signal_id::text from holders x
      on conflict do nothing
      returning user_id, tenant_id, ref
    ),
    ins as (
      insert into public.notifications (tenant_id, user_id, type, title, body, data)
      select x.tenant_id, x.user_id, 'exit_signal',
             private.rule_label(x.strategy) || ' turned bearish on ' || x.symbol,
             case x.how when 'STOP_HIT' then 'Its safety stop was hit'
                        when 'BOUNCE'   then 'It closed on the bounce'
                        when 'TIME'     then 'Its time limit passed'
                        else 'It closed its trade' end
               || coalesce(' at ₹' || to_char(x.at, 'FM999G99G99G990D00'), '')
               || '. This is the rule''s own research trade, not advice. Your holding is unchanged.',
             jsonb_build_object('signal_id', x.signal_id, 'symbol', x.symbol, 'strategy', x.strategy)
      from holders x
      join fresh f on f.user_id = x.user_id and f.tenant_id = x.tenant_id and f.ref = x.signal_id::text
      returning 1
    )
    select count(*) into v_signals from ins;
  exception when others then
    v_errors := v_errors || ('exit_signals: ' || sqlerrm);
  end;

  begin
    with due as (
      select s.tenant_id, s.user_id, s.id, s.status, s.current_period_end
      from public.subscriptions s
      where s.status in ('trialing', 'active')
        and s.current_period_end > now()
        and s.current_period_end <= now() + interval '7 days'
    ),
    fresh as (
      insert into private.notification_ledger (user_id, tenant_id, kind, ref)
      select d.user_id, d.tenant_id, 'plan_expiry', d.id::text || ':' || d.current_period_end::text from due d
      on conflict do nothing
      returning user_id, tenant_id, ref
    ),
    ins as (
      insert into public.notifications (tenant_id, user_id, type, title, body, data)
      select d.tenant_id, d.user_id, 'plan_expiry',
             case when d.status = 'trialing' then 'Your trial ends soon' else 'Your plan ends soon' end,
             'It ends on ' || to_char(d.current_period_end at time zone 'Asia/Kolkata', 'DD Mon YYYY')
               || '. Renew from Plan & billing to keep your radar, alerts and portfolio running.',
             jsonb_build_object('subscription_id', d.id, 'period_end', d.current_period_end)
      from due d
      join fresh f on f.user_id = d.user_id and f.tenant_id = d.tenant_id
                  and f.ref = d.id::text || ':' || d.current_period_end::text
      returning 1
    )
    select count(*) into v_expiry from ins;
  exception when others then
    v_errors := v_errors || ('plan_expiry: ' || sqlerrm);
  end;

  -- Stay-in Plan (migration 61, ADR-060): for holders who switched it on and whose plan includes it, the first close
  -- below the 200-day average after the latest trend-rule buy in the stock (or that buy's safety stop, if reached
  -- first) ends the Stay-in Plan's trade. One message per buy (notification_ledger 'stay_in').
  begin
    with held as (
      select distinct h.tenant_id, h.user_id, h.symbol, h.exchange
      from public.holdings h
      join public.notification_prefs p on p.user_id = h.user_id and p.tenant_id = h.tenant_id and p.stay_in
      where h.quantity > 0
        and coalesce((select (pl.features ->> 'stay_in')::boolean from public.plans pl
                       where pl.code = private.effective_plan(h.user_id, h.tenant_id)), false)
    ),
    buys as (
      select distinct on (x.symbol, x.exchange) x.symbol, x.exchange, s.id as signal_id,
             (s.generated_at at time zone 'Asia/Kolkata')::date as signal_day,
             private.try_numeric(s.payload ->> 'stop') as stop
      from (select distinct symbol, exchange from held) x
      join public.trading_signals s on s.symbol = x.symbol and s.exchange = x.exchange
      where s.signal_type = 'buy' and s.strategy in ('strong_trend', 'sma_trend', 'ma200_trend', 'secular_trend')
        and private.rule_is_live(s.strategy)                  -- [076] a hidden rule starts no Stay-in Plan
      order by x.symbol, x.exchange, s.generated_at desc
    ),
    series as (
      select b.symbol, b.exchange, b.signal_id, b.signal_day, b.stop, c.ts, c.low, c.close,
             avg(c.close) over w as sma200, count(*) over w as n200
      from buys b
      join private.trusted_candles c on c.symbol = b.symbol and c.exchange = b.exchange and c.interval = '1d'
                                    and c.ts >= b.signal_day - interval '330 days'
      window w as (partition by b.symbol, b.exchange order by c.ts rows between 199 preceding and current row)
    ),
    ended as (
      select distinct on (x.symbol, x.exchange) x.symbol, x.exchange, x.signal_id, x.ts, x.close, x.sma200, x.stop,
             case when x.stop is not null and x.low <= x.stop then 'stop' else 'ma200' end as how
      from series x
      where (x.ts at time zone 'Asia/Kolkata')::date > x.signal_day
        and ((x.stop is not null and x.low <= x.stop) or (x.n200 = 200 and x.close < x.sma200))
      order by x.symbol, x.exchange, x.ts
    ),
    today as (
      select e.* from ended e
      where e.ts > now() - interval '4 days'
        and e.ts = (select max(c.ts) from private.trusted_candles c
                     where c.symbol = e.symbol and c.exchange = e.exchange and c.interval = '1d')
    ),
    targets as (
      select h.tenant_id, h.user_id, t.* from today t join held h on h.symbol = t.symbol and h.exchange = t.exchange
    ),
    fresh as (
      insert into private.notification_ledger (user_id, tenant_id, kind, ref)
      select x.user_id, x.tenant_id, 'stay_in', x.signal_id::text from targets x
      on conflict do nothing
      returning user_id, tenant_id, ref
    ),
    ins as (
      insert into public.notifications (tenant_id, user_id, type, title, body, data)
      select x.tenant_id, x.user_id, 'exit_signal',
             case x.how when 'stop' then 'Stay-in Plan: ' || x.symbol || ' reached its safety stop'
                        else 'Stay-in Plan: ' || x.symbol || ' closed below its 200-day average' end,
             case x.how when 'stop' then 'The low reached the safety stop of ₹' || to_char(x.stop, 'FM999G99G99G990D00')
                                         || ' set at the trend rule''s bullish signal.'
                        else 'Closed at ₹' || to_char(x.close, 'FM999G99G99G990D00') || ', under its 200-day average of ₹'
                               || to_char(x.sma200, 'FM999G99G99G990D00') || '.' end
               || ' The Stay-in Plan, a tested research plan, turns bearish here. Not advice; your holding is unchanged.',
             jsonb_build_object('signal_id', x.signal_id, 'symbol', x.symbol, 'plan', 'stay_in', 'how', x.how)
      from targets x
      join fresh f on f.user_id = x.user_id and f.tenant_id = x.tenant_id and f.ref = x.signal_id::text
      returning 1
    )
    select count(*) into v_stay from ins;
  exception when others then
    v_errors := v_errors || ('stay_in: ' || sqlerrm);
  end;

  return jsonb_build_object('holding_adjustments', v_adjust, 'price_alerts', v_alerts, 'exit_signals', v_signals,
                            'plan_expiry', v_expiry, 'stay_in', v_stay, 'errors', to_jsonb(v_errors));
end $function$;
revoke all on function private.run_eod_notifier() from public, anon, authenticated;
