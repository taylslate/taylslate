-- ============================================================
-- 108: deals.ad_type, brand statement sends, statement email opt-out
--
-- NOT applied. Chris names and applies it. Do not run this from the
-- app, a seed script, or a deploy hook. Do not re-apply 085. 085's
-- deals INSERT column list does not name ad_type, and this file does
-- not add ad_type to that list or to any client UPDATE grant.
--
-- ad_type is server-only. authenticated keeps its existing table
-- SELECT on deals. There is no new table for ad_type and no new RLS
-- policy on deals. deals RLS is unchanged.
--
-- This file also creates public.brand_statement_sends (the monthly
-- statement email ledger) and profiles.brand_statement_opt_out_at.
-- Each has its own grants. The ledger has RLS on and no policy.
-- The opt-out column is not added to any client UPDATE grant.
-- profiles still has table-level UPDATE for authenticated (020), so
-- a column revoke alone does not hold (same note as 072). A private
-- trigger keeps the column server-written. service_role is not
-- forced by that trigger.
--
-- Idempotent. Safe to re-run. No backfill. The ad_type default
-- covers every existing deals row.
--
-- Introspection (run after applying, read only):
--   select column_name, privilege_type
--     from information_schema.column_privileges
--    where table_schema = 'public'
--      and table_name = 'deals'
--      and grantee = 'authenticated'
--      and column_name = 'ad_type';
--   Expected: no rows.
--   select tgname from pg_trigger
--    where tgname = 'deals_lock_ad_type'
--      and tgrelid = 'public.deals'::regclass
--      and not tgisinternal;
--   Expected: one row.
--   select column_name, privilege_type
--     from information_schema.column_privileges
--    where table_schema = 'public'
--      and table_name = 'profiles'
--      and grantee = 'authenticated'
--      and column_name = 'brand_statement_opt_out_at';
--   Expected: no rows.
--   select tgname from pg_trigger
--    where tgname = 'profiles_lock_statement_opt_out'
--      and tgrelid = 'public.profiles'::regclass
--      and not tgisinternal;
--   Expected: one row.
--   select grantee, privilege_type
--     from information_schema.role_table_grants
--    where table_schema = 'public'
--      and table_name = 'brand_statement_sends'
--    order by grantee, privilege_type;
--   Expected grantee: service_role only
--   (select, insert, update, delete).
-- ============================================================

begin;

alter table public.deals
  add column if not exists ad_type text;

alter table public.deals
  alter column ad_type set default 'host_read';

alter table public.deals
  alter column ad_type set not null;

alter table public.deals
  drop constraint if exists deals_ad_type_check;

alter table public.deals
  add constraint deals_ad_type_check
  check (ad_type in ('host_read', 'package', 'impression'));

-- Server-only. Not added to the 085 INSERT list. No client UPDATE grant.
revoke insert (ad_type), update (ad_type) on table public.deals from authenticated, anon, public;

grant select, insert, update, delete on table public.deals to service_role;

create schema if not exists private;

create or replace function private.deals_lock_ad_type()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  sent boolean;
begin
  if tg_op = 'INSERT' then
    if current_user in ('authenticated', 'anon') then
      new.ad_type := 'host_read';
    end if;
    return new;
  end if;

  if new.ad_type is distinct from old.ad_type then
    select exists (
      select 1
        from public.insertion_orders io
       where io.deal_id = new.id
         and (
           io.sent_at is not null
           or io.status is distinct from 'draft'
         )
    ) into sent;

    if sent
       or new.docusign_envelope_id is not null
       or new.status is distinct from 'planning'
    then
      raise exception 'ad_type is frozen after the IO is sent'
        using errcode = 'check_violation';
    end if;
  end if;

  return new;
end;
$$;

comment on function private.deals_lock_ad_type() is
  'Keeps deals.ad_type server-written. Authenticated and anon inserts are forced to host_read. A change after the IO is sent, a DocuSign envelope exists, or the deal leaves planning is rejected for every role, including service_role.';

