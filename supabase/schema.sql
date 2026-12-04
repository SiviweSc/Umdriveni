-- =====================================================================
--  UMDRIVENI — Sterkspruit ride-hailing
--  Run this whole file once in Supabase → SQL Editor on a NEW project.
-- =====================================================================

-- ---------- SETTINGS (single row: fares, your commission, service area)
create table if not exists public.settings (
  id              int primary key default 1 check (id = 1),
  currency        text    not null default 'ZAR',
  base_fare       numeric not null default 5.00,   -- Uber SA uberX base
  per_km          numeric not null default 7.50,   -- Uber SA uberX per km
  per_min         numeric not null default 0.75,   -- Uber SA uberX per minute
  min_fare        numeric not null default 25.00,  -- Uber SA uberX minimum
  booking_fee     numeric not null default 0.00,
  commission_pct  numeric not null default 25 check (commission_pct between 0 and 100), -- YOUR share
  center_lat      double precision not null default -30.5243,  -- Sterkspruit town centre
  center_lng      double precision not null default 27.3669,
  radius_km       numeric not null default 12,     -- only operate inside this circle
  updated_at      timestamptz not null default now()
);
insert into public.settings (id) values (1) on conflict do nothing;

-- ---------- PROFILES (one per signed-up person)
create table if not exists public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  full_name   text not null default '',
  phone       text not null default '',
  email       text not null default '',
  role        text not null default 'rider' check (role in ('rider','driver','admin')),
  is_active   boolean not null default true,
  created_at  timestamptz not null default now()
);

-- ---------- VEHICLES (your cars)
create table if not exists public.vehicles (
  id          uuid primary key default gen_random_uuid(),
  make        text not null,
  model       text not null,
  color       text not null default '',
  plate       text not null unique,
  seats       int  not null default 4,
  driver_id   uuid references public.profiles(id) on delete set null,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now()
);

-- ---------- DRIVER INVITES (admin invites drivers; no public driver sign-up)
create table if not exists public.driver_invites (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique default upper(substr(md5(gen_random_uuid()::text), 1, 8)),
  email       text not null,
  full_name   text not null default '',
  phone       text not null default '',
  vehicle_id  uuid references public.vehicles(id) on delete set null,
  used_by     uuid references public.profiles(id) on delete set null,
  used_at     timestamptz,
  created_at  timestamptz not null default now()
);

-- ---------- DRIVER LIVE STATUS
create table if not exists public.driver_status (
  driver_id   uuid primary key references public.profiles(id) on delete cascade,
  online      boolean not null default false,
  lat         double precision,
  lng         double precision,
  updated_at  timestamptz not null default now()
);

-- ---------- RIDES
create table if not exists public.rides (
  id               uuid primary key default gen_random_uuid(),
  rider_id         uuid not null references public.profiles(id),
  driver_id        uuid references public.profiles(id),
  vehicle_id       uuid references public.vehicles(id),
  status           text not null default 'requested'
                   check (status in ('requested','accepted','arrived','in_progress','completed','cancelled')),
  pickup_lat       double precision not null,
  pickup_lng       double precision not null,
  pickup_address   text not null default '',
  dropoff_lat      double precision not null,
  dropoff_lng      double precision not null,
  dropoff_address  text not null default '',
  est_distance_km  numeric not null,
  est_duration_min numeric not null,
  est_fare         numeric not null,
  final_fare       numeric,
  platform_fee     numeric,   -- your share
  driver_earnings  numeric,
  payment_method   text not null default 'cash' check (payment_method in ('cash','card','eft')),
  rider_rating     int check (rider_rating between 1 and 5),
  cancelled_by     text,
  requested_at     timestamptz not null default now(),
  accepted_at      timestamptz,
  arrived_at       timestamptz,
  started_at       timestamptz,
  completed_at     timestamptz,
  cancelled_at     timestamptz
);
create index if not exists rides_status_idx on public.rides(status);
create index if not exists rides_rider_idx  on public.rides(rider_id);
create index if not exists rides_driver_idx on public.rides(driver_id);

-- =====================================================================
--  HELPERS
-- =====================================================================
create or replace function public.my_role() returns text
language sql stable security definer set search_path = public as $$
  select role from public.profiles where id = auth.uid() and is_active
$$;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role() = 'admin', false)
$$;

create or replace function public.distance_km(lat1 float8, lng1 float8, lat2 float8, lng2 float8)
returns float8 language sql immutable as $$
  select 6371 * 2 * asin(sqrt(
    power(sin(radians(lat2 - lat1) / 2), 2) +
    cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2)))
