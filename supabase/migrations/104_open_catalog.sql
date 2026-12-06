-- ============================================================
-- 104: open catalog from Podcast Index
--
-- NOT APPLIED. Chris must name this file before it is pasted.
-- Do not run this from the app, a seed script, or a deploy hook.
-- Paste it into the Supabase SQL Editor only after Chris names it.
--
-- One internal table for Taylslate's own show catalog.
-- Rows come from the Podcast Index public dump, each show's
-- own RSS feed, and an iTunes Lookup mapping cache.
-- Nothing here is copied from Podscan.
-- Data from Podcast Index (podcastindex.org).
--
-- service_role only. The app does not read this table yet,
-- so authenticated and anon get no privileges. RLS is on.
-- No policy. No function. No view.
-- Idempotent. Safe to re-run.
--
-- Introspection (run after applying, read only):
--   select c.relname, c.relrowsecurity
--     from pg_class c
--     join pg_namespace n on n.oid = c.relnamespace
--    where n.nspname = 'public'
--      and c.relname = 'open_catalog';
--   Expected: one row, relrowsecurity true.
--   select count(*) from pg_policies
--    where schemaname = 'public' and tablename = 'open_catalog';
--   Expected: 0.
--   select grantee, privilege_type
--     from information_schema.role_table_grants
--    where table_schema = 'public' and table_name = 'open_catalog'
--    order by grantee, privilege_type;
--   Expected grantee: service_role only, for SELECT, INSERT,
--   UPDATE, and DELETE.
-- ============================================================

