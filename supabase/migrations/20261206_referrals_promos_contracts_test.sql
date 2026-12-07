-- v33: invite a friend (10% off a trip per friend who signs up), influencer promo codes (5% off),
-- discounts paid from Umdriveni's share, driver contract signing, rating comments + feedback follow-up,
-- and QA test accounts that never mix with real riders and drivers.

-- ---------- settings
alter table public.settings add column if not exists referral_pct numeric not null default 10 check (referral_pct >= 0 and referral_pct <= 50);
alter table public.settings add column if not exists contract_version text not null default '2026-12-06';

-- ---------- profiles
alter table public.profiles
  add column if not exists ref_code text unique,
  add column if not exists referred_by uuid references public.profiles(id) on delete set null,
  add column if not exists is_test boolean not null default false,
  add column if not exists contract_version text,
  add column if not exists contract_signed_at timestamptz;

create or replace function private.make_ref_code(p_name text) returns text
language plpgsql volatile set search_path = public as $$
declare v_base text; v_code text; v_chars text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; i int;
begin
  v_base := left(upper(regexp_replace(split_part(trim(coalesce(p_name, '')), ' ', 1), '[^A-Za-z]', '', 'g')), 6);
  if length(v_base) < 2 then v_base := 'UMD'; end if;
  loop
    v_code := v_base;
    for i in 1..4 loop v_code := v_code || substr(v_chars, 1 + floor(random() * length(v_chars))::int, 1); end loop;
    exit when not exists (select 1 from public.profiles where ref_code = v_code)
          and not exists (select 1 from public.promo_codes where code = v_code);
  end loop;
  return v_code;
end $$;

-- ---------- promo codes for influencers (needed by make_ref_code's uniqueness check)
create table if not exists public.promo_codes (
  code text primary key check (code ~ '^[A-Z0-9]{3,20}$'),
  influencer text not null,
  contact text,
  percent numeric not null default 5 check (percent > 0 and percent <= 50),
  uses_per_rider int not null default 1 check (uses_per_rider >= 1),
  max_uses int check (max_uses is null or max_uses >= 1),
  active boolean not null default true,
  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  notes text,
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles(id) on delete set null
);
alter table public.promo_codes enable row level security;
drop policy if exists promo_codes_admin on public.promo_codes;
create policy promo_codes_admin on public.promo_codes for all using (public.is_admin()) with check (public.is_admin());

update public.profiles set ref_code = private.make_ref_code(full_name) where ref_code is null;

create or replace function private.profiles_ref_code() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.ref_code is null then new.ref_code := private.make_ref_code(new.full_name); end if;
  return new;
end $$;
drop trigger if exists profiles_ref_code on public.profiles;
create trigger profiles_ref_code before insert on public.profiles for each row execute function private.profiles_ref_code();

-- ---------- referrals: one row = one 10%-off trip for the person who invited
create table if not exists public.referrals (
  id uuid primary key default gen_random_uuid(),
  referrer_id uuid not null references public.profiles(id) on delete cascade,
  friend_id uuid not null unique references public.profiles(id) on delete cascade,
  status text not null default 'available' check (status in ('available','used','void')),
  void_reason text,
  ride_id uuid references public.rides(id) on delete set null,
  used_at timestamptz,
  seen_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists referrals_referrer on public.referrals(referrer_id, status);
alter table public.referrals enable row level security;
drop policy if exists referrals_read on public.referrals;
create policy referrals_read on public.referrals for select using (referrer_id = (select auth.uid()) or public.is_admin());

-- ---------- rides
alter table public.rides
  add column if not exists discount_amount numeric not null default 0,
  add column if not exists discount_pct numeric,
  add column if not exists discount_kind text check (discount_kind in ('referral','promo')),
  add column if not exists discount_code text,
  add column if not exists is_test boolean not null default false,
  add column if not exists rider_comment text,
  add column if not exists driver_comment text,
  add column if not exists feedback_status text check (feedback_status in ('open','resolved')),
  add column if not exists feedback_note text,
  add column if not exists feedback_resolved_at timestamptz,
  add column if not exists feedback_resolved_by uuid references public.profiles(id) on delete set null;
create index if not exists rides_feedback_open on public.rides(feedback_status) where feedback_status = 'open';
create index if not exists rides_discount_code on public.rides(discount_code) where discount_code is not null;

-- ---------- driver contracts
create table if not exists public.driver_contracts (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid not null references public.profiles(id) on delete cascade,
  version text not null,
  signed_name text not null,
  id_number text,
  signature text not null,
  user_agent text,
  signed_at timestamptz not null default now()
);
create index if not exists driver_contracts_driver on public.driver_contracts(driver_id, signed_at desc);
alter table public.driver_contracts enable row level security;
drop policy if exists driver_contracts_read on public.driver_contracts;
create policy driver_contracts_read on public.driver_contracts for select using (
  driver_id = (select auth.uid()) or public.is_admin()
  or (public.is_partner() and exists (select 1 from public.profiles p where p.id = driver_id and p.region = public.my_region())));

-- ---------- test accounts
alter table public.driver_status add column if not exists is_test boolean not null default false;
update public.driver_status s set is_test = p.is_test from public.profiles p where p.id = s.driver_id;

create or replace function public.my_is_test() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select is_test from public.profiles where id = auth.uid()), false)
$$;

