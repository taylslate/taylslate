-- ============================================================
-- 107: lock io_line_items.verified
--
-- A deal party could set verified through the Data API or the legacy
-- IO editor, then POST /api/deals/[id]/charge-episode. verified is the
-- delivery flag chargeForEpisode requires. Only service_role may change
-- it, and only the delivery path (deliverAndChargeLine) does.
--
-- 085 already revoked table-level UPDATE and granted column UPDATE,
-- including verified. This file revokes that column and re-grants the
-- 085 editor list without verified. Table INSERT stays. A trigger
-- rejects an authenticated or anon INSERT that sets verified true, and
-- restores the previous value on their UPDATE if a broader grant is
-- present. service_role, postgres, and supabase_admin are not touched
-- by the trigger. service_role keeps SELECT, INSERT, UPDATE, DELETE.
--
-- Do not re-apply 085 after this file. 085's grant list still names
-- verified and would put the column back.
--
-- NOT applied. Apply only after merge and Chris's OK. Paste this file
-- into the SQL Editor. Do not run it from the app, a seed script, or a
-- deploy hook.
--
-- Idempotent. Safe to re-run. No backfill. No new table.
--
-- The application already ignores client verified on insert and PATCH.
-- Until this file is applied, a direct Data API write can still set
-- the column. The IO route cannot.
--
-- Introspection (run after applying, read only):
--   select column_name, privilege_type
--     from information_schema.column_privileges
--    where table_schema = 'public'
--      and table_name = 'io_line_items'
--      and grantee = 'authenticated'
--      and column_name = 'verified';
--   Expected: no rows.
--   select tgname from pg_trigger
--    where tgname = 'io_line_items_lock_verified'
--      and tgrelid = 'public.io_line_items'::regclass
--      and not tgisinternal;
--   Expected: one row.
-- ============================================================

revoke update (verified) on table public.io_line_items from authenticated, anon, public;

revoke update, delete on table public.io_line_items from authenticated, anon, public;

-- LINE_FIELDS from app/api/deals/[id]/io/route.ts after verified was
-- removed, plus the columns 085 already granted except verified.
-- id, io_id, created_at, and the delivery-proof columns stay out.
grant update (
  format,
  spot_format,
  show_surface_id,
  post_date,
  guaranteed_downloads,
  show_name,
  placement,
  is_scripted,
  is_personal_experience,
  reader_type,
  content_type,
  pixel_required,
  gross_rate,
  gross_cpm,
  price_type,
  net_due,
  actual_post_date,
  actual_downloads,
  episode_url,
  ad_timestamp,
  make_good_triggered,
  make_good_reason
) on table public.io_line_items to authenticated;

grant select, insert, update, delete on table public.io_line_items to service_role;

create schema if not exists private;

create or replace function private.io_line_items_lock_verified()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' then
      if new.verified is true then
        raise exception 'verified insert rejected (42501)'
          using errcode = '42501';
      end if;
      new.verified := false;
    else
      new.verified := old.verified;
    end if;
  end if;
  return new;
end;
$$;

comment on function private.io_line_items_lock_verified() is
  'Keeps io_line_items.verified server-written. Authenticated and anon inserts cannot set it true. Their updates keep the stored value. service_role is unchanged.';

revoke all on function private.io_line_items_lock_verified() from public;
revoke all on function private.io_line_items_lock_verified() from anon;
revoke all on function private.io_line_items_lock_verified() from authenticated;

drop trigger if exists io_line_items_lock_verified on public.io_line_items;
create trigger io_line_items_lock_verified
  before insert or update on public.io_line_items
  for each row
  execute function private.io_line_items_lock_verified();
