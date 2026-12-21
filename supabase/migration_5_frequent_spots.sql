-- Umdriveni migration 5: most-used pickup and drop-off spots across all trips (last 120 days), grouped to ~100 m.
-- Returns only place names and points, no rider details. (Already applied to the live database.)
create or replace function public.frequent_spots(p_limit int default 8)
returns table(name text, lat double precision, lng double precision, uses int)
language sql stable security definer set search_path = public as $$
  with pts as (
    select regexp_replace(pickup_address, '\s*\(.*\)\s*$', '') as name, pickup_lat as lat, pickup_lng as lng from rides
      where requested_at > now() - interval '120 days'
    union all
    select regexp_replace(dropoff_address, '\s*\(.*\)\s*$', ''), dropoff_lat, dropoff_lng from rides
      where requested_at > now() - interval '120 days'
  ), g as (
    select round(lat::numeric, 3) as glat, round(lng::numeric, 3) as glng,
           mode() within group (order by name) as name, avg(lat) as lat, avg(lng) as lng, count(*)::int as uses
    from pts where name is not null and name !~* '^(pinned|finding)' group by 1, 2
  )
  select name, lat, lng, uses from g where uses >= 2 order by uses desc, name limit greatest(1, least(p_limit, 20));
$$;
revoke all on function public.frequent_spots(int) from public, anon;
grant execute on function public.frequent_spots(int) to authenticated;
