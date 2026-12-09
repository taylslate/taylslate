# PODSCAN-PURGE

> **2026-12-09.** Historical job record. Podscan was cancelled and purged in #163 and migration 109. Do not run it or treat it as a current data source. Audience and catalog data come from Apple (`apple_rss`) plus owner-entered data and seeds.


Podscan was cancelled on Dec 8, 2026. This job removes the remaining code shell, the stored derived numbers, and the `podscan_id` columns.

## What was removed

- `archive/podscan/` and `lib/podscan/`
- `docs/podscan-api.md`
- Live imports, env reads (`PODSCAN_API_KEY`, `PODSCAN_LIVE`), and the Podscan-to-Show converter
- `lib/podscan-import/feed.ts` moved to `lib/owner-email/feed.ts` (the RSS owner-email helper). That is the only rename.

## Migration 109

File: `supabase/migrations/109_podscan_purge.sql`. Written only. Not applied.

Apply order: merge the PR, wait for the Vercel deploy (the new code no longer selects `podscan_id`), then Chris names 109 and it is applied. Applying first would break the old code that still selects `podscan_id`. Applying through the Supabase MCP records a timestamp version row that the later migration-history reconciliation must fold in.

Do not re-apply 085.

No new public table is added; no GRANT or RLS change; anon holds nothing in public and still holds nothing.

## Expected row counts (prod read Dec 8, 2026)

- 186 shows nulled (audience, purchase power, tier CPM keys)
- 90 `data_sources` arrays lose `podscan` and stay `{discovery}`
- 1 outreach backfilled
- 4 seed rows and 14 YouTube `flat_rate` rows untouched
- 0 `show_contacts` rows deleted
- 0 `podscan_catalog` rows (table dropped)

## Decisions

1. The 11 discovery rows with an audience and no `podscan_id` are treated as derived and cleared. Descriptions, images, categories, network, and contact fields stay.
2. Network, contact, RSS, and ad formats stay on the podcast rows.
3. Cleared rate cards become `{}`. `price_type` stays `cpm`. Those shows price as a quote until a show or operator enters a rate.
4. `show_contacts` stays. It loses `podscan_id` and gains a unique index on `(show_id, source, email)`.
5. Outreaches lose `unique (campaign_id, show_id, podscan_id)` with no replacement.
6. Brand viewers still do not see audience numbers. "Downloads not shared yet" replaces "Unmeasured" on the discovery list, media plan, and conviction view.
