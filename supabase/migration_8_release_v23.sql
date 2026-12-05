-- Umdriveni migration 8 (v23): 18+ riders, slide-to-accept + pay upfront at pickup, Umdriveni wallet for cash change,
-- drivers rate riders, rider photos, driver applications.

-- ---------- profiles: date of birth (18+)
alter table public.profiles add column if not exists date_of_birth date;

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, full_name, phone, email, role, date_of_birth)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name', ''), coalesce(new.raw_user_meta_data->>'phone', ''),
          coalesce(new.email, ''), 'rider', nullif(new.raw_user_meta_data->>'date_of_birth', '')::date)
  on conflict (id) do nothing;
  return new;
end $$;

-- ---------- settings for the wallet
alter table public.settings add column if not exists max_change_credit numeric not null default 100;      -- most change one trip can add
alter table public.settings add column if not exists driver_daily_change_limit numeric not null default 300; -- most change one driver can add per day

-- ---------- rides: fare accepted, upfront payment, wallet, cash, rider rating by driver
alter table public.rides add column if not exists fare_accepted_at timestamptz;
alter table public.rides add column if not exists wallet_applied numeric not null default 0;  -- taken from the rider's wallet at booking
alter table public.rides add column if not exists cash_received numeric;                        -- cash the driver kept at pickup
alter table public.rides add column if not exists change_credit numeric not null default 0;     -- change added to the rider's wallet
alter table public.rides add column if not exists driver_rating integer;                        -- driver's rating of the rider (1-5)
alter table public.rides add column if not exists rider_flag text;                              -- no_show | not_serious | rude | other
do $$ begin
  alter table public.rides add constraint rides_driver_rating_chk check (driver_rating between 1 and 5);
exception when duplicate_object then null; end $$;

-- ---------- wallet ledger
create table if not exists public.wallet_tx (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  ride_id uuid references public.rides(id) on delete set null,
  driver_id uuid references auth.users(id) on delete set null,
  amount numeric not null,                     -- + credit, - debit
  kind text not null check (kind in ('change_credit','ride_payment','refund','admin_adjust')),
  status text not null default 'confirmed' check (status in ('pending','confirmed','disputed','void')),
  note text,
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);
create index if not exists wallet_tx_user_idx on public.wallet_tx (user_id, created_at desc);
create index if not exists wallet_tx_driver_idx on public.wallet_tx (driver_id, created_at desc);
alter table public.wallet_tx enable row level security;
drop policy if exists wallet_tx_read on public.wallet_tx;
create policy wallet_tx_read on public.wallet_tx for select using (user_id = (select auth.uid()) or driver_id = (select auth.uid()) or public.is_admin());
revoke insert, update, delete on public.wallet_tx from anon, authenticated;

create or replace function public.wallet_balance(p_user uuid) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(sum(amount), 0) from public.wallet_tx where user_id = p_user and status = 'confirmed'
$$;
revoke all on function public.wallet_balance(uuid) from public, anon, authenticated;

create or replace function public.my_wallet() returns table(balance numeric, pending numeric)
language sql stable security definer set search_path = public as $$
  select public.wallet_balance(auth.uid()),
         coalesce((select sum(amount) from public.wallet_tx where user_id = auth.uid() and status = 'pending'), 0)
$$;
grant execute on function public.my_wallet() to authenticated;

-- ---------- request a ride: the rider slid "I accept" the fare; wallet money is taken now (refunded if cancelled)
drop function if exists public.request_ride(double precision, double precision, text, double precision, double precision, text, numeric, numeric, text, integer, text, text, numeric, numeric);
create function public.request_ride(
  p_pickup_lat double precision, p_pickup_lng double precision, p_pickup_address text,
  p_dropoff_lat double precision, p_dropoff_lng double precision, p_dropoff_address text,
  p_distance_km numeric, p_duration_min numeric, p_payment_method text default 'cash',
  p_passengers integer default 1, p_for_name text default null, p_for_phone text default null,
  p_approach_km numeric default null, p_approach_min numeric default null,
  p_accept_fare numeric default null, p_use_wallet boolean default false)
