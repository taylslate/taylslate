# Open catalog

Data from Podcast Index (podcastindex.org).

This catalog is built only from sources Taylslate can store:

- The Podcast Index public SQLite dump at `https://public.podcastindex.org/podcastindex_feeds.db.tgz`
- Each show's own RSS feed
- Targeted iTunes Lookup calls by Apple ID

Podcast Index Terms of Service v2.0 (effective October 4, 2026) allow any lawful use, including commercial use. They allow downloading, storing, and redistributing the public dumps, and building your own database from them. They forbid proxying the Podcast Index API and scraping that API for bulk data. This importer does not call the Podcast Index API and does not read an API key or secret.

The constant `PODCAST_INDEX_CREDIT` in `lib/catalog/credit.ts` is the attribution line. No screen was changed.

## Filters

A dump row is counted once, in this order:

1. Flagged duplicate (`duplicateOf` is set and not 0)
2. Dead (`dead` is null or not 0)
3. Not English (`en`, `en-...`, or `en_...`)
4. Episode count under 10
5. Newest episode older than 90 days, or missing
6. No category text in `category1` through `category10`

The dry run prints those counts and nothing else. `Kept` is the number `--confirm` must match.

## How to run

Dry run, counts only, no database connection:

```
npm run open-catalog:import -- --dump /path/to/podcastindex_feeds.db
```

If `--dump` is omitted, the script uses `.open-catalog/podcastindex_feeds.db` when that file is already there. Otherwise it downloads the public dump into `.open-catalog/` with user agent `TaylslateCatalog/1.0 (+https://www.taylslate.com)`. The download host rejects a generic user agent.

Write, only after migration 104 is applied and the dry-run `Kept` count is known:

```
npm run open-catalog:import -- --dump /path/to/podcastindex_feeds.db --commit --confirm=<Kept count>
```

`--commit` without `--confirm`, or with a different number, prints the counts and refuses. It does not open the database.

RSS enrichment, polite concurrency 4, 10 second timeout, private and loopback hosts refused:

```
npm run open-catalog:import -- --dump /path/to/podcastindex_feeds.db --rss
```

Apple Lookup, about 20 requests per minute, up to 50 ids per request:

```
npm run open-catalog:import -- --dump /path/to/podcastindex_feeds.db --apple
```

Checkpoint files live in `.open-catalog/` (or `--checkpoint`), mode 0600, and that folder is gitignored. `--fresh` drops the RSS and Apple checkpoint. A feed that times out is retried on the next run. A feed that was parsed, or that was refused as private, is not fetched again.

Text is stripped of U+0000 and lone surrogates before it is stored. Logs are counts plus a few fixed refusal lines. Any line containing `@` is dropped.

## What is stored

`public.open_catalog`, keyed by `podcast_index_id`. Migration `104_open_catalog.sql` is applied to production (checked Dec 5, 2026). The table had 0 rows before the Mac import.

From the dump: title, author, language, categories, feed URL, Apple ID, episode count, first and last episode dates.

From the show's RSS: owner email (`itunes:owner` / `itunes:email`), episodes per week over the last 90 days, and the last 20 episode titles and descriptions.

From iTunes Lookup: the `feedUrl` only, in `apple_feed_url`, plus `apple_fetched_at`. See the Apple section below.

Audience columns (`audience_low`, `audience_high`, `audience_confidence`) stay null. The estimator is not called from the importer, the UI, or pricing. A range that is already stored on a show is formatted for display. See Display below.

## Audience range

`estimateAudienceRange` in `lib/catalog/audience-range.ts` returns `{ low, high, confidence }` or null. It never returns one number.

Inputs are an integer review count from 1 to 10,000,000, a show age of at least 1 day, and a cadence label (`daily`, `multi_weekly`, `weekly`, `slower`). Anything missing, zero, fractional, or non-finite returns null.

The show age is turned into years, with a floor of 0.25 years so a brand new show does not explode. Reviews per year are multiplied by 40 and 400 to make the weekly low and high. Daily shows are divided by 7. Multi-weekly shows are divided by 3. Weekly and slower shows stay on that weekly band, so a slower show is not inflated. The ends are then rounded outward to a coarse step (50, 100, 1000, or 5000) so the range is not fake-precise. If rounding would collapse the range, the high end moves up one step.

Confidence is `high` only for a weekly show with at least 100 reviews and an age of at least 365 days. `medium` is at least 25 reviews and 180 days. Everything else that still returns a range is `low`.

`cadenceFromEpisodesPerWeek` maps a rate: 5 or more is daily, 2 or more is multi-weekly, 0.75 or more is weekly, and below that is slower.