create or replace function private.sync_test_flag() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.is_test is distinct from old.is_test then
    update public.driver_status set is_test = new.is_test where driver_id = new.id;
  end if;
  return new;
end $$;
drop trigger if exists profiles_sync_test on public.profiles;
create trigger profiles_sync_test after update of is_test on public.profiles for each row execute function private.sync_test_flag();

-- only admins may flip is_test or contract fields on a profile
create or replace function public.guard_profile_update() returns trigger
language plpgsql set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    if new.role is distinct from old.role or new.is_active is distinct from old.is_active or new.id is distinct from old.id
       or new.region is distinct from old.region
       or new.is_test is distinct from old.is_test or new.ref_code is distinct from old.ref_code or new.referred_by is distinct from old.referred_by
       or new.contract_version is distinct from old.contract_version or new.contract_signed_at is distinct from old.contract_signed_at
       or (new.must_change_password and not old.must_change_password) then
      raise exception 'Not allowed';
    end if;
  end if;
  return new;
end $$;

-- test cars are only visible to test accounts (and admins/partners); real cars never to test riders
drop policy if exists status_read on public.driver_status;
create policy status_read on public.driver_status for select using (
  (select auth.uid()) is not null and (public.is_admin() or public.is_partner() or is_test = public.my_is_test()));

drop policy if exists rides_read on public.rides;
create policy rides_read on public.rides for select using (
  rider_id = (select auth.uid()) or driver_id = (select auth.uid()) or public.is_admin()
  or (public.is_partner() and region = public.my_region())
  or (status = 'requested' and public.my_role() = 'driver' and passengers <= public.my_seats()
      and not (region is distinct from public.my_region()) and is_test = public.my_is_test()));

-- ---------- discounts
create or replace function private.find_discount(p_rider uuid, p_code text, p_use_reward boolean, p_lock boolean default false)
returns table(kind text, pct numeric, code text, referral_id uuid, message text)
language plpgsql security definer set search_path = public as $$
declare v_code text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  v_p public.promo_codes; v_used int; v_mine int; v_ref uuid; v_pct numeric;
begin
  if v_code <> '' then
    select * into v_p from public.promo_codes where promo_codes.code = v_code;
    if v_p.code is null then
      if exists (select 1 from public.profiles where ref_code = v_code) then
        return query select null::text, null::numeric, v_code, null::uuid, 'That''s an invite code — use it when you create an account. To get discounts yourself, invite your friends.'; return;
      end if;
      return query select null::text, null::numeric, v_code, null::uuid, 'That promo code doesn''t exist. Check the spelling.'; return;
    end if;
    if not v_p.active or v_p.starts_at > now() or (v_p.ends_at is not null and v_p.ends_at <= now()) then
      return query select null::text, null::numeric, v_code, null::uuid, 'That promo code has ended.'; return;
    end if;
    select count(*) into v_used from public.rides r where r.discount_code = v_code and r.status <> 'cancelled';
    if v_p.max_uses is not null and v_used >= v_p.max_uses then
      return query select null::text, null::numeric, v_code, null::uuid, 'That promo code has been fully used.'; return;
    end if;
    select count(*) into v_mine from public.rides r where r.discount_code = v_code and r.rider_id = p_rider and r.status <> 'cancelled';
    if v_mine >= v_p.uses_per_rider then
      return query select null::text, null::numeric, v_code, null::uuid,
        case when v_p.uses_per_rider = 1 then 'You''ve already used this promo code.' else format('You''ve used this promo code %s times already.', v_p.uses_per_rider) end; return;
    end if;
    return query select 'promo'::text, v_p.percent, v_code, null::uuid, format('%s%% off with %s', v_p.percent::float, v_code); return;
  end if;
  if coalesce(p_use_reward, false) then
    select referral_pct into v_pct from public.settings where id = 1;
    if p_lock then
      select id into v_ref from public.referrals where referrer_id = p_rider and status = 'available' order by created_at limit 1 for update skip locked;
    else
      select id into v_ref from public.referrals where referrer_id = p_rider and status = 'available' order by created_at limit 1;
    end if;
    if v_ref is not null and v_pct > 0 then
      return query select 'referral'::text, v_pct, null::text, v_ref, format('%s%% off — invite reward', v_pct::float); return;
    end if;
  end if;
  return query select null::text, null::numeric, null::text, null::uuid, null::text;
