-- Umdriveni migration 7: card payments through Yoco Checkout.
-- Card riders pay the final fare in the app when the trip ends; Yoco's webhook marks the ride paid.

alter table public.rides add column if not exists pay_status text not null default 'unpaid';
alter table public.rides add column if not exists paid_at timestamptz;
alter table public.rides add column if not exists paid_amount numeric;
alter table public.rides add column if not exists yoco_checkout_id text;
do $$ begin
  alter table public.rides add constraint rides_pay_status_chk check (pay_status in ('unpaid','pending','paid'));
exception when duplicate_object then null; end $$;
create index if not exists rides_yoco_checkout_idx on public.rides (yoco_checkout_id);

-- server-only values (Yoco webhook secret). RLS on, no policies: only the service role can read or write.
create table if not exists public.payment_config (name text primary key, value text not null, updated_at timestamptz not null default now());
alter table public.payment_config enable row level security;
revoke all on public.payment_config from anon, authenticated;

-- is Yoco connected? (true/false only, never the secret)
create or replace function public.yoco_connected() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.payment_config where name = 'yoco_webhook_secret')
$$;
grant execute on function public.yoco_connected() to authenticated;

-- only cash or card
create or replace function public.check_payment_method() returns trigger language plpgsql as $$
begin
  if new.payment_method not in ('cash','card') then raise exception 'Choose cash or card'; end if;
  return new;
end $$;
drop trigger if exists rides_payment_method_chk on public.rides;
create trigger rides_payment_method_chk before insert or update of payment_method on public.rides
  for each row execute function public.check_payment_method();

-- riders can't mark their own ride paid: payment columns only change through the service role (edge functions)
create or replace function public.protect_payment_cols() returns trigger language plpgsql as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' and current_user not in ('postgres','supabase_admin') and
     (new.pay_status is distinct from old.pay_status or new.paid_at is distinct from old.paid_at or
      new.paid_amount is distinct from old.paid_amount or new.yoco_checkout_id is distinct from old.yoco_checkout_id) then
    raise exception 'Payment details can only be changed by the payment system';
  end if;
  return new;
end $$;
drop trigger if exists rides_protect_payment on public.rides;
create trigger rides_protect_payment before update on public.rides
  for each row execute function public.protect_payment_cols();
