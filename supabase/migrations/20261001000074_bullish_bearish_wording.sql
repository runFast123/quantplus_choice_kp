-- Bullish and bearish in the words the database writes (ADR-082, 16 Dec 2026).
-- The web app calls an opening signal "Bullish" and a closing one "Bearish" and never buy, sell or exit; two places in
-- the database still wrote the old words into text a member reads. Stored keys do not change (trading_signals.signal_type
-- stays 'buy'/'exit', notifications.type stays 'exit_signal', result codes like STOP_HIT and BOUNCE stay).
--   1. private.run_eod_notifier: the exit message reads "<Rule> turned bearish on <SYMBOL>" (was "closed its trade in"), the
--      dip rules' bounce reads "It closed on the bounce" (was "It sold on the bounce"), and the Stay-in Plan message says
--      "turns bearish here" and "the trend rule's bullish signal" (was "sells here" and "buy"). Otherwise migration 61's.
--   2. private.refresh_research_notes: a note's Signals line starts "Bullish on ..." or "Bearish on ..." (was "BUY on" and
--      "EXIT on"). Otherwise migration 68's. Notes are rebuilt each evening, so the old words age out by themselves.
-- Not changed: the label stored inside a dip rule's signal payload (": sold on the bounce"). The app shows a rule's name
-- for its markers, never that label, so no member reads it.

-- ------------------------------------------------------------------ 1. the EOD notifier
CREATE OR REPLACE FUNCTION private.run_eod_notifier()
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