end $$;

-- rider checks a code before booking
create or replace function public.check_promo(p_code text) returns json
language plpgsql stable security definer set search_path = public as $$
declare d record;
begin
  if auth.uid() is null then raise exception 'Please sign in'; end if;
  select * into d from private.find_discount(auth.uid(), p_code, false);
  return json_build_object('ok', d.kind is not null, 'percent', d.pct, 'code', d.code, 'message', d.message);
end $$;

-- the rider's invite code, rewards and friends who joined
create or replace function public.my_rewards() returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'ref_code', p.ref_code,
    'pct', (select referral_pct from public.settings where id = 1),
    'available', (select count(*) from public.referrals where referrer_id = p.id and status = 'available'),
    'used', (select count(*) from public.referrals where referrer_id = p.id and status = 'used'),
    'is_test', p.is_test,
    'friends', coalesce((select json_agg(json_build_object(
        'id', r.id, 'name', split_part(f.full_name, ' ', 1), 'joined', r.created_at, 'status', r.status,
        'void_reason', r.void_reason, 'seen', r.seen_at is not null) order by r.created_at desc)
      from public.referrals r join public.profiles f on f.id = r.friend_id where r.referrer_id = p.id), '[]'::json))
  from public.profiles p where p.id = auth.uid()
$$;

create or replace function public.rewards_seen() returns void
language sql security definer set search_path = public as $$
  update public.referrals set seen_at = now() where referrer_id = auth.uid() and seen_at is null
$$;

-- ---------- new accounts: link the invite code
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public, private, extensions as $$
declare inv public.partner_invites; v_ref public.profiles; v_code text; v_phone text; v_void text; v_rid uuid;
begin
  select * into inv from public.partner_invites where email = lower(coalesce(new.email, '')) and used_at is null
    and code = upper(trim(coalesce(new.raw_user_meta_data->>'invite_code', '')));
  insert into public.profiles (id, full_name, phone, email, role, date_of_birth, region)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name', ''), coalesce(new.raw_user_meta_data->>'phone', ''),
          coalesce(new.email, ''), case when inv.email is not null then 'partner' else 'rider' end,
          nullif(new.raw_user_meta_data->>'date_of_birth', '')::date, inv.region)
  on conflict (id) do nothing;
  if inv.email is not null then
    update public.partner_invites set used_at = now(), used_by = new.id where email = inv.email;
  end if;

  v_code := upper(regexp_replace(coalesce(new.raw_user_meta_data->>'ref_code', ''), '[^A-Za-z0-9]', '', 'g'));
  if v_code <> '' and inv.email is null then
    select * into v_ref from public.profiles where ref_code = v_code and id <> new.id and is_active;
    if v_ref.id is not null then
      v_phone := right(regexp_replace(coalesce(new.raw_user_meta_data->>'phone', ''), '\D', '', 'g'), 9);
      if length(v_phone) >= 9 and right(regexp_replace(coalesce(v_ref.phone, ''), '\D', '', 'g'), 9) = v_phone then
        v_void := 'Same cellphone number as the person who invited';
      elsif length(v_phone) >= 9 and exists (select 1 from public.profiles where id <> new.id
            and right(regexp_replace(coalesce(phone, ''), '\D', '', 'g'), 9) = v_phone) then
        v_void := 'This cellphone number already had an account';
      end if;
      update public.profiles set referred_by = v_ref.id where id = new.id;
      insert into public.referrals (referrer_id, friend_id, status, void_reason)
      values (v_ref.id, new.id, case when v_void is null then 'available' else 'void' end, v_void)
      returning id into v_rid;
      if v_void is null then
        begin
          perform net.http_post(
            url := (select value from private.app_config where key = 'notify_url'),
            body := jsonb_build_object('event', 'referral', 'referral_id', v_rid,
                                       'secret', (select value from private.app_config where key = 'notify_secret')),
            headers := '{"Content-Type":"application/json"}'::jsonb);
        exception when others then null;
        end;
      end if;
    end if;
  end if;
  return new;
