# YOUTUBE-LIVE2

Date: 2026-12-01

Follow-up to PR #137. Live search already beat the stored library on kettlebells, sauna/cold plunge, and B2B SaaS. Three leaks remained: `regionCode=US` only biases `search.list`, product-brand channels sat next to creators, and `passesLiveSizeFloor` did not check upload recency.

## What changed

- `channels.list` for a live lookup requests `snippet,statistics`. Still 1 unit per 50 ids. Country, language, title, and description stay in the 24-hour process cache. They are not written to Postgres.
- Live discovery keeps `snippet.country` when it is in the brief's market. No named market means `US`. An explicit other code is dropped. A missing country stays when the text is English. The same country check drops a library row whose live snippet country is outside the market, and does not write that country back.
- `isLikelyBrandChannel` drops the searching brand's own channel, a storefront phrase or company-voice product channel with no creator-media signal, and a title ending in Inc, LLC, Official, Store, Shop, or Co. Podcasts, reviews, and creator lines stay. The phrase list is the header of `lib/youtube/brand-channel.ts`.
- Live discovery drops a channel whose newest known upload is older than 180 days. The date comes from the uploads playlist when that call returned one, otherwise from `search.list` `publishedAt`. A missing date does not drop the channel. The date is not stored.
- The search list and the channel page already render `OWN_SIGNAL_DISCLOSURE` next to Taylslate niche tags. `docs/YOUTUBE_DATA_POLICY.md` says that.

## Files

- `lib/youtube/country.ts`, `brand-channel.ts`, `recency.ts`, `live.ts`, and their tests
- `lib/enrichment/youtube.ts`
- `lib/discovery/discover-shows.ts`, `lib/discovery/conviction-discovery.ts`
- `lib/youtube-library/read.ts`
- `docs/YOUTUBE_DATA_POLICY.md`
- `docs/SENIOR_DEV_HANDOFF.md`

## Not edited on purpose

- `plans.ts`, `lib/stripe`, `lib/payouts`, `lib/billing`, `lib/airchecks`
- No migration, no live database write, no Vercel env change
- No screen, style, or animation change
- `passesLiveSizeFloor` is still the video-count and views-per-video floor. Recency is the separate live-search check, because the size floor does not have an upload date and this change does not add a playlist call per library row
