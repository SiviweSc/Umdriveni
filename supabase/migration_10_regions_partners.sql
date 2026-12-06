-- Umdriveni migration 10: regions (Sterkspruit + Aliwal North) and partner admins.
-- A partner company runs the drivers in one region and earns a share (e.g. 8%) of every completed fare there.
-- Partners see only their region: ride requests, trips, drivers, cars (read-only), places (can add), live map.

create table if not exists public.regions (
  id text primary key,                       -- 'sterkspruit', 'aliwal'
  name text not null,
  center_lat double precision not null, center_lng double precision not null,
  radius_km numeric not null,
  partner_share_pct numeric not null default 0,  -- % of each completed fare that goes to the region's partner company
  partner_name text,
  active boolean not null default true,
  sort integer not null default 0
);
alter table public.regions enable row level security;
drop policy if exists regions_read on public.regions;
create policy regions_read on public.regions for select using (true);
drop policy if exists regions_admin on public.regions;
create policy regions_admin on public.regions for all using (public.is_admin()) with check (public.is_admin());
grant select on public.regions to anon, authenticated;

insert into public.regions (id, name, center_lat, center_lng, radius_km, partner_share_pct, sort)
select 'sterkspruit', 'Sterkspruit', center_lat, center_lng, radius_km, 0, 1 from public.settings where id = 1
on conflict (id) do nothing;
insert into public.regions (id, name, center_lat, center_lng, radius_km, partner_share_pct, partner_name, sort)
values ('aliwal', 'Aliwal North', -30.69417, 26.70972, 15, 8, null, 2)
on conflict (id) do nothing;

-- which region a point is in (nearest centre among regions that contain it)
create or replace function public.region_of(p_lat double precision, p_lng double precision) returns text
language sql stable security definer set search_path = public as $$
  select id from public.regions
   where active and public.distance_km(center_lat, center_lng, p_lat, p_lng) <= radius_km
   order by public.distance_km(center_lat, center_lng, p_lat, p_lng) limit 1
$$;
grant execute on function public.region_of(double precision, double precision) to anon, authenticated;

create or replace function public.in_service_area(p_lat double precision, p_lng double precision) returns boolean
language sql stable security definer set search_path = public as $$
  select public.region_of(p_lat, p_lng) is not null
$$;

-- ---------- people and rides carry a region
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check check (role in ('rider','driver','admin','partner'));
alter table public.profiles add column if not exists region text references public.regions(id);
update public.profiles set region = 'sterkspruit' where role = 'driver' and region is null;

alter table public.rides add column if not exists region text references public.regions(id);
alter table public.rides add column if not exists partner_share numeric not null default 0;
update public.rides set region = coalesce(public.region_of(pickup_lat, pickup_lng), 'sterkspruit') where region is null;
create index if not exists rides_region_idx on public.rides (region, requested_at desc);

create or replace function public.my_region() returns text
language sql stable security definer set search_path = public as $$
  select region from public.profiles where id = auth.uid()
$$;
create or replace function public.is_partner() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role() = 'partner', false)
$$;
grant execute on function public.my_region() to authenticated;
grant execute on function public.is_partner() to authenticated;

-- partners can't change their own role or region
create or replace function public.guard_profile_update() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    if new.role is distinct from old.role or new.is_active is distinct from old.is_active or new.id is distinct from old.id
       or new.region is distinct from old.region
       or (new.must_change_password and not old.must_change_password) then
      raise exception 'Not allowed';
    end if;
  end if;
  return new;
end $$;

-- ---------- what partners can see
drop policy if exists rides_read on public.rides;
create policy rides_read on public.rides for select using (
  rider_id = (select auth.uid()) or driver_id = (select auth.uid()) or public.is_admin()
  or (public.is_partner() and region = public.my_region())
  or (status = 'requested' and public.my_role() = 'driver' and passengers <= public.my_seats() and region is not distinct from public.my_region()));

drop policy if exists profiles_partner_read on public.profiles;
create policy profiles_partner_read on public.profiles for select using (
  public.is_partner() and (
    (role = 'driver' and region = public.my_region())
    or exists (select 1 from public.rides r where r.rider_id = profiles.id and r.region = public.my_region())));

drop policy if exists places_partner_insert on public.places;
create policy places_partner_insert on public.places for insert with check (public.is_partner() and public.region_of(lat, lng) = public.my_region());
drop policy if exists places_partner_update on public.places;
create policy places_partner_update on public.places for update
  using (public.is_partner() and public.region_of(lat, lng) = public.my_region())
  with check (public.is_partner() and public.region_of(lat, lng) = public.my_region());

-- partners can open their drivers' licences
drop policy if exists "umd docs partner read" on storage.objects;
create policy "umd docs partner read" on storage.objects for select using (
  bucket_id = 'umdriveni-docs' and public.is_partner()
  and exists (select 1 from public.profiles d where d.id::text = (storage.foldername(name))[2] and d.role = 'driver' and d.region = public.my_region()));