-- ------------------------------------------------------------------ 2. research notes
create or replace function private.refresh_research_notes(p_symbols text[] default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_rows integer;
begin
  with daily as (
    select c.symbol, c.exchange, c.ts, c.close, c.high, c.low,
           row_number() over (partition by c.symbol, c.exchange order by c.ts desc) as rn
    from public.market_candles c
    where c.interval = '1d' and c.ts > now() - interval '420 days'
      and (p_symbols is null or c.symbol = any(p_symbols))
  ),
  tech as (
    select d.symbol, d.exchange,
           max(d.ts)    filter (where d.rn = 1)    as last_ts,
           max(d.close) filter (where d.rn = 1)    as last_close,
           max(d.close) filter (where d.rn = 22)   as close_1m,
           avg(d.close) filter (where d.rn <= 50)  as sma50,
           avg(d.close) filter (where d.rn <= 200) as sma200,
           count(*)     filter (where d.rn <= 200) as n200,
           max(d.high)  filter (where d.rn <= 250) as hi52,
           min(d.low)   filter (where d.rn <= 250) as lo52
    from daily d
    join public.market_symbols ms on ms.symbol = d.symbol and ms.exchange = d.exchange and ms.is_active
    group by d.symbol, d.exchange
    having count(*) >= 50
  ),
  rsi as (
    select distinct on (r.symbol, r.exchange) r.symbol, r.exchange, r.rsi
    from public.rsi_events r
    where (p_symbols is null or r.symbol = any(p_symbols))
    order by r.symbol, r.exchange, r.ts desc
  ),
  sig as (
    select distinct on (s.symbol, s.exchange) s.symbol, s.exchange, s.signal_type, s.strategy, s.generated_at,
           private.try_numeric(s.payload ->> 'close') as at_price
    from public.trading_signals s
    where (p_symbols is null or s.symbol = any(p_symbols))
      and private.is_live_rule(s.strategy)                    -- [068] the seven rules in use only
    order by s.symbol, s.exchange, s.generated_at desc
  ),
  news as (
    select l.symbol, l.exchange,
           count(*) filter (where not a.is_filing) as n_news,
           count(*) filter (where a.is_filing)     as n_filings,
           sum(a.tone * exp(-extract(epoch from now() - a.published_at) / 86400.0 / 5))
             filter (where not a.is_filing and a.tone is not null)
           / nullif(sum(exp(-extract(epoch from now() - a.published_at) / 86400.0 / 5))
             filter (where not a.is_filing and a.tone is not null), 0) as tone,
           (array_agg(a.title order by a.published_at desc) filter (where not a.is_filing))[1] as top_title,
           (array_agg(coalesce(a.category, a.title) order by a.published_at desc) filter (where a.is_filing))[1] as last_filing
    from public.news_article_symbols l
    join public.news_articles a on a.id = l.article_id
    where a.published_at > now() - interval '14 days'
      and (p_symbols is null or l.symbol = any(p_symbols))
    group by l.symbol, l.exchange
  ),
  scored as (
    select t.*, r.rsi, g.signal_type, g.strategy, g.generated_at as signal_at, g.at_price,
           coalesce(n.n_news, 0) as n_news, coalesce(n.n_filings, 0) as n_filings, n.tone, n.top_title, n.last_filing,
           -- trend
           case when t.n200 >= 150 then
                  (case when t.last_close > t.sma200 then 1 else -1 end)
                + (case when t.sma50 > t.sma200 then 1 else -1 end)
                else (case when t.last_close > t.sma50 then 1 else -1 end) end::numeric as s_trend,
           -- momentum
           greatest(-2, least(2,
             (case when r.rsi is null then 0
                   when r.rsi >= 70 then 0.5
                   when r.rsi >= 55 then 1.5
                   when r.rsi >= 45 then 0
                   when r.rsi >= 30 then -1
                   else -1.5 end)
           + (case when t.close_1m is null then 0
                   when t.last_close / nullif(t.close_1m, 0) - 1 >  0.05 then 0.5
                   when t.last_close / nullif(t.close_1m, 0) - 1 < -0.05 then -0.5
                   else 0 end)))::numeric as s_momentum,
           -- 52-week range position
           (case when t.hi52 is null or t.hi52 <= t.lo52 then 0
                 when (t.last_close - t.lo52) / (t.hi52 - t.lo52) >= 0.85 then 1
                 when (t.last_close - t.lo52) / (t.hi52 - t.lo52) >= 0.60 then 0.5
                 when (t.last_close - t.lo52) / (t.hi52 - t.lo52) <= 0.15 then -1
                 when (t.last_close - t.lo52) / (t.hi52 - t.lo52) <= 0.40 then -0.5
                 else 0 end)::numeric as s_range,
           -- latest signal within 30 days
           (case when g.generated_at is null or g.generated_at < t.last_ts - interval '30 days' then 0
                 when g.signal_type = 'buy'  then 1.5 + (case when g.at_price > 0 and t.last_close > g.at_price then 0.5 else 0 end)
                 else -1.5 - (case when g.at_price > 0 and t.last_close < g.at_price then 0.5 else 0 end) end)::numeric as s_signal,
           -- news tone (damped when thin)
           greatest(-2, least(2, coalesce(n.tone, 0) * 2 * least(1, coalesce(n.n_news, 0) / 3.0)))::numeric as s_news
    from tech t
    left join rsi  r on r.symbol = t.symbol and r.exchange = t.exchange
    left join sig  g on g.symbol = t.symbol and g.exchange = t.exchange
    left join news n on n.symbol = t.symbol and n.exchange = t.exchange
  ),
  composed as (
    select s.*,
           round((0.30 * s_trend + 0.20 * s_momentum + 0.10 * s_range + 0.15 * s_signal + 0.25 * s_news) / 2 * 100, 1) as score,
           (s.last_ts at time zone 'Asia/Kolkata')::date as as_of
    from scored s
  ),
  final as (
    select c.*,
           case when c.score >= 25 then 'constructive' when c.score <= -25 then 'cautious' else 'neutral' end as stance,
           (select rn.stance from public.research_notes rn
             where rn.symbol = c.symbol and rn.exchange = c.exchange and rn.as_of < c.as_of
             order by rn.as_of desc limit 1) as prev_stance
    from composed c
  )
  insert into public.research_notes
    (symbol, exchange, as_of, score, stance, prev_stance, headline, factors, news_count, filing_count, generated_at)
  select f.symbol, f.exchange, f.as_of, f.score, f.stance, f.prev_stance,
         -- headline: trend phrase; momentum phrase; news phrase
         (case when f.s_trend >= 2 then 'Uptrend intact'
               when f.s_trend <= -2 then 'Downtrend in force'
               when f.s_trend > 0 then 'Trend turning up'
               else 'Trend turning down' end)
         || ', ' ||
         (case when f.rsi is null then 'momentum unclear'
               when f.rsi >= 70 then 'momentum stretched'
               when f.rsi >= 55 then 'momentum firm'
               when f.rsi >= 45 then 'momentum flat'
               when f.rsi >= 30 then 'momentum soft'
               else 'deeply oversold' end)
         || '; ' ||
         (case when f.n_news = 0 then 'no recent news'
               when f.tone >= 0.2 then 'news flow positive'
               when f.tone <= -0.2 then 'news flow negative'
               else 'news flow mixed' end)
         || '.',
         jsonb_build_array(
           jsonb_build_object('key', 'trend', 'label', 'Trend', 'weight', 0.30, 'score', f.s_trend,
             'detail', case when f.n200 >= 150 then
               format('Close %s%% %s the 200-day average; 50-day %s the 200-day.',
                      to_char(abs(f.last_close / nullif(f.sma200, 0) - 1) * 100, 'FM990.0'),
                      case when f.last_close >= f.sma200 then 'above' else 'below' end,
                      case when f.sma50 >= f.sma200 then 'above' else 'below' end)
               else format('Under 150 sessions of history; close is %s the 50-day average.',
                      case when f.last_close >= f.sma50 then 'above' else 'below' end) end),
           jsonb_build_object('key', 'momentum', 'label', 'Momentum', 'weight', 0.20, 'score', f.s_momentum,
             'detail', format('RSI(14) %s; %s over the last month.',
               coalesce(to_char(f.rsi, 'FM990.0'), 'n/a'),
               case when f.close_1m is null then 'no one-month history'
                    else (case when f.last_close >= f.close_1m then '+' else '−' end)
                         || to_char(abs(f.last_close / nullif(f.close_1m, 0) - 1) * 100, 'FM990.0') || '%' end)),
           jsonb_build_object('key', 'range', 'label', '52-week range', 'weight', 0.10, 'score', f.s_range,
             'detail', case when f.hi52 > f.lo52 then
               format('At %s%% of the 52-week range (₹%s – ₹%s).',
                 to_char((f.last_close - f.lo52) / (f.hi52 - f.lo52) * 100, 'FM990'),
                 to_char(f.lo52, 'FM9999990.00'), to_char(f.hi52, 'FM9999990.00'))
               else 'Range not available.' end),
           jsonb_build_object('key', 'signal', 'label', 'Signals', 'weight', 0.15, 'score', f.s_signal,
             'detail', case when f.s_signal = 0 then 'No rule signal in the last 30 sessions.'
               else format('%s on %s (%s) at ₹%s; now %s.',
                 case f.signal_type when 'buy' then 'Bullish' else 'Bearish' end, to_char(f.signal_at at time zone 'Asia/Kolkata', 'DD Mon'),
                 private.rule_label(f.strategy), to_char(f.at_price, 'FM9999990.00'),
                 case when f.last_close >= f.at_price then 'above' else 'below' end) end),
           jsonb_build_object('key', 'news', 'label', 'News tone', 'weight', 0.25, 'score', f.s_news,
             'detail', case when f.n_news = 0 then 'No headlines matched in 14 days.'
               else format('%s headline%s in 14 days, recency-weighted tone %s%s.',
                 f.n_news, case when f.n_news = 1 then '' else 's' end,
                 case when f.tone >= 0 then '+' else '−' end || to_char(abs(f.tone), 'FM0.00'),
                 case when f.n_news < 3 then ' (damped: thin coverage)' else '' end) end,
             'top_headline', f.top_title),
           jsonb_build_object('key', 'filings', 'label', 'Exchange filings', 'weight', 0, 'score', 0,
             'detail', case when f.n_filings = 0 then 'No NSE filings in 14 days.'
               else format('%s filing%s in 14 days; latest: %s.', f.n_filings,
                 case when f.n_filings = 1 then '' else 's' end, f.last_filing) end)
         ),
         f.n_news, f.n_filings, now()
  from final f
  on conflict (symbol, exchange, as_of) do update
    set score = excluded.score, stance = excluded.stance, prev_stance = excluded.prev_stance,
        headline = excluded.headline, factors = excluded.factors,
        news_count = excluded.news_count, filing_count = excluded.filing_count, generated_at = now();
  get diagnostics v_rows = row_count;

  -- Tell people who watch or hold a symbol when its stance changes (once per
  -- symbol per session, deduped in the ledger so deleting a notification
  -- doesn't bring it back).
  with changed as (
    select rn.symbol, rn.exchange, rn.as_of, rn.stance, rn.prev_stance, rn.score, rn.headline
    from public.research_notes rn
    where (p_symbols is null or rn.symbol = any(p_symbols))
      and rn.as_of = (select max(x.as_of) from public.research_notes x where x.symbol = rn.symbol and x.exchange = rn.exchange)
      and rn.prev_stance is not null and rn.prev_stance <> rn.stance
  ),
  watchers as (
    select distinct w.tenant_id, w.user_id, c.*
    from changed c
    join (
      select wi.tenant_id, wi.user_id, wi.symbol, wi.exchange from public.watchlist_items wi
      union
      select h.tenant_id, h.user_id, h.symbol, h.exchange from public.holdings h where h.quantity > 0
    ) w on w.symbol = c.symbol and w.exchange = c.exchange
  ),
  fresh as (
    insert into private.notification_ledger (user_id, tenant_id, kind, ref)
    select x.user_id, x.tenant_id, 'research_stance', x.symbol || ':' || x.as_of::text from watchers x
    on conflict do nothing
    returning user_id, tenant_id, ref
  )
  insert into public.notifications (tenant_id, user_id, type, title, body, data)
  select x.tenant_id, x.user_id, 'research_stance',
         x.symbol || ' research turned ' || x.stance,
         x.headline || ' Score ' || to_char(x.score, 'FMS990') || ' (was ' || x.prev_stance || ').',
         jsonb_build_object('symbol', x.symbol, 'as_of', x.as_of, 'stance', x.stance)
  from watchers x
  join fresh f on f.user_id = x.user_id and f.tenant_id = x.tenant_id and f.ref = x.symbol || ':' || x.as_of::text;

  return v_rows;
end $$;
revoke all on function private.refresh_research_notes(text[]) from public, anon, authenticated;