$$;

create or replace function public.in_service_area(p_lat float8, p_lng float8) returns boolean
language sql stable security definer set search_path = public as $$
  select public.distance_km(center_lat, center_lng, p_lat, p_lng) <= radius_km from public.settings where id = 1
$$;

-- Uber-style fare: base + per km + per min, never below minimum, plus booking fee
create or replace function public.fare_quote(p_km numeric, p_min numeric) returns numeric
language sql stable security definer set search_path = public as $$
  select round(greatest(min_fare, base_fare + per_km * p_km + per_min * p_min) + booking_fee, 0)
  from public.settings where id = 1
$$;

-- =====================================================================
--  SIGN-UP: create profile; turn invited people into drivers
-- =====================================================================
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_code   text := upper(trim(coalesce(new.raw_user_meta_data->>'invite_code', '')));
  v_inv    public.driver_invites;
  v_role   text := 'rider';
begin
  if v_code <> '' then
    select * into v_inv from public.driver_invites
     where code = v_code and used_at is null and lower(email) = lower(new.email)
     for update;
    if found then v_role := 'driver'; end if;
  end if;

  insert into public.profiles (id, full_name, phone, email, role)
  values (new.id,
          coalesce(nullif(new.raw_user_meta_data->>'full_name', ''), v_inv.full_name, ''),
          coalesce(nullif(new.raw_user_meta_data->>'phone', ''), v_inv.phone, ''),
          coalesce(new.email, ''),
          v_role);

  if v_role = 'driver' then
    update public.driver_invites set used_by = new.id, used_at = now() where id = v_inv.id;
    if v_inv.vehicle_id is not null then
      update public.vehicles set driver_id = new.id where id = v_inv.vehicle_id;
    end if;
    insert into public.driver_status (driver_id) values (new.id) on conflict do nothing;
  end if;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Only admins may change role / active flag
create or replace function public.guard_profile_update() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (new.role is distinct from old.role or new.is_active is distinct from old.is_active
      or new.id is distinct from old.id)
     and auth.uid() is not null and not public.is_admin() then
    raise exception 'Not allowed';
  end if;
  return new;
end $$;
drop trigger if exists guard_profile_update on public.profiles;
create trigger guard_profile_update before update on public.profiles
  for each row execute function public.guard_profile_update();

-- =====================================================================
--  RIDE ACTIONS (all ride changes go through these)
-- =====================================================================
create or replace function public.request_ride(
  p_pickup_lat float8, p_pickup_lng float8, p_pickup_address text,
  p_dropoff_lat float8, p_dropoff_lng float8, p_dropoff_address text,
  p_distance_km numeric, p_duration_min numeric, p_payment_method text default 'cash'
) returns public.rides
language plpgsql security definer set search_path = public as $$
declare v_ride public.rides; v_km numeric; v_min numeric;
begin
  if auth.uid() is null or public.my_role() is null then raise exception 'Please sign in'; end if;
  if not public.in_service_area(p_pickup_lat, p_pickup_lng) then
    raise exception 'Pickup is outside the Umdriveni service area (Sterkspruit only)'; end if;
  if not public.in_service_area(p_dropoff_lat, p_dropoff_lng) then
    raise exception 'Drop-off is outside the Umdriveni service area (Sterkspruit only)'; end if;
  if exists (select 1 from public.rides where rider_id = auth.uid()
             and status in ('requested','accepted','arrived','in_progress')) then
    raise exception 'You already have an active ride'; end if;

  -- never trust a distance shorter than the straight line
  v_km  := greatest(coalesce(p_distance_km, 0),
                    public.distance_km(p_pickup_lat, p_pickup_lng, p_dropoff_lat, p_dropoff_lng));
  v_km  := least(v_km, 100);
  v_min := least(greatest(coalesce(p_duration_min, 0), v_km * 1.2), 180);

  insert into public.rides (rider_id, pickup_lat, pickup_lng, pickup_address,
                            dropoff_lat, dropoff_lng, dropoff_address,
                            est_distance_km, est_duration_min, est_fare, payment_method)
  values (auth.uid(), p_pickup_lat, p_pickup_lng, coalesce(p_pickup_address,''),
          p_dropoff_lat, p_dropoff_lng, coalesce(p_dropoff_address,''),
          round(v_km, 2), round(v_min, 1), public.fare_quote(v_km, v_min),
          coalesce(p_payment_method, 'cash'))
  returning * into v_ride;
  return v_ride;
end $$;

