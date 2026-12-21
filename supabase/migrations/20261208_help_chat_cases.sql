-- Applied to the live project as migrations help_chat_cases_a (tables) and help_chat_cases_b (functions), without the drop statements;
-- signing uses public.sign_agreement(...) (the old sign_contract is left in place for older app versions).
-- v35: help line hours, rider <-> driver messages, driver cases (14-day remedy), regulator reports, licence + RICA details.

-- ---------- help line: the WhatsApp Business number takes messages 24/7; these are the hours someone answers
alter table public.settings
  add column if not exists help_open time not null default '06:00',
  add column if not exists help_close time not null default '22:00',
  add column if not exists help_days int[] not null default '{1,2,3,4,5,6,7}',
  add column if not exists help_note text;

-- ---------- regulators the office reports to (filled in by the owner in Rates & settings)
create table if not exists public.regulator_contacts (
  code text primary key check (code in ('pre','nptr')),
  name text not null,
  email text,
  phone text,
  updated_at timestamptz not null default now()
);
insert into public.regulator_contacts (code, name) values
  ('pre', 'Eastern Cape Provincial Regulatory Entity (issues the drivers'' operating licences)'),
  ('nptr', 'National Public Transport Regulator (NPTR)')
on conflict (code) do nothing;
alter table public.regulator_contacts enable row level security;
drop policy if exists regulator_contacts_admin on public.regulator_contacts;
create policy regulator_contacts_admin on public.regulator_contacts for all using (public.is_admin()) with check (public.is_admin());
drop policy if exists regulator_contacts_read on public.regulator_contacts;
create policy regulator_contacts_read on public.regulator_contacts for select using (public.is_admin() or public.is_partner());

-- ---------- driver licence + RICA details, suspension state
alter table public.profiles
  add column if not exists operating_licence_no text,
  add column if not exists operating_licence_expiry date,
  add column if not exists rica_phone text,
  add column if not exists rica_confirmed_at timestamptz,
  add column if not exists suspended boolean not null default false,
  add column if not exists removed_at timestamptz;

-- drivers may not change their own suspension/removal
create or replace function public.guard_profile_update() returns trigger
language plpgsql set search_path = public as $$
begin
  if auth.uid() is not null and current_user not in ('postgres', 'supabase_admin') and not public.is_admin() then
    if new.role is distinct from old.role or new.is_active is distinct from old.is_active or new.id is distinct from old.id
       or new.region is distinct from old.region
       or new.is_test is distinct from old.is_test or new.ref_code is distinct from old.ref_code or new.referred_by is distinct from old.referred_by
       or new.contract_version is distinct from old.contract_version or new.contract_signed_at is distinct from old.contract_signed_at
       or new.suspended is distinct from old.suspended or new.removed_at is distinct from old.removed_at
       or new.rica_confirmed_at is distinct from old.rica_confirmed_at
       or (new.must_change_password and not old.must_change_password) then
      raise exception 'Not allowed';
    end if;
  end if;
  return new;
end $$;

-- ---------- rider <-> driver messages, only about a trip they share
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  ride_id uuid not null references public.rides(id) on delete cascade,
  sender_id uuid references public.profiles(id) on delete set null,
  body text not null check (length(body) between 1 and 500),
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index if not exists messages_ride on public.messages(ride_id, created_at);
alter table public.messages enable row level security;
drop policy if exists messages_read on public.messages;
create policy messages_read on public.messages for select using (
  public.is_admin() or exists (select 1 from public.rides r where r.id = ride_id
    and (r.rider_id = (select auth.uid()) or r.driver_id = (select auth.uid()) or (public.is_partner() and r.region = public.my_region()))));