end $$;

-- ---------- booking with a discount
drop function if exists public.request_ride(double precision, double precision, text, double precision, double precision, text, numeric, numeric, text, integer, text, text, numeric, numeric, numeric, boolean);
create or replace function public.request_ride(p_pickup_lat double precision, p_pickup_lng double precision, p_pickup_address text,
  p_dropoff_lat double precision, p_dropoff_lng double precision, p_dropoff_address text, p_distance_km numeric, p_duration_min numeric,
  p_payment_method text default 'cash', p_passengers integer default 1, p_for_name text default null, p_for_phone text default null,
  p_approach_km numeric default null, p_approach_min numeric default null, p_accept_fare numeric default null, p_use_wallet boolean default false,
  p_promo_code text default null, p_use_reward boolean default false)
returns public.rides language plpgsql security definer set search_path = public as $function$
declare v_ride public.rides; v_reg public.regions; v_km numeric; v_min numeric; v_ak numeric; v_am numeric; v_line numeric;
  v_fare numeric; v_wallet numeric := 0; v_bal numeric; v_disc numeric := 0; d record;
  v_name text := nullif(trim(coalesce(p_for_name,'')), ''); v_phone text := nullif(trim(coalesce(p_for_phone,'')), '');
begin
  if auth.uid() is null or public.my_role() is null then raise exception 'Please sign in'; end if;
  if coalesce(p_passengers, 1) not between 1 and 6 then raise exception 'Umdriveni takes 1 to 6 passengers per ride'; end if;
  if (v_name is null) <> (v_phone is null) then raise exception 'Please give the passenger''s name and cellphone number'; end if;
  select * into v_reg from public.regions where id = public.region_of(p_pickup_lat, p_pickup_lng);
  if v_reg.id is null then raise exception 'Pickup is outside the Umdriveni service areas'; end if;
  if not public.in_service_area(p_dropoff_lat, p_dropoff_lng) then raise exception 'Drop-off is outside the Umdriveni service areas'; end if;
  if public.region_of(p_dropoff_lat, p_dropoff_lng) is distinct from v_reg.id then
    raise exception 'Your pickup is in %, so the drop-off must be in % too', v_reg.name, v_reg.name; end if;
  if exists (select 1 from public.rides where rider_id = auth.uid() and status in ('requested','accepted','arrived','in_progress')) then
    raise exception 'You already have an active ride'; end if;
  v_km  := least(greatest(coalesce(p_distance_km, 0), public.distance_km(p_pickup_lat, p_pickup_lng, p_dropoff_lat, p_dropoff_lng)), 150);
  v_min := least(greatest(coalesce(p_duration_min, 0), v_km * 1.2), 240);
  v_line := public.distance_km(v_reg.center_lat, v_reg.center_lng, p_pickup_lat, p_pickup_lng);
  v_ak := case when v_line < 0.3 then 0 else least(greatest(coalesce(p_approach_km, v_line * 1.3), v_line), 100) end;
  v_am := least(greatest(coalesce(p_approach_min, 0), v_ak * 1.2), 180);
  v_fare := public.fare_quote(v_km + v_ak, v_min + v_am);
  if p_accept_fare is null then raise exception 'Please slide to accept the fare first'; end if;
  if v_fare > p_accept_fare + 3 then
    raise exception 'The price changed to R%. Please check it and slide to accept again', v_fare; end if;

  -- one discount per trip: a promo code if given, otherwise one invite reward
  select * into d from private.find_discount(auth.uid(), p_promo_code, p_use_reward, true);
  if nullif(trim(coalesce(p_promo_code, '')), '') is not null and d.kind is null then raise exception '%', d.message; end if;
  if d.kind is not null then v_disc := least(v_fare, greatest(1, round(v_fare * d.pct / 100, 0))); end if;

  if coalesce(p_use_wallet, false) then
    v_bal := public.wallet_balance(auth.uid());
    v_wallet := greatest(0, least(v_bal, v_fare - v_disc));
  end if;
  insert into public.rides (rider_id, pickup_lat, pickup_lng, pickup_address, dropoff_lat, dropoff_lng, dropoff_address,
                            est_distance_km, est_duration_min, approach_km, approach_min, est_fare, payment_method, passengers,
                            for_name, for_phone, fare_accepted_at, wallet_applied, region,
                            discount_amount, discount_pct, discount_kind, discount_code, is_test)
  values (auth.uid(), p_pickup_lat, p_pickup_lng, coalesce(p_pickup_address,''), p_dropoff_lat, p_dropoff_lng, coalesce(p_dropoff_address,''),
          round(v_km, 2), round(v_min, 1), round(v_ak, 2), round(v_am, 1), v_fare,
          case when v_wallet + v_disc >= v_fare then 'wallet' else coalesce(p_payment_method, 'cash') end,
          coalesce(p_passengers, 1), v_name, v_phone, now(), v_wallet, v_reg.id,
          v_disc, d.pct, d.kind, d.code, public.my_is_test())
  returning * into v_ride;
  if v_wallet > 0 then
    insert into public.wallet_tx (user_id, ride_id, amount, kind, note)
    values (auth.uid(), v_ride.id, -v_wallet, 'ride_payment', 'Paid from wallet');
  end if;
  if d.kind = 'referral' then
    update public.referrals set status = 'used', ride_id = v_ride.id, used_at = now() where id = d.referral_id;
  end if;
  return v_ride;
