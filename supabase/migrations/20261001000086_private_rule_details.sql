-- How a rule decides is private (ADR-097). Until now a signed-in member could ask the database itself for the numbers
-- behind a signal: trading_signals.payload held the averages, bands and lines a live rule compares, an exit's code and
-- label named what closed it, and signal_conditions / signal_check_models were readable in full.
--   1. private.neutral_signal_payload: what may be stored with a live rule's signal: prices, the safety level, the result
--      in percent, sessions held and the trade it belongs to. The rest is dropped; an exit reads CLOSED / "<rule>: bearish".
--   2. A trigger applies it to every write, so the rule functions (84) stay as they are. The checker recomputes every rule
--      from the candles (verify_signals.py) and never reads the dropped fields.
--   3. Rows already stored are cleaned without losing their verdict (migration 78's trigger is off for that one update).
--   4. signal_conditions and signal_check_models: platform admins only.

create or replace function private.neutral_signal_payload(p_strategy text, p_type text, p_payload jsonb) returns jsonb
language sql stable set search_path = '' as $$
  select case
    when p_strategy not in ('ma200_trend', 'supertrend_breakout', 'secular_trend', 'sma_trend') or p_payload is null then p_payload
    else (select coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb)
          from jsonb_each(p_payload) e
          where e.key in ('action', 'direction', 'label', 'close', 'fill', 'stop', 'exit_price', 'entry_fill', 'entry_day',
                          'signal_day', 'pnl_pct', 'bars_held', 'result'))
         || case when p_type = 'exit' then jsonb_build_object('label', private.rule_label(p_strategy) || ': bearish') else '{}'::jsonb end
         || case when p_type = 'exit' and p_payload ? 'result' then '{"result": "CLOSED"}'::jsonb else '{}'::jsonb end
  end
$$;
revoke all on function private.neutral_signal_payload(text, text, jsonb) from public, anon, authenticated;

create or replace function private.neutralise_signal() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.payload := private.neutral_signal_payload(new.strategy, new.signal_type::text, new.payload);
  return new;
end $$;
revoke all on function private.neutralise_signal() from public, anon, authenticated;

alter table public.trading_signals disable trigger trading_signals_clear_verdict;
update public.trading_signals s
   set payload = private.neutral_signal_payload(s.strategy, s.signal_type::text, s.payload)
 where s.strategy in ('ma200_trend', 'supertrend_breakout', 'secular_trend', 'sma_trend')
   and s.payload is distinct from private.neutral_signal_payload(s.strategy, s.signal_type::text, s.payload);
alter table public.trading_signals enable trigger trading_signals_clear_verdict;

-- Named to run before trading_signals_clear_verdict (triggers run in name order), which then compares the cleaned payload.
create trigger trading_signals_a_neutral before insert or update on public.trading_signals
  for each row execute function private.neutralise_signal();

drop policy signal_conditions_read on public.signal_conditions;
create policy signal_conditions_read on public.signal_conditions for select to authenticated
  using ((select private.is_platform_admin()));
drop policy signal_check_models_read on public.signal_check_models;
create policy signal_check_models_read on public.signal_check_models for select to authenticated
  using ((select private.is_platform_admin()));
