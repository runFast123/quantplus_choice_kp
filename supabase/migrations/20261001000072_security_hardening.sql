-- Security hardening from the 10 Dec 2026 audit (ADR-079).
--
-- 1. Read-only views keep only SELECT. Supabase's default privileges gave anon/authenticated every privilege on each
--    new view; none of these views can actually be written through (none is auto-updatable, all are
--    security_invoker), but an unused write grant is a lock left open. Every view in public, now and the ones listed
--    by the audit: candle_checks_review, market_snapshot, market_valuation, research_latest, rule_mistakes,
--    rule_trades, signal_check_record, signal_trades, strategy_scorecard, strategy_trade_results, symbol_news_stats.
-- 2. Attempt limits for sign-in, sign-up and the emails a visitor can make us send. Supabase Auth sees every request
--    coming from our server, so its own per-address limits can't tell one visitor from another. The app now counts
--    attempts per hashed email and per hashed network address (an HMAC made in Node; no email or IP is stored).

do $$
declare v record;
begin
  for v in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'public' and c.relkind in ('v', 'm') loop
    execute format('revoke insert, update, delete, truncate, references, trigger on public.%I from anon, authenticated, public', v.relname);
  end loop;
end $$;

create table if not exists private.rate_limits (
  bucket       text primary key check (length(bucket) <= 128),
  window_start timestamptz not null default now(),
  hits         integer not null default 0
);
alter table private.rate_limits enable row level security;
revoke all on private.rate_limits from public, anon, authenticated;

-- Counts one attempt in a fixed window and says whether it is still within p_max. Service role only.
create or replace function public.svc_rate_limit_hit(p_bucket text, p_max integer, p_window_seconds integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hits integer;
begin
  if p_bucket is null or length(p_bucket) = 0 or length(p_bucket) > 128
     or p_max is null or p_max < 1 or p_window_seconds is null or p_window_seconds < 1 or p_window_seconds > 86400 then
    raise exception 'INVALID_INPUT: rate limit' using errcode = 'P0001';
  end if;

  insert into private.rate_limits as r (bucket, window_start, hits)
  values (p_bucket, now(), 1)
  on conflict (bucket) do update
    set window_start = case when r.window_start <= now() - make_interval(secs => p_window_seconds) then now() else r.window_start end,
        hits         = case when r.window_start <= now() - make_interval(secs => p_window_seconds) then 1 else r.hits + 1 end
  returning hits into v_hits;

  -- Old windows are dropped now and then, so the table stays small.
  if random() < 0.02 then
    delete from private.rate_limits where window_start < now() - interval '1 day';
  end if;

  return v_hits <= p_max;
end $$;

revoke all on function public.svc_rate_limit_hit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.svc_rate_limit_hit(text, integer, integer) to service_role;
