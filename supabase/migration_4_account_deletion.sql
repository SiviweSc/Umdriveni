-- Umdriveni migration 4: account deletion (Google Play + POPIA).
-- Trip records are kept for accounting but detached from the person.
alter table public.rides alter column rider_id drop not null;
alter table public.rides drop constraint rides_rider_id_fkey,
  add constraint rides_rider_id_fkey foreign key (rider_id) references public.profiles(id) on delete set null;
alter table public.rides drop constraint rides_driver_id_fkey,
  add constraint rides_driver_id_fkey foreign key (driver_id) references public.profiles(id) on delete set null;
alter table public.rides drop constraint rides_vehicle_id_fkey,
  add constraint rides_vehicle_id_fkey foreign key (vehicle_id) references public.vehicles(id) on delete set null;

-- Called only by the delete-account edge function (service role).
create or replace function public.prepare_account_deletion(p_uid uuid)
returns text language plpgsql security definer set search_path = public as $$
declare v_role text;
begin
  select role into v_role from public.profiles where id = p_uid;
  if v_role is null then return 'not_found'; end if;
  if v_role = 'admin' then return 'admin'; end if;
  if exists (select 1 from public.rides where (rider_id = p_uid or driver_id = p_uid)
             and status in ('accepted','arrived','in_progress')) then return 'active_ride'; end if;
  update public.rides set status = 'cancelled', cancelled_at = now(), cancelled_by = 'rider', cancel_reason = 'Account deleted'
   where rider_id = p_uid and status = 'requested';
  update public.rides set rider_id = null, for_name = null, for_phone = null, rider_rating = null where rider_id = p_uid;
  update public.rides set driver_id = null where driver_id = p_uid;
  update public.vehicles set is_active = false, driver_id = null where driver_id = p_uid;
  delete from public.driver_invites where used_by = p_uid;
  return 'ok';
end $$;
revoke all on function public.prepare_account_deletion(uuid) from public, anon, authenticated;
grant execute on function public.prepare_account_deletion(uuid) to service_role;
