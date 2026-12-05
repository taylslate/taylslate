# OPEN-CATALOG-CUTOVER

Move podcast discovery, plan show search, and show enrichment off live Podscan and onto `public.open_catalog`, so Podscan can be cancelled before the Dec 23 renewal. Podscan stays callable until `PODSCAN_LIVE=off` or the key is removed.

No migration was written or applied. No Vercel env change. No deploy.

## What shipped

- `podscanLiveEnabled()` is true only when `PODSCAN_API_KEY` is non-empty after trim and `PODSCAN_LIVE` is not `off`. Both `getPodscanClient` copies throw `PODSCAN_API_KEY is not set` when the switch is off. Both `getPodscanClientSafe` copies return null and log one fixed line the first time.
- `openCatalogReadEnabled()` is on unless `OPEN_CATALOG_READ=off`.
- `lib/catalog/read.ts` reads `public.open_catalog` with the service role. The select list omits `owner_email` and `recent_episodes`. Text search uses parameterized `ilike`. Categories use `overlaps` with the stored casing and a lowercase copy. Failures log an error code and return an empty list or null.
- `categoriesForInterests` maps the 10 selectable interests and the 7 removed interests to Podcast Index category names.
- Discovery runs the open catalog and, only when the Podscan switch is on, Podscan. A shared name keeps the open-catalog show. `DiscoveryResult.sources` includes `open_catalog`.
- `openCatalogRowToShow` builds `discovered-opencatalog-<id>` with `data_sources: ["open_catalog"]`, empty contact, and `audience_size: 0` unless both stored audience ends are positive.
- Plan search adds `catalog:<podcast_index_id>` hits with origin `taylslate`. Add reuses a `shows` row by Apple id or feed URL, otherwise inserts an owned open-catalog show. `podscan:` add returns 404 when the switch is off.
- Enrichment fills an empty `rss_url` and an empty `apple_id` from one catalog match. It does not overwrite. The batch skip reason stays `no_podscan_key` only when the catalog also misses.
- Copy that stays on screen after cutover no longer says Podscan: the plan search unavailable line, the plan estimate title and footnote, and the discovery Audience and CPM tooltips.

## Files

New:

- `lib/podscan/enabled.ts`, `lib/podscan/enabled.test.ts`
- `lib/catalog/flags.ts`, `lib/catalog/flags.test.ts`
- `lib/catalog/read.ts`, `lib/catalog/read.test.ts`
- `lib/catalog/interest-categories.ts`, `lib/catalog/interest-categories.test.ts`
- `lib/discovery/open-catalog-discovery.ts`, `lib/discovery/open-catalog-discovery.test.ts`
- `lib/podscan/no-key.test.ts`
- `docs/jobs/OPEN-CATALOG-CUTOVER.md`
- `docs/screenshots/OPEN-CATALOG-CUTOVER/`

Edited:

- `lib/podscan/client.ts`, `lib/podscan/client.test.ts`
- `lib/enrichment/podscan.ts` (`getPodscanClient` and `getPodscanClientSafe` only)
- `lib/discovery/discover-shows.ts`, `lib/discovery/discover-shows.test.ts`
- `lib/discovery/format-discovered-show.ts`, `lib/discovery/format-discovered-show.test.ts`
- `lib/discovery/direct-search.ts`, `lib/discovery/direct-search.test.ts`
- `lib/discovery/conviction-discovery.test.ts` (source count only, so `DiscoveryResult` still typechecks)
- `app/api/shows/[id]/enrich/route.ts`, `route.test.ts`
- `app/api/shows/enrich-batch/route.ts`, `route.test.ts`
- `app/api/campaigns/[id]/show-search/route.test.ts`
- `app/api/campaigns/[id]/show-search/add/route.test.ts`
- `app/api/show-profile/lookup/route.test.ts`
- `lib/catalog/boundary.test.ts`
- `app/(dashboard)/campaigns/[id]/plan/direct-show-search.tsx`, `.test.tsx`
- `app/(dashboard)/campaigns/[id]/plan/media-plan-builder.tsx`, `.test.tsx`
- `app/(dashboard)/campaigns/[id]/discovery-list.tsx`
- `docs/OPEN_CATALOG.md`, `docs/PODSCAN_DATA_POLICY.md`, `.env.example`, `docs/SENIOR_DEV_HANDOFF.md`

The show-search route handlers were not edited. They already call `searchShowsByName` and `addShowFromSearch`.

## Tests

`npx tsc --noEmit --incremental false` is clean.

`npx vitest run --maxWorkers=4`: 535 files, 4298 passed, 41 skipped.

`npx eslint --max-warnings 0` on the changed TypeScript files: 0 errors, 0 warnings.

`env -u PODSCAN_API_KEY npx next build`: compiled successfully (Next.js 16.1.6, exit 0).

The no-key test covers a deleted key, a dummy key with `PODSCAN_LIVE=off`, and the rollback path (key set, flag unset, Podscan mocked). The off cases do not request `podscan.fm`.

## Call sites on 3af5c68