-- ---------- request_ride: region from the pickup; the driver comes from that region's town centre
drop function if exists public.request_ride(double precision, double precision, text, double precision, double precision, text, numeric, numeric, text, integer, text, text, numeric, numeric, numeric, boolean);
create function public.request_ride(
  p_pickup_lat double precision, p_pickup_lng double precision, p_pickup_address text,
  p_dropoff_lat double precision, p_dropoff_lng double precision, p_dropoff_address text,
  p_distance_km numeric, p_duration_min numeric, p_payment_method text default 'cash',
  p_passengers integer default 1, p_for_name text default null, p_for_phone text default null,
  p_approach_km numeric default null, p_approach_min numeric default null,
  p_accept_fare numeric default null, p_use_wallet boolean default false)
returns public.rides language plpgsql security definer set search_path = public as $$
declare v_ride public.rides; v_reg public.regions; v_km numeric; v_min numeric; v_ak numeric; v_am numeric; v_line numeric;
  v_fare numeric; v_wallet numeric := 0; v_bal numeric;
  v_name text := nullif(trim(coalesce(p_for_name,'')), ''); v_phone text := nullif(trim(coalesce(p_for_phone,'')), '');
begin
  if auth.uid() is null or public.my_role() is null then raise exception 'Please sign in'; end if;
  if coalesce(p_passengers, 1) not between 1 and 6 then raise exception 'Umdriveni takes 1 to 6 passengers per ride'; end if;
  if (v_name is null) <> (v_phone is null) then raise exception 'Please give the passenger''s name and cellphone number'; end if;
  select * into v_reg from public.regions where id = public.region_of(p_pickup_lat, p_pickup_lng);
  if v_reg.id is null then raise exception 'Pickup is outside the Umdriveni service areas'; end if;
  if not public.in_service_area(p_dropoff_lat, p_dropoff_lng) then raise exception 'Drop-off is outside the Umdriveni service areas'; end if;
  if exists (select 1 from public.rides where rider_id = auth.uid() and status in ('requested','accepted','arrived','in_progress')) then
    raise exception 'You already have an active ride'; end if;
  if public.my_role() = 'rider' and not exists (select 1 from public.profiles where id = auth.uid() and coalesce(avatar_url,'') <> '') then
    raise exception 'Add a profile photo first so your driver can recognise you'; end if;
  v_km  := least(greatest(coalesce(p_distance_km, 0), public.distance_km(p_pickup_lat, p_pickup_lng, p_dropoff_lat, p_dropoff_lng)), 150);
  v_min := least(greatest(coalesce(p_duration_min, 0), v_km * 1.2), 240);
  v_line := public.distance_km(v_reg.center_lat, v_reg.center_lng, p_pickup_lat, p_pickup_lng);
  v_ak := case when v_line < 0.3 then 0 else least(greatest(coalesce(p_approach_km, v_line * 1.3), v_line), 100) end;
  v_am := least(greatest(coalesce(p_approach_min, 0), v_ak * 1.2), 180);
  v_fare := public.fare_quote(v_km + v_ak, v_min + v_am);
  if p_accept_fare is null then raise exception 'Please slide to accept the fare first'; end if;
  if v_fare > p_accept_fare + 3 then
    raise exception 'The price changed to R%. Please check it and slide to accept again', v_fare; end if;
  if coalesce(p_use_wallet, false) then
    v_bal := public.wallet_balance(auth.uid());
    v_wallet := greatest(0, least(v_bal, v_fare));
  end if;
  insert into public.rides (rider_id, pickup_lat, pickup_lng, pickup_address, dropoff_lat, dropoff_lng, dropoff_address,
                            est_distance_km, est_duration_min, approach_km, approach_min, est_fare, payment_method, passengers,
                            for_name, for_phone, fare_accepted_at, wallet_applied, region)
  values (auth.uid(), p_pickup_lat, p_pickup_lng, coalesce(p_pickup_address,''), p_dropoff_lat, p_dropoff_lng, coalesce(p_dropoff_address,''),
          round(v_km, 2), round(v_min, 1), round(v_ak, 2), round(v_am, 1), v_fare,
          case when v_wallet >= v_fare then 'wallet' else coalesce(p_payment_method, 'cash') end,
          coalesce(p_passengers, 1), v_name, v_phone, now(), v_wallet, v_reg.id)
  returning * into v_ride;
  if v_wallet > 0 then
    insert into public.wallet_tx (user_id, ride_id, amount, kind, note)
    values (auth.uid(), v_ride.id, -v_wallet, 'ride_payment', 'Paid from wallet');
  end if;
  return v_ride;
end $$;
revoke all on function public.request_ride(double precision, double precision, text, double precision, double precision, text, numeric, numeric, text, integer, text, text, numeric, numeric, numeric, boolean) from public, anon;
grant execute on function public.request_ride(double precision, double precision, text, double precision, double precision, text, numeric, numeric, text, integer, text, text, numeric, numeric, numeric, boolean) to authenticated;

