-- Only the rules in use speak for a stock today (migration 68, ADR-077): a replaced rule's newer signal does not become
-- the stock's last signal; a stock with only replaced-rule signals has none; a live rule's signal does. Rolled back.
begin;
-- [078] fixture signals stand for ones the signal checker confirmed (see supabase_shim.sql)
create trigger qp_confirm before insert on public.trading_signals for each row execute function test_support.auto_verify();
-- Migration 76: every rule is live for this test (it checks the rules, not which ones members see).
update public.rule_settings set status = 'live';

create schema qp_t36;
create function qp_t36.check(p_ok boolean, p_label text) returns void language plpgsql as $$
begin
  if not coalesce(p_ok, false) then raise exception 'FAIL [%]', p_label; end if;
  raise notice 'PASS [%]', p_label;
end $$;

insert into public.market_symbols (symbol, exchange, name, is_active, segment, mcap_rank) values
  ('QPLR1', 'NSE', 'Live and old', true, 'equity', 10),
  ('QPLR2', 'NSE', 'Old only', true, 'equity', 20);
insert into public.market_quotes (symbol, exchange, as_of, last_price, last_signal, last_signal_strategy, last_signal_at) values
  ('QPLR1', 'NSE', now(), 100, null, null, null),
  ('QPLR2', 'NSE', now(), 100, 'buy', 'rsi_reversal', '2026-10-29 10:00+00');
insert into public.trading_signals (symbol, exchange, strategy, signal_type, payload, generated_at) values
  ('QPLR1', 'NSE', 'sma_trend', 'buy', '{"close": 95}', '2026-10-20 10:00+00'),
  ('QPLR1', 'NSE', 'rsi_reversal', 'exit', '{"close": 99}', '2026-10-29 10:00+00'),   -- newer, but a replaced rule
  ('QPLR2', 'NSE', 'sma_20_50_cross', 'buy', '{"close": 90}', '2026-10-28 10:00+00'),
  ('QPLR2', 'NSE', 'rsi_reversal', 'buy', '{"close": 91}', '2026-10-29 10:00+00');

select private.refresh_last_signal(array['QPLR1', 'QPLR2']);

select qp_t36.check((select last_signal = 'buy' and last_signal_strategy = 'sma_trend' and last_signal_at = '2026-10-20 10:00+00'
                       from public.market_quotes where symbol = 'QPLR1'), 'the live rule''s signal, not the newer replaced one');
select qp_t36.check((select last_signal is null and last_signal_strategy is null and last_signal_at is null
                       from public.market_quotes where symbol = 'QPLR2'), 'only replaced rules: no last signal');
select qp_t36.check(private.is_live_rule('supertrend_breakout') and private.is_live_rule('kk_dip')
                    and not private.is_live_rule('kk_breakout') and not private.is_live_rule('sma_20_50_cross')
                    and not private.is_live_rule('rsi_reversal'), 'the seven rules in use, not the three replaced');
-- the research note's Signals factor reads the live rule too
select private.refresh_research_notes(array['QPLR1', 'QPLR2']);
select qp_t36.check(coalesce((select not (f->>'detail' ilike '%old rule%')
                                from public.research_notes n, jsonb_array_elements(n.factors) f
                               where n.symbol = 'QPLR2' and f->>'key' = 'signal'), true), 'no note names a replaced rule');

rollback;
