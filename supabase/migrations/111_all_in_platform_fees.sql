-- Migration 111 — all-in brand platform fees and Free default 0.07.
-- Not applied. Apply only after the code PR is merged and deployed, and only when Chris names 111.
--
-- Idempotent. Safe to paste again after a partial run.
-- Does not rewrite historical payments.platform_fee_percentage_at_charge snapshots.
--
-- profiles.platform_fee_percentage currently defaults to 0.10 (migrations 015 and 023).
-- Migration 072's insert trigger also accepts only 0.10 for a non-service insert.
-- This file moves both to 0.07 and backfills public-plan rows that still hold the
-- previous locked card rates.

alter table public.profiles
  alter column platform_fee_percentage set default 0.07;

create or replace function public.protect_profiles_money_columns()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
declare
  claims text;
  jwt_role text;
  allowed boolean;
begin
  allowed := current_user in ('service_role', 'postgres', 'supabase_admin');

  if not allowed then
    claims := nullif(current_setting('request.jwt.claims', true), '');
    if claims is not null and left(btrim(claims), 1) = '{' then
      jwt_role := claims::json ->> 'role';
    end if;
    if jwt_role = 'service_role' or auth.role() = 'service_role' then
      allowed := true;
    end if;
  end if;

  if tg_op = 'INSERT' then
    if allowed then
      return new;
    end if;
    if new.tier is distinct from 'free'
       or new.role is null
       or new.role not in ('brand', 'show')
       or (
         new.platform_fee_percentage is not null
         and new.platform_fee_percentage is distinct from 0.07
       )
       or (new.plan is not null and new.plan is distinct from 'pay_as_you_go')
       or (
         new.subscription_status is not null
         and new.subscription_status is distinct from 'none'
       )
       or new.stripe_customer_id is not null
       or new.stripe_subscription_id is not null
       or new.stripe_connect_account_id is not null
       or (new.seat_count is not null and new.seat_count is distinct from 1)
       or (
         new.campaigns_this_month is not null
         and new.campaigns_this_month is distinct from 0
       )
    then
      raise exception 'profile insert rejected'
        using errcode = '42501';
    end if;
    return new;
  end if;

  if not allowed and (
    new.platform_fee_percentage is distinct from old.platform_fee_percentage
    or new.plan is distinct from old.plan
    or new.subscription_status is distinct from old.subscription_status
    or new.stripe_customer_id is distinct from old.stripe_customer_id
    or new.stripe_subscription_id is distinct from old.stripe_subscription_id
    or new.stripe_connect_account_id is distinct from old.stripe_connect_account_id
    or new.role is distinct from old.role
    or new.tier is distinct from old.tier
    or new.seat_count is distinct from old.seat_count
    or new.campaigns_this_month is distinct from old.campaigns_this_month
  ) then
    raise exception 'locked profile column rejected'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

comment on function public.protect_profiles_money_columns() is
  'Rejects locked profiles column changes from any role other than service_role or a migration role.';

revoke all on function public.protect_profiles_money_columns() from public;
grant execute on function public.protect_profiles_money_columns() to authenticated;
grant execute on function public.protect_profiles_money_columns() to service_role;

drop trigger if exists profiles_protect_money_columns on public.profiles;
create trigger profiles_protect_money_columns
  before insert or update on public.profiles
  for each row
  execute function public.protect_profiles_money_columns();

update public.profiles
   set platform_fee_percentage = 0.07
 where plan = 'pay_as_you_go'
   and platform_fee_percentage = 0.10;

update public.profiles
   set platform_fee_percentage = 0.05
 where plan = 'starter'
   and platform_fee_percentage = 0.08;

update public.profiles
   set platform_fee_percentage = 0.04
 where plan = 'operator'
   and platform_fee_percentage = 0.06;