end $function$;

-- cash/card due now excludes the discount (Umdriveni pays the driver that part)
create or replace function public.start_trip(p_ride_id uuid, p_cash_received numeric default null)
returns public.rides language plpgsql security definer set search_path = public as $function$
declare v_ride public.rides; v_set public.settings; v_due numeric; v_change numeric := 0; v_today numeric;
begin
  select * into v_ride from public.rides where id = p_ride_id for update;
  if v_ride.id is null or v_ride.driver_id is distinct from auth.uid() then raise exception 'Not your trip'; end if;
  if v_ride.status not in ('accepted','arrived') then raise exception 'This trip can''t be started now'; end if;
  select * into v_set from public.settings where id = 1;
  v_due := greatest(0, v_ride.est_fare - coalesce(v_ride.discount_amount, 0) - coalesce(v_ride.wallet_applied, 0));
  if v_ride.payment_method = 'card' and v_due > 0 then
    if v_ride.pay_status <> 'paid' then
      raise exception 'Waiting for the rider''s card payment of R%. If their card doesn''t work, ask them to switch to cash', v_due; end if;
  elsif v_due > 0 then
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
end $function$;

-- cancelled before the trip started: give the invite reward back
create or replace function public.refund_wallet_on_cancel() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'cancelled' and old.status <> 'cancelled' and coalesce(new.wallet_applied, 0) > 0 and old.started_at is null then
    insert into public.wallet_tx (user_id, ride_id, amount, kind, note)
    values (new.rider_id, new.id, new.wallet_applied, 'refund', 'Ride cancelled — wallet money returned');
  end if;
  if new.status = 'cancelled' and old.status <> 'cancelled' and new.pay_status = 'paid' and old.started_at is null
     and coalesce(new.paid_amount, 0) > 0 then
    insert into public.wallet_tx (user_id, ride_id, amount, kind, note)
    values (new.rider_id, new.id, new.paid_amount, 'refund', 'Ride cancelled after card payment — added to your wallet');
  end if;
  if new.status = 'cancelled' and old.status <> 'cancelled' and old.started_at is null and new.discount_kind = 'referral' then
    update public.referrals set status = 'available', ride_id = null, used_at = null where ride_id = new.id and status = 'used';
  end if;
  return new;
end $$;

-- ---------- drivers: contract + test separation
create or replace function public.contract_ok(p_driver uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select p.contract_version = s.contract_version from public.profiles p, public.settings s where p.id = p_driver and s.id = 1), false)
$$;

