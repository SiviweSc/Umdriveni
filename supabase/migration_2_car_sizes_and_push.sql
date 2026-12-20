-- =====================================================================
--  UMDRIVENI — update 2: car sizes, passengers, driver-added cars, push notifications
-- =====================================================================

-- ---------- CAR SIZES: small = 2 passengers, medium = 4, van = 6
alter table public.vehicles add column if not exists size text not null default 'medium'
  check (size in ('small','medium','van'));

create or replace function public.seats_for(p_size text) returns int
language sql immutable set search_path = public as $$
  select case p_size when 'small' then 2 when 'van' then 6 else 4 end
$$;

create or replace function public.vehicle_seats_from_size() returns trigger
language plpgsql set search_path = public as $$
begin new.seats := public.seats_for(new.size); new.plate := upper(trim(new.plate)); return new; end $$;
drop trigger if exists vehicle_seats on public.vehicles;
create trigger vehicle_seats before insert or update on public.vehicles
  for each row execute function public.vehicle_seats_from_size();

alter table public.rides add column if not exists passengers int not null default 1 check (passengers between 1 and 6);

-- seats in the signed-in driver's active car (0 if none)
create or replace function public.my_seats() returns int
language sql stable security definer set search_path = public as $$
  select coalesce((select seats from public.vehicles where driver_id = auth.uid() and is_active limit 1), 0)
$$;

-- ---------- DRIVERS ADD / UPDATE THEIR OWN CAR
create or replace function public.register_my_vehicle(p_make text, p_model text, p_color text, p_plate text, p_size text)
returns public.vehicles language plpgsql security definer set search_path = public as $$
declare v public.vehicles; v_plate text := upper(regexp_replace(trim(p_plate), '\s+', ' ', 'g'));
begin
  if public.my_role() is distinct from 'driver' then raise exception 'Drivers only'; end if;
  if p_size not in ('small','medium','van') then raise exception 'Choose Small, Medium or Van'; end if;
  if coalesce(trim(p_make),'') = '' or coalesce(trim(p_model),'') = '' or v_plate = '' then
    raise exception 'Please fill in make, model and number plate'; end if;
  if exists (select 1 from public.vehicles where plate = v_plate and driver_id is distinct from auth.uid()) then
    raise exception 'That number plate is already registered. Contact the Umdriveni office.'; end if;
  select * into v from public.vehicles where driver_id = auth.uid() order by created_at limit 1;
  if v.id is null then
    insert into public.vehicles (make, model, color, plate, size, driver_id)
    values (trim(p_make), trim(p_model), trim(coalesce(p_color,'')), v_plate, p_size, auth.uid()) returning * into v;
  else
    update public.vehicles set make = trim(p_make), model = trim(p_model), color = trim(coalesce(p_color,'')),
           plate = v_plate, size = p_size where id = v.id returning * into v;
  end if;
  return v;
end $$;

-- ---------- RIDE REQUEST NOW CARRIES PASSENGERS
drop function if exists public.request_ride(double precision,double precision,text,double precision,double precision,text,numeric,numeric,text);
create or replace function public.request_ride(
  p_pickup_lat float8, p_pickup_lng float8, p_pickup_address text,
  p_dropoff_lat float8, p_dropoff_lng float8, p_dropoff_address text,
  p_distance_km numeric, p_duration_min numeric, p_payment_method text default 'cash', p_passengers int default 1
) returns public.rides
language plpgsql security definer set search_path = public as $$
declare v_ride public.rides; v_km numeric; v_min numeric;
begin
  if auth.uid() is null or public.my_role() is null then raise exception 'Please sign in'; end if;
  if coalesce(p_passengers, 1) not between 1 and 6 then raise exception 'Umdriveni takes 1 to 6 passengers per ride'; end if;
  if not public.in_service_area(p_pickup_lat, p_pickup_lng) then
    raise exception 'Pickup is outside the Umdriveni service area (Sterkspruit only)'; end if;
  if not public.in_service_area(p_dropoff_lat, p_dropoff_lng) then
    raise exception 'Drop-off is outside the Umdriveni service area (Sterkspruit only)'; end if;
  if exists (select 1 from public.rides where rider_id = auth.uid() and status in ('requested','accepted','arrived','in_progress')) then
    raise exception 'You already have an active ride'; end if;
  v_km  := least(greatest(coalesce(p_distance_km, 0), public.distance_km(p_pickup_lat, p_pickup_lng, p_dropoff_lat, p_dropoff_lng)), 100);
  v_min := least(greatest(coalesce(p_duration_min, 0), v_km * 1.2), 180);
  insert into public.rides (rider_id, pickup_lat, pickup_lng, pickup_address, dropoff_lat, dropoff_lng, dropoff_address,
                            est_distance_km, est_duration_min, est_fare, payment_method, passengers)
  values (auth.uid(), p_pickup_lat, p_pickup_lng, coalesce(p_pickup_address,''), p_dropoff_lat, p_dropoff_lng, coalesce(p_dropoff_address,''),
          round(v_km, 2), round(v_min, 1), public.fare_quote(v_km, v_min), coalesce(p_payment_method, 'cash'), coalesce(p_passengers, 1))
  returning * into v_ride;
  return v_ride;
