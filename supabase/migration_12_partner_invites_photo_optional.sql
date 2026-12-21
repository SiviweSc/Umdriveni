-- v26: rider photo is optional; partner companies sign themselves up from an invite; Aliwal North share 5 %.

-- 1. Riders can book without a profile photo (drop the check from request_ride)
do $$
declare d text;
begin
  select pg_get_functiondef('public.request_ride(double precision,double precision,text,double precision,double precision,text,numeric,numeric,text,integer,text,text,numeric,numeric,numeric,boolean)'::regprocedure) into d;
  d := regexp_replace(d, E'\\s*if public\\.my_role\\(\\) = ''rider'' and not exists \\(select 1 from public\\.profiles where id = auth\\.uid\\(\\) and coalesce\\(avatar_url,''''\\) <> ''''\\) then\\s*raise exception ''Add a profile photo first so your driver can recognise you''; end if;', '', 'g');
  if d ilike '%Add a profile photo first%' then raise exception 'photo check not removed'; end if;
  execute d;
end $$;

-- 2. Partner invites: the owner adds a company's email; when that email registers, the account becomes
--    that area's partner admin. Sign-up skips email verification, so the invite also needs its code
--    (sent to the company by the owner), entered on the /partner sign-up page.
create table if not exists public.partner_invites (
  email text primary key check (email = lower(email)),
  region text not null references public.regions(id),
  company_name text not null,
  code text not null default upper(substr(md5(random()::text), 1, 6)),
  created_at timestamptz not null default now(),
  used_at timestamptz,
  used_by uuid
);
alter table public.partner_invites enable row level security;
drop policy if exists partner_invites_admin on public.partner_invites;
create policy partner_invites_admin on public.partner_invites for all using (public.is_admin()) with check (public.is_admin());

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare inv public.partner_invites;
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
  return new;
end $$;

-- 3. Aliwal North partner: TT Mantutle Enterprises, 5 % of each fare out of Umdriveni's 25 %
update public.regions set partner_share_pct = 5, partner_name = 'TT Mantutle Enterprises' where id = 'aliwal';
insert into public.partner_invites (email, region, company_name)
values ('ttmantutle.enterprises@gmail.com', 'aliwal', 'TT Mantutle Enterprises')
on conflict (email) do update set region = excluded.region, company_name = excluded.company_name;