create table if not exists public.open_catalog (
  podcast_index_id bigint primary key,
  apple_id text,
  feed_url text,
  apple_feed_url text,
  title text not null,
  author text,
  language text,
  categories text[] not null default '{}',
  episode_count integer,
  first_episode_at timestamptz,
  last_episode_at timestamptz,
  cadence_episodes_per_week numeric,
  owner_email text,
  recent_episodes jsonb,
  audience_low integer,
  audience_high integer,
  audience_confidence text,
  source text not null default 'podcast_index',
  fetched_at timestamptz not null default now(),
  rss_fetched_at timestamptz,
  apple_fetched_at timestamptz,
  imported_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.open_catalog add column if not exists podcast_index_id bigint;
alter table public.open_catalog add column if not exists apple_id text;
alter table public.open_catalog add column if not exists feed_url text;
alter table public.open_catalog add column if not exists apple_feed_url text;
alter table public.open_catalog add column if not exists title text;
alter table public.open_catalog add column if not exists author text;
alter table public.open_catalog add column if not exists language text;
alter table public.open_catalog add column if not exists categories text[] default '{}';
alter table public.open_catalog add column if not exists episode_count integer;
alter table public.open_catalog add column if not exists first_episode_at timestamptz;
alter table public.open_catalog add column if not exists last_episode_at timestamptz;
alter table public.open_catalog add column if not exists cadence_episodes_per_week numeric;
alter table public.open_catalog add column if not exists owner_email text;
alter table public.open_catalog add column if not exists recent_episodes jsonb;
alter table public.open_catalog add column if not exists audience_low integer;
alter table public.open_catalog add column if not exists audience_high integer;
alter table public.open_catalog add column if not exists audience_confidence text;
alter table public.open_catalog add column if not exists source text default 'podcast_index';
alter table public.open_catalog add column if not exists fetched_at timestamptz default now();
alter table public.open_catalog add column if not exists rss_fetched_at timestamptz;
alter table public.open_catalog add column if not exists apple_fetched_at timestamptz;
alter table public.open_catalog add column if not exists imported_at timestamptz default now();
alter table public.open_catalog add column if not exists updated_at timestamptz default now();

alter table public.open_catalog alter column title set not null;
alter table public.open_catalog alter column categories set not null;
alter table public.open_catalog alter column categories set default '{}';
alter table public.open_catalog alter column source set not null;
alter table public.open_catalog alter column source set default 'podcast_index';
alter table public.open_catalog alter column fetched_at set not null;
alter table public.open_catalog alter column fetched_at set default now();
alter table public.open_catalog alter column imported_at set not null;
alter table public.open_catalog alter column imported_at set default now();
alter table public.open_catalog alter column updated_at set not null;
alter table public.open_catalog alter column updated_at set default now();

alter table public.open_catalog drop constraint if exists open_catalog_podcast_index_id_check;
alter table public.open_catalog
  add constraint open_catalog_podcast_index_id_check
  check (podcast_index_id > 0);

alter table public.open_catalog drop constraint if exists open_catalog_apple_id_check;
alter table public.open_catalog
  add constraint open_catalog_apple_id_check
  check (apple_id is null or apple_id ~ '^[0-9]+$');

alter table public.open_catalog drop constraint if exists open_catalog_source_check;
alter table public.open_catalog
  add constraint open_catalog_source_check
  check (source = 'podcast_index');

alter table public.open_catalog drop constraint if exists open_catalog_episode_count_check;
alter table public.open_catalog
  add constraint open_catalog_episode_count_check
  check (episode_count is null or episode_count >= 0);

alter table public.open_catalog drop constraint if exists open_catalog_cadence_check;
alter table public.open_catalog
  add constraint open_catalog_cadence_check
  check (
    cadence_episodes_per_week is null
    or (cadence_episodes_per_week >= 0 and cadence_episodes_per_week < 10000)
  );

alter table public.open_catalog drop constraint if exists open_catalog_owner_email_check;
alter table public.open_catalog
  add constraint open_catalog_owner_email_check
  check (
    owner_email is null
    or (
      owner_email = lower(btrim(owner_email))
      and length(owner_email) <= 254
      and position('@' in owner_email) > 1
    )
  );

alter table public.open_catalog drop constraint if exists open_catalog_recent_episodes_check;
alter table public.open_catalog
  add constraint open_catalog_recent_episodes_check
  check (
    recent_episodes is null
    or (
      jsonb_typeof(recent_episodes) = 'array'
      and jsonb_array_length(recent_episodes) <= 20
    )
  );

alter table public.open_catalog drop constraint if exists open_catalog_audience_check;
alter table public.open_catalog
  add constraint open_catalog_audience_check
  check (
    (
      audience_low is null
      and audience_high is null
      and audience_confidence is null
    )
    or (
      audience_low is not null
      and audience_high is not null
      and audience_low >= 0
      and audience_high > audience_low
      and audience_confidence in ('low', 'medium', 'high')
    )
  );

create index if not exists open_catalog_apple_id_idx
  on public.open_catalog (apple_id)
  where apple_id is not null;

comment on table public.open_catalog is
  'Data from Podcast Index (podcastindex.org). service_role only. Not readable by brands.';
comment on column public.open_catalog.owner_email is
  'RSS itunes:owner email. service_role only. Do not log it.';
comment on column public.open_catalog.apple_feed_url is
  'Cached feed URL from an iTunes Lookup id mapping. Not artwork or preview media.';
comment on column public.open_catalog.audience_low is
  'Low end of a per-episode audience range. Null until a terms-compliant review count exists. Not a download count.';
comment on column public.open_catalog.audience_high is
  'High end of a per-episode audience range. Null until a terms-compliant review count exists. Not a download count.';
comment on column public.open_catalog.recent_episodes is
  'Last 20 episode titles and descriptions read from the show RSS feed.';

-- -------------------- grants (before RLS) --------------------

revoke all on table public.open_catalog from public;
revoke all on table public.open_catalog from anon;
revoke all on table public.open_catalog from authenticated;
revoke all on table public.open_catalog from service_role;
grant select, insert, update, delete on table public.open_catalog to service_role;
revoke truncate, references, trigger on table public.open_catalog from authenticated;
revoke truncate, references, trigger on table public.open_catalog from anon;
revoke truncate, references, trigger on table public.open_catalog from public;

-- -------------------- RLS --------------------

alter table public.open_catalog enable row level security;

-- No policies. service_role bypasses RLS on Supabase.
-- anon and authenticated have no grant and no policy.
