# OPEN-CATALOG2: Audience range display

Date: 2026-12-01

PR #136 stored `audience_low` and `audience_high` on `open_catalog` and added `estimateAudienceRange`. Apple's iTunes Lookup API returns no review count, and Apple's terms forbid scraping `podcasts.apple.com`. This lane does not invent or scrape a count. It formats a range that is already stored, and leaves the existing audience label in place when the range is missing.

## What landed

- `formatAudienceRange` and `formatAudienceRangeOr` in `lib/catalog/format-audience-range.ts`
- Optional `audienceLow` / `audienceHigh` on discovery and plan display records
- Optional `audience_low` / `audience_high` copied from a show row only when the number is already a positive finite value
- Range text on the show roster, show search, conviction cards, discovery list, media plan, direct show search, and the outreach audience line
- Pricing still uses the single audience number. A missing range still shows that number, or `Unknown`, as before

`estimateAudienceRange` is not called. Open-catalog audience columns stay null. No migration. No screen change when both ends are null.

## Display

`5k–25k` for a span, `5k` when the ends match, `10k+` when only the low end is usable, `≤25k` when only the high end is usable. Anything else returns null.

Detail is in `docs/OPEN_CATALOG.md`.

## Handoff section

`docs/SENIOR_DEV_HANDOFF.md` is left untouched so this PR does not conflict with the parallel `YOUTUBE-LIVE2` edit. The section below is what should be appended after that PR lands.

### 2026-12-01 OPEN-CATALOG2

Audience ranges that are already stored now render on show, discovery, and plan surfaces. `formatAudienceRange` turns a positive span into compact text such as `5k–25k`, a single-sided low into `10k+`, and equal ends into one value. Null or invalid ends fall back to the existing audience number or `Unknown`. The helper does not call `estimateAudienceRange` and does not scrape Apple or any other source. Spot price and plan totals still use `audienceSize`. Open-catalog audience columns stay null. No migration.

## Not edited on purpose

- `lib/youtube/**` and `lib/enrichment/youtube.ts` (parallel `YOUTUBE-LIVE2` lane)
- `plans.ts`, `lib/stripe`, `lib/payouts`, `lib/billing`, `lib/airchecks`, and IO pricing math
- `docs/SENIOR_DEV_HANDOFF.md`
- No live migration, no database delete, no Vercel env change