returns public.rides language plpgsql security definer set search_path = public as $$
declare v_ride public.rides; v_set public.settings; v_km numeric; v_min numeric; v_ak numeric; v_am numeric; v_line numeric;
  v_fare numeric; v_wallet numeric := 0; v_bal numeric;
  v_name text := nullif(trim(coalesce(p_for_name,'')), ''); v_phone text := nullif(trim(coalesce(p_for_phone,'')), '');
begin
  if auth.uid() is null or public.my_role() is null then raise exception 'Please sign in'; end if;
  if coalesce(p_passengers, 1) not between 1 and 6 then raise exception 'Umdriveni takes 1 to 6 passengers per ride'; end if;
  if (v_name is null) <> (v_phone is null) then raise exception 'Please give the passenger''s name and cellphone number'; end if;
  if not public.in_service_area(p_pickup_lat, p_pickup_lng) then raise exception 'Pickup is outside the Umdriveni service area'; end if;
  if not public.in_service_area(p_dropoff_lat, p_dropoff_lng) then raise exception 'Drop-off is outside the Umdriveni service area'; end if;
  if exists (select 1 from public.rides where rider_id = auth.uid() and status in ('requested','accepted','arrived','in_progress')) then
    raise exception 'You already have an active ride'; end if;
  if public.my_role() = 'rider' and not exists (select 1 from public.profiles where id = auth.uid() and coalesce(avatar_url,'') <> '') then
    raise exception 'Add a profile photo first so your driver can recognise you'; end if;
  select * into v_set from public.settings where id = 1;
  v_km  := least(greatest(coalesce(p_distance_km, 0), public.distance_km(p_pickup_lat, p_pickup_lng, p_dropoff_lat, p_dropoff_lng)), 100);
  v_min := least(greatest(coalesce(p_duration_min, 0), v_km * 1.2), 180);
  v_line := public.distance_km(v_set.center_lat, v_set.center_lng, p_pickup_lat, p_pickup_lng);
  v_ak := case when v_line < 0.3 then 0 else least(greatest(coalesce(p_approach_km, v_line * 1.3), v_line), 100) end;
  v_am := least(greatest(coalesce(p_approach_min, 0), v_ak * 1.2), 180);
  v_fare := public.fare_quote(v_km + v_ak, v_min + v_am);
  -- the rider must have accepted this price (allow a few rand of rounding difference)
  if p_accept_fare is null then raise exception 'Please slide to accept the fare first'; end if;
  if v_fare > p_accept_fare + 3 then
    raise exception 'The price changed to R%. Please check it and slide to accept again', v_fare; end if;
  if coalesce(p_use_wallet, false) then
    v_bal := public.wallet_balance(auth.uid());
    v_wallet := greatest(0, least(v_bal, v_fare));
  end if;
  insert into public.rides (rider_id, pickup_lat, pickup_lng, pickup_address, dropoff_lat, dropoff_lng, dropoff_address,
                            est_distance_km, est_duration_min, approach_km, approach_min, est_fare, payment_method, passengers,
                            for_name, for_phone, fare_accepted_at, wallet_applied)
  values (auth.uid(), p_pickup_lat, p_pickup_lng, coalesce(p_pickup_address,''), p_dropoff_lat, p_dropoff_lng, coalesce(p_dropoff_address,''),
          round(v_km, 2), round(v_min, 1), round(v_ak, 2), round(v_am, 1), v_fare,
          case when v_wallet >= v_fare then 'wallet' else coalesce(p_payment_method, 'cash') end,
          coalesce(p_passengers, 1), v_name, v_phone, now(), v_wallet)
  returning * into v_ride;
  if v_wallet > 0 then
    insert into public.wallet_tx (user_id, ride_id, amount, kind, note)
    values (auth.uid(), v_ride.id, -v_wallet, 'ride_payment', 'Paid from wallet');
  end if;
  return v_ride;
