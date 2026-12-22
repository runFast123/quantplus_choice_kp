-- Wealth Creation gets a page (ADR-096), hidden from members until a platform admin turns it on.
--   1. public.page_settings (key, status live/hidden): which optional pages members see. Same shape and rules as
--      public.rule_settings (migration 76): members read live rows only, platform admins read all, nobody writes directly.
--      A page with no row is hidden.
--   2. public.set_page_status(key, status): platform admins only, with an audit row (page key and status, nothing else).
--   3. Storage bucket `wealth-data`, private and with NO policy: only the service role reads or writes it. It holds the
--      owner's price and signal files, which must never reach a browser. In Storage, not in tables, because the
--      database is at its plan's size limit. pipelines/wealth/load_kit.py fills it.

create table public.page_settings (
  key        text primary key,
  status     text not null check (status in ('live', 'hidden')),
  updated_at timestamptz not null default now(),
  updated_by uuid
);
alter table public.page_settings enable row level security;
create policy page_settings_read on public.page_settings for select to authenticated
  using (status = 'live' or (select private.is_platform_admin()));
revoke all on public.page_settings from anon, authenticated;
grant select on public.page_settings to authenticated;

insert into public.page_settings (key, status) values ('wealth', 'hidden');

create or replace function public.set_page_status(p_key text, p_status text) returns jsonb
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
  update public.page_settings set status = p_status, updated_at = now(), updated_by = v_uid where key = p_key;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  insert into public.audit_log (tenant_id, actor_user_id, action, target_type, target_id, metadata)
  values (null, v_uid, 'page.status', 'page', p_key, jsonb_build_object('status', p_status));
  return jsonb_build_object('key', p_key, 'status', p_status);
end $$;
revoke execute on function public.set_page_status(text, text) from public, anon;
grant  execute on function public.set_page_status(text, text) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('wealth-data', 'wealth-data', false, 5242880, array['application/gzip', 'application/json'])
on conflict (id) do update set public = false;
