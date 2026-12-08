create extension if not exists pg_trgm with schema extensions;

create index if not exists open_catalog_title_trgm_idx
  on public.open_catalog using gin (title extensions.gin_trgm_ops);

create index if not exists open_catalog_author_trgm_idx
  on public.open_catalog using gin (author extensions.gin_trgm_ops);

create index if not exists open_catalog_categories_gin_idx
  on public.open_catalog using gin (categories);

create index if not exists open_catalog_last_episode_at_idx
  on public.open_catalog (last_episode_at desc);

create index if not exists open_catalog_feed_url_idx
  on public.open_catalog (feed_url)
  where feed_url is not null;
