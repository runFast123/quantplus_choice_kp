-- A company changes its NSE symbol: its market data moves to the new symbol and the old one retires (ADR-081).
--
-- Maharashtra Scooters became BAJAJNIV (Bajaj Nivesh) on 8 Dec 2026: NSE's bhavcopy has MAHSCOOTER up to 7 Dec and
-- BAJAJNIV from 8 Dec, whose previous close is MAHSCOOTER's 7 Dec close. Yahoo serves the whole history under both
-- tickers, so the universe sync listed the company twice: MAHSCOOTER with 3.5 years, BAJAJNIV as a new listing with the
-- nine days Yahoo had for it when it first appeared (30 Nov). The audit failed on every run from 9 Dec on the eleven
-- November days BAJAJNIV lacked. Loading BAJAJNIV's whole history instead would make every rule replay the company's
-- past from session 0 (private.rule_resume finds no stored signal) and count each MAHSCOOTER trade a second time.
--
-- private.move_symbol carries the record over instead: prices, repaired bars, splits, signals and their grades,
-- leaders, research and news links move to the new symbol (where both have a row for the same key, the new ticker's row
-- is kept), so the rules continue after their last stored signal and an open trade is followed to its exit. The old
-- symbol is then retired like TATAMOTORS (inactive, a note, its successor): the universe sync leaves a noted row alone,
-- adding it to a watchlist or a portfolio offers the successor, and its stock page says where it went.
-- Members' own rows (holdings, trades, watchlists, alerts) are not moved: no member had either symbol on 14 Dec 2026.
-- The owner's imported strategy files (owner_strategy_items) keep the name they were imported with.

create or replace function private.move_symbol(p_old text, p_new text, p_exchange public.exchange_code, p_note text)
returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  -- Market data only, in an order that respects the triggers: repaired bars before the candles they correct
  -- (trg_market_candles_override), research notes before the list their trigger rebuilds (research_list).
  v_tables constant text[] := array[
    'candle_overrides', 'corporate_actions', 'market_candles', 'candle_checks', 'rsi_events',
    'trading_signals', 'signal_outcomes', 'signal_checks', 'signal_conditions', 'signal_check_training', 'signal_watch',
    'market_leaders', 'market_pit_top', 'market_quotes', 'backtest_ledgers', 'company_financials',
    'news_article_symbols', 'news_symbol_aliases', 'news_search_cursor', 'research_notes', 'research_list'];
  v_t     text;
  v_rel   regclass;
  v_ex    boolean;
  v_keys  text[];
  v_match text;
  v_n     integer;
  v_out   jsonb := '{}'::jsonb;
begin
  if p_old is null or p_new is null or p_old = p_new or coalesce(btrim(p_note), '') = '' then
    raise exception 'INVALID_INPUT';
  end if;
  if not exists (select 1 from public.market_symbols s where s.symbol = p_old and s.exchange = p_exchange)
     or not exists (select 1 from public.market_symbols s where s.symbol = p_new and s.exchange = p_exchange) then
    raise exception 'NOT_FOUND';
  end if;

  foreach v_t in array v_tables loop
    v_rel := ('public.' || v_t)::regclass;
    select exists (select 1 from pg_catalog.pg_attribute a
                    where a.attrelid = v_rel and a.attname = 'exchange' and a.attnum > 0 and not a.attisdropped)
      into v_ex;
    -- Each unique key that contains the symbol: an old row whose key the new symbol already has is dropped first, so
    -- the move cannot collide (the new ticker's copy is kept; derived rows are recomputed by the next analytics run).
    for v_keys in
      select array_agg(a.attname::text order by k.ord)
        from pg_catalog.pg_index i
        cross join lateral unnest(i.indkey::int2[]) with ordinality as k(att, ord)
        join pg_catalog.pg_attribute a on a.attrelid = i.indrelid and a.attnum = k.att
       where i.indrelid = v_rel and i.indisunique and i.indpred is null
       group by i.indexrelid
      having bool_or(a.attname = 'symbol')
    loop
      select string_agg(format('n.%1$I is not distinct from o.%1$I', c), ' and ') into v_match
        from unnest(v_keys) as c
       where c not in ('symbol', 'exchange');
      execute format(
        'delete from public.%1$I o where o.symbol = $1 %2$s
            and exists (select 1 from public.%1$I n where n.symbol = $2 %3$s %4$s)',
        v_t,
        case when v_ex then 'and o.exchange = $3' else '' end,
        case when v_ex then 'and n.exchange = $3' else '' end,
        case when v_match is not null then 'and ' || v_match else '' end)
      using p_old, p_new, p_exchange;
    end loop;
    execute format('update public.%1$I set symbol = $2 where symbol = $1 %2$s',
                   v_t, case when v_ex then 'and exchange = $3' else '' end)
      using p_old, p_new, p_exchange;
    get diagnostics v_n = row_count;
    if v_n > 0 then
      v_out := v_out || jsonb_build_object(v_t, v_n);
    end if;
  end loop;

  -- The new symbol keeps the longer of the two histories; the old one retires (TATAMOTORS, migration 26).
  update public.market_symbols n
     set history_days = greatest(n.history_days, o.history_days)
    from public.market_symbols o
   where n.symbol = p_new and n.exchange = p_exchange and o.symbol = p_old and o.exchange = p_exchange;
  update public.market_symbols
     set is_active = false, mcap_rank = null, status_note = p_note, successors = array[p_new]
   where symbol = p_old and exchange = p_exchange;
  return v_out;
end $$;
revoke all on function private.move_symbol(text, text, public.exchange_code, text) from public, anon, authenticated;

-- Maharashtra Scooters → BAJAJNIV. Only where both rows exist and the old one is still listed (a fresh database or a
-- second run does nothing).
select private.move_symbol('MAHSCOOTER', 'BAJAJNIV', 'NSE',
         'Maharashtra Scooters changed its NSE symbol to BAJAJNIV (Bajaj Nivesh) on 8 Dec 2026. MAHSCOOTER no longer trades.')
 where exists (select 1 from public.market_symbols where symbol = 'MAHSCOOTER' and exchange = 'NSE' and is_active)
   and exists (select 1 from public.market_symbols where symbol = 'BAJAJNIV' and exchange = 'NSE');
