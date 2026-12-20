-- =====================================================================
--  UMDRIVENI — update 3: ride for someone else + share trip link
-- =====================================================================
alter table public.rides add column if not exists for_name  text;
alter table public.rides add column if not exists for_phone text;
alter table public.rides add column if not exists share_token uuid not null default gen_random_uuid();
create unique index if not exists rides_share_token_idx on public.rides(share_token);

-- request_ride: optional passenger name/phone when booking for someone else
drop function if exists public.request_ride(double precision,double precision,text,double precision,double precision,text,numeric,numeric,text,integer);
create or replace function public.request_ride(
  p_pickup_lat float8, p_pickup_lng float8, p_pickup_address text,
  p_dropoff_lat float8, p_dropoff_lng float8, p_dropoff_address text,
  p_distance_km numeric, p_duration_min numeric, p_payment_method text default 'cash', p_passengers int default 1,
  p_for_name text default null, p_for_phone text default null
) returns public.rides
language plpgsql security definer set search_path = public as $$
declare v_ride public.rides; v_km numeric; v_min numeric;
  v_name text := nullif(trim(coalesce(p_for_name,'')), ''); v_phone text := nullif(trim(coalesce(p_for_phone,'')), '');
begin
  if auth.uid() is null or public.my_role() is null then raise exception 'Please sign in'; end if;
  if coalesce(p_passengers, 1) not between 1 and 6 then raise exception 'Umdriveni takes 1 to 6 passengers per ride'; end if;
  if (v_name is null) <> (v_phone is null) then raise exception 'Please give the passenger''s name and cellphone number'; end if;
  if not public.in_service_area(p_pickup_lat, p_pickup_lng) then
    raise exception 'Pickup is outside the Umdriveni service area (Sterkspruit only)'; end if;
  if not public.in_service_area(p_dropoff_lat, p_dropoff_lng) then
    raise exception 'Drop-off is outside the Umdriveni service area (Sterkspruit only)'; end if;
  if exists (select 1 from public.rides where rider_id = auth.uid() and status in ('requested','accepted','arrived','in_progress')) then
    raise exception 'You already have an active ride'; end if;
  v_km  := least(greatest(coalesce(p_distance_km, 0), public.distance_km(p_pickup_lat, p_pickup_lng, p_dropoff_lat, p_dropoff_lng)), 100);
  v_min := least(greatest(coalesce(p_duration_min, 0), v_km * 1.2), 180);
  insert into public.rides (rider_id, pickup_lat, pickup_lng, pickup_address, dropoff_lat, dropoff_lng, dropoff_address,
                            est_distance_km, est_duration_min, est_fare, payment_method, passengers, for_name, for_phone)
  values (auth.uid(), p_pickup_lat, p_pickup_lng, coalesce(p_pickup_address,''), p_dropoff_lat, p_dropoff_lng, coalesce(p_dropoff_address,''),
          round(v_km, 2), round(v_min, 1), public.fare_quote(v_km, v_min), coalesce(p_payment_method, 'cash'), coalesce(p_passengers, 1),
          v_name, v_phone)
  returning * into v_ride;
  return v_ride;
end $$;

-- ride_party now also returns who is actually being picked up
drop function if exists public.ride_party(uuid);
create or replace function public.ride_party(p_ride_id uuid)
returns table (rider_name text, rider_phone text, driver_name text, driver_phone text,
               car text, plate text, color text, driver_lat float8, driver_lng float8,
               for_name text, for_phone text)
language sql stable security definer set search_path = public as $$
  select rp.full_name, rp.phone, dp.full_name, dp.phone, v.make || ' ' || v.model, v.plate, v.color, ds.lat, ds.lng,
         r.for_name, r.for_phone
    from public.rides r
    join public.profiles rp on rp.id = r.rider_id
    left join public.profiles dp on dp.id = r.driver_id
    left join public.vehicles v on v.id = r.vehicle_id
    left join public.driver_status ds on ds.driver_id = r.driver_id
   where r.id = p_ride_id and (r.rider_id = auth.uid() or r.driver_id = auth.uid() or public.is_admin())
$$;

-- Public trip page: anyone with the secret link sees live status (no sign-in).
-- Only what the person being picked up needs: no rider details, driver phone only while the trip is active.
create or replace function public.trip_status(p_token uuid)
returns table (status text, pickup_address text, dropoff_address text,
               pickup_lat float8, pickup_lng float8, dropoff_lat float8, dropoff_lng float8,
               passenger text, passengers int, fare numeric,
               driver_name text, driver_phone text, car text, color text, plate text, size text,
               driver_lat float8, driver_lng float8, updated_at timestamptz)
language sql stable security definer set search_path = public as $$
  select r.status, r.pickup_address, r.dropoff_address, r.pickup_lat, r.pickup_lng, r.dropoff_lat, r.dropoff_lng,
         coalesce(r.for_name, split_part(rp.full_name, ' ', 1)), r.passengers, coalesce(r.final_fare, r.est_fare),
         split_part(dp.full_name, ' ', 1),
         case when r.status in ('accepted','arrived','in_progress') then dp.phone end,
         v.make || ' ' || v.model, v.color, v.plate, v.size,
         case when r.status in ('accepted','arrived','in_progress') then ds.lat end,
         case when r.status in ('accepted','arrived','in_progress') then ds.lng end,
         coalesce(r.completed_at, r.cancelled_at, r.started_at, r.arrived_at, r.accepted_at, r.requested_at)
    from public.rides r
    join public.profiles rp on rp.id = r.rider_id
    left join public.profiles dp on dp.id = r.driver_id
    left join public.vehicles v on v.id = r.vehicle_id
    left join public.driver_status ds on ds.driver_id = r.driver_id
   where r.share_token = p_token
     and r.requested_at > now() - interval '1 day'
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.request_ride(double precision,double precision,text,double precision,double precision,text,numeric,numeric,text,integer,text,text)',
    'public.ride_party(uuid)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
grant execute on function public.trip_status(uuid) to anon, authenticated;
