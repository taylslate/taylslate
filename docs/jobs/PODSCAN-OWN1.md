# PODSCAN-OWN1

> **2026-12-09.** Historical job record. Podscan was cancelled and purged in #163 and migration 109. Do not run it or treat it as a current data source. Audience and catalog data come from Apple (`apple_rss`) plus owner-entered data and seeds.


Taylslate stores no Podscan-sourced data beyond `podscan_id`. Reads that need the rest go through `lib/podscan/live.ts` (in-memory, 24 hour cap, bounded). Unknown stays unknown.

## Writes that stopped

- Discovery `persistCandidate` and direct-search show create no longer save Podscan audience, demographics, sponsors, description, art, categories, or contact. They still save `podscan_id`, the show name, and RSS, Apple, Spotify, or YouTube links. YouTube measurements and show-entered fields still save.
- `POST /api/shows/[id]/enrich` and `POST /api/shows/enrich-batch` save a missing RSS URL and, on a verified match, `podscan_id`. They do not save the Podscan payload. YouTube enrichment is unchanged.
- `POST /api/show-profile/lookup` returns `podscan_id` and nulls for the fields onboarding would save.
- Plan snapshots (`campaigns.scored_shows`) built from a Podscan podcast do not copy that payload. CPM math for the request still sees the live audience.

## Reads

`resolveAudienceSize` uses a claimed or self-reported number first, then a non-Podscan measurement already stored (YouTube, or a row that was never filled from Podscan), then a live Podscan value, else null. Tier pricing, the media plan, IO generation, and deal creation use that order. The pricing formula is unchanged. Lookups for a plan run a few at a time.

Airchecks no longer store a Podscan transcript. The lookup returns `transcript: null` and does not request the transcript. A line that already has our own transcript is left as it was.

## Not in this change

No migration. No update or delete of existing rows. `podscan_catalog`, the importer, and `lib/catalog` were not edited. `lib/stripe`, `lib/payouts`, `lib/billing`, and `plans.ts` were not edited.

IO generation and deal creation resolve audience before `spotPrice` and guaranteed downloads. A stored `audienceSize` of 0 on a Podscan show is not the price.
