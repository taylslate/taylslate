# NOAUD1: one audience-visibility helper

> **2026-12-09.** Historical job record. Podscan was cancelled and purged in #163 and migration 109. Do not run it or treat it as a current data source. Audience and catalog data come from Apple (`apple_rss`) plus owner-entered data and seeds.


Brand-facing audience fields now go through `lib/shows/audience-visibility.ts`. The answer for a brand is hidden. Show owners, approved roster agents, and internal admins still see their numbers. A deal on a show is not an owner grant.

No migration. No env change. No claim flow. The range switch ships off.

## What changed

`audienceForViewer` returns the object unchanged for an owner. For a brand it copies the object, nulls the size and range keys (snake and camel), nulls any other audience keys that are already present, and sets `audience_unmeasured` true. `audienceDisplay` and `audienceTotalDisplay` hide the label for a brand. `findAudienceLeaks` walks a JSON body and reports audience keys that still hold a non-null value.

`projectShows` and `projectShowsForViewer` take an optional `ownerIds` set. A full row that is not in that set keeps the rest of the row and loses the audience numbers. Omitting `ownerIds` fails closed and treats every full id as a brand. `audienceOwnerIdsForCaller` is the edit grant, plus approved roster ids, plus every id when `isShowsAdmin` is true. Deal ties stay in `fullShowIdsForCaller` and stay out of the owner set.

The six projectors pass `ownerIds`: `GET /api/shows`, `GET /api/shows/[id]`, both v1 show routes, the MCP list and get show tools, and direct search. The agent roster branch of `GET /api/shows` is unchanged and still returns the agent's own roster in full.

`toPublicShowFields`, `serializeShow`, and the show-search route build their null audience keys through the helper. The response shape is the same: keys present, values null, `audience_unmeasured` true. `openapi.ts` was not edited.

`GET /api/library/creators` no longer returns `subscriberCount` or `averageViews`. `videoCount` and `averageViewsLabel` stay. The search client already treats a missing `averageViews` as null (`asCount` of null or undefined) and still builds the card.

Published surfaces shown on the campaign page and the plan page go through `listPublishedSurfacesForViewer`. That wrapper calls the existing list and then nulls `audience_size` unless the viewer owns the catalog show. `listPublishedSurfacesForShows` is unchanged, so IO line building still reads the real surface audience when it turns an add-on into `guaranteed_downloads`.

Brand screens hide the figures:

- Conviction cards render no range. The page strips `audience_size`, `audience_low`, and `audience_high` from tiered shows and from the conviction universe after market signals have been computed.
- The market-signal pricing line keeps the per-spot dollar and drops the "at N downloads" suffix unless `audienceViewer` is `"owner"`. `loadMarketSignalsForShows` passes nothing, so it defaults to brand.
- The media plan Audience cell and Total impressions card say "Unmeasured". The CSV keeps the Audience header and writes an empty cell. Spot price, line total, blended CPM, and total spend stay on `audienceSize`.
- Direct show search says "Audience not yet known" when the display is hidden. Catalog, open-catalog, and Podscan hits also go through the helper before the route nulls them again.
- Legacy campaign detail drops Downloads, Avg Views, the expansion count, and Est. Impressions. Per Episode, CPM, and Total stay.
- The legacy discovery list drops the Audience size sort, and shows "Unmeasured" on the card and on Est. Impressions. Est. Spend stays.

## Owner and roster rule

Owner means a show edit grant, an approved `agent_show_relationships` row, or an internal admin (`isShowsAdmin`, the same check the show routes use). Those callers see `audience_size` and the stored range.

A brand or agency with a deal on the show still gets the full row for contact and rate card rules, with audience fields null and `audience_unmeasured` true. A brand with no tie gets the public allowlist, also null.

The agent role branch of `GET /api/shows` returns that agent's roster before the projector. It was left as it is.

## Switch hook

```ts
BRAND_AUDIENCE_RANGE_ENABLED = false

brandMayViewRange(show, enabled = BRAND_AUDIENCE_RANGE_ENABLED)
```

It returns true only when `enabled`, `show.claimed`, and `show.ownerEntered` are all true. While the flag is off it is false for every input. When it is true, `audienceForViewer` keeps `audience_low` / `audience_high` (and the camel forms) and still nulls the exact size. `audienceDisplay` then uses `formatAudienceRange`.

To turn it on later: set the flag, and pass `{ claimed, ownerEntered }` from a real claim record. Do not add the columns in this job. Do not send the exact number to a brand. `estimateAudienceRange` stays unused.

## Spots

