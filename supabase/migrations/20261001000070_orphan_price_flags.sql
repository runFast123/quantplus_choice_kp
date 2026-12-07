-- A price flag goes when its candle goes (ADR-077, 7 Dec 2026).
-- The nightly retention trims each stock's oldest candles (history_days); the price guard's flags on those days
-- (candle_checks, migration 57) stayed behind: 42 on 7 Dec 2026, listed for an admin to review with no price left to
-- look at, and the price audit failed on one of them (GFLLIMITED 17 Oct 2025). The retention job now removes the flags
-- whose candle is gone, after it trims, and the ones left over are removed now. No candle and no signal changes.

select cron.schedule('retention-candles', '45 2 * * *', $$
  delete from public.market_candles c using public.market_symbols s
   where s.symbol = c.symbol and s.exchange = c.exchange
     and c.ts < now() - make_interval(days => s.history_days::int);
  delete from public.candle_checks k
   where not exists (select 1 from public.market_candles c
                      where c.symbol = k.symbol and c.exchange = k.exchange and c.interval = k.interval and c.ts = k.ts) $$);

delete from public.candle_checks k
 where not exists (select 1 from public.market_candles c
                    where c.symbol = k.symbol and c.exchange = k.exchange and c.interval = k.interval and c.ts = k.ts);