| Caller | What replaced it | What is left |
| --- | --- | --- |
| `discoverFromPodscan` in `lib/discovery/discover-shows.ts` | `discoverFromOpenCatalog`, Podscan only when `podscanLiveEnabled()` | YouTube discovery |
| `loadPodscanByName` and `fetchPodscanPodcast` in `lib/discovery/direct-search.ts` | Title search and `catalog:` add | `podscan:` add while the switch is on |
| `POST /api/shows/[id]/enrich` podcast branch | Empty `rss_url` and `apple_id` from one catalog match | YouTube enrich, Rephonic stub |
| `POST /api/shows/enrich-batch` podcast branch | Catalog attempt before `no_podscan_key` | YouTube batch |
| `POST /api/show-profile/lookup` | Nothing. A missing client already returns `{ found: false }` | Onboarding still calls it |
| `lib/podscan/live.ts` | Nothing. A null client already returns null | File not edited. Unknown audience stays null |
| `lib/discovery/hydrate-demographics.ts` | Nothing. A null client skips the fetch | File not edited |
| `resolveAudienceSize` callers (`plan-audience`, `tier-portfolio`, IO PDF, deal create, generate IOs) | Nothing. They use the gated client | Files not edited |
| `lib/airchecks/podscan-transcript.ts` | Nothing | Reads `PODSCAN_API_KEY` itself and ignores `PODSCAN_LIVE` |
| `scripts/seed-from-podscan.ts`, `scripts/backfill-show-demographics.ts`, `scripts/backfill-show-sponsors.ts`, `scripts/verify-podscan-email-fill.ts`, `scripts/podscan-import.ts` | Nothing | Dead after cancel. Delete in a later lane |
| `lib/scoring/index.ts` `scoreShows` | Nothing | No caller on main. Dead after cancel. Delete in a later lane |

## Left alone

`lib/podscan/live.ts`, `lib/podscan/types.ts`, both `PodscanClient` classes, `lib/discovery/podscan-persist.ts`, `lib/discovery/hydrate-demographics.ts`, `lib/discovery/spot-cost.ts`, `lib/airchecks/**`, `lib/data/queries.ts`, `lib/data/types.ts`, `lib/relay/**`, `lib/podscan-import/**`, existing `lib/catalog/` modules other than `boundary.test.ts`, `scripts/**`, `supabase/migrations/**`, `app/privacy/**`, `app/onboarding/**`, billing, Stripe, payouts, and aircheck product code. No Podscan column, env name, or `shows.podscan_id` value was deleted. `estimateAudienceRange` is still uncalled. No request-time call to Podcast Index, Apple, or a feed.

## Open questions

- `app/privacy/page.tsx` still lists "Podscan: public podcast show data." STYLE-PITCH1 owns that page (held with PR #97). This lane did not edit it.
- Onboarding still says Podscan. `app/onboarding/show/audience/audience-form.tsx` ("Podscan estimate"), `app/onboarding/show/confirm/confirm-form.tsx` ("(Podscan estimate)"), and comments in `app/onboarding/show/welcome/welcome-form.tsx`. STYLE-ONBOARD1 and SOCIAL1 own that tree.
- `PODCAST_INDEX_CREDIT` is "Data from Podcast Index (podcastindex.org)". No screen renders it. Where the credit should sit is still open.
- Aircheck enclosure lookup in `lib/airchecks/podscan-transcript.ts` ignores `PODSCAN_LIVE` and returns a fixed error without `PODSCAN_API_KEY`. Airchecks then need `DEEPGRAM_API_KEY` or `OPENAI_API_KEY`.
- Dead after cancel, delete in a later lane: the scripts and `scoreShows` in the table above, plus the Podscan client modules once nothing imports them.
- Optional index, not a file. `pg_trgm` is not installed. Bounded `ilike` on about 100k to 230k rows is inside the 4 second timeout, and it will seq-scan. If search gets slow after the import, the text for `106_open_catalog_search_idx.sql` is:

```sql
create extension if not exists pg_trgm;
create index if not exists open_catalog_title_trgm_idx
  on public.open_catalog using gin (title gin_trgm_ops);
create index if not exists open_catalog_author_trgm_idx
  on public.open_catalog using gin (author gin_trgm_ops);
create index if not exists open_catalog_categories_gin_idx
  on public.open_catalog using gin (categories);
create index if not exists open_catalog_last_episode_at_idx
  on public.open_catalog (last_episode_at desc);
```

## Chris checklist

1. Run the Mac import (`OPEN-CATALOG-MAC.md`), confirm the row count.
2. After this PR merges and deploys, set `PODSCAN_LIVE=off` in Vercel (Preview first, then Production) and redeploy. Smoke test: a new campaign discovery, plan show search and add, enrich on one show, the onboarding lookup.
3. Confirm `DEEPGRAM_API_KEY` or `OPENAI_API_KEY` is set in Production. Without `PODSCAN_API_KEY` the aircheck enclosure lookup returns a fixed error, and airchecks only work through our own transcription key.
4. Remove `PODSCAN_API_KEY` from Vercel (all environments) and from local `.env.local`, redeploy, smoke test again.
5. Cancel Podscan before about Dec 23.
6. Rollback at any step before 4: delete `PODSCAN_LIVE`. After step 4: re-add the key and delete `PODSCAN_LIVE`.