| Spot | Old | New |
| --- | --- | --- |
| 1. Conviction cards | Range rendered from `audience_low` / `audience_high` | Hidden. Page strips those fields after signals load. |
| 2. Market signals | "at N downloads" on the CPM line | Suffix only for an owner. Per-spot dollars stay. |
| 3. Media plan | Audience column, CSV audience, total impressions | "Unmeasured", empty CSV cell, "Unmeasured" card. Prices unchanged. |
| 4. Direct show search | Range, then raw size, then "Audience not yet known" | Hidden uses "Audience not yet known". Route still nulls. Hits go through the helper. |
| 5. Campaign detail and discovery list | Downloads, views, impressions, audience sort | Those cells and the sort option are hidden. Prices stay. |
| 6. Library creators | `subscriberCount` and `averageViews` in the JSON | Omitted. `videoCount` stays. |
| 7. Full show rows | A deal brand received `audience_size` and the range | Deal brand gets nulls and `audience_unmeasured`. Owner and roster keep the numbers. |
| a. Published surfaces | `audience_size` shipped in page props | Brand viewer gets null. Owner keeps the number. Shared list function is not nulled. |
| b. Impression sums | Shown as totals | Treated as audience fields and hidden for a brand. |
| c. Direct search hits | Copied `audience_size` before the route nulled it | Built through the helper for a brand viewer. Route null stays. |

## Files

New: `lib/shows/audience-visibility.ts`, `lib/shows/audience-visibility.test.ts`, `docs/jobs/NOAUD1.md`, `docs/screenshots/NOAUD1/`.

Modified: `lib/shows/public-fields.ts`, `lib/api/v1/serializers.ts`, `lib/discovery/market-signals.ts`, `lib/discovery/direct-search.ts`, `lib/data/show-surfaces.ts`, `lib/mcp/tools.ts`, the show and v1 show routes, `app/api/library/creators/route.ts`, `app/api/campaigns/[id]/show-search/route.ts`, the campaign page, the plan page, conviction view, campaign detail, discovery list, media plan builder, direct show search, and `docs/SENIOR_DEV_HANDOFF.md` (append only). `app/(dashboard)/deals/new/page.tsx` was not modified. Its test was extended.

## Open questions

1. Flat-rate deals still cannot be saved without guaranteed downloads. The Guaranteed Downloads input is required with min 100. `lib/deals/create-input.ts` rejects a value below 1. `deals.guaranteed_downloads` is NOT NULL. Options for Chris: leave the gate, or a later job lets a flat-rate deal skip downloads and includes a migration. This job does not change the form, the server gate, or the column.

2. Spot price, line total, blended CPM, total spend, discovery Est. Spend, and legacy Per Episode are still computed from audience props on the client. Hiding the label does not remove those numbers from the props. A later job can price from server fields that are not audience counts (`perSpotCents`, `cpmUsedCents`, the rate card) and then stop shipping `audienceSize` to the browser.

## Remaining hits

These still mention an audience field and were left on purpose.

Owner surfaces: `app/(dashboard)/shows/shows-client.tsx`, `app/onboarding/show/*`, `app/(dashboard)/settings/show-surfaces/show-surfaces-form.tsx`, `components/shows/SurfaceEditor.tsx`, show enrich and import routes, `app/api/show-profile/*`. The owner enters or reviews their own number.

Pricing inputs: `lib/utils/pricing.ts`, `lib/discovery/plan-audience.ts`, `lib/discovery/spot-cost.ts`, `lib/discovery/load-market-signals.ts` (passes audience into recorded pricing, not into the download suffix), `app/api/campaigns/plan/generate-ios/route.ts`, `app/api/campaigns/deals/route.ts`, `app/(dashboard)/deals/[id]/page.tsx` (episode charge), `lib/shows/surfaces.ts` (`guaranteed_downloads` from a surface when an add-on becomes an IO line), scoring and discovery pool code, YouTube and Podscan clients.

Contract terms: `guaranteed_downloads` on deals, IO lines, `lib/pdf/io-generator.ts`, `app/(dashboard)/deals/[id]/io/page.tsx`.

Already null and left as specified: `lib/api/v1/openapi.ts`.

Outside this lane, not edited: `components/outreach/ShowListWithOutreach.tsx` and `components/outreach/ComposerModal.tsx` still copy `audience_size` into the draft request. `app/api/outreach/draft/route.ts` already sets `show_audience_size` null. `app/(dashboard)/shows/search/search-client.tsx` still parses `averageViews` and treats a missing value as null. The creators route no longer sends it.

Client price math that still reads audience props is the open question above: media plan builder, discovery list, and campaign detail.
