-- Wealth Creation's page switch and private files (migration 85, ADR-096): hidden by default; a member can't see a hidden
-- page's row, switch it, or touch the owner's files; a platform admin's switch works and is audited. Rolled back.
begin;
create schema qp_t50;
create function qp_t50.check(p_ok boolean, p_label text) returns void language plpgsql as $$
begin
  if not coalesce(p_ok, false) then raise exception 'FAIL [%]', p_label; end if;
  raise notice 'PASS [%]', p_label;
end $$;
create function qp_t50.refused(p_sql text, p_like text, p_label text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    if sqlerrm ilike '%' || p_like || '%' then raise notice 'PASS [%]', p_label; return; end if;
    raise exception 'FAIL [%]: %', p_label, sqlerrm;
  end;
  raise exception 'FAIL [%]: it was allowed', p_label;
end $$;
create function qp_t50.login(p_user uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
end $$;
grant usage on schema qp_t50 to authenticated, anon;
grant execute on all functions in schema qp_t50 to authenticated, anon;

insert into auth.users (id, email) values
  ('50505050-0000-4000-8000-00000000000a', 'member@t50.test'),
  ('50505050-0000-4000-8000-00000000000d', 'admin@t50.test');
insert into private.platform_admins (user_id, note) values ('50505050-0000-4000-8000-00000000000d', 'test');
update public.page_settings set status = 'hidden' where key = 'wealth';
select qp_t50.check((select not public from storage.buckets where id = 'wealth-data'), 'the bucket is private');
insert into storage.objects (bucket_id, name) values ('wealth-data', 'qp-t50/x.json.gz');

select qp_t50.login('50505050-0000-4000-8000-00000000000a');
set local role authenticated;
select qp_t50.check((select count(*) = 0 from public.page_settings where key = 'wealth'), 'a member does not see a hidden page');
select qp_t50.refused($$select public.set_page_status('wealth', 'live')$$, 'NOT_AUTHORIZED', 'a member cannot switch a page');
select qp_t50.refused($$update public.page_settings set status = 'live'$$, 'permission denied', 'nobody writes the setting directly');
select qp_t50.check((select count(*) = 0 from storage.objects where bucket_id = 'wealth-data'), 'a member cannot see the files');
select qp_t50.refused($$insert into storage.objects (bucket_id, name) values ('wealth-data', 'qp-t50/y.json.gz')$$, 'row-level security', 'a member cannot add a file');
reset role;

select qp_t50.login('50505050-0000-4000-8000-00000000000d');
set local role authenticated;
select qp_t50.check((select status = 'hidden' from public.page_settings where key = 'wealth'), 'an admin sees the hidden page');
select qp_t50.check((select count(*) = 0 from storage.objects where bucket_id = 'wealth-data'), 'nor can an admin''s own login read the files');
select qp_t50.refused($$select public.set_page_status('wealth', 'maybe')$$, 'INVALID_INPUT', 'only live or hidden');
select qp_t50.refused($$select public.set_page_status('nope', 'live')$$, 'NOT_FOUND', 'an unknown page is refused');
select public.set_page_status('wealth', 'live');
reset role;
select qp_t50.check((select count(*) = 1 from public.audit_log where action = 'page.status' and target_id = 'wealth'
                       and actor_user_id = '50505050-0000-4000-8000-00000000000d' and metadata = '{"status": "live"}'), 'the switch is audited');

select qp_t50.login('50505050-0000-4000-8000-00000000000a');
set local role authenticated;
select qp_t50.check((select count(*) = 1 from public.page_settings where key = 'wealth'), 'a member sees it once live');
reset role;
set local role anon;
select qp_t50.refused('select * from public.page_settings', 'permission denied', 'signed out: no access');
reset role;
rollback;
