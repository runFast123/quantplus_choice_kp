-- Migration 72 (ADR-079): read-only views keep only SELECT; the attempt counter counts, resets after its window, and
-- only the service role can call it or see its table. Rolled back.
begin;

create schema qp_t39;
create function qp_t39.check(p_ok boolean, p_label text) returns void language plpgsql as $$
begin
  if not coalesce(p_ok, false) then raise exception 'FAIL [%]', p_label; end if;
  raise notice 'PASS [%]', p_label;
end $$;

select qp_t39.check(not exists (
  select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind in ('v', 'm')
     and (has_table_privilege('authenticated', c.oid, 'insert') or has_table_privilege('authenticated', c.oid, 'update')
          or has_table_privilege('authenticated', c.oid, 'delete') or has_table_privilege('anon', c.oid, 'insert')
          or has_table_privilege('anon', c.oid, 'update') or has_table_privilege('anon', c.oid, 'delete'))),
  'no view in public can be written by members or visitors');
select qp_t39.check(has_table_privilege('authenticated', 'public.market_snapshot', 'select'), 'members still read the views');

-- the counter: three allowed, the fourth refused, a fresh window starts again
select qp_t39.check(public.svc_rate_limit_hit('t39:a', 3, 900), 'attempt 1 allowed');
select qp_t39.check(public.svc_rate_limit_hit('t39:a', 3, 900), 'attempt 2 allowed');
select qp_t39.check(public.svc_rate_limit_hit('t39:a', 3, 900), 'attempt 3 allowed');
select qp_t39.check(not public.svc_rate_limit_hit('t39:a', 3, 900), 'attempt 4 refused');
select qp_t39.check(public.svc_rate_limit_hit('t39:b', 3, 900), 'another bucket has its own count');
update private.rate_limits set window_start = now() - interval '16 minutes' where bucket = 't39:a';
select qp_t39.check(public.svc_rate_limit_hit('t39:a', 3, 900), 'a new window starts after the old one ends');
select qp_t39.check((select hits = 1 from private.rate_limits where bucket = 't39:a'), 'the count starts again at 1');

do $$ begin
  perform public.svc_rate_limit_hit(repeat('x', 129), 3, 900);
  raise exception 'FAIL [long bucket refused]';
exception when others then
  if sqlerrm like 'FAIL%' then raise; end if;
  raise notice 'PASS [long bucket refused]';
end $$;

-- who may call it
select qp_t39.check(not has_function_privilege('anon', 'public.svc_rate_limit_hit(text, integer, integer)', 'execute'), 'visitors cannot call the counter');
select qp_t39.check(not has_function_privilege('authenticated', 'public.svc_rate_limit_hit(text, integer, integer)', 'execute'), 'members cannot call the counter');
select qp_t39.check(has_function_privilege('service_role', 'public.svc_rate_limit_hit(text, integer, integer)', 'execute'), 'the server can call the counter');
select qp_t39.check(not has_table_privilege('authenticated', 'private.rate_limits', 'select'), 'members cannot read the counts');
select qp_t39.check(not has_table_privilege('anon', 'private.rate_limits', 'select'), 'visitors cannot read the counts');

rollback;