## Display

`formatAudienceRange` in `lib/catalog/format-audience-range.ts` formats a range that is already stored. It does not call `estimateAudienceRange`. It does not scrape, and it does not fill a missing count.

A positive low and a higher positive high render as compact numbers with an en dash, such as `5k–25k`. Equal ends render as one value, such as `5k`. A low end alone renders as `10k+`. A high end alone renders as `≤25k`. Zero, negative, non-finite, and non-numeric ends are ignored. When both ends are missing or unusable, the function returns null and the screen keeps its existing single-number label or `Unknown`.

`formatAudienceRangeOr` is that same choice with the caller's existing label as the fallback.

Show, discovery, and plan reads copy `audience_low` / `audience_high` (or `audienceLow` / `audienceHigh`) only when the value is a positive finite number. The copy is display-only. Spot price, line total, and discovery totals still use the single `audience_size` / `audienceSize`. Direct show search adds `audienceLow` and `audienceHigh` to a result only when those ends exist, so a row with no range keeps the previous key list.

Open-catalog audience columns are still null. Nothing on these screens invents a range for them.

## Apple storage

Checked November 30, 2026.

The iTunes Search API page at `https://performance-partners.apple.com/search-api` says the API is for putting search fields on a site, and that an ID lookup creates mappings between your content library and the digital catalog. It says large sites should cache search and lookup requests. The stated limit is about 20 calls per minute, with heavier use pointed at the Enterprise Partner Feed. The legal section on that page covers promotional content (song and video previews, album art): use it only to promote that item, next to a store badge, and do not download or cache previews.

The Apple Media Services Terms at `https://www.apple.com/legal/internet-services/itunes/us/terms.html` say the Services and Content are for personal, noncommercial use, and forbid using software or an automated process to scrape, copy, or measure the Services or Content.

What this lane stores from Apple:

- The Apple ID on the row is `itunesId` from the Podcast Index dump, not a search of Apple.
- `--apple` calls `https://itunes.apple.com/lookup?id=<ids>&entity=podcast`. The only response field persisted is `feedUrl`, as a mapping cache in `apple_feed_url`. Artwork URLs, preview URLs, store URLs, prices, genres, descriptions, names, and rating fields are ignored even if present.

What this lane does not do: it does not scrape `apple.com` or `podcasts.apple.com`, and it does not call the private Apple Podcasts catalog API.

## Review counts

A lookup of Apple collection `201671138` on November 30, 2026 returned no `userRatingCount`, `averageUserRating`, or current-version rating keys. The documented Search API result keys do not include a podcast rating count.

The Enterprise Partner Feed is a separate partner download. Public descriptions say it carries store metadata. A developer who had EPF access wrote in 2013 that app `userRatingCount` was not in that feed. This lane did not find a current public EPF field list that includes Apple Podcasts rating counts, and it does not have EPF access.

Third-party products that show Apple Podcasts ratings describe collection from show pages or from an undocumented endpoint. The Media Services terms forbid scraping and automated measurement. This lane does not use those sources.

There is no clean terms-compliant review count in this lane. The audience columns stay null until one is approved.

## Contacts

`public.show_contacts` keeps RSS owner emails (`source = apple_rss` only). Podscan was cancelled and purged in #163 and migration 109 (applied). That migration dropped `podscan_id` and `podscan_catalog`, deleted `show_contacts` rows with `source = 'podscan'`, and limited the source check to `apple_rss`. Audience and catalog data come from Apple (`apple_rss`) plus owner-entered data and seeds. This importer stores `itunes:owner` email on `open_catalog.owner_email` and does not write `show_contacts`.

## Reading

Server-side reads go through `lib/catalog/read.ts` with the service role (`supabaseAdmin`). The select list is `podcast_index_id, apple_id, feed_url, title, author, categories, episode_count, last_episode_at, cadence_episodes_per_week, audience_low, audience_high, audience_confidence`. `owner_email` and `recent_episodes` are never selected.

Podscan was cancelled and purged in #163 and migration 109 (applied). The app does not read `PODSCAN_LIVE` or `PODSCAN_API_KEY`. Those vars are deleted from Vercel. `OPEN_CATALOG_READ=off` stops these reads. The catalog read defaults to on.

`authenticated` and `anon` still have no privileges on `public.open_catalog`. There is no policy, function, or view. The user-scoped Supabase client is not used for this table.

## Security

RLS is enabled. `service_role` has select, insert, update, and delete. `authenticated` and `anon` have no privileges. The app reads the table only on the server, with the service role, after the route has checked the session and ownership. There is no policy, function, or view. Emails are not logged. Database error text and row ids are not printed.
