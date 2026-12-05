-- Umdriveni migration 6: fares count the driver's drive from Sterkspruit town to the pickup.
-- Price = fare_quote(town→pickup km + pickup→drop-off km, both durations).

alter table public.rides add column if not exists approach_km  numeric not null default 0;
alter table public.rides add column if not exists approach_min numeric not null default 0;

drop function if exists public.request_ride(double precision, double precision, text, double precision, double precision, text, numeric, numeric, text, integer, text, text);

create function public.request_ride(
  p_pickup_lat double precision, p_pickup_lng double precision, p_pickup_address text,
  p_dropoff_lat double precision, p_dropoff_lng double precision, p_dropoff_address text,
  p_distance_km numeric, p_duration_min numeric, p_payment_method text default 'cash',
  p_passengers integer default 1, p_for_name text default null, p_for_phone text default null,
  p_approach_km numeric default null, p_approach_min numeric default null)
returns public.rides language plpgsql security definer set search_path = public as $$
declare v_ride public.rides; v_set public.settings; v_km numeric; v_min numeric; v_ak numeric; v_am numeric; v_line numeric;
  v_name text := nullif(trim(coalesce(p_for_name,'')), ''); v_phone text := nullif(trim(coalesce(p_for_phone,'')), '');
begin
  if auth.uid() is null or public.my_role() is null then raise exception 'Please sign in'; end if;
  if coalesce(p_passengers, 1) not between 1 and 6 then raise exception 'Umdriveni takes 1 to 6 passengers per ride'; end if;
  if (v_name is null) <> (v_phone is null) then raise exception 'Please give the passenger''s name and cellphone number'; end if;
  if not public.in_service_area(p_pickup_lat, p_pickup_lng) then
    raise exception 'Pickup is outside the Umdriveni service area'; end if;
  if not public.in_service_area(p_dropoff_lat, p_dropoff_lng) then
    raise exception 'Drop-off is outside the Umdriveni service area'; end if;
  if exists (select 1 from public.rides where rider_id = auth.uid() and status in ('requested','accepted','arrived','in_progress')) then
    raise exception 'You already have an active ride'; end if;
  select * into v_set from public.settings where id = 1;
  v_km  := least(greatest(coalesce(p_distance_km, 0), public.distance_km(p_pickup_lat, p_pickup_lng, p_dropoff_lat, p_dropoff_lng)), 100);
  v_min := least(greatest(coalesce(p_duration_min, 0), v_km * 1.2), 180);
  -- drive from Sterkspruit town to the pickup (never less than the straight line; road estimate if the app sent none)
  v_line := public.distance_km(v_set.center_lat, v_set.center_lng, p_pickup_lat, p_pickup_lng);
  v_ak := case when v_line < 0.3 then 0
               else least(greatest(coalesce(p_approach_km, v_line * 1.3), v_line), 100) end;
  v_am := least(greatest(coalesce(p_approach_min, 0), v_ak * 1.2), 180);
  insert into public.rides (rider_id, pickup_lat, pickup_lng, pickup_address, dropoff_lat, dropoff_lng, dropoff_address,
                            est_distance_km, est_duration_min, approach_km, approach_min, est_fare, payment_method, passengers, for_name, for_phone)
  values (auth.uid(), p_pickup_lat, p_pickup_lng, coalesce(p_pickup_address,''), p_dropoff_lat, p_dropoff_lng, coalesce(p_dropoff_address,''),
          round(v_km, 2), round(v_min, 1), round(v_ak, 2), round(v_am, 1), public.fare_quote(v_km + v_ak, v_min + v_am),
          coalesce(p_payment_method, 'cash'), coalesce(p_passengers, 1), v_name, v_phone)
  returning * into v_ride;
  return v_ride;
end $$;
revoke all on function public.request_ride(double precision, double precision, text, double precision, double precision, text, numeric, numeric, text, integer, text, text, numeric, numeric) from public, anon;
grant execute on function public.request_ride(double precision, double precision, text, double precision, double precision, text, numeric, numeric, text, integer, text, text, numeric, numeric) to authenticated;

-- slow-trip top-up at the end also keeps the town→pickup part
create or replace function public.advance_ride(p_ride_id uuid, p_status text)
returns public.rides language plpgsql security definer set search_path = public as $$
declare v_ride public.rides; v_set public.settings; v_min numeric; v_fare numeric; v_fee numeric;
begin
  select * into v_ride from public.rides where id = p_ride_id for update;
  if v_ride.id is null or v_ride.driver_id is distinct from auth.uid() then raise exception 'Not your trip'; end if;
  if p_status = 'arrived' and v_ride.status = 'accepted' then
    update public.rides set status = 'arrived', arrived_at = now() where id = p_ride_id returning * into v_ride;
  elsif p_status = 'in_progress' and v_ride.status in ('accepted','arrived') then
    update public.rides set status = 'in_progress', started_at = now() where id = p_ride_id returning * into v_ride;
  elsif p_status = 'completed' and v_ride.status = 'in_progress' then
    select * into v_set from public.settings where id = 1;
    v_min := least(greatest(extract(epoch from now() - v_ride.started_at) / 60, 0), v_ride.est_duration_min * 3);
    v_fare := v_ride.est_fare;
    if v_min > v_ride.est_duration_min * 1.5 then
      v_fare := greatest(v_fare, public.fare_quote(v_ride.est_distance_km + v_ride.approach_km, v_min + v_ride.approach_min));
    end if;
    v_fee := round(v_fare * v_set.commission_pct / 100, 2);
    update public.rides set status = 'completed', completed_at = now(),
           final_fare = v_fare, platform_fee = v_fee, driver_earnings = v_fare - v_fee
     where id = p_ride_id returning * into v_ride;
  else
    raise exception 'Cannot change trip from % to %', v_ride.status, p_status;
  end if;
  return v_ride;
end $$;