-- drivers only take rides from their own region
create or replace function public.accept_ride(p_ride_id uuid) returns public.rides
language plpgsql security definer set search_path = public as $$
declare v_ride public.rides; v_vehicle public.vehicles;
begin
  if public.my_role() is distinct from 'driver' then raise exception 'Drivers only'; end if;
  if exists (select 1 from public.rides where driver_id = auth.uid() and status in ('accepted','arrived','in_progress')) then
    raise exception 'Finish your current trip first'; end if;
  select * into v_vehicle from public.vehicles where driver_id = auth.uid() and is_active limit 1;
  if v_vehicle.id is null then raise exception 'Add your car first'; end if;
  update public.rides set driver_id = auth.uid(), vehicle_id = v_vehicle.id, status = 'accepted', accepted_at = now()
   where id = p_ride_id and status = 'requested' and passengers <= v_vehicle.seats
     and region is not distinct from public.my_region()
  returning * into v_ride;
  if v_ride.id is null then raise exception 'This ride was already taken, cancelled, or needs a bigger car'; end if;
  return v_ride;
end $$;

-- admins assign anywhere; partners only in their region, to their drivers
create or replace function public.assign_ride(p_ride_id uuid, p_driver_id uuid) returns public.rides
language plpgsql security definer set search_path = public as $$
declare v_ride public.rides; v_vehicle public.vehicles;
begin
  if not (public.is_admin() or public.is_partner()) then raise exception 'Admin only'; end if;
  if public.is_partner() and (
       not exists (select 1 from public.rides where id = p_ride_id and region = public.my_region())
    or not exists (select 1 from public.profiles where id = p_driver_id and region = public.my_region())) then
    raise exception 'You can only assign your own region''s drivers to your region''s rides'; end if;
  if not exists (select 1 from public.profiles where id = p_driver_id and role = 'driver' and is_active) then
    raise exception 'That driver is not active'; end if;
  if exists (select 1 from public.rides where driver_id = p_driver_id and status in ('accepted','arrived','in_progress')) then
    raise exception 'That driver is busy with another trip'; end if;
  select * into v_vehicle from public.vehicles where driver_id = p_driver_id and is_active limit 1;
  if v_vehicle.id is null then raise exception 'That driver has no active car'; end if;
  update public.rides set driver_id = p_driver_id, vehicle_id = v_vehicle.id, status = 'accepted', accepted_at = now()
   where id = p_ride_id and status = 'requested' and passengers <= v_vehicle.seats
  returning * into v_ride;
  if v_ride.id is null then raise exception 'Ride already taken/cancelled, or the car is too small'; end if;
  return v_ride;
end $$;

-- partners may cancel rides in their region
create or replace function public.cancel_ride(p_ride_id uuid, p_reason text default null) returns public.rides
language plpgsql security definer set search_path = public as $$
declare v_ride public.rides; v_by text; v_reason text := nullif(left(trim(coalesce(p_reason, '')), 200), '');
begin
  select * into v_ride from public.rides where id = p_ride_id for update;
  if v_ride.id is null then raise exception 'Ride not found'; end if;
  if v_ride.status in ('completed','cancelled') then raise exception 'Ride already finished'; end if;
  if v_ride.rider_id = auth.uid() then v_by := 'rider';
  elsif v_ride.driver_id = auth.uid() then v_by := 'driver';
  elsif public.is_admin() or (public.is_partner() and v_ride.region = public.my_region()) then v_by := 'admin';
  else raise exception 'Not allowed'; end if;
  if v_by = 'driver' and v_ride.status = 'in_progress' then
    raise exception 'Trip already started — complete it instead'; end if;
  update public.rides set status = 'cancelled', cancelled_at = now(), cancelled_by = v_by, cancel_reason = v_reason
   where id = p_ride_id returning * into v_ride;
  return v_ride;
end $$;

-- completing a trip records the partner's share of the fare
create or replace function public.advance_ride(p_ride_id uuid, p_status text) returns public.rides
language plpgsql security definer set search_path = public as $$
declare v_ride public.rides; v_set public.settings; v_fare numeric; v_fee numeric; v_pct numeric;
begin
  select * into v_ride from public.rides where id = p_ride_id for update;
  if v_ride.id is null or v_ride.driver_id is distinct from auth.uid() then raise exception 'Not your trip'; end if;
  if p_status = 'arrived' and v_ride.status = 'accepted' then
    update public.rides set status = 'arrived', arrived_at = now() where id = p_ride_id returning * into v_ride;
  elsif p_status = 'in_progress' then
    raise exception 'Use Start trip after collecting payment';
  elsif p_status = 'completed' and v_ride.status = 'in_progress' then
    select * into v_set from public.settings where id = 1;
    select coalesce(partner_share_pct, 0) into v_pct from public.regions where id = v_ride.region;
    v_fare := v_ride.est_fare;
    v_fee := round(v_fare * v_set.commission_pct / 100, 2);
    update public.rides set status = 'completed', completed_at = now(),
           final_fare = v_fare, platform_fee = v_fee, driver_earnings = v_fare - v_fee,
           partner_share = round(v_fare * coalesce(v_pct, 0) / 100, 2)
     where id = p_ride_id returning * into v_ride;
  else
    raise exception 'Cannot change trip from % to %', v_ride.status, p_status;
  end if;
  return v_ride;
end $$;