end $$;
revoke all on function public.request_ride(double precision, double precision, text, double precision, double precision, text, numeric, numeric, text, integer, text, text, numeric, numeric, numeric, boolean) from public, anon;
grant execute on function public.request_ride(double precision, double precision, text, double precision, double precision, text, numeric, numeric, text, integer, text, text, numeric, numeric, numeric, boolean) to authenticated;

-- payment methods now include wallet (a trip fully covered by the rider's wallet)
create or replace function public.check_payment_method() returns trigger language plpgsql as $$
begin
  if new.payment_method not in ('cash','card','wallet') then raise exception 'Choose cash or card'; end if;
  return new;
end $$;

-- ---------- refunds: wallet money comes back when a ride is cancelled before it starts
create or replace function public.refund_wallet_on_cancel() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'cancelled' and old.status <> 'cancelled' and coalesce(new.wallet_applied, 0) > 0 and old.started_at is null then
    insert into public.wallet_tx (user_id, ride_id, amount, kind, note)
    values (new.rider_id, new.id, new.wallet_applied, 'refund', 'Ride cancelled — wallet money returned');
  end if;
  -- paid by card at pickup, then cancelled before the trip started: the money goes to the rider's wallet
  if new.status = 'cancelled' and old.status <> 'cancelled' and new.pay_status = 'paid' and old.started_at is null
     and coalesce(new.paid_amount, 0) > 0 then
    insert into public.wallet_tx (user_id, ride_id, amount, kind, note)
    values (new.rider_id, new.id, new.paid_amount, 'refund', 'Ride cancelled after card payment — added to your wallet');
  end if;
  return new;
end $$;
drop trigger if exists rides_refund_wallet on public.rides;
create trigger rides_refund_wallet after update of status on public.rides for each row execute function public.refund_wallet_on_cancel();

-- ---------- start the trip: payment is settled at pickup, before the driver drives off
create or replace function public.start_trip(p_ride_id uuid, p_cash_received numeric default null)
returns public.rides language plpgsql security definer set search_path = public as $$
declare v_ride public.rides; v_set public.settings; v_due numeric; v_change numeric := 0; v_today numeric;
begin
  select * into v_ride from public.rides where id = p_ride_id for update;
  if v_ride.id is null or v_ride.driver_id is distinct from auth.uid() then raise exception 'Not your trip'; end if;
  if v_ride.status not in ('accepted','arrived') then raise exception 'This trip can''t be started now'; end if;
  select * into v_set from public.settings where id = 1;
  v_due := greatest(0, v_ride.est_fare - coalesce(v_ride.wallet_applied, 0));
  if v_ride.payment_method = 'card' and v_due > 0 then
    if v_ride.pay_status <> 'paid' then
      raise exception 'Waiting for the rider''s card payment of R%. If their card doesn''t work, ask them to switch to cash', v_due; end if;
  elsif v_due > 0 then
    -- cash: the driver says how much cash they kept
    if p_cash_received is null or p_cash_received < v_due then
      raise exception 'Collect R% cash before starting the trip', v_due; end if;
    v_change := round(p_cash_received - v_due, 2);
    if v_change > v_set.max_change_credit then
      raise exception 'Change of R% is too much to add to the wallet (max R%). Please give change or ask for a smaller note', v_change, v_set.max_change_credit; end if;
    if v_change > 0 then
      select coalesce(sum(amount), 0) into v_today from public.wallet_tx
       where driver_id = auth.uid() and kind = 'change_credit' and status in ('pending','confirmed')
         and created_at >= date_trunc('day', now() at time zone 'Africa/Johannesburg') at time zone 'Africa/Johannesburg';
      if v_today + v_change > v_set.driver_daily_change_limit then
        raise exception 'You''ve reached today''s limit for wallet change (R%). Please give change in cash', v_set.driver_daily_change_limit; end if;
      insert into public.wallet_tx (user_id, ride_id, driver_id, amount, kind, status, note)
      values (v_ride.rider_id, v_ride.id, auth.uid(), v_change, 'change_credit', 'pending',
              format('Change: paid R%s cash for a R%s fare', p_cash_received, v_due));
    end if;
  end if;
  update public.rides set status = 'in_progress', started_at = now(),
         arrived_at = coalesce(arrived_at, now()),
         cash_received = case when payment_method in ('cash') and v_due > 0 then p_cash_received else 0 end,
         change_credit = v_change
   where id = p_ride_id returning * into v_ride;
  return v_ride;
end $$;
grant execute on function public.start_trip(uuid, numeric) to authenticated;

-- rider confirms (or disputes) change added to their wallet
create or replace function public.confirm_change(p_tx_id uuid, p_ok boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.wallet_tx set status = case when p_ok then 'confirmed' else 'disputed' end, resolved_at = now()
   where id = p_tx_id and user_id = auth.uid() and kind = 'change_credit' and status = 'pending';
  if not found then raise exception 'Nothing to confirm'; end if;
end $$;
grant execute on function public.confirm_change(uuid, boolean) to authenticated;

-- admin: settle a disputed change credit, or add/remove wallet money by hand
create or replace function public.admin_wallet(p_action text, p_tx_id uuid default null, p_user uuid default null, p_amount numeric default null, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Admins only'; end if;
  if p_action in ('confirm','void') then
    update public.wallet_tx set status = case when p_action = 'confirm' then 'confirmed' else 'void' end, resolved_at = now(),
           note = coalesce(note,'') || coalesce(' · admin: ' || nullif(trim(p_note),''), '')
     where id = p_tx_id and status in ('pending','disputed');
  elsif p_action = 'adjust' then
    if p_user is null or coalesce(p_amount, 0) = 0 then raise exception 'Choose a rider and an amount'; end if;
    insert into public.wallet_tx (user_id, amount, kind, note) values (p_user, p_amount, 'admin_adjust', left(coalesce(p_note, 'Adjusted by the office'), 200));
  else raise exception 'Unknown action'; end if;
end $$;
grant execute on function public.admin_wallet(text, uuid, uuid, numeric, text) to authenticated;

-- ---------- advance_ride: start goes through start_trip; the fare is fixed (paid upfront)
create or replace function public.advance_ride(p_ride_id uuid, p_status text)
returns public.rides language plpgsql security definer set search_path = public as $$
declare v_ride public.rides; v_set public.settings; v_fare numeric; v_fee numeric;
begin
  select * into v_ride from public.rides where id = p_ride_id for update;
  if v_ride.id is null or v_ride.driver_id is distinct from auth.uid() then raise exception 'Not your trip'; end if;
  if p_status = 'arrived' and v_ride.status = 'accepted' then
    update public.rides set status = 'arrived', arrived_at = now() where id = p_ride_id returning * into v_ride;
  elsif p_status = 'in_progress' then
    raise exception 'Use Start trip after collecting payment';
  elsif p_status = 'completed' and v_ride.status = 'in_progress' then
    select * into v_set from public.settings where id = 1;
    v_fare := v_ride.est_fare;
    v_fee := round(v_fare * v_set.commission_pct / 100, 2);
    update public.rides set status = 'completed', completed_at = now(),
           final_fare = v_fare, platform_fee = v_fee, driver_earnings = v_fare - v_fee
     where id = p_ride_id returning * into v_ride;
  else
    raise exception 'Cannot change trip from % to %', v_ride.status, p_status;
  end if;
  return v_ride;
end $$;

-- ---------- drivers rate riders (after a trip, or after a no-show)
create or replace function public.rate_rider(p_ride_id uuid, p_rating integer, p_flag text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_flag is not null and p_flag not in ('no_show','not_serious','rude','other') then raise exception 'Unknown reason'; end if;
  update public.rides set driver_rating = greatest(1, least(5, p_rating)), rider_flag = coalesce(p_flag, rider_flag)
   where id = p_ride_id and driver_id = auth.uid()
     and (status = 'completed' or (status = 'cancelled' and arrived_at is not null));
  if not found then raise exception 'You can rate the rider after the trip, or after waiting at pickup'; end if;
end $$;
grant execute on function public.rate_rider(uuid, integer, text) to authenticated;

-- what a driver sees about a rider before accepting
create or replace function public.rider_badge(p_ride_id uuid)
returns table(first_name text, photo text, rating numeric, ratings integer, trips integer, no_shows integer)
language sql stable security definer set search_path = public as $$
  select split_part(p.full_name, ' ', 1), p.avatar_url,
         (select round(avg(driver_rating)::numeric, 1) from public.rides x where x.rider_id = r.rider_id and x.driver_rating is not null),
         (select count(*)::int from public.rides x where x.rider_id = r.rider_id and x.driver_rating is not null),
         (select count(*)::int from public.rides x where x.rider_id = r.rider_id and x.status = 'completed'),
         (select count(*)::int from public.rides x where x.rider_id = r.rider_id and x.rider_flag in ('no_show','not_serious'))
    from public.rides r join public.profiles p on p.id = r.rider_id
   where r.id = p_ride_id
     and (public.is_admin() or r.driver_id = auth.uid() or (r.status = 'requested' and public.my_role() = 'driver'))
$$;
grant execute on function public.rider_badge(uuid) to authenticated;

-- ride_party: add the rider's photo
drop function if exists public.ride_party(uuid);
create function public.ride_party(p_ride_id uuid)
returns table(rider_name text, rider_phone text, driver_name text, driver_phone text, car text, plate text, color text,
              driver_lat double precision, driver_lng double precision, for_name text, for_phone text, driver_photo text, car_photo text, rider_photo text)
language sql stable security definer set search_path = public as $$
  select rp.full_name, rp.phone, dp.full_name, dp.phone, v.make || ' ' || v.model, v.plate, v.color, ds.lat, ds.lng,
         r.for_name, r.for_phone, dp.avatar_url, v.photo_url, rp.avatar_url
    from public.rides r
    join public.profiles rp on rp.id = r.rider_id
    left join public.profiles dp on dp.id = r.driver_id
    left join public.vehicles v on v.id = r.vehicle_id
    left join public.driver_status ds on ds.driver_id = r.driver_id
   where r.id = p_ride_id and (r.rider_id = auth.uid() or r.driver_id = auth.uid() or public.is_admin())
$$;
grant execute on function public.ride_party(uuid) to authenticated;

-- ---------- driver applications
create table if not exists public.driver_applications (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  status text not null default 'new' check (status in ('new','interview','approved','rejected')),
  full_name text not null, id_number text, date_of_birth date, phone text not null, email text not null,
  address text, area text,
  licence_code text, licence_expiry date, has_prdp boolean, prdp_expiry date, years_driving integer,
  has_car boolean, car_details text, availability text, languages text, experience text,
  criminal_record boolean, criminal_details text, background_consent boolean not null default false,
  emergency_name text, emergency_phone text, reference_name text, reference_phone text,
  files jsonb not null default '{}'::jsonb,   -- {cv, id_copy, licence, prdp, police_clearance, photo}: storage paths
  admin_notes text
);
alter table public.driver_applications enable row level security;
drop policy if exists driver_apps_admin on public.driver_applications;
create policy driver_apps_admin on public.driver_applications for all using (public.is_admin()) with check (public.is_admin());
revoke all on public.driver_applications from anon;

insert into storage.buckets (id, name, public, file_size_limit)
values ('driver-applications', 'driver-applications', false, 10485760)
on conflict (id) do nothing;
drop policy if exists "driver apps admin read" on storage.objects;
create policy "driver apps admin read" on storage.objects for select using (bucket_id = 'driver-applications' and public.is_admin());

-- rider's card didn't work at pickup: pay cash instead
create or replace function public.switch_to_cash(p_ride_id uuid)
returns public.rides language plpgsql security definer set search_path = public as $$
declare v_ride public.rides;
begin
  update public.rides set payment_method = 'cash'
   where id = p_ride_id and rider_id = auth.uid() and payment_method = 'card' and pay_status <> 'paid'
     and status in ('requested','accepted','arrived')
  returning * into v_ride;
  if v_ride.id is null then raise exception 'Can''t switch to cash now'; end if;
  return v_ride;
end $$;
grant execute on function public.switch_to_cash(uuid) to authenticated;
