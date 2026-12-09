# OPEN-CATALOG1: Open show catalog

> **2026-12-09.** Historical job record. Podscan was cancelled and purged in #163 and migration 109. Do not run it or treat it as a current data source. Audience and catalog data come from Apple (`apple_rss`) plus owner-entered data and seeds.


Build Taylslate's show catalog from the Podcast Index public dump, each show's own RSS feed, and targeted iTunes Lookup calls. Podscan is not an input.

Data from Podcast Index (podcastindex.org).

## What landed

- `scripts/open-catalog/import.ts` and `npm run open-catalog:import`
- `lib/catalog/**` filter, dump reader, RSS fetch, Apple lookup, checkpoint, row builder, and `estimateAudienceRange`
- `supabase/migrations/104_open_catalog.sql` (file only, not applied)
- `docs/OPEN_CATALOG.md`
- `.gitignore` entry `/.open-catalog/`

No screen, style, or animation changed. `lib/discovery`, `lib/airchecks`, `lib/stripe`, `lib/payouts`, `lib/billing`, `plans.ts`, and the Podscan importer were not edited. No dependency was added. `node:sqlite`, built into Node 22, reads the dump.

## Migration number

Checked `origin/main` and every remote branch on November 30, 2026. The highest migration file present is 102. 103 is not in the repo. The job said 103 is already taken, so this lane skipped it and added 104. 098 is an unused gap and was not filled.

104 is not applied. Chris must name it before anyone pastes it into the Supabase SQL Editor.

## How to run

```
npm run open-catalog:import -- --dump /path/to/podcastindex_feeds.db
npm run open-catalog:import -- --dump /path/to/podcastindex_feeds.db --commit --confirm=<Kept count>
```

Add `--rss` or `--apple` for those steps. The default is a dry run. `--commit` does not open the database unless `--confirm` equals the kept count.

## Decisions

- Owner email stays on `open_catalog.owner_email`. `show_contacts` is Podscan-specific.
- Apple storage is the lookup `feedUrl` only. Rating counts are not stored. There is no terms-compliant public source for them in this lane.
- Audience range is exported and tested. It is not wired into the UI or pricing. Catalog audience columns stay null.

Detail is in `docs/OPEN_CATALOG.md`.
