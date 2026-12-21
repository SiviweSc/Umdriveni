-- Umdriveni migration 9: Zi Kipani — event posters / adverts.
-- Posters show once as a pop-up after sign-in (never again once seen or closed) and stay listed under "Zi Kipani around you".

create table if not exists public.promos (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  title text not null,
  subtitle text,                          -- e.g. "Sip & Paint · Sat 5 Dec"
  image_url text not null,
  venue_name text, lat double precision, lng double precision,   -- "Ride there" goes here
  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  popup boolean not null default true,    -- show as a pop-up once per user
  active boolean not null default true,
  audience text not null default 'all' check (audience in ('all','rider','driver')),
  cta_label text, cta_url text,            -- e.g. "WhatsApp to book" + wa.me link
  sort integer not null default 0
);
alter table public.promos enable row level security;
drop policy if exists promos_read on public.promos;
create policy promos_read on public.promos for select using (
  public.is_admin() or (active and starts_at <= now() and (ends_at is null or ends_at > now())));
drop policy if exists promos_admin on public.promos;
create policy promos_admin on public.promos for all using (public.is_admin()) with check (public.is_admin());

-- who has seen which poster (seen = never pops up again); action = what they did
create table if not exists public.promo_views (
  promo_id uuid not null references public.promos(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  seen_at timestamptz not null default now(),
  action text not null default 'seen' check (action in ('seen','closed','ride','link')),
  primary key (promo_id, user_id)
);
alter table public.promo_views enable row level security;
drop policy if exists promo_views_own on public.promo_views;
create policy promo_views_own on public.promo_views for select using (user_id = (select auth.uid()) or public.is_admin());

-- record that the user saw / closed / used a poster (keeps the "strongest" action)
create or replace function public.promo_seen(p_promo uuid, p_action text default 'seen')
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return; end if;
  if p_action not in ('seen','closed','ride','link') then p_action := 'seen'; end if;
  insert into public.promo_views (promo_id, user_id, action) values (p_promo, auth.uid(), p_action)
  on conflict (promo_id, user_id) do update set action = case
    when excluded.action in ('ride','link') then excluded.action
    when public.promo_views.action in ('ride','link') then public.promo_views.action
    else excluded.action end;
end $$;
grant execute on function public.promo_seen(uuid, text) to authenticated;

-- the pop-up to show now: newest active pop-up poster this user hasn't seen, for their role
create or replace function public.next_popup()
returns setof public.promos language sql stable security definer set search_path = public as $$
  select p.* from public.promos p
   where p.active and p.popup and p.starts_at <= now() and (p.ends_at is null or p.ends_at > now())
     and (p.audience = 'all' or p.audience = public.my_role())
     and not exists (select 1 from public.promo_views v where v.promo_id = p.id and v.user_id = auth.uid())
   order by p.sort desc, p.created_at desc limit 1
$$;
grant execute on function public.next_popup() to authenticated;

-- admin numbers per poster
create or replace function public.promo_stats()
returns table(promo_id uuid, seen integer, closed integer, rides integer, links integer)
language sql stable security definer set search_path = public as $$
  select promo_id, count(*)::int, count(*) filter (where action = 'closed')::int,
         count(*) filter (where action = 'ride')::int, count(*) filter (where action = 'link')::int
    from public.promo_views where public.is_admin() group by promo_id
$$;
grant execute on function public.promo_stats() to authenticated;

-- admins upload poster images to umdriveni/promos/
drop policy if exists "umd promos admin insert" on storage.objects;
create policy "umd promos admin insert" on storage.objects for insert
  with check (bucket_id = 'umdriveni' and (storage.foldername(name))[1] = 'promos' and public.is_admin());
drop policy if exists "umd promos admin delete" on storage.objects;
create policy "umd promos admin delete" on storage.objects for delete
  using (bucket_id = 'umdriveni' and (storage.foldername(name))[1] = 'promos' and public.is_admin());
