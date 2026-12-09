-- Not applied. Apply only after the code PR is merged and deployed, and only when Chris names 109. Do not re-apply 085.
--
-- No new public table is added; no GRANT or RLS change; anon holds nothing in public and still holds nothing.
-- Dropped columns and the dropped podscan_catalog table take their grants with them.
-- private.show_edit_grant is replaced in place (CREATE OR REPLACE). Existing EXECUTE grants stay.
--
-- Expected on production as read on Dec 8, 2026:
--   1 outreach backfilled (show_id was null, podscan_id matched one shows row)
--   186 shows rows: audience_size, audience_purchase_power, and tier CPM keys cleared
--   90 shows rows: 'podscan' removed from data_sources, leaving {discovery}
--   4 seed rows (audience_size 25000, rate_card {}) untouched
--   14 YouTube flat_rate rows untouched
--   0 show_contacts rows deleted
--   podscan_catalog (0 rows) dropped
--
-- Read-only post-checks after apply:
--   select table_name from information_schema.tables
--    where table_schema = 'public' and table_name ilike '%podscan%';
--   select table_name, column_name from information_schema.columns
--    where table_schema = 'public' and column_name ilike '%podscan%';
--   select routine_schema, routine_name from information_schema.routines
--    where routine_name ilike '%podscan%';
--   All three return zero rows.
--   The comment on public.cleanup_test_data may still say Podscan. Leave it.
--   select count(*) from public.shows where 'podscan' = any(data_sources);  -- 0
--   The 4 seed rows still have audience_size 25000.
--   The 14 flat_rate rows still have their rate.

begin;

set local lock_timeout = '5s';

do $$
begin
  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'outreaches'
      and column_name = 'podscan_id'
  ) and exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'shows'
      and column_name = 'podscan_id'
  ) then
    update public.outreaches o
    set show_id = s.id
    from public.shows s
    where o.show_id is null
      and o.podscan_id is not null
      and s.podscan_id = o.podscan_id;
  end if;
end
$$;

update public.shows
set
  audience_size = null,
  audience_purchase_power = null,
  rate_card = coalesce(rate_card, '{}'::jsonb) - 'midroll_cpm' - 'preroll_cpm' - 'postroll_cpm'
where data_sources && array['discovery', 'podscan']::text[]
  and not (data_sources && array['seed', 'show_owner', 'onboarding', 'agent_import']::text[])
  and coalesce(is_claimed, false) = false
  and coalesce(ownership_status, 'unclaimed') = 'unclaimed'
  and min_buy is null
  and (
    audience_size is not null
    or audience_purchase_power is not null
    or rate_card ?| array['midroll_cpm', 'preroll_cpm', 'postroll_cpm']
  );

update public.shows
set data_sources = array_remove(data_sources, 'podscan')
where 'podscan' = any (data_sources);

drop trigger if exists show_profiles_guard_podscan_id on public.show_profiles;
drop function if exists private.show_profiles_guard_podscan_id();

create or replace function private.show_edit_grant(target_show uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    (select auth.uid()) is not null
    and (
      exists (
        select 1
        from public.shows as s
        join public.show_profiles as sp
          on sp.user_id = (select auth.uid())
        join auth.users as u
          on u.id = sp.user_id
        where s.id = target_show
          and 'show_owner' = any (s.data_sources)
          and s.slug is not null
          and lower(btrim(s.slug)) = lower('owner-' || sp.user_id::text)
          and u.email_confirmed_at is not null
          and u.email is not null
          and s.contact_email is not null
          and lower(btrim(s.contact_email)) = lower(btrim(u.email))
      )
      or exists (
        select 1
        from public.show_ownership_proofs as p
        where p.show_id = target_show
          and p.user_id = (select auth.uid())
          and p.status = 'verified'
      )
      or exists (
        select 1
        from public.deals as d
        join public.show_profiles as sp
          on sp.id = d.show_profile_id
         and sp.user_id = (select auth.uid())
        join public.outreaches as o
          on o.id = d.outreach_id
        join auth.users as u
          on u.id = sp.user_id
        join public.domain_events as ev
          on ev.actor_id = sp.user_id
         and ev.event_type in ('deal.created', 'io.show_signed', 'io.counter_accepted')
         and (
           (ev.entity_type = 'deal' and ev.entity_id = d.id)
           or (ev.entity_type = 'outreach' and ev.entity_id = o.id)
         )
        where d.show_id = target_show
          and d.status is distinct from 'cancelled'
          and o.response_status is distinct from 'declined'
          and (o.response_status = 'accepted' or d.show_signed_at is not null)
          and u.email_confirmed_at is not null
          and exists (
            select 1
            from public.show_contacts as sc
            where sc.source = 'apple_rss'
              and lower(btrim(sc.email)) = lower(btrim(o.sent_to_email))
              and sc.show_id = d.show_id
          )
      )
    );
$$;

delete from public.show_contacts where source = 'podscan';

alter table public.show_contacts drop constraint if exists show_contacts_source_check;
alter table public.show_contacts
  add constraint show_contacts_source_check check (source = 'apple_rss');

alter table public.show_contacts drop column if exists podscan_id;

create unique index if not exists show_contacts_show_source_email_key
  on public.show_contacts (show_id, source, email)
  where show_id is not null;

drop table if exists public.podscan_catalog;

alter table public.outreaches drop column if exists podscan_id;
alter table public.show_profiles drop column if exists podscan_id;
alter table public.shows drop column if exists podscan_id;

commit;
