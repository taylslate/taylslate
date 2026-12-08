-- ============================================================
-- 105: social handles on show surfaces, Facebook surface type,
--      link-based delivery proof on IO line items
--
-- APPLIED LIVE to ldtmhafewfifdizgfrnn on 2026-12-05 on Chris's
-- approval. Never re-run from the app, a seed script, or a deploy
-- hook. Idempotent if it is ever pasted again.
--
-- show_surfaces
--   + handle text (optional, 1 to 100 chars, no whitespace, <, >, ")
--   + profile_url text (optional, https only, max 500 chars)
--   + 'facebook' added to show_surfaces_type_check
--   A brand sees handle and profile_url only after the deal is
--   signed by both sides. That rule is enforced in server code that
--   reads with service_role. This file closes the Data API path:
--   authenticated loses table-level SELECT on show_surfaces and gets
--   column SELECT on every column except handle and profile_url
--   (same pattern as migration 102). INSERT, UPDATE, DELETE, the
--   three policies, and RLS are unchanged. anon keeps nothing.
--
-- io_line_items
--   + delivery_proof_url text (optional, https only, max 500 chars)
--   + delivery_proof_submitted_at timestamptz
--   Only the server writes these, with service_role, after a party
--   check. authenticated gets no UPDATE on them (migration 085 column
--   grants are not extended). Because authenticated keeps table-level
--   INSERT, a BEFORE INSERT OR UPDATE trigger clears them on insert
--   and keeps the old values on update for authenticated and anon.
--
-- No backfill. Both tables were empty when this was applied.
--
-- Introspection (read only):
--   select table_name, column_name, data_type, is_nullable
--     from information_schema.columns
--    where table_schema = 'public'
--      and table_name in ('show_surfaces', 'io_line_items')
--      and column_name in ('handle', 'profile_url',
--                          'delivery_proof_url', 'delivery_proof_submitted_at');
--   select conrelid::regclass, conname, pg_get_constraintdef(oid)
--     from pg_constraint
--    where conrelid in ('public.show_surfaces'::regclass, 'public.io_line_items'::regclass)
--      and conname in ('show_surfaces_type_check', 'show_surfaces_handle_check',
--                      'show_surfaces_profile_url_check',
--                      'io_line_items_delivery_proof_url_check');
--   select has_column_privilege('authenticated', 'public.show_surfaces', 'handle', 'SELECT'),
--          has_column_privilege('authenticated', 'public.show_surfaces', 'profile_url', 'SELECT'),
--          has_column_privilege('authenticated', 'public.show_surfaces', 'price', 'SELECT'),
--          has_column_privilege('authenticated', 'public.io_line_items', 'delivery_proof_url', 'UPDATE'),
--          has_column_privilege('service_role', 'public.io_line_items', 'delivery_proof_url', 'UPDATE');
--   Expected: false, false, true, false, true.
--   select tgname, tgenabled from pg_trigger
--    where tgrelid = 'public.io_line_items'::regclass and not tgisinternal;
--   Expected: io_line_items_strip_delivery_proof and
--   reject_client_write_on_docusign_deal.
--   select relname, relrowsecurity from pg_class
--    where oid in ('public.show_surfaces'::regclass, 'public.io_line_items'::regclass);
--   Expected: both true.
-- ============================================================

-- show_surfaces: new columns
alter table public.show_surfaces add column if not exists handle text;
alter table public.show_surfaces add column if not exists profile_url text;

alter table public.show_surfaces drop constraint if exists show_surfaces_handle_check;
alter table public.show_surfaces
  add constraint show_surfaces_handle_check
  check (
    handle is null
    or (char_length(handle) between 1 and 100 and handle !~ '[[:space:]<>"]')
  );

alter table public.show_surfaces drop constraint if exists show_surfaces_profile_url_check;
alter table public.show_surfaces
  add constraint show_surfaces_profile_url_check
  check (
    profile_url is null
    or (char_length(profile_url) <= 500 and profile_url ~ '^https://[^[:space:]<>"]+$')
  );

-- show_surfaces: add 'facebook' to the type list (044 list plus one)
alter table public.show_surfaces drop constraint if exists show_surfaces_type_check;
alter table public.show_surfaces
  add constraint show_surfaces_type_check
  check (type in (
    'newsletter', 'instagram', 'tiktok', 'reels', 'shorts', 'x',
    'linkedin', 'patreon', 'discord', 'community', 'live_event',
    'bonus_episode', 'facebook'
  ));

-- io_line_items: new columns
alter table public.io_line_items add column if not exists delivery_proof_url text;
alter table public.io_line_items add column if not exists delivery_proof_submitted_at timestamptz;

alter table public.io_line_items drop constraint if exists io_line_items_delivery_proof_url_check;
alter table public.io_line_items
  add constraint io_line_items_delivery_proof_url_check
  check (
    delivery_proof_url is null
    or (char_length(delivery_proof_url) <= 500 and delivery_proof_url ~ '^https://[^[:space:]<>"]+$')
  );

-- show_surfaces: grants. anon has nothing. service_role has everything.
-- authenticated keeps INSERT, UPDATE, DELETE, and reads every column
-- except handle and profile_url (those come only from server code).
alter table public.show_surfaces enable row level security;

revoke all privileges on table public.show_surfaces from anon;
revoke all privileges on table public.show_surfaces from public;

grant select, insert, update, delete on public.show_surfaces to service_role;

revoke select on table public.show_surfaces from authenticated;
grant insert, update, delete on public.show_surfaces to authenticated;
grant select (
  id, show_id, owner_user_id, type, audience_size, format, min_buy,
  creative_constraints, lead_time_days, posting_owner, price, notes,
  published, created_at, updated_at
) on public.show_surfaces to authenticated;

-- io_line_items: re-assert service_role. No new grant to authenticated:
-- it keeps table SELECT and INSERT, and the 085 column UPDATE list does
-- not include the two proof columns.
grant select, insert, update, delete on public.io_line_items to service_role;

-- io_line_items: block user writes of the proof columns
create schema if not exists private;

create or replace function private.io_line_items_strip_delivery_proof()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' then
      new.delivery_proof_url := null;
      new.delivery_proof_submitted_at := null;
    else
      new.delivery_proof_url := old.delivery_proof_url;
      new.delivery_proof_submitted_at := old.delivery_proof_submitted_at;
    end if;
  end if;
  return new;
end;
$$;

comment on function private.io_line_items_strip_delivery_proof() is
  'Keeps delivery_proof_url and delivery_proof_submitted_at server-written: clears them on user insert, keeps old values on user update.';

revoke all on function private.io_line_items_strip_delivery_proof() from public;
revoke all on function private.io_line_items_strip_delivery_proof() from anon;
revoke all on function private.io_line_items_strip_delivery_proof() from authenticated;

drop trigger if exists io_line_items_strip_delivery_proof on public.io_line_items;
create trigger io_line_items_strip_delivery_proof
  before insert or update on public.io_line_items
  for each row
  execute function private.io_line_items_strip_delivery_proof();