create or replace function public.accept_ride(p_ride_id uuid) returns public.rides
language plpgsql security definer set search_path = public as $$
declare v_ride public.rides; v_vehicle uuid;
begin
  if public.my_role() is distinct from 'driver' then raise exception 'Drivers only'; end if;
  if exists (select 1 from public.rides where driver_id = auth.uid()
             and status in ('accepted','arrived','in_progress')) then
    raise exception 'Finish your current trip first'; end if;
  select id into v_vehicle from public.vehicles where driver_id = auth.uid() and is_active limit 1;
  if v_vehicle is null then raise exception 'No car assigned to you yet. Ask the admin.'; end if;

  update public.rides set driver_id = auth.uid(), vehicle_id = v_vehicle,
         status = 'accepted', accepted_at = now()
   where id = p_ride_id and status = 'requested'
  returning * into v_ride;
  if v_ride.id is null then raise exception 'This ride was already taken or cancelled'; end if;
  return v_ride;
end $$;

create or replace function public.advance_ride(p_ride_id uuid, p_status text) returns public.rides
language plpgsql security definer set search_path = public as $$
declare
  v_ride public.rides; v_set public.settings; v_min numeric; v_fare numeric; v_fee numeric;
begin
  select * into v_ride from public.rides where id = p_ride_id for update;
  if v_ride.id is null or v_ride.driver_id is distinct from auth.uid() then raise exception 'Not your trip'; end if;

  if p_status = 'arrived' and v_ride.status = 'accepted' then
    update public.rides set status = 'arrived', arrived_at = now() where id = p_ride_id returning * into v_ride;
  elsif p_status = 'in_progress' and v_ride.status in ('accepted','arrived') then
    update public.rides set status = 'in_progress', started_at = now() where id = p_ride_id returning * into v_ride;
  elsif p_status = 'completed' and v_ride.status = 'in_progress' then
    select * into v_set from public.settings where id = 1;
    -- Upfront price like Uber: rider pays the quoted fare. Only if the trip took more than
    -- 1.5x the expected time is it re-priced on actual minutes (capped at 3x the estimate).
    v_min  := least(greatest(extract(epoch from now() - v_ride.started_at) / 60, 0), v_ride.est_duration_min * 3);
    v_fare := v_ride.est_fare;
    if v_min > v_ride.est_duration_min * 1.5 then
      v_fare := greatest(v_fare, public.fare_quote(v_ride.est_distance_km, v_min));
    end if;
    v_fee  := round(v_fare * v_set.commission_pct / 100, 2);
    update public.rides set status = 'completed', completed_at = now(),
           final_fare = v_fare, platform_fee = v_fee, driver_earnings = v_fare - v_fee
     where id = p_ride_id returning * into v_ride;
  else
    raise exception 'Cannot change trip from % to %', v_ride.status, p_status;
  end if;
  return v_ride;
end $$;

create or replace function public.cancel_ride(p_ride_id uuid) returns public.rides
language plpgsql security definer set search_path = public as $$
declare v_ride public.rides; v_by text;
begin
  select * into v_ride from public.rides where id = p_ride_id for update;
  if v_ride.id is null then raise exception 'Ride not found'; end if;
  if v_ride.status in ('completed','cancelled') then raise exception 'Ride already finished'; end if;
  if v_ride.rider_id = auth.uid() then v_by := 'rider';
  elsif v_ride.driver_id = auth.uid() then v_by := 'driver';
  elsif public.is_admin() then v_by := 'admin';
  else raise exception 'Not allowed'; end if;
  if v_by = 'driver' and v_ride.status = 'in_progress' then
    raise exception 'Trip already started — complete it instead'; end if;
  update public.rides set status = 'cancelled', cancelled_at = now(), cancelled_by = v_by
   where id = p_ride_id returning * into v_ride;
  return v_ride;
end $$;

create or replace function public.rate_ride(p_ride_id uuid, p_rating int) returns void
language sql security definer set search_path = public as $$
  update public.rides set rider_rating = greatest(1, least(5, p_rating))
   where id = p_ride_id and rider_id = auth.uid() and status = 'completed'
$$;