create or replace function public.sign_contract(p_version text, p_name text, p_id_number text, p_signature text, p_user_agent text default null)
returns json language plpgsql security definer set search_path = public as $$
declare v_cur text; v_at timestamptz := now();
begin
  if public.my_role() is distinct from 'driver' then raise exception 'Drivers only'; end if;
  select contract_version into v_cur from public.settings where id = 1;
  if p_version is distinct from v_cur then raise exception 'The contract was updated. Please reload and read the new version'; end if;
  if length(trim(coalesce(p_name, ''))) < 4 then raise exception 'Type your full name and surname'; end if;
  if coalesce(p_signature, '') !~ '^data:image/png;base64,' or length(p_signature) > 400000 then raise exception 'Please sign in the box'; end if;
  insert into public.driver_contracts (driver_id, version, signed_name, id_number, signature, user_agent, signed_at)
  values (auth.uid(), v_cur, left(trim(p_name), 100), nullif(left(trim(coalesce(p_id_number, '')), 20), ''), p_signature, left(p_user_agent, 300), v_at);
  update public.profiles set contract_version = v_cur, contract_signed_at = v_at where id = auth.uid();
  return json_build_object('version', v_cur, 'signed_at', v_at);
end $$;

create or replace function public.set_driver_status(p_online boolean, p_lat double precision default null, p_lng double precision default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if public.my_role() is distinct from 'driver' then raise exception 'Drivers only'; end if;
  if p_online and not public.contract_ok(auth.uid()) then raise exception 'Please sign the Umdriveni driver contract in the driver app before going online'; end if;
  insert into public.driver_status (driver_id, online, lat, lng, updated_at, is_test)
  values (auth.uid(), p_online, p_lat, p_lng, now(), public.my_is_test())
  on conflict (driver_id) do update set online = excluded.online,
     lat = coalesce(excluded.lat, driver_status.lat), lng = coalesce(excluded.lng, driver_status.lng), updated_at = now(),
     is_test = excluded.is_test;
end $$;

create or replace function public.accept_ride(p_ride_id uuid) returns public.rides
language plpgsql security definer set search_path = public as $function$
declare v_ride public.rides; v_vehicle public.vehicles;
begin
  if public.my_role() is distinct from 'driver' then raise exception 'Drivers only'; end if;
  if not public.contract_ok(auth.uid()) then raise exception 'Please sign the Umdriveni driver contract first'; end if;
  if exists (select 1 from public.rides where driver_id = auth.uid() and status in ('accepted','arrived','in_progress')) then
    raise exception 'Finish your current trip first'; end if;
  select * into v_vehicle from public.vehicles where driver_id = auth.uid() and is_active limit 1;
  if v_vehicle.id is null then raise exception 'Add your car first'; end if;
  update public.rides set driver_id = auth.uid(), vehicle_id = v_vehicle.id, status = 'accepted', accepted_at = now()
   where id = p_ride_id and status = 'requested' and passengers <= v_vehicle.seats
     and region is not distinct from public.my_region() and is_test = public.my_is_test()
  returning * into v_ride;
  if v_ride.id is null then raise exception 'This ride was already taken, cancelled, or needs a bigger car'; end if;
  return v_ride;
end $function$;

create or replace function public.assign_ride(p_ride_id uuid, p_driver_id uuid) returns public.rides
language plpgsql security definer set search_path = public as $function$
declare v_ride public.rides; v_vehicle public.vehicles;
begin
  if not (public.is_admin() or public.is_partner()) then raise exception 'Admin only'; end if;
  if public.is_partner() and (
       not exists (select 1 from public.rides where id = p_ride_id and region = public.my_region())
    or not exists (select 1 from public.profiles where id = p_driver_id and region = public.my_region())) then
    raise exception 'You can only assign your own region''s drivers to your region''s rides'; end if;
  if not exists (select 1 from public.profiles where id = p_driver_id and role = 'driver' and is_active) then
    raise exception 'That driver is not active'; end if;
  if (select is_test from public.rides where id = p_ride_id) is distinct from (select is_test from public.profiles where id = p_driver_id) then
    raise exception 'Test rides go to test drivers only, and real rides to real drivers'; end if;
  if exists (select 1 from public.rides where driver_id = p_driver_id and status in ('accepted','arrived','in_progress')) then
    raise exception 'That driver is busy with another trip'; end if;
  select * into v_vehicle from public.vehicles where driver_id = p_driver_id and is_active limit 1;
  if v_vehicle.id is null then raise exception 'That driver has no active car'; end if;
  update public.rides set driver_id = p_driver_id, vehicle_id = v_vehicle.id, status = 'accepted', accepted_at = now()
   where id = p_ride_id and status = 'requested' and passengers <= v_vehicle.seats
  returning * into v_ride;
  if v_ride.id is null then raise exception 'Ride already taken/cancelled, or the car is too small'; end if;
  return v_ride;
end $function$;

-- ---------- ratings with comments; low ratings open a follow-up for the office
drop function if exists public.rate_ride(uuid, integer);
create or replace function public.rate_ride(p_ride_id uuid, p_rating integer, p_comment text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_c text := nullif(left(trim(coalesce(p_comment, '')), 500), ''); v_r int := greatest(1, least(5, p_rating));
begin
  update public.rides set rider_rating = v_r, rider_comment = coalesce(v_c, rider_comment),
    feedback_status = case when v_r <= 2 or (v_c is not null and v_r <= 3) then 'open' else feedback_status end
   where id = p_ride_id and rider_id = auth.uid() and status = 'completed';
  if not found then raise exception 'You can rate your driver once the trip is complete'; end if;
end $$;

drop function if exists public.rate_rider(uuid, integer, text);
create or replace function public.rate_rider(p_ride_id uuid, p_rating integer, p_flag text default null, p_comment text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_c text := nullif(left(trim(coalesce(p_comment, '')), 500), ''); v_r int := greatest(1, least(5, p_rating));
begin
  if p_flag is not null and p_flag not in ('no_show','not_serious','rude','other') then raise exception 'Unknown reason'; end if;
  update public.rides set driver_rating = v_r, rider_flag = coalesce(p_flag, rider_flag), driver_comment = coalesce(v_c, driver_comment),
    feedback_status = case when v_r <= 2 or p_flag in ('rude','other') or (v_c is not null and v_r <= 3) then 'open' else feedback_status end
   where id = p_ride_id and driver_id = auth.uid()
     and (status = 'completed' or (status = 'cancelled' and arrived_at is not null));
  if not found then raise exception 'You can rate the rider after the trip, or after waiting at pickup'; end if;
end $$;

create or replace function public.resolve_feedback(p_ride_id uuid, p_note text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (public.is_admin() or (public.is_partner() and exists (select 1 from public.rides where id = p_ride_id and region = public.my_region()))) then
    raise exception 'Admin only'; end if;
  update public.rides set feedback_status = 'resolved', feedback_note = nullif(left(trim(coalesce(p_note, '')), 500), ''),
    feedback_resolved_at = now(), feedback_resolved_by = auth.uid() where id = p_ride_id;
end $$;

-- ---------- admin: promo code results
create or replace function public.promo_code_stats() returns table(code text, trips int, booked int, discount numeric, fares numeric, riders int)
language sql stable security definer set search_path = public as $$
  select r.discount_code, count(*) filter (where r.status = 'completed')::int, count(*) filter (where r.status <> 'cancelled')::int,
         coalesce(sum(r.discount_amount) filter (where r.status = 'completed'), 0), coalesce(sum(r.est_fare) filter (where r.status = 'completed'), 0),
         count(distinct r.rider_id)::int
    from public.rides r where public.is_admin() and r.discount_code is not null and not r.is_test group by r.discount_code
$$;

grant execute on function public.check_promo(text), public.my_rewards(), public.rewards_seen(), public.sign_contract(text, text, text, text, text),
  public.resolve_feedback(uuid, text), public.promo_code_stats(), public.my_is_test(), public.contract_ok(uuid),
  public.rate_ride(uuid, integer, text), public.rate_rider(uuid, integer, text, text) to authenticated;
revoke execute on function public.check_promo(text), public.my_rewards(), public.rewards_seen(), public.sign_contract(text, text, text, text, text),
  public.resolve_feedback(uuid, text), public.promo_code_stats() from anon;

-- applied separately: the database's own functions may update guarded columns
-- (guard_profile_update skips current_user postgres/supabase_admin), and an on/off switch for the contract rule
alter table public.settings add column if not exists contract_required boolean not null default false;
create or replace function public.contract_ok(p_driver uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select (not s.contract_required) or p.contract_version = s.contract_version
                     from public.profiles p, public.settings s where p.id = p_driver and s.id = 1), false)
$$;