create or replace function public.send_message(p_ride_id uuid, p_body text) returns public.messages
language plpgsql security definer set search_path = public, private, extensions as $$
declare v_ride public.rides; v_msg public.messages; v_body text := left(trim(coalesce(p_body, '')), 500); v_to uuid; v_from text;
begin
  select * into v_ride from public.rides where id = p_ride_id;
  if v_ride.id is null or auth.uid() not in (v_ride.rider_id, v_ride.driver_id) then raise exception 'You can only message the people on your trip'; end if;
  if v_ride.driver_id is null then raise exception 'You can message your driver once one accepts'; end if;
  -- during the trip, and for 2 hours after it ends (lost property)
  if not (v_ride.status in ('accepted','arrived','in_progress')
          or (coalesce(v_ride.completed_at, v_ride.cancelled_at) > now() - interval '2 hours')) then
    raise exception 'Chat closes 2 hours after the trip. For anything else, WhatsApp the Umdriveni office on 064 530 9892';
  end if;
  if v_body = '' then raise exception 'Type a message first'; end if;
  insert into public.messages (ride_id, sender_id, body) values (p_ride_id, auth.uid(), v_body) returning * into v_msg;
  v_to := case when auth.uid() = v_ride.rider_id then v_ride.driver_id else v_ride.rider_id end;
  v_from := case when auth.uid() = v_ride.rider_id then 'Your rider' else 'Your driver' end;
  begin
    perform net.http_post(
      url := (select value from private.app_config where key = 'notify_url'),
      body := jsonb_build_object('event', 'push_batch', 'secret', (select value from private.app_config where key = 'notify_secret'),
        'messages', jsonb_build_array(jsonb_build_object('user_id', v_to, 'tag', 'chat-' || p_ride_id,
          'url', case when v_to = v_ride.driver_id then '/driver' else './' end,
          'title', '💬 ' || v_from || ' · ' || coalesce(split_part((select full_name from public.profiles where id = auth.uid()), ' ', 1), ''),
          'body', v_body))),
      headers := '{"Content-Type":"application/json"}'::jsonb);
  exception when others then null;
  end;
  return v_msg;
end $$;

create or replace function public.read_messages(p_ride_id uuid) returns void
language sql security definer set search_path = public as $$
  update public.messages m set read_at = now()
   where m.ride_id = p_ride_id and m.read_at is null and m.sender_id is distinct from auth.uid()
     and exists (select 1 from public.rides r where r.id = p_ride_id and auth.uid() in (r.rider_id, r.driver_id))
$$;

-- ---------- driver cases: notice → 14 days to fix → remedied or removed
create table if not exists public.driver_cases (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid not null references public.profiles(id) on delete cascade,
  category text not null check (category in ('documents','vehicle','conduct','safety','quality','other')),
  title text not null,
  details text,
  what_to_fix text,
  suspended boolean not null default false,
  opened_at timestamptz not null default now(),
  opened_by uuid references public.profiles(id) on delete set null,
  remedy_by timestamptz not null,
  status text not null default 'open' check (status in ('open','remedied','removed','withdrawn')),
  driver_response text,
  driver_responded_at timestamptz,
  closed_at timestamptz,
  closed_by uuid references public.profiles(id) on delete set null,
  close_note text
);
create index if not exists driver_cases_driver on public.driver_cases(driver_id, opened_at desc);
alter table public.driver_cases enable row level security;
drop policy if exists driver_cases_read on public.driver_cases;
create policy driver_cases_read on public.driver_cases for select using (
  driver_id = (select auth.uid()) or public.is_admin()
  or (public.is_partner() and exists (select 1 from public.profiles p where p.id = driver_id and p.region = public.my_region())));

-- ---------- reports to the regulators (suspension, termination, reinstatement), due within 24 hours
create table if not exists public.regulator_reports (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid references public.profiles(id) on delete set null,
  case_id uuid references public.driver_cases(id) on delete set null,
  kind text not null check (kind in ('suspension','termination','reinstatement')),
  reason text,
  created_at timestamptz not null default now(),
  due_by timestamptz not null default now() + interval '24 hours',
  sent_at timestamptz,
  sent_by uuid references public.profiles(id) on delete set null,
  sent_to text,
  reference text
);
alter table public.regulator_reports enable row level security;
drop policy if exists regulator_reports_admin on public.regulator_reports;
create policy regulator_reports_admin on public.regulator_reports for all using (public.is_admin()) with check (public.is_admin());

