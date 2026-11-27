-- 66: members see brand names for the seven rules, never the technique (owner's request, 27 Nov 2026; ADR-067).
-- private.rule_label writes the name into exit messages ("Apex closed its trade in TCS") and research-note details.
-- Keys stay as they are; the old rules get plain "classic" names. Replaces the function from migration 62.

create or replace function private.rule_label(p_strategy text) returns text
language sql immutable set search_path = '' as $$
  select case p_strategy
    when 'strong_trend'        then 'Apex'
    when 'sma_trend'           then 'Vanguard'
    when 'ma200_trend'         then 'Bedrock'
    when 'secular_trend'       then 'Phoenix'
    when 'supertrend_breakout' then 'Voyager'
    when 'rsi_dip'             then 'Recoil'
    when 'kk_dip'              then 'Springboard'
    when 'sma_20_50_cross'     then 'Classic crossover (old rule)'
    when 'rsi_reversal'        then 'Classic bounce (old rule)'
    when 'kk_breakout'         then 'Classic breakout (old rule)'
    else replace(p_strategy, '_', ' ') end
$$;
revoke all on function private.rule_label(text) from public, anon, authenticated;