revoke all on function private.deals_lock_ad_type() from public;
revoke all on function private.deals_lock_ad_type() from anon;
revoke all on function private.deals_lock_ad_type() from authenticated;

drop trigger if exists deals_lock_ad_type on public.deals;
create trigger deals_lock_ad_type
  before insert or update of ad_type on public.deals
  for each row
  execute function private.deals_lock_ad_type();

-- Statement email opt-out. Column only. Not added to any client UPDATE grant.
alter table public.profiles
  add column if not exists brand_statement_opt_out_at timestamptz;

revoke update (brand_statement_opt_out_at) on table public.profiles from authenticated, anon, public;

create or replace function private.profiles_lock_statement_opt_out()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' then
      new.brand_statement_opt_out_at := null;
    else
      new.brand_statement_opt_out_at := old.brand_statement_opt_out_at;
    end if;
  end if;
  return new;
end;
$$;

comment on function private.profiles_lock_statement_opt_out() is
  'Keeps profiles.brand_statement_opt_out_at server-written. Authenticated and anon inserts store null. Their updates keep the stored value. service_role is unchanged.';

revoke all on function private.profiles_lock_statement_opt_out() from public;
revoke all on function private.profiles_lock_statement_opt_out() from anon;
revoke all on function private.profiles_lock_statement_opt_out() from authenticated;

drop trigger if exists profiles_lock_statement_opt_out on public.profiles;
create trigger profiles_lock_statement_opt_out
  before insert or update of brand_statement_opt_out_at on public.profiles
  for each row
  execute function private.profiles_lock_statement_opt_out();

-- One statement email attempt per buyer profile per UTC month.
create table if not exists public.brand_statement_sends (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null,
  period text not null,
  result text not null,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);

alter table public.brand_statement_sends
  add column if not exists profile_id uuid;
alter table public.brand_statement_sends
  add column if not exists period text;
alter table public.brand_statement_sends
  add column if not exists result text;
alter table public.brand_statement_sends
  add column if not exists created_at timestamptz default now();
alter table public.brand_statement_sends
  add column if not exists sent_at timestamptz;

alter table public.brand_statement_sends
  alter column profile_id set not null;
alter table public.brand_statement_sends
  alter column period set not null;
alter table public.brand_statement_sends
  alter column result set not null;
alter table public.brand_statement_sends
  alter column created_at set not null;
alter table public.brand_statement_sends
  alter column created_at set default now();

alter table public.brand_statement_sends
  drop constraint if exists brand_statement_sends_profile_id_fkey;
alter table public.brand_statement_sends
  add constraint brand_statement_sends_profile_id_fkey
  foreign key (profile_id) references public.profiles (id);

alter table public.brand_statement_sends
  drop constraint if exists brand_statement_sends_period_check;
alter table public.brand_statement_sends
  add constraint brand_statement_sends_period_check
  check (period ~ '^[0-9]{4}-[0-9]{2}$');

alter table public.brand_statement_sends
  drop constraint if exists brand_statement_sends_result_check;
alter table public.brand_statement_sends
  add constraint brand_statement_sends_result_check
  check (result in ('claimed', 'sent', 'failed'));

alter table public.brand_statement_sends
  drop constraint if exists brand_statement_sends_profile_period_key;
alter table public.brand_statement_sends
  add constraint brand_statement_sends_profile_period_key
  unique (profile_id, period);

comment on table public.brand_statement_sends is
  'One monthly statement email attempt per buyer profile and UTC month. service_role only.';

revoke all on table public.brand_statement_sends from public;
revoke all on table public.brand_statement_sends from anon;
revoke all on table public.brand_statement_sends from authenticated;
revoke all on table public.brand_statement_sends from service_role;
grant select, insert, update, delete on table public.brand_statement_sends to service_role;
revoke truncate, references, trigger on table public.brand_statement_sends from authenticated;
revoke truncate, references, trigger on table public.brand_statement_sends from service_role;

alter table public.brand_statement_sends enable row level security;

commit;