create or replace function private.push(p_user uuid, p_title text, p_body text, p_url text, p_tag text) returns void
language plpgsql security definer set search_path = public, private, extensions as $$
begin
  perform net.http_post(
    url := (select value from private.app_config where key = 'notify_url'),
    body := jsonb_build_object('event', 'push_batch', 'secret', (select value from private.app_config where key = 'notify_secret'),
      'messages', jsonb_build_array(jsonb_build_object('user_id', p_user, 'title', p_title, 'body', p_body, 'url', p_url, 'tag', p_tag))),
    headers := '{"Content-Type":"application/json"}'::jsonb);
exception when others then null;
end $$;

create or replace function private.can_manage_driver(p_driver uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin() or (public.is_partner() and exists (select 1 from public.profiles where id = p_driver and region = public.my_region()))
$$;

-- open a case: the driver is told what's wrong and has 14 days to fix it
create or replace function public.open_driver_case(p_driver uuid, p_category text, p_title text, p_details text, p_what_to_fix text, p_suspend boolean)
returns public.driver_cases language plpgsql security definer set search_path = public, private as $$
declare v_case public.driver_cases; v_name text;
begin
  if not private.can_manage_driver(p_driver) then raise exception 'Admin only'; end if;
  if not exists (select 1 from public.profiles where id = p_driver and role = 'driver') then raise exception 'Not a driver'; end if;
  if length(trim(coalesce(p_title, ''))) < 3 then raise exception 'Say what the problem is'; end if;
  insert into public.driver_cases (driver_id, category, title, details, what_to_fix, suspended, opened_by, remedy_by)
  values (p_driver, p_category, trim(p_title), nullif(trim(coalesce(p_details, '')), ''), nullif(trim(coalesce(p_what_to_fix, '')), ''),
          coalesce(p_suspend, false), auth.uid(), now() + interval '14 days')
  returning * into v_case;
  if v_case.suspended then
    update public.profiles set suspended = true where id = p_driver;
    update public.driver_status set online = false where driver_id = p_driver;
    insert into public.regulator_reports (driver_id, case_id, kind, reason) values (p_driver, v_case.id, 'suspension', v_case.title);
  end if;
  perform private.push(p_driver,
    case when v_case.suspended then '⚠️ You are suspended from driving' else '⚠️ Notice from Umdriveni' end,
    v_case.title || '. You have 14 days (until ' || to_char(v_case.remedy_by at time zone 'Africa/Johannesburg', 'DD Mon') || ') to fix it. Open the app for details.',
    '/driver?case=' || v_case.id, 'case-' || v_case.id);
  return v_case;
end $$;

create or replace function public.respond_to_case(p_case uuid, p_response text) returns void
language plpgsql security definer set search_path = public, private as $$
declare v_case public.driver_cases;
begin
  select * into v_case from public.driver_cases where id = p_case;
  if v_case.id is null or v_case.driver_id <> auth.uid() then raise exception 'Not your notice'; end if;
  if v_case.status <> 'open' then raise exception 'This notice is already closed'; end if;
  update public.driver_cases set driver_response = left(trim(p_response), 2000), driver_responded_at = now() where id = p_case;
  perform private.push(p.id, '📝 Driver replied to a notice', (select full_name from public.profiles where id = auth.uid()) || ': ' || left(trim(p_response), 120),
                       '/admin/drivers/' || auth.uid(), 'case-' || p_case)
     from public.profiles p where p.role = 'admin' and p.is_active;
end $$;

-- close a case: fixed (driving again), withdrawn, or removed (account closed, report the termination within 24 hours)
create or replace function public.close_driver_case(p_case uuid, p_outcome text, p_note text) returns public.driver_cases
language plpgsql security definer set search_path = public, private as $$
declare v_case public.driver_cases; v_still boolean;
begin
  select * into v_case from public.driver_cases where id = p_case for update;
  if v_case.id is null or not private.can_manage_driver(v_case.driver_id) then raise exception 'Admin only'; end if;
  if v_case.status <> 'open' then raise exception 'This notice is already closed'; end if;
  if p_outcome not in ('remedied','removed','withdrawn') then raise exception 'Unknown outcome'; end if;
  if p_outcome = 'removed' and v_case.remedy_by > now() and v_case.category <> 'safety' then
    raise exception 'The driver still has until % to fix this. Only serious safety cases can end early', to_char(v_case.remedy_by at time zone 'Africa/Johannesburg', 'DD Mon HH24:MI'); end if;
  update public.driver_cases set status = p_outcome, closed_at = now(), closed_by = auth.uid(), close_note = nullif(trim(coalesce(p_note, '')), '')
   where id = p_case returning * into v_case;
  if p_outcome = 'removed' then
    update public.profiles set is_active = false, suspended = true, removed_at = now() where id = v_case.driver_id;
    update public.driver_status set online = false where driver_id = v_case.driver_id;
    insert into public.regulator_reports (driver_id, case_id, kind, reason) values (v_case.driver_id, v_case.id, 'termination', v_case.title);
    perform private.push(v_case.driver_id, 'Your Umdriveni driver account has been closed', 'Reason: ' || v_case.title || '. WhatsApp the office on 064 530 9892 with any questions.', '/driver', 'case-' || v_case.id);
  else
    select exists (select 1 from public.driver_cases where driver_id = v_case.driver_id and status = 'open' and suspended) into v_still;
    if v_case.suspended and not v_still then
      update public.profiles set suspended = false where id = v_case.driver_id;
      if exists (select 1 from public.regulator_reports where case_id = v_case.id and kind = 'suspension') then
        insert into public.regulator_reports (driver_id, case_id, kind, reason) values (v_case.driver_id, v_case.id, 'reinstatement', v_case.title);
      end if;
    end if;
    perform private.push(v_case.driver_id, case when p_outcome = 'remedied' then '✅ Notice closed — thank you' else 'Notice withdrawn' end,
      v_case.title || case when v_case.suspended and not v_still then '. You can go online again.' else '.' end, '/driver', 'case-' || v_case.id);
  end if;
  return v_case;
end $$;

create or replace function public.mark_report_sent(p_report uuid, p_sent_to text, p_reference text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Admin only'; end if;
  update public.regulator_reports set sent_at = now(), sent_by = auth.uid(), sent_to = nullif(trim(coalesce(p_sent_to, '')), ''),
    reference = nullif(trim(coalesce(p_reference, '')), '') where id = p_report;
end $$;

-- suspended drivers can't go online or take rides
create or replace function public.set_driver_status(p_online boolean, p_lat double precision default null, p_lng double precision default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if public.my_role() is distinct from 'driver' then raise exception 'Drivers only'; end if;
  if p_online and coalesce((select suspended from public.profiles where id = auth.uid()), false) then
    raise exception 'You are suspended from driving until the notice in your app is sorted out. WhatsApp the office on 064 530 9892'; end if;
  if p_online and not public.contract_ok(auth.uid()) then raise exception 'Please sign the Umdriveni driver service agreement in the driver app before going online'; end if;
  insert into public.driver_status (driver_id, online, lat, lng, updated_at, is_test)
  values (auth.uid(), p_online, p_lat, p_lng, now(), public.my_is_test())
  on conflict (driver_id) do update set online = excluded.online,
     lat = coalesce(excluded.lat, driver_status.lat), lng = coalesce(excluded.lng, driver_status.lng), updated_at = now(),
     is_test = excluded.is_test;
end $$;

do $$
declare src text := pg_get_functiondef('public.accept_ride(uuid)'::regprocedure);
begin
  src := replace(src, $q$  if not public.contract_ok(auth.uid()) then raise exception 'Please sign the Umdriveni driver contract first'; end if;$q$,
    $q$  if coalesce((select suspended from public.profiles where id = auth.uid()), false) then raise exception 'You are suspended from driving until the notice in your app is sorted out'; end if;
  if not public.contract_ok(auth.uid()) then raise exception 'Please sign the Umdriveni driver service agreement first'; end if;$q$);
  execute src;
end $$;

-- signing now also records the operating licence and RICA declaration
create or replace function public.sign_agreement(p_version text, p_name text, p_id_number text, p_signature text, p_user_agent text,
  p_rica_phone text, p_ol_number text, p_ol_expiry date)
returns json language plpgsql security definer set search_path = public as $$
declare v_cur text; v_at timestamptz := now();
begin
  if public.my_role() is distinct from 'driver' then raise exception 'Drivers only'; end if;
  select contract_version into v_cur from public.settings where id = 1;
  if p_version is distinct from v_cur then raise exception 'The agreement was updated. Please reload and read the new version'; end if;
  if length(trim(coalesce(p_name, ''))) < 4 then raise exception 'Type your full name and surname'; end if;
  if coalesce(p_signature, '') !~ '^data:image/png;base64,' or length(p_signature) > 400000 then raise exception 'Please sign in the box'; end if;
  if length(regexp_replace(coalesce(p_rica_phone, ''), '\D', '', 'g')) < 9 then raise exception 'Enter the cellphone number you drive with (RICA-registered in your name)'; end if;
  insert into public.driver_contracts (driver_id, version, signed_name, id_number, signature, user_agent, signed_at)
  values (auth.uid(), v_cur, left(trim(p_name), 100), nullif(left(trim(coalesce(p_id_number, '')), 20), ''), p_signature, left(p_user_agent, 300), v_at);
  update public.profiles set contract_version = v_cur, contract_signed_at = v_at,
    rica_phone = left(trim(p_rica_phone), 20), rica_confirmed_at = v_at,
    operating_licence_no = coalesce(nullif(left(trim(coalesce(p_ol_number, '')), 40), ''), operating_licence_no),
    operating_licence_expiry = coalesce(p_ol_expiry, operating_licence_expiry)
   where id = auth.uid();
  return json_build_object('version', v_cur, 'signed_at', v_at);
end $$;

-- daily 08:00: remind drivers with open notices, and the office about overdue reports and notices whose 14 days are up
create or replace function private.send_case_reminders() returns void
language plpgsql security definer set search_path = public, private as $$
declare c record; n_over int; n_due int;
begin
  for c in select * from public.driver_cases where status = 'open' and remedy_by > now() loop
    perform private.push(c.driver_id, '⏳ ' || greatest(1, ceil(extract(epoch from c.remedy_by - now()) / 86400))::int || ' days left to fix: ' || c.title,
      'Open the app to see what to do, or WhatsApp the office on 064 530 9892.', '/driver?case=' || c.id, 'case-' || c.id);
  end loop;
  select count(*) into n_over from public.regulator_reports where sent_at is null;
  select count(*) into n_due from public.driver_cases where status = 'open' and remedy_by <= now();
  if n_over + n_due > 0 then
    perform private.push(p.id, '📋 Driver compliance to do',
      concat_ws(' · ', case when n_over > 0 then n_over || ' regulator report' || case when n_over > 1 then 's' else '' end || ' to send' end,
                       case when n_due > 0 then n_due || ' notice' || case when n_due > 1 then 's' else '' end || ' past 14 days — decide' end),
      '/admin/compliance', 'compliance')
    from public.profiles p where p.role = 'admin' and p.is_active;
  end if;
end $$;
select cron.unschedule(jobid) from cron.job where jobname = 'umdriveni-case-reminders';
select cron.schedule('umdriveni-case-reminders', '0 6 * * *', $$select private.send_case_reminders()$$);

alter publication supabase_realtime add table public.messages;
alter publication supabase_realtime add table public.driver_cases;

grant execute on function public.send_message(uuid, text), public.read_messages(uuid), public.open_driver_case(uuid, text, text, text, text, boolean),
  public.respond_to_case(uuid, text), public.close_driver_case(uuid, text, text), public.mark_report_sent(uuid, text, text),
  public.sign_agreement(text, text, text, text, text, text, text, date) to authenticated;
revoke execute on function public.send_message(uuid, text), public.read_messages(uuid), public.open_driver_case(uuid, text, text, text, text, boolean),
  public.respond_to_case(uuid, text), public.close_driver_case(uuid, text, text), public.mark_report_sent(uuid, text, text),
  public.sign_agreement(text, text, text, text, text, text, text, date) from anon;
