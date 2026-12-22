-- The owner's revised rule text (migration 84, ADR-094): the 20-value least-squares slope behind Trend Strength and Trend
-- Acceleration. The whole rules are compared with the independent checker in 42, the smoothed monthly RSI in 45. Rolled back.
begin;

create schema qp_t49;
create function qp_t49.check(p_ok boolean, p_label text) returns void language plpgsql as $$
begin
  if not coalesce(p_ok, false) then raise exception 'FAIL [%]', p_label; end if;
  raise notice 'PASS [%]', p_label;
end $$;
create function qp_t49.y(p_expr text) returns float8[] language plpgsql as $$
declare r float8[];
begin execute 'select array_agg((' || p_expr || ')::float8 order by x) from generate_series(0, 19) x' into r; return r; end $$;

select qp_t49.check(private.line_not_falling(qp_t49.y('100')), 'flat: slope 0 counts');
select qp_t49.check(private.line_not_falling(qp_t49.y('100 + 0.01 * x')), 'rising');
select qp_t49.check(not private.line_not_falling(qp_t49.y('100 - 0.01 * x')), 'falling');
-- Ends higher than it began, yet its line falls: 100, then 110 sliding to 100.5. (The old endpoint test said "rising".)
select qp_t49.check(not private.line_not_falling(qp_t49.y('case when x = 0 then 100 else 110.5 - 0.5 * (x + 1) end')),
                    'the last value above the first is not enough: the line through all 20 falls');
-- Ends lower than it began, yet its line rises.
select qp_t49.check(private.line_not_falling(qp_t49.y('case when x = 0 then 100 else 89.5 + 0.5 * (x + 1) end')),
                    'the last value below the first does not matter: the line through all 20 rises');
select qp_t49.check(private.line_not_falling(qp_t49.y('100 + 0.1') ) and private.line_not_falling(qp_t49.y('1.0 / 3 * 1000')), 'flat with awkward decimals is still flat');
select qp_t49.check(private.line_not_falling(array_append((qp_t49.y('100'))[1:19], null)) is null, 'a missing value: no answer');
select qp_t49.check((select bool_and(private.line_not_falling(s.y) = (s.b >= -1e-12)) and count(*) = 500 and bool_or(s.b >= 0) and bool_or(s.b < 0)
                       from (select array_agg(p.v order by p.x) as y, regr_slope(p.v, p.x) as b
                               from (select g, x, 100 + 5 * sin(g * 1.7 + x * (g % 7) / 5.0) + (g % 11 - 5) * 0.05 * x as v
                                       from generate_series(1, 500) g, generate_series(0, 19) x) p group by p.g) s),
                    'the same answer as Postgres'' own least-squares slope on 500 different curves (its rounding dust on flat ones aside)');
select qp_t49.check(private.line_not_falling((qp_t49.y('100 + x'))[5:14]), 'a slice of a longer array works');
select qp_t49.check(not has_function_privilege('authenticated', 'private.line_not_falling(float8[])', 'execute')
                    and not has_function_privilege('anon', 'private.line_not_falling(float8[])', 'execute')
                    and not has_function_privilege('authenticated', 'private.refresh_ma200_trend(text[])', 'execute')
                    and not has_function_privilege('authenticated', 'private.refresh_supertrend_breakout(text[])', 'execute')
                    and not has_function_privilege('authenticated', 'private.refresh_sma_trend(text[])', 'execute'),
                    'grants: closed to members and anon');
rollback;