end $$;

-- ---------- DRIVERS ONLY GET / ACCEPT RIDES THEIR CAR FITS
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
  returning * into v_ride;
  if v_ride.id is null then raise exception 'This ride was already taken, cancelled, or needs a bigger car'; end if;
  return v_ride;
end $$;

drop policy if exists rides_read on public.rides;
create policy rides_read on public.rides for select using (
  rider_id = (select auth.uid()) or driver_id = (select auth.uid()) or public.is_admin()
  or (status = 'requested' and public.my_role() = 'driver' and passengers <= public.my_seats()));

-- ---------- PUSH NOTIFICATIONS
create table if not exists public.push_subscriptions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles(id) on delete cascade,
  endpoint   text not null unique,
  p256dh     text not null,
  auth       text not null,
  created_at timestamptz not null default now()
);
create index if not exists push_user_idx on public.push_subscriptions(user_id);
alter table public.push_subscriptions enable row level security;
drop policy if exists push_own on public.push_subscriptions;
create policy push_own on public.push_subscriptions for all
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text) returns void
language sql security definer set search_path = public as $$
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
  values (auth.uid(), p_endpoint, p_p256dh, p_auth)
  on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth
$$;

-- private settings (not reachable from the website API)
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
create table if not exists private.app_config (key text primary key, value text not null);
insert into private.app_config (key, value) values
  ('notify_url', 'https://rmvyjmpkkubjynefvutz.supabase.co/functions/v1/notify'),
  ('notify_secret', encode(gen_random_bytes(24), 'hex'))
on conflict (key) do nothing;

-- the notify edge function reads VAPID keys + checks the shared secret (service role only)
create or replace function public.push_config(p_secret text)
returns table (vapid_public text, vapid_private text, vapid_subject text)
language sql stable security definer set search_path = public, private as $$
  select (select value from private.app_config where key = 'vapid_public'),
         (select value from private.app_config where key = 'vapid_private'),
         (select value from private.app_config where key = 'vapid_subject')
   where p_secret = (select value from private.app_config where key = 'notify_secret')
$$;
revoke execute on function public.push_config(text) from public, anon, authenticated;
grant execute on function public.push_config(text) to service_role;

create extension if not exists pg_net with schema extensions;

create or replace function public.rides_notify() returns trigger
language plpgsql security definer set search_path = public, private, extensions as $$
declare v_event text;
begin
  if tg_op = 'INSERT' then v_event := 'requested';
  elsif new.status is distinct from old.status then v_event := new.status;
  else return new; end if;
  if v_event not in ('requested','accepted','arrived','completed','cancelled') then return new; end if;
  perform net.http_post(
    url := (select value from private.app_config where key = 'notify_url'),
    body := jsonb_build_object('ride_id', new.id, 'event', v_event,
                               'secret', (select value from private.app_config where key = 'notify_secret')),
    headers := '{"Content-Type":"application/json"}'::jsonb);
  return new;
exception when others then
  return new; -- never block a ride because a notification failed
end $$;
revoke execute on function public.rides_notify() from public, anon, authenticated;
drop trigger if exists rides_notify on public.rides;
create trigger rides_notify after insert or update of status on public.rides
  for each row execute function public.rides_notify();

-- ---------- PERMISSIONS
revoke execute on function public.vehicle_seats_from_size() from public, anon, authenticated;
do $$
declare f text;
begin
  foreach f in array array[
    'public.my_seats()','public.register_my_vehicle(text,text,text,text,text)',
    'public.request_ride(double precision,double precision,text,double precision,double precision,text,numeric,numeric,text,integer)',
    'public.accept_ride(uuid)','public.save_push_subscription(text,text,text)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