-- Driver location / online toggle
create or replace function public.set_driver_status(p_online boolean, p_lat float8 default null, p_lng float8 default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if public.my_role() is distinct from 'driver' then raise exception 'Drivers only'; end if;
  insert into public.driver_status (driver_id, online, lat, lng, updated_at)
  values (auth.uid(), p_online, p_lat, p_lng, now())
  on conflict (driver_id) do update set online = excluded.online,
     lat = coalesce(excluded.lat, driver_status.lat), lng = coalesce(excluded.lng, driver_status.lng), updated_at = now();
end $$;

-- Public-safe details a rider/driver sees about the other party on a shared ride
create or replace function public.ride_party(p_ride_id uuid)
returns table (rider_name text, rider_phone text, driver_name text, driver_phone text,
               car text, plate text, color text, driver_lat float8, driver_lng float8)
language sql stable security definer set search_path = public as $$
  select rp.full_name, rp.phone, dp.full_name, dp.phone,
         v.make || ' ' || v.model, v.plate, v.color, ds.lat, ds.lng
    from public.rides r
    join public.profiles rp on rp.id = r.rider_id
    left join public.profiles dp on dp.id = r.driver_id
    left join public.vehicles v on v.id = r.vehicle_id
    left join public.driver_status ds on ds.driver_id = r.driver_id
   where r.id = p_ride_id
     and (r.rider_id = auth.uid() or r.driver_id = auth.uid() or public.is_admin())
$$;

-- Lets the sign-up page check an invite code before registering
create or replace function public.check_invite(p_code text)
returns table (email text, full_name text) language sql stable security definer set search_path = public as $$
  select email, full_name from public.driver_invites where code = upper(trim(p_code)) and used_at is null
$$;

-- =====================================================================
--  ROW LEVEL SECURITY
-- =====================================================================
alter table public.settings       enable row level security;
alter table public.profiles       enable row level security;
alter table public.vehicles       enable row level security;
alter table public.driver_invites enable row level security;
alter table public.driver_status  enable row level security;
alter table public.rides          enable row level security;

drop policy if exists settings_read  on public.settings;
drop policy if exists settings_admin on public.settings;
create policy settings_read  on public.settings for select using (true);
create policy settings_admin on public.settings for update using (public.is_admin()) with check (public.is_admin());

drop policy if exists profiles_self_read  on public.profiles;
drop policy if exists profiles_self_write on public.profiles;
drop policy if exists profiles_admin      on public.profiles;
create policy profiles_self_read  on public.profiles for select using (id = auth.uid() or public.is_admin());
create policy profiles_self_write on public.profiles for update using (id = auth.uid()) with check (id = auth.uid());
create policy profiles_admin      on public.profiles for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists vehicles_read  on public.vehicles;
drop policy if exists vehicles_admin on public.vehicles;
create policy vehicles_read  on public.vehicles for select using (auth.uid() is not null);
create policy vehicles_admin on public.vehicles for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists invites_admin on public.driver_invites;
create policy invites_admin on public.driver_invites for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists status_read on public.driver_status;
create policy status_read on public.driver_status for select using (auth.uid() is not null);
drop policy if exists status_admin on public.driver_status;
create policy status_admin on public.driver_status for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists rides_read  on public.rides;
drop policy if exists rides_admin on public.rides;
create policy rides_read on public.rides for select using (
  rider_id = auth.uid() or driver_id = auth.uid() or public.is_admin()
  or (status = 'requested' and public.my_role() = 'driver'));
create policy rides_admin on public.rides for update using (public.is_admin()) with check (public.is_admin());

-- =====================================================================
--  REALTIME (live ride updates and car positions)
-- =====================================================================
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table public.rides;         exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table public.driver_status; exception when duplicate_object then null; end;
  end if;
end $$;

-- =====================================================================
--  HARDENING (indexes + who may call which function)
-- =====================================================================
create index if not exists rides_vehicle_idx   on public.rides(vehicle_id);
create index if not exists vehicles_driver_idx on public.vehicles(driver_id);
create index if not exists invites_vehicle_idx on public.driver_invites(vehicle_id);
create index if not exists invites_used_by_idx on public.driver_invites(used_by);
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.guard_profile_update() from public, anon, authenticated;
do $$
declare f text;
begin
  foreach f in array array[
    'public.accept_ride(uuid)','public.advance_ride(uuid,text)','public.cancel_ride(uuid)',
    'public.fare_quote(numeric,numeric)','public.in_service_area(double precision,double precision)',
    'public.is_admin()','public.my_role()','public.rate_ride(uuid,integer)',
    'public.request_ride(double precision,double precision,text,double precision,double precision,text,numeric,numeric,text)',
    'public.ride_party(uuid)','public.set_driver_status(boolean,double precision,double precision)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

-- =====================================================================
--  AFTER YOU SIGN UP ON THE SITE, MAKE YOURSELF ADMIN (edit the email):
--  update public.profiles set role = 'admin' where email = 'you@example.com';
-- =====================================================================
