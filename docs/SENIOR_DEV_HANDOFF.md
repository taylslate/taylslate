# Senior dev handoff

> **2026-12-09.** Sections below that tell you to run a Podscan import, set `PODSCAN_API_KEY` or `PODSCAN_LIVE`, or treat migration 109 as unapplied are historical. Podscan was cancelled and purged in #163 and migration 109 (applied). `PODSCAN_API_KEY` and `PODSCAN_LIVE` are deleted from Vercel. Do not run those steps. The sweep note is at the end of this file.

## MARKETING SITE POLISH (2026-12-29)

Public marketing polish, approved 2026-12-28. No pricing, fee, Stripe, auth-flow, API, migration, or signed-in app change. The share card is the approved Ink & Gold PNG.

1. `/pricing` is a permanent redirect to `/#pricing`. `proxy.ts` lets that path through while signed out. `next.config.ts` also declares the redirect.
2. `/privacy` labels the Google permissions URL "Google Account permissions". Legal links use `break-words` and `overflow-wrap: anywhere`.
3. The homepage sample dashboard stacks the portfolio header on small screens. Audience fit is 78, 71, and 66 on the three sample shows.
4. Unknown paths render `app/not-found.tsx` while signed out. Known app prefixes still redirect to `/login`. `/api/*` stays reachable so handlers can return 401.
5. Home, `/for-shows`, `/memberships`, `/terms`, and `/privacy` share the marketing nav. Auth pages keep the wordmark only. The footer lists For shows, Pricing, Memberships, Terms, and Privacy.
6. Login and signup inputs use `--ts-ink-muted-on-paper` borders and 16px text below the `sm` breakpoint.
7. Nav and footer links have 44px hit areas. The audience toggle is 13px with 44px buttons. The sticky mobile header is two rows with unwrapped labels.
8. Legal body text is 16px.
9. The Google deletion paragraph states each retention rule once. "How the product applies that line" is now "How we use that data". Closing legal sentences are "Read the Terms of Service." and "Read the Privacy Policy." Limited Use wording is unchanged.
10. `/for-shows` headline spells out insertion order. The page title has no stray period before `| Taylslate`.
11. The product-shot caption is "Sample dashboard. Show names, scores, and prices are sample data, not a live campaign." Signup says "Brands book host-read podcast ads. Shows get paid when the read runs."
12. Memberships service cards are 3+2 on desktop. Preview boxes align to the bottom of each card. The Recent result band uses the same 64/80px padding as the other sections.
13. Primary and secondary buttons have a pressed state. Membership FAQ questions change color on hover.
14. `app/manifest.ts` serves `/manifest.webmanifest` with Ink & Gold theme colors and the existing icons. The proxy leaves that path public.

`proxy.test.ts` covers the new public paths, the 404 fallthrough, and the protected-route login redirects.

## OG / TWITTER SHARE CARD (2026-12-28)

The generated navy `ImageResponse` card is replaced by Chris's approved 1200×630 PNG. `app/opengraph-image.tsx` is gone. The static file is `app/opengraph-image.png`, with alt text in `app/opengraph-image.alt.txt`: "Taylslate. Host-read podcast ads, without the middleman."

**2026-12-29.** Chris approved the Ink & Gold card. `app/opengraph-image.png` is that PNG: canvas background, navy headline, gold accents. Alt text is unchanged. Metadata points `og:image` and `twitter:image` at `https://www.taylslate.com/opengraph-image.png?v=3` so X and LinkedIn fetch the new card.

Next.js serves the static file at `/opengraph-image.png`. A rewrite keeps the previous `/opengraph-image` crawler URL working. `proxy.ts` leaves both paths open. Root `app/layout.tsx` sets `twitter.card` to `summary_large_image`. Marketing pages that override Open Graph through `publicMetadata()` now include the same image. Without that, nested routes such as `/for-shows` dropped `og:image` and `twitter:image` because a page-level `openGraph` object replaces the inherited one, and the file-convention image is only reapplied on the segment that owns `opengraph-image`.

No screen, copy, auth, billing, or migration change. Historical notes below that describe the navy generated card are the previous card.

## ALL-IN FEES + SAAS TAX (2026-12-25)

### What was built

Brand platform fees are now all-in. Stripe processing sits inside the published rate. There is no separate Stripe processing line item.

- Free (`pay_as_you_go`): card 7% (`0.07`) / ACH 5% (`0.05`)
- Pilot (`starter`, $79/mo): card 5% (`0.05`) / ACH 3% (`0.03`)
- Scale (`operator`, $299/mo): card 4% (`0.04`) / ACH 2% (`0.02`)

`getPlanForFeePercentage(0.04)` resolves to Scale (`operator`). Agency stays `public: false` and still stores `0.04`.

Card charges still read `profiles.platform_fee_percentage`. ACH charges still read `getPlan(plan).bankFeePercentage`. The PaymentIntent amount is still IO gross plus that fee. Show payout still transfers `gross_amount_cents` with `source_transaction`. Ad-buy PaymentIntents do not enable Stripe Tax.

Pilot and Scale subscriptions now create and upgrade with `automatic_tax: { enabled: true }`. The billing page and the settings card form collect a billing address and save it on the Stripe Customer. A missing or unrecognized tax location returns: "Add a complete billing address so we can calculate tax on your subscription, then try again."

### SQL default

`profiles.platform_fee_percentage` still defaults to `0.10` in live schema (migrations 015 and 023). Migration 072's insert trigger also accepts only `0.10` for a non-service insert. Migration **111 is written and not applied**. It sets the default to `0.07`, updates that trigger, and backfills public-plan rows that still hold the previous locked card rates (`0.10` / `0.08` / `0.06`). Custom rates are left alone. Historical `payments.platform_fee_percentage_at_charge` snapshots are not rewritten. Chris applies 111 explicitly. Do not apply it from this PR.

Until 111 is applied, a new profile still inserts at `0.10`, and existing brands keep charging the fee already stored on the profile.

### Stripe Dashboard (Chris)

1. Enable Stripe Tax on the Taylslate Stripe account.
2. Set tax code `txcd_10103001` (Software as a service) on the Pilot and Scale products. `scripts/setup-stripe-products.ts` writes that code when it creates or finds those products.
3. Leave Stripe Tax in monitoring-only / $0 tax mode until Utah TAP `TC-69` registration is added in Stripe. After that registration is on file, Stripe Tax can calculate live tax on Pilot $79 and Scale $299 invoices.
4. Do not turn on Stripe Tax for ad-buy charges or platform fees.

### Where

- `lib/billing/plans.ts`, `lib/billing/subscription.ts`, `lib/billing/tax-address.ts`
- `app/api/billing/upgrade/route.ts`, `app/api/billing/address/route.ts`
- `app/(dashboard)/settings/billing/*`, `components/payments/CardForm.tsx`
- `lib/marketing/launch-copy.ts`, `scripts/setup-stripe-products.ts`
- `supabase/migrations/111_all_in_platform_fees.sql` (not applied)


## YOUTUBE-LIVE2 (2026-12-01)

### What was built

Live YouTube discovery now drops three kinds of channels that `regionCode=US` and `passesLiveSizeFloor` were letting through.

`snippet.country` is read on the same `channels.list` call as statistics (still 1 unit per 50 ids). A US brief keeps `US` and a missing country whose text is English. It drops an explicit other code (`GB`, `AU`, `NZ`, `IN`, and the rest). A brief that names another market keeps that market. `United Kingdom` is `GB`. The live library floor uses the same country check and does not write the live country back onto the row.

`isLikelyBrandChannel` drops the searching brand's own channel, a storefront phrase or company-voice product channel with no creator-media signal, and a title ending in Inc, LLC, Official, Store, Shop, or Co. Podcasts, reviews, and creator lines stay. The phrase list is in `lib/youtube/brand-channel.ts`.

A channel whose newest known upload is older than 180 days is dropped. The date is the uploads playlist `publishedAt` when that call returned one, otherwise the newest `search.list` `publishedAt`. A missing date does not drop the channel. The date is not stored.

Counts, snippet fields, and upload dates stay in process memory for at most 24 hours. They are not written to Postgres for an unconnected channel. The outreach description fetch is still uncached. The III.E.4.h disclosure already renders on the search list and the channel page, next to Taylslate niche tags.

### Where

- `lib/youtube/country.ts`, `lib/youtube/brand-channel.ts`, `lib/youtube/recency.ts`, `lib/youtube/live.ts`
- `lib/enrichment/youtube.ts` (`publishedAt` on search hits, `latestPublishedAt` on uploads stats)
- `lib/discovery/discover-shows.ts`, `lib/discovery/conviction-discovery.ts` (brand name, domain, market on the brief)
- `lib/youtube-library/read.ts` (explicit non-target country on the live size check)
- `docs/YOUTUBE_DATA_POLICY.md`, `docs/jobs/YOUTUBE-LIVE2.md`

### Known gaps

- `passesLiveSizeFloor` still has no upload date. The 180-day check runs on the live search, where `search.list` or the uploads playlist provides one. Library rows are not given a second playlist call.
- A channel with an active OAuth connection skips the live country check, the same way it skips the size floor.
- A missing upload date does not drop a channel. An API response with no `publishedAt` can still include an abandoned channel.
- A title that ends in Co, Inc, LLC, Official, Store, or Shop is still dropped when the description is a creator. That rule was already in `youtubeBrandMatch`.
- A product channel with no storefront sentence and a title that is not the searching brand still gets through. Sun Home and BlueCube are dropped from the copy those channels actually use (customer service, shop, warranty, we offer).
- Stored statistic columns and `youtube_channel_emails` are still waiting on a cleanup Chris names. This change does not null or delete them.
- No migration. No Stripe, payout, billing, aircheck, or `plans.ts` edits. No Vercel env change.

## PODSCAN-IMPORT2

### What was built

The local Podscan import keeps going from the checkpoint already on disk. Search params, slicing, and the queue are unchanged. `--fresh` is still the only flag that drops a saved search.

`--no-enrich` skips demographics, analysis, and the podcast detail call. The catalog keeps `listener_engagement` from the search hit. Demographics stay null unless that show already has an enrich entry.

New search hits store `podcast_reach_score` and the `brand_safety` object from the search response. No extra Podscan call. Rows already in the checkpoint leave those null. Search is not repeated to fill them.

Enrich calls run only for kept shows that pass one gate. `--enrich-min-audience N` uses audience size. `--enrich-min-panel-listeners M` uses `listener_engagement.total_listeners`. A kept show qualifies when audience is at least N or panel listeners are at least M. Either flag works alone. Neither flag enriches every kept show. Shows that miss the gate are still written, with search listener data, reach score, brand safety, and contacts. A commit that hits the daily limit during enrich still upserts those shows and their contact rows.

Qualifying shows also call `GET /podcasts/{id}/analysis`. `sponsor_history` stores sponsor name and episode count, plus the episode counts on that response. A 404 stores null. An enrich entry from the older code gets the analysis call on resume and does not repeat demographics. `Podscan calls for these flags` and the write-run day counts include analysis and leave out shows the gate skips.

`--backfill-scoring-fields` runs only after search, probe, contacts, and gated enrich are finished and the catalog write has succeeded. It fills the two scoring fields for kept shows that were searched before this code. Gated kept shows go first, highest audience first, then the other kept shows. Shows that fail the keep rule are not called. Each show starts with `GET /podcasts/{id}`. If that call 404s or returns no brand safety, the run calls `GET /podcasts/{id}/brand-safety` once before it saves, and stores the aggregation object. A show is marked done with nulls only after that second call. The backfill only targets rows saved before the reach score and brand safety fields existed, so a new search hit with an explicit null is not retried. Each finished show is upserted before the next call. Catalog upserts are grouped by column set so a row that omits a score cannot write null over a stored score. A daily limit or the call budget stops the backfill the same way enrich stops. A commit without the flag does not run it. The dry run prints `Backfill scoring calls: N to 2N` and days for the best and worst case. If the limit stops on the brand-safety call after the detail call has finished, the reach score stays in the checkpoint and that show is not marked done.

Migration 097 is NOT applied. The CEO must name 097 before it is applied. Until then a commit prints `Migration 097 is not applied.` and writes nothing. RLS is unchanged. No new policy. No grant to anon or authenticated. Emails are not logged.

### Where

- `lib/podscan-import/**`
- `scripts/podscan-import.ts` (unchanged)
- `supabase/migrations/097_podscan_catalog_scoring_fields.sql` and its test
- `docs/jobs/PODSCAN-IMPORT2.md`
- `docs/jobs/PODSCAN-IMPORT1.md` (one sentence points here)

`lib/stripe`, `lib/payouts`, `lib/billing`, `lib/airchecks`, and `plans.ts` were not edited. No Vercel env change. The migration was not applied.

### How to run

Must-have commit. `--floor-sponsored` stays off. `--confirm` is the kept count at floor 1000.

```
npm run podscan:import -- --commit --floor 1000 --confirm=<kept count at 1000> --enrich-min-audience 5000 --enrich-min-panel-listeners 10
```

Follow-on backfill, after that commit finishes:

```
npm run podscan:import -- --commit --floor 1000 --confirm=<kept count at 1000> --enrich-min-audience 5000 --enrich-min-panel-listeners 10 --backfill-scoring-fields
```

Apply 097 only after the CEO names it, and before either commit.

### Tests

`npx tsc --noEmit` clean. `npx vitest run`: 456 files, 3773 passed, 41 skipped. `npx eslint` on the importer TypeScript files: 0 errors. `npx next build` compiled.

### Known gaps

- Migration 097 is in the repo and is not applied.
- Rows already in the checkpoint do not get a reach score or brand safety until `--backfill-scoring-fields`.
- Backfill does not call shows that fail the keep rule.
- Sponsor history does not store urls, product names, guests, or hosts.

## PODSCAN-RL-HOTFIX1: discovery finishes when Podscan is rate limited

### What was built

Brand show search (`POST /api/campaigns/[id]/discover`) no longer waits out a long Podscan `Retry-After`. On 2026-11-19 the account was at its daily limit (`429`, `X-RateLimit-Remaining: 0`, `Retry-After` about 23,000 seconds). Discovery logged the merged candidate counts and then died at Vercel's 300s limit, before scoring.

Both Podscan HTTP clients now retry a 429 only when the wait is short. A missing `Retry-After` still waits 7 seconds. A `Retry-After` over 10 seconds throws immediately, including a daily limit. One call never sleeps more than 10 seconds in total. Each fetch aborts after 15 seconds (overridable on `lib/podscan/client.ts` get/post). A timeout throws an error whose message says timeout and whose status is omitted. Callers already treat that as a normal failure.

Pass 2 of demographics hydration stops after 45 seconds. Workers stop taking new podcast ids, in-flight fetches finish, and one note is added to the result. The 429 circuit breaker still trips on the first 429 either client throws. Podscan search queries were already caught one by one. A 429 or a timeout drops that query's podcasts. YouTube results still flow and still score.

No screen, style, copy, or animation was edited. `lib/stripe`, `lib/payouts`, `lib/billing`, `lib/airchecks`, and `plans.ts` were not edited. No migration, no env var, no Vercel setting, and `maxDuration` is unchanged. The import script lane was not edited.

### Where

- `lib/podscan/client.ts` and `lib/podscan/client.test.ts`
- `lib/enrichment/podscan.ts` (the client discovery actually calls) and `lib/enrichment/podscan-rate-limit.test.ts`
- `lib/discovery/hydrate-demographics.ts` and its test
- `lib/discovery/discover-shows.test.ts`
- `lib/discovery/conviction-discovery.test.ts`
- `lib/data/discovery-lock.ts` (the lock comment no longer says the sleep is uncapped)

### What a brand sees

Shows still score. YouTube results still come back. Podcasts may have no demographics, and there may be fewer podcast results, because those Podscan calls stop instead of waiting out the limit.

### Tests

Covered here: a 429 with `Retry-After` 23130 throws without sleeping; a 429 with `Retry-After` 2 retries once; a fetch timeout throws; hydration stops at the budget and reports one note; a discover run whose Podscan queries all 429 still returns scored YouTube shows.

## Automated airchecks, parts 1 and 2

### What was built

A daily job pulls the episode for each booked IO spot whose air window is open, transcribes that episode, and stores a match that is ready for a person to review. Part 3 is AC3: a person confirms a ready line on the existing review screen, and that confirm charges through the existing delivery path. See the AC3 section. No screen, style, or animation was edited for parts 1 and 2. `lib/stripe`, `lib/payouts`, and `lib/billing` were not edited.

Booked means deal status `show_signed`, `delivering`, `signed`, `live`, or `completed`, and `cancelled_at` is empty. A cancelled IO is skipped. The air window starts on `io_line_items.post_date` and runs 7 days, through `post_date` plus 6 days. The job keeps looking for 7 days after the window closes. At most 25 spots run per cron. A show with no booked line is never fetched.

Part 1. A podcast spot fetches that show's RSS and downloads the enclosure published inside the window, or the enclosure for the episode URL already on the line. A YouTube spot uses `YouTubeClient.recentUploadsStats` for that channel's recent long-form uploads, or `getVideo` when the line already names a video id. That is the same client the YouTube library uses. The library pull, the search catalog, and `youtube_pull_queue` are not called. The audio is written to a temp file and deleted when transcription finishes, including when transcription throws. The publisher URL is kept on `audio_url`. The file is not uploaded to storage.

Transcription goes through `TranscriptProvider`. Deepgram Nova-3 (`lib/airchecks/deepgram.ts`) is used when `DEEPGRAM_API_KEY` is set. The request asks for utterances, so each segment still has a start and an end, and it sends `mip_opt_out=true` and `redact_usage=true`. Brand names, the promo code, and the brand URL host are keyterms (at most 20, each at most 60 characters). If that key is missing, `OPENAI_API_KEY` is set, and the date is before 2027-02-26T00:00:00Z, the runner uses whisper-1 (`lib/airchecks/openai-whisper.ts`) and logs the fallback. Otherwise the cron returns 200 with `skipped: "missing_transcription_api_key"` and writes nothing. An mp3 over 24MB is split on frame boundaries so each upload stays under 24MB. A file that large that is not mp3 is stored as failed. Segments are `{ start_seconds, end_seconds, text }`.

Cost. The cap and the stored estimate use the active provider's own rate. Deepgram Nova-3 with keyterms is $0.0056 per minute in `DEEPGRAM_USD_PER_MINUTE` ($0.0043 plus $0.0013). A 30-minute episode is $0.168. A 45-minute episode is $0.252. A 60-minute episode is $0.336. whisper-1 stays $0.006 per minute in `WHISPER_USD_PER_MINUTE` (30 minutes $0.18, 45 minutes $0.27, 60 minutes $0.36) and is priced only when that fallback is the provider. `AIRCHECK_RUN_COST_CAP_USD` defaults to $1 when unset. At the Deepgram rate that is about 178 minutes. `0` stops the run before any download. The next episode is skipped when its estimate would pass the cap. The log line is `[aircheck] line=... minutes=... estimated_cost_usd=... provider=...`. The key and the transcript are not logged. The stored cost uses the duration the provider returns. A guess from file size, at 128 kbps, is used only to decide whether to start.

Part 2. The read is located from the brand name, `deals.promo_code`, the brand URL, and bullet lines in the outreach pitch. The IO has no talking-points column. The judgment checks placement (pre-roll, mid-roll, post-roll, by where the read starts in the episode) and approximate length (about 30s pre-roll, 60s mid-roll, 30s post-roll, counted when the measured span is between half and double that). Confidence is 0 to 1: brand 0.40, code or URL 0.30, placement 0.15, length 0.10, talking points 0.05. `ready_for_review` is set for `matched` and `not_matched`. A skipped row stays false. `review_decision` is not set. `io_line_items.verified` is not set. No payment row is written. The make-good hook is not called from this cron.

Migration 079 adds the columns and the checks. It is in the repo and is not applied. `service_role` is the only grant. `authenticated` and `anon` have no select and no policy, so `decided_by`, errors, `audio_url`, and the transcript are not on the Data API. Every reader uses the service role. RSS and enclosure fetches resolve the host once, connect to that address, stream the body, and abort at 5MB (RSS) or 200MB (audio). Whisper and YouTube calls use an AbortSignal. The cost cap is checked again before each Whisper chunk, the estimate is the larger of the feed duration and the file-size guess, and money already spent is counted when a later save fails. New spots stop at 200 seconds.

Cron: `GET /api/cron/airchecks` at 20:00 UTC. Bearer `CRON_SECRET`. A missing secret is 401. `maxDuration` is 300. `vercel.json` regions stay `pdx1`. `/api/cron/*` was already public in `proxy.ts`.

### Where

- `supabase/migrations/079_airchecks_automated.sql` and its test
- `lib/airchecks/cost.ts`, `window.ts`, `provider.ts`, `openai-whisper.ts`, `audio.ts`, `locate.ts`, `episode.ts`, `select.ts`, `persist.ts`, `run.ts`, and their tests
- `lib/airchecks/rss.ts` (itunes duration on the parsed item)
- `lib/airchecks/match.ts` (shared phrase helpers exported)
- `lib/enrichment/youtube.ts` (`getVideo`, one videos.list call)
- `app/api/cron/airchecks/route.ts` and `route.test.ts`
- `vercel.json` (one cron entry)
- `app/api/cron/pooled-priors/route.test.ts` (cron list)
- `lib/data/types.ts` (`aircheck.transcribed`, `aircheck.ready_for_review`)
- `STATUS.md`, `PRODUCT_BACKLOG.md`, `docs/SENIOR_DEV_HANDOFF.md`

### Tests

`npx vitest run`: 315 files, 2752 passed, 40 skipped. `npx tsc --noEmit` clean. `npx next build` compiled and generated 140 pages.

Covers private and NAT64 addresses, a pinned DNS answer, capped response bodies, the RSS item cap, the Whisper chunk cap, spend kept when a save fails, the 200 second stop, no authenticated select on airchecks, and the cron bearer comparison.

No page or component was edited. Screenshots are not applicable.

### Known gaps

- Migration 079 is in the repo and is not applied. Apply it on `ldtmhafewfifdizgfrnn` only after merge and Chris's OK, in the same release as this deploy. Until then the cron returns `skipped: "migration_079"`.
- `OPENAI_API_KEY` is not set in Vercel by this PR. The cron skips until it is. `AIRCHECK_RUN_COST_CAP_USD` is optional.
- YouTube's Data API does not return an audio file. A YouTube spot is identified and then stored as failed, with no Whisper call, unless `episode_url` is already a media file. No HTML scrape was added.
- Recent uploads are the latest long-form page the existing client already reads (about 15 videos, inside 90 days). A named video id uses `videos.list` for that id only.
- Talking points are bullet lines in `outreaches.pitch_body`. The IO table has no column for them. Approximate length is the placement default above. It is not a stored IO term.
- The cron does not call the make-good hook. The existing admin aircheck route and the review confirm path still do.
- This PR does not merge. Paul reviews.

### Env

`OPENAI_API_KEY` is required before any episode is transcribed. It is not set. `AIRCHECK_RUN_COST_CAP_USD` is optional. Unset uses 1. This PR does not change Vercel env vars.

### Choices to confirm

- (a) The air window is 7 days from `post_date`, plus 7 days of catch-up.
- (b) Booked statuses are show_signed, delivering, signed, live, and completed.
- (c) The default cap is $1 per run, at $0.006 per minute.
- (d) A YouTube spot without a media file is stored as failed and is not transcribed.
- (e) `ready_for_review` does not charge. The existing review screen still does, after a person confirms.
- (f) Paul Jones reviews. This PR does not merge.

## ADM1: Internal operations dashboard

### What was built

A read-only founder page at `/admin`. No ADM1 spec was in the backlog or `docs/jobs`. The page follows the existing admin gate and the Ink & Gold admin pages.

Signed out, `proxy.ts` sends the browser to `/login` before this page runs. Signed in, the only gate is `isInternalAdmin` on the session email (`INTERNAL_ADMIN_EMAILS`). Anyone else gets `notFound()`. `profiles.email` is not read. A signed-in user can update that column, so it must not grant this page. `profiles.role` is not read either. The check constraint does not allow `admin`. The allowlisted founder address is `chris@taylslate.com` only when that address is in `INTERNAL_ADMIN_EMAILS`. No new env var.

The page is not in the sidebar. `lib/nav/items.ts` was not edited. Existing admin screens were not edited.

Sections:

- Accounts: counts for brand, show, agency, and sales agent, plus signups in the last 24 hours and 7 days. The list filters by role and searches name, email, and company. Latest 40.
- Campaigns: counts by status. Active means status `active`. The list opens on active and can search the campaign name or the account.
- Deals: counts by status. Active means every status except `completed` and `cancelled`. The list opens on active and can search the show name or the brand account. Gross is `deals.total_gross` when that column is set.
- Platform fees: sum of `payments.application_fee_amount_cents` where status is `succeeded` or `completed`. The last 30 days use `charged_at`, then `created_at`. Pending and processing are labeled not yet collected. Refunded and disputed stay out of the collected total. This does not call Stripe.
- YouTube library: total channels, `passed_market_filter`, created in the last 24 hours and 7 days, and `youtube_pull_queue` by status. If a column name contains "email", the page counts non-empty values. If no such column exists, it says so. A missing table is a note. The other sections still render.
- Recent errors and jobs: domain events whose type contains fail, error, rolled_back, or unverified, plus `payment.disputed`. Payloads are not selected. Failed payments show id and date only. YouTube pull errors and the latest finished jobs are listed. Error text is shortened and secret-shaped values are stripped.

Every query is a select through the service role, after the gate. There is no insert, update, delete, or rpc on this path.

### Where

- `app/(dashboard)/admin/page.tsx` at `/admin`
- `app/(dashboard)/admin/ops-view.tsx`
- `app/(dashboard)/admin/page.test.tsx`
- `lib/admin/ops-dashboard.ts` and `lib/admin/ops-dashboard.test.ts`
- `lib/admin/ops-db.ts` and `lib/admin/ops-db.test.ts`
- `lib/admin/ops-filters.ts`
- `PRODUCT_BACKLOG.md`
- `STATUS.md`

`lib/stripe`, `lib/payouts`, `lib/billing`, `lib/airchecks`, and `lib/youtube-library` were not edited. No migration. Nothing was applied on `ldtmhafewfifdizgfrnn`. No Vercel env change.

### Tests

`npx vitest run lib/admin/ops-dashboard.test.ts lib/admin/ops-db.test.ts "app/(dashboard)/admin/page.test.tsx" proxy.test.ts`

Covers the session-email allowlist, a 404 with no read when `profiles.email` is the founder address but the session email is not, a 404 with no read for signed-out and non-admin sessions, fee sums, list filters, YouTube counts, a missing YouTube table, no email column, redaction of key and payment identifiers, and that the selects do not ask for payment intent ids or event payloads. The page source does not call `isShowsAdmin`. The view renders the fee total, the email-column note, and the existing admin links. Rendered text has no em dash.

`npx tsc --noEmit` clean.

`proxy.test.ts` asserts a signed-out `GET /admin` redirects to `/login?next=/admin`, and a signed-in session is not redirected by the proxy. The page then 404s unless the session is an admin. A local `next dev` check did the same: `GET /admin` returned 307 to `/login?next=%2Fadmin`, and the login HTML did not include the dashboard. This environment has no `.env.local`, so the filled dashboard was not clicked through as a signed-in admin. The view assertions are the rendered component.

### Known gaps

- The page sits under the dashboard layout. A profile with no role, or a brand or show that has not finished onboarding, is redirected by that layout before this page renders. Chris's founder account already has a role and has finished onboarding, so `/admin` opens for that login.
- There is no sidebar link. Open `/admin` directly.
- Email totals depend on a column whose name contains "email". Migration 074 has no email column. Until one exists, the page says so.
- `youtube_channels` and `youtube_pull_queue` are read if they are present. A missing table does not fail the page.
- Fee totals stop after 5,000 payment rows and say so. Collected revenue is the stored fee snapshot, not a Stripe balance.
- Deal gross uses `total_gross`. A Wave 12 deal can have that empty. The status still shows.
- Search ignores characters other than letters, numbers, space, and `@.+_-`, and it keeps 80 characters.
- While an admin is impersonating a test account, the session email is the test account, so this page 404s. That is the same gate as the other admin tools.

### Follow-up, not in this PR

`canEditShow` in `lib/shows/can-edit-show.ts` has the same `profiles.email` trust bug. `isShowsAdmin` returns true when `profiles.email` is on `INTERNAL_ADMIN_EMAILS`, or when `profiles.role` is `admin`. A signed-in user can update their own `profiles.email`. The role check is dead: the `profiles.role` check constraint does not allow `admin`. Do not change `canEditShow` or `isShowsAdmin` in this PR. A later change should decide show edits from the session email only.

### Choices to confirm

- (a) `/admin` is the URL. It is not linked from the sidebar.
- (b) Active campaigns are status `active`. Active deals exclude `completed` and `cancelled`.
- (c) Collected fees are `succeeded` and `completed` only.
- (d) Sales agents are listed with brands, shows, and agencies.
- (e) YouTube email stats appear only when a matching column exists.
- (f) Paul Jones reviews. This PR does not merge until then.

## I2: Past-campaign parse API

### What was built

`POST /api/deals/import` accepts `mode=past_campaign` (form field or query) and returns drafts only. The branch requires a signed-in brand or agency, same as the save route. CSV and XLSX go through `callLLMWithFallback` and `lib/prompts/past-campaign-mapping.md` to map columns. Past-campaign PDFs call `createLLMClient()` from `lib/llm/client.ts` and pass model `claude-sonnet-4-20250514` explicitly, then `dealsFromImportedIO`. That model matches the older IO PDF path. The older path still constructs its own client and is unchanged.

`POST /api/imports/past-campaigns` saves one `past_campaign_imports` row and its `past_campaign_records` for the signed-in brand or agency. `brand_id` is the session user on both rows (composite FK). A `brand_id` in the body is ignored. `matched_show_id` is an exact case-insensitive show-name hint: one match is stored, zero or several stay empty. The hint is not a write to `shows`.

Limits on parse: 10MB, 2,000 data rows, extension plus MIME. An XLSX is rejected before exceljs loads it when the inflated zip entries exceed 32MB (`lib/imports/xlsx-limit.ts`), including a stream that under-reports its size in the zip header. Save status is `confirmed`. `pooling_consent` defaults to false, and `terms_version` is stored only when consent is true.

### Where

- `lib/imports/csv.ts`
- `lib/imports/xlsx-limit.ts`
- `lib/imports/past-campaigns.ts`
- `lib/imports/fixtures/past-campaign.csv`
- `lib/imports/fixtures/past-campaign.pdf`
- `lib/prompts/past-campaign-mapping.md`
- `app/api/deals/import/route.ts` (new branch only)
- `app/api/imports/past-campaigns/route.ts`
- `package.json` / `package-lock.json` (`exceljs@4.4.0`, regenerated from the main lockfile). Existing locked package versions are unchanged. Where an exceljs dependency needs a newer copy, that copy is nested under the new package.

### Tests

`npx vitest run lib/imports app/api/deals/import app/api/imports`

Covers CSV, XLSX (first sheet only), and PDF fixtures with a mocked LLM, the old IO response shape, body `brand_id` ignored, and both 054 tables written under the session brand. Supabase is mocked. No live writes.

### Known gaps

- Migration 054 is in the repo and is not applied. Save will fail against the live database until Chris applies it after merge.
- No UI in this job. The older IO PDF and manual JSON paths stay open without a session. `mode=past_campaign` and the save route require a brand or agency session.
- XLSX reads the first worksheet only. A sheet whose dimension is more than 7,000 rows is rejected.
- PDF drafts follow `dealsFromImportedIO`: one row per show, price and downloads taken from the first line item. Conversions are empty because an IO does not carry them.
- `matched_show_id` is a hint. A failed or ambiguous name lookup leaves it empty and still saves the row.
- `exceljs` is imported directly. `next.config.ts` was not changed.
- CSV MIME must be `text/csv`, `application/csv`, `text/plain`, or `application/vnd.ms-excel`. XLSX must be the Open XML sheet MIME. `application/octet-stream` is rejected.

## M0

### What was built

An admin-only clickable mockup of the pending screens, so they can be signed off before any of those UI jobs start. Every page checks `isInternalAdmin` on the server and calls `notFound()` otherwise. Data comes from static fixtures. Buttons update React state in the browser only. Every page shows the banner "Mockup. Nothing here is saved."

Surfaces:

- CRM index, with a Free upgrade card. Starter and Operator previews open the show list. `canUseCrm` is mirrored locally as `previewCanUseCrm` (Starter, Operator, and the legacy agency id).
- Per-show CRM: Contacts (add, edit, remove), Notes (add, remove), and read-only Deal history with placement, episodes, CPM, total, and flight.
- Past campaign import: choose CSV, XLSX, or PDF, name a file, edit sample rows, see an advisory catalog suggestion, accept or skip pooling consent (`pooling-v1`), then a confirmed summary. Discard is local too.
- Rep roster: Exclusive starts on and can be turned off. Rep deals for roster links show status and flight only. Per-show view repeats that, plus the exclusive switch. Roster CSV upload parses show names in the browser, previews them as pending with Exclusive on, and can be confirmed locally.
- Roster requests: pending, approved, and rejected, with approve and reject.
- API keys: create with scopes, show the secret once, hide it, revoke, and show last used.
- Approvals: pending actions with approve and reject.

### Where

- `app/(dashboard)/admin/mockups/page.tsx` at `/admin/mockups`
- `app/(dashboard)/admin/mockups/crm/page.tsx` at `/admin/mockups/crm`
- `app/(dashboard)/admin/mockups/crm/[showId]/page.tsx` at `/admin/mockups/crm/[showId]`
- `app/(dashboard)/admin/mockups/import/page.tsx` at `/admin/mockups/import`
- `app/(dashboard)/admin/mockups/rep/page.tsx` at `/admin/mockups/rep`
- `app/(dashboard)/admin/mockups/rep/deals/page.tsx` at `/admin/mockups/rep/deals`
- `app/(dashboard)/admin/mockups/rep/shows/[showId]/page.tsx` at `/admin/mockups/rep/shows/[showId]`
- `app/(dashboard)/admin/mockups/rep/upload/page.tsx` at `/admin/mockups/rep/upload`
- `app/(dashboard)/admin/mockups/roster-requests/page.tsx` at `/admin/mockups/roster-requests`
- `app/(dashboard)/admin/mockups/api-keys/page.tsx` at `/admin/mockups/api-keys`
- `app/(dashboard)/admin/mockups/approvals/page.tsx` at `/admin/mockups/approvals`
- Fixtures and the admin gate: `app/(dashboard)/admin/mockups/fixtures.ts`, `app/(dashboard)/admin/mockups/require-admin.ts`
- Shared Ink & Gold chrome: `app/(dashboard)/admin/mockups/chrome.tsx`

The index is not in the sidebar. `lib/nav/items.ts` was left alone. Open `/admin/mockups` while signed in as an internal admin.

### Tests

`npx vitest run "app/(dashboard)/admin/mockups"` (26 tests).

- `require-admin.test.ts`: signed-out and non-admin sessions 404; an allowlisted email passes. The helper is the real `isInternalAdmin`.
- `mockups.test.tsx`: each route renders the banner, an unknown show id 404s after the admin check, rendered text has no em dash, and the click paths stay local (upgrade card, contact and note, import through consent, exclusive toggle, CSV preview, roster approve/reject, API key shown once then hidden, approval approve/reject). Rep deals render no dollar amounts.

### Known gaps

- Nothing is saved. There is no database read or write, no server action, and no request from these pages. A refresh restores the fixtures.
- The import review always loads sample rows, including after a real file is chosen, so CSV, XLSX, and PDF can be clicked through without a parser. The roster CSV screen does read a chosen text file in the browser.
- The Free upgrade button only switches this preview to Starter. It does not bill.
- The client does not import `lib/entitlements/plan.ts`, because that module opens a server client. `previewCanUseCrm` matches `canUseCrm`.
- Rep deal fixtures have no amount fields, so that screen cannot show CPM, rate, or spend.
- Sidebar entry, real persistence, file parsing for XLSX and PDF, and wiring approve/reject to roster status are later jobs. Migrations 053, 054, and 055 are not applied here. The fixtures follow their column shapes only.

## A1: API keys and request plumbing for the public API (migration 057)

### What was built

Per-brand API keys and the request plumbing for `/api/v1`. A key is a bearer token `ts_live_<prefix>_<secret>`. The secret comes from `crypto.randomBytes` and is returned once from `createKey`. The database stores a SHA-256 hex digest of the full token plus the prefix used for lookup. Keys are revocable. `/api/v1` requests resolve through `Authorization: Bearer`, compare digests in constant time, reject revoked keys, and write an `api_call` row via `recordEvent`. A Postgres counter on `api_rate_windows` limits each key to 60 requests per UTC minute. The only route is `GET /api/v1/health`.

`authenticated` may select `id`, `brand_id`, `name`, `prefix`, `scopes`, `created_at`, `last_used_at`, and `revoked_at` on its own rows. `key_hash` is revoked from that role. Writes stay on `service_role`.

Plan gating is not applied here. `features.apiAccess` in `lib/billing/plans.ts` is unchanged and unread.

### Where

- `supabase/migrations/057_api_keys.sql` (not applied)
- `supabase/migrations/057_api_keys.test.ts`
- `lib/api/keys.ts`
- `lib/api/auth.ts`
- `lib/api/rate-limit.ts`
- `lib/api/memory-admin.ts` (unit-test double only)
- `lib/api/public-api.test.ts`
- `app/api/v1/health/route.ts`
- `app/api/v1/health/route.test.ts`
- `proxy.ts` (`pathname === "/api/v1" || pathname.startsWith("/api/v1/")`; `/api/*` stays public)

### Tests

`npx vitest run supabase/migrations/057_api_keys.test.ts lib/api app/api/v1 proxy.test.ts`

Covers the migration grants, revokes, RLS, and the select policy; authenticated column select that omits `key_hash`; key create, list, and revoke; resolver 401s; scope 403; the per-minute counter and 429 `Retry-After`; health 401, 403, 429, 200, and 500; and the signed-out proxy allowlist.

### Known gaps

- Migration 057 is not applied. Apply on `ldtmhafewfifdizgfrnn` only after merge and Chris's OK, then run the introspection query in the file header.
- Settings UI shipped in A5 at `/settings/api-keys`. Data endpoints shipped in A2.
- No plan check. Operator `apiAccess` is for A7.
- The limit is 60 requests per minute per key, in code, not an env var.
- `lib/utils/rate-limit.ts` is still the in-process limiter for outreach actions.
- `last_used_at` is best-effort. A failed touch does not fail the request.
- Old rate windows for a key are deleted on that key's next increment once they are an hour old. Windows for idle keys stay until the key is used again or the key row is deleted.
- `listKeys` and `revokeKey` are service-role helpers. A5 calls them from `/settings/api-keys` and `/api/settings/api-keys` for the signed-in brand. The plaintext secret is still returned only from `createKey`.

## R2: Rep store and API

### What was built

Rep read API for roster, participant deals, and one approved show. `importShows` no longer takes an agent id. It reads the signed-in user, requires role `agent`, and writes the roster link as service role with status `pending`, source `import`, and `is_exclusive` true unless the row sets `is_exclusive` to false. A body `agent_id` is not written onto the show or the link.

`GET /api/reps/roster`, `GET /api/reps/deals`, and `GET /api/reps/shows/[showId]` take the agent id from the session. A missing session is 401. Any other role is 403. Query, body, and headers are ignored.

An approved roster link can read that show's deals as id, status, flight_start, flight_end, and brand display name. Brand display name is `brand_profiles.brand_name`, then `profiles.company_name`, then `profiles.full_name`. Price, CPM, totals, and payment fields are not selected. Pending and rejected links see none of that, and the show route returns 404. `GET /api/reps/deals` is the participant list (`deals.agent_id`), the full row, same as a deal the rep is already on.

No migration and no RLS change. Roster-show deals are not visible under deals RLS, so that read uses the service role only after `getAgentShowRelationship` returns an approved link.

### Where

- `lib/reps/store.ts`
- `lib/reps/session.ts`
- `lib/reps/store.test.ts`
- `app/api/reps/roster/route.ts`
- `app/api/reps/deals/route.ts`
- `app/api/reps/shows/[showId]/route.ts`
- `lib/data/queries.ts` (`importShows` only)
- `app/api/shows/import/route.ts`
- `lib/data/roster-links.test.ts`

### Tests

`npx vitest run lib/reps lib/data/roster-links.test.ts app/api/reps app/api/shows/import` (32 passed). `npx tsc --noEmit` is clean. The full suite passed (1940).

Covers session binding, 403 for non-agents, exclusive default and an explicit false, pending and rejected links seeing nothing, and an approved link returning status and flight with no amount keys. Supabase is mocked. No live writes.

### Known gaps

- No page was added or changed. The admin mockups are still fixtures.
- 055 and 056 are applied. These reads select `status` and `source`.
- There is no single route that lists limited deals for every approved show. The show route is one show at a time.
- The per-show payload is name, platform, description, audience size, categories, and the approved link. Rate card and contact stay off this response.
- Approval of a pending import is still a later job. This PR does not add a roster write other than the import fix.

## A2: Public API v1 read endpoints

### What was built

Brand-scoped read endpoints on the A1 key plumbing. `withApiRead` resolves the bearer key, enforces the per-key rate limit, then requires the `read` scope. A missing row and a row owned by another brand both return 404. Responses send `Cache-Control: no-store`.

Lists return `{ data, next_cursor }`. The cursor is an opaque base64url token over `(created_at, id)`, newest first. `limit` defaults to 25 and clamps at 100.

Shows are the discoverable catalog, plus shows linked from this brand's deals. `verified` is true only when `getVerifiedProfileTies` reports a tie. `shows.is_verified` is not copied. Campaigns match `campaigns.user_id`. Deals match `deals.brand_id`, or a `brand_profiles` row whose `user_id` is the key's brand (the Wave 12 path `getWave12DealsForBrand` filters, without selecting every column). Scores and the media plan load only after that campaign ownership check. Scores come from the latest `campaign_patterns` row.

Serializers build a new object field by field. Show responses use public catalog fields and rename the rate card to `rates`. Deal responses keep the rate the brand agreed to (`cpm_rate`, gross amounts, `agreed_cpm`) and leave out net amounts, notes, payment, payout, fee, envelope, and other party ids. `GET /api/v1/openapi.json` is an OpenAPI 3.1 document generated from those allowlists. It does not require a key.

### Where

- `lib/api/v1/handler.ts`
- `lib/api/v1/pagination.ts`
- `lib/api/v1/reads.ts`
- `lib/api/v1/serializers.ts`
- `lib/api/v1/openapi.ts`
- `app/api/v1/test-admin.ts` (unit-test double only)
- `app/api/v1/shows/route.ts`
- `app/api/v1/shows/[id]/route.ts`
- `app/api/v1/campaigns/route.ts`
- `app/api/v1/campaigns/[id]/route.ts`
- `app/api/v1/campaigns/[id]/scores/route.ts`
- `app/api/v1/campaigns/[id]/plan/route.ts`
- `app/api/v1/deals/route.ts`
- `app/api/v1/deals/[id]/route.ts`
- `app/api/v1/openapi.json/route.ts`

### Tests

`npx vitest run app/api/v1 lib/api`

Covers 401, 403, 429, and a generic 500; campaign and deal isolation (foreign rows are 404 and absent from lists); a non-discoverable show with no deal for this brand is 404; cursor round trip and the limit clamp; serializer keys equal the allowlists and none match `stripe|payment|payout|fee|card|setup_intent|envelope`; OpenAPI field lists match the serializers. Existing health and public-api tests still pass. No UI, so no screenshots.

### Known gaps

- No write endpoints, no MCP server, no settings UI, and no plan gating. Operator `apiAccess` stays A7. `lib/billing/plans.ts` is unchanged.
- No migration. Reads use the service role on tables that already exist.
- `lib/data` query helpers are not used. Session-scoped lists cannot run on an API key, and `getDealById` / `getWave12DealsForBrand` do not apply this owner filter with a column allowlist.
- Score lists follow the same `(created_at, id)` cursor as the other lists, not composite score order. They read the newest pattern only.
- A campaign with no saved plan returns `{ data: null }`. A campaign with no pattern returns an empty score page.
- The cursor keeps the stored timestamp string. A value that is not already a safe ISO timestamp is normalized with `toISOString`, which drops microseconds.
- Contact email is read only to pass into `getVerifiedProfileTies` and is not returned. `show_profiles.podscan_id` is not read.

## I4: Learning feed from past-campaign imports

### What was built

Confirmed past-campaign imports are now a private signal in that brand's discovery sort and learning review. A second, anonymized table, `pooled_import_priors`, can be rebuilt from rows whose import is `confirmed` and `pooling_consent` is true. A group is kept only when at least 5 distinct brands share a category, placement, and price type. The table stores no brand, import, record, or show id. Category comes from `shows.categories` through `matched_show_id`. Unmatched rows are skipped. The refresh does not write `shows`, `show_profiles`, `show_surfaces`, or `benchmarks`.

Discovery applies `applyImportLift` after the existing post-air lift, for the same brand user. The brand's own imports add 6 points only when that show has conversions above zero in this brand's confirmed imports. A pooled group adds 2 points only when its median conversions per 1,000 downloads is above zero. The two lifts share the post-air cap of 100. Neither lowers a score, invents one from a missing composite, or removes a show. With no imports and an empty pool, `getTieredUniverse` matches the golden snapshot taken on main `1f06f63` before this change.

The learning review gets a separate `importedHistory` list, source `imported`, label "From your past campaigns". Those rows are not copied into `deal_conversion_reports` and do not change the measured sections.

`refresh_pooled_import_priors` is not called from the app, a cron, or a deploy hook.

### Where

- `supabase/migrations/058_pooled_import_priors.sql` (applied live)
- `supabase/migrations/058_pooled_import_priors.test.ts`
- `lib/learning/past-imports.ts`
- `lib/learning/pooled-priors.ts`
- `lib/scoring/import-lift.ts`
- `lib/discovery/tiered-universe.ts` (two optional deps, lift applied after post-air)
- `lib/learning/load.ts`, `lib/learning/assemble.ts`, `lib/learning/review.ts`

### Tests

`npx vitest run supabase/migrations/058_pooled_import_priors.test.ts lib/learning lib/scoring/import-lift.test.ts lib/discovery/tiered-universe.test.ts`

Covers grants, revokes, RLS, the `brand_count >= 5` check, the consent and confirmed filters, and the absence of a brand identifier on the pool. Brand A's imports do not move brand B's composite or tier unless a consented group of 5 brands exists, and then only by the 2 point nudge. Four consented brands produce no prior. A fixed fixture with no import deps, with empty deps, and with the default loaders stubbed empty matches the golden snapshot. Lift is never negative, the cap holds, and a null composite stays null. Supabase is mocked. No live writes. The refresh was not run.

No screenshots. This job has no UI.

### Known gaps

- Refresh scheduling. `refresh_pooled_import_priors` is in the migration and `refreshPooledImportPriors` can call it. Nothing schedules it. Do not add a cron or a deploy hook until Chris asks. Run it by hand after 058 is applied and there is consented data.
- Pool display. No UI. `importedHistory` is on the learning review object and the learning page does not render it. The pooled prior is not shown anywhere.
- Category coverage for unmatched rows. A record with no `matched_show_id`, or a matched show with no category, never enters the pool. It can still show in that brand's private history. It does not score a catalog show unless `matched_show_id` is set, and that id is only a hint for this brand plus the category lookup.
- Migration 058 is applied live. Do not run the refresh unless Chris asks.
- A pooled group with no positive median conversions per 1,000 downloads does not nudge. The group has to exist and the median has to be above zero.

## C3

### What was built

Brand CRM screens for Starter, Operator, and the legacy agency plan. `/crm` lists the signed-in brand's shows from `listCrmShows`. `/crm/[showId]` has Contacts (add, edit, delete), Notes (add, newest first), and read-only Deal history. A Free brand sees only the upgrade card. The card uses the approved copy, reads the Starter price and campaign caps from `PLANS`, and links to `/settings/billing`. It does not call the CRM store.

The sidebar gains one brand nav item, CRM, after Deals. It reuses the existing shows icon. Show and agent navs are unchanged. A show or agent who opens `/crm` is sent to `/dashboard`.

API routes under `/api/crm` require a session (401), a brand-side role (403), and `canUseCrm` (403). `brandId` is the session user. A `brandId` in the body or query is ignored. Input is checked against the store limits before the store is called.

Client adds are optimistic. A failed request rolls the row back and restores the draft.

### Where

- `app/(dashboard)/crm/page.tsx` at `/crm`
- `app/(dashboard)/crm/crm-client.tsx`
- `app/(dashboard)/crm/[showId]/page.tsx` at `/crm/[showId]`
- `app/(dashboard)/crm/[showId]/show-client.tsx`
- `app/(dashboard)/crm/access.ts`
- `app/(dashboard)/crm/components/` (chrome, upgrade card, contacts, notes, deal history)
- `app/api/crm/shows/route.ts`
- `app/api/crm/shows/[showId]/contacts/route.ts`
- `app/api/crm/shows/[showId]/contacts/[contactId]/route.ts`
- `app/api/crm/shows/[showId]/notes/route.ts`
- `app/api/crm/shows/[showId]/deals/route.ts`
- `lib/nav/items.ts` (CRM const and its place in `BRAND_NAV` only)

### Tests

`npx vitest run` (2034 passed). Includes `app/(dashboard)/crm`, `app/api/crm`, and `lib/nav`.

Covers 401, 403 for show and agent, 403 on Free, Starter / Operator / agency allowed, session `brandId` when the body or query names another brand, store limits, render of the index, the show page, and the upgrade card, optimistic add and delete with rollback, no em dash, and no import of the admin mockups. `npx tsc --noEmit` is clean. Supabase is mocked. No live writes.

### Known gaps

- Migration 053 is applied live. Deal history reads `deals`, which already exists.
- `listCrmShows` returns id and name only. The index does not show the medium line from the mockup.
- Notes cannot be deleted. The store has no delete, and this job did not add one. The mockup's local Remove note button is not in the product.
- The upgrade link opens billing. It does not change the plan.
- The homepage sample dashboard still lists the five-item nav. That copy lives in `lib/marketing/launch-copy.ts`, which this job does not own.
- Show and agent accounts are not given a `/crm` route rule in `isRouteAllowedForRole`. The page redirects them. The nav item is brand-side only.

## C3b

### What was built

A brand-side viewer can open a show's CRM page from the show name on the Deals list and on the legacy deal detail. Show and agent viewers keep the show name as it was: the list still links to the deal, and the legacy detail stays plain text. A deal with no show id stays that way too. Each CRM deal history row links to `/deals/[id]`, the same href the Deals list uses. A Free brand who follows a CRM link still sees the existing upgrade card. No new gate.

`crmFailure` maps PostgREST code `PGRST116` to 404 `{ error: "Not found" }`. The CRM store throws `new Error(error.message)` from `.single()`, which drops the code, so the same 404 is returned when the message is the PostgREST single-row message. Every other CRM error is unchanged. PATCH on another brand's contact now returns 404. DELETE already returned 404 when no row matched.

Migrations 053 and 058 are applied live. The status lines in the I4 and C3 sections say so.

### Where

- `app/(dashboard)/deals/deals-client.tsx` (show name href only)
- `app/(dashboard)/deals/[id]/legacy-client.tsx` (show name on the legacy deal detail)
- `app/(dashboard)/crm/components/show-panels.tsx` (`DealsPanel` row link)
- `app/api/crm/http.ts`
- `app/api/crm/http.test.ts`
- `app/api/crm/shows/[showId]/contacts/[contactId]/route.test.ts`

Brand-side is `isBrandSide` when a role is passed. The deals page and the legacy detail page do not pass one. Those clients then follow the dashboard nav CRM item, which is already rendered only for `isBrandSide`.

### Tests

`npx vitest run`

Covers the CRM show-name link for brand and agency, the existing deal link for show and agent users and for a deal with no show id, plain text on the legacy detail in those cases, the CRM history href `/deals/[id]`, and PATCH plus DELETE of another brand's contact returning 404. Supabase is mocked. No live writes.

### Known gaps

- Outreach deal detail renders the show name in `components/deals/Wave12DealClient.tsx` as `{brandName} x {showName}`. That file is outside this job. The heading there stays plain text. `deals.show_id` is on the loaded row, and `viewerRole` is already `brand` or `show`.
- On the Deals list, a brand-side show name with a show id points at `/crm/[showId]`. That name was the link into the deal. Planning cards have no other deal link. Later statuses still have View IO. Show and agent cards keep the deal link.
- The deals page and the legacy detail page do not pass a role. The first paint uses the non-brand treatment until the CRM nav item is read.
- `lib/crm/store.ts` still uses `.single()` and still drops `error.code`. The 404 uses the code when it is still on the error, and the single-row message when the store has wrapped it.
- Legacy price type copy used an em dash. This file now uses a hyphen so the changed file has none.
- Correction: the Deals list show name always links to `/deals/[id]`, for every status. A brand-side card with a show id adds a separate CRM link in the card footer, before View IO. That footer link is the only Deals-list path to `/crm/[showId]`. Show users, agent users, and deals with no show id do not get it.

## I3: Past-campaign import review and confirm

### What was built

A brand can upload a past campaign file, fix the parsed rows, choose pooling consent, and confirm. The screen posts the file to the existing parse API (`POST /api/deals/import?mode=past_campaign`) and the edited rows to the existing save API (`POST /api/imports/past-campaigns`). Discard resets local state before that save. There is no discard endpoint, and a confirmed import is not discarded here. A saved import does not need a discard in this job: I4 learns from confirmed rows, and adding a discard would be a new write this screen does not own.

Catalog text uses the same one-exact-name rule as `lookupShowHints`. The label is advisory. The save body always sends `matched_show_id: null`. The save route still computes its own hint. This screen never writes `shows`.

The only change to an existing screen is an "Import past campaigns" link in the CRM index header.

Import is not plan gated. Brand and agency accounts on any plan can open it, including Free. Show and agent accounts redirect to `/dashboard`, same as `/crm`. I do not think import should be plan gated. Free is the entry plan, and the learning feed stays empty without confirmed imports. The CRM link itself only renders on the unlocked CRM page, so a Free brand does not see the link and opens `/imports/past-campaigns` directly.

### Where

- `app/(dashboard)/imports/past-campaigns/page.tsx` at `/imports/past-campaigns`
- `app/(dashboard)/imports/past-campaigns/import-review-client.tsx`
- `app/(dashboard)/imports/past-campaigns/import-review.test.tsx`
- `lib/imports/review.ts`
- `lib/imports/review.test.ts`
- `app/(dashboard)/crm/crm-client.tsx` (one header link)
- `docs/jobs/I3.md`

### Tests

`npx vitest run` (2059 passed). `npx tsc --noEmit` is clean.

Covers draft-to-body mapping, an invalid price blocked, consent defaulting to false, a removed row left out, step transitions, the advisory label, confirm calling the save API once, and that call carrying only the session brand id. Show and agent sessions redirect to `/dashboard`. A Free brand still sees the screen. Supabase is mocked. No live writes.

### Known gaps

- No migration. Migration 054 is already applied on `ldtmhafewfifdizgfrnn` (the two tables are present). This job did not apply or edit it.
- No sidebar item. `lib/nav/items.ts` was left alone.
- The catalog lookup reads `shows` and can fail soft to "No catalog suggestion." It does not block confirm.
- Parse errors are shown as returned. The screen does not rewrite MIME or extension failures.
- A confirmed import cannot be undone from this screen.
- The CRM link is not on the Free upgrade card.

## S1: public table grant hardening

### What was built

Migration 060 revokes excess privileges on the 26 public tables from the 2026-10-25 grant audit. Anon keeps a single privilege, `SELECT` on `public.shows`, because `GET /api/shows` and `GET /api/shows/[id]` read the catalog with the anon key when no session is present. Anon and public lose every other privilege on those tables. Authenticated loses `TRUNCATE`, `REFERENCES`, and `TRIGGER` on all 26 and keeps `SELECT`, `INSERT`, `UPDATE`, and `DELETE` on the 22 tables the signed-in app uses.

`api_cache_log`, `domain_events`, `event_log`, and `show_claims` are service_role only. No policies were added. `service_role` grants are unchanged. RLS is enabled on every table the migration touches. The "Shows are publicly readable" policy is unchanged. The migration is not applied on `ldtmhafewfifdizgfrnn`.

### Where

- `supabase/migrations/060_public_grant_hardening.sql`
- `supabase/migrations/060_public_grant_hardening.test.ts`
- `docs/jobs/S1.md`

### Tests

`npx vitest run` (2062 passed, 5 skipped without Postgres). With Postgres binaries the same suite is 2067 passed. `npx tsc --noEmit` is clean. `npx next build` is green. No live writes.

The SQL checks always run. The throwaway database checks apply migrations 001 through 058, grant the live excess privileges, apply 060 twice, and check anon has only `SELECT` on `shows`, anon and authenticated cannot truncate `shows`, `payments`, or `payouts`, anon insert on `shows` is denied, both roles can select `shows`, and authenticated has no privileges on the four service_role tables. Those five tests are skipped when Postgres binaries are absent.

### Known gaps

- The anon read of `shows` returns every column. `GET /api/shows` and `GET /api/shows/[id]` select `*` through the signed-in server client, which is the anon role when signed out. Table-level `SELECT` cannot hide a column. Sensitive columns on `public.shows`: `contact_email`, `contact_name`, and `contact_method`; `rate_card`, `price_type`, and `min_buy`; `surfaces` and `medium_priors`, which can carry a rate card or a CPM range; `agent_id`, `data_sources`, and `last_api_refresh`. `demographics` includes household-income shares. There is no notes column on `shows`. `transformShow` nests the contact fields and passes `rate_card` through. It leaves `slug`, `data_sources`, and `last_api_refresh` off the JSON after the row is fetched. A direct anon read can still see those columns. The follow-up is to give those two routes an explicit column list through `supabaseAdmin`, or to add a column-level anon grant.
- The shows-update policy. "Shows insert by authenticated" and "Shows update by authenticated" only check `auth.uid() IS NOT NULL`, so any signed-in user can insert or update any show through PostgREST. Authenticated still has insert and update on `shows`. The fix needs `updateShow`, `importShows`, and `updateShowEnrichment` moved to `supabaseAdmin` first. This migration does not change policies.
- `show_claims` is locked here and dropped in O1 (061).

## S2: show data is login-only

### What was built

Signed-out callers no longer receive show rows. `GET /api/shows` and `GET /api/shows/[id]` return 401 without a session. Dashboard pages, including `/shows`, already redirect to `/login` through `proxy.ts`. There is no MCP server. v1 bearer keys are the agent path, and a key is rejected unless `api_keys.brand_id` is a `profiles.id`. Signed-in brands still get the full show, including contact and rate card, on the session routes and on v1. v1 `contact` is `name`, `email`, and `method`. Rates, sponsors, slots, and income demographics stay on that payload. They are not available signed out, because the routes and the anon grant are both closed.

Migration 065 revokes every anon and public table privilege in `public`, including the `SELECT` on `shows` that the first paste of 060 left. The 060 file no longer grants that select back. On live Supabase, 065 runs as `postgres` and fixes default privileges for `postgres` only. New tables, sequences, and functions created by `postgres` grant nothing to anon or public. `postgres` cannot change `supabase_admin`'s default privileges (`insufficient_privilege`). The migration logs `065 follow-up: could not change default privileges for role supabase_admin` and continues. Changing `supabase_admin`'s defaults is a follow-up. Authenticated DML on tables outside 060's 26 is unchanged. 065 revokes `TRUNCATE`, `REFERENCES`, and `TRIGGER` on those tables when they exist. The list and the reasons are in `docs/jobs/S2.md`. 065 and 066 are not applied. 060 is applied.

### Where

- `app/api/shows/route.ts` (`GET`)
- `app/api/shows/[id]/route.ts` (`GET`)
- `lib/api/auth.ts`
- `lib/api/memory-admin.ts`
- `lib/api/v1/reads.ts`
- `lib/api/v1/serializers.ts`
- `lib/api/v1/openapi.ts`
- `proxy.test.ts`
- `supabase/migrations/065_shows_login_only.sql`
- `docs/jobs/S2.md`

### Tests

Route tests for the two GETs, `lib/api/public-api.test.ts` (key not tied to a user), serializer and OpenAPI contact coverage, and `065_shows_login_only.test.ts`. The throwaway Postgres checks skip when binaries are absent. No UI change.

### Known gaps

- `/outreach/[token]` stays public. The token is the credential. It is not a catalog read.
- Other show-returning routes already required a session. They are listed in `docs/jobs/S2.md`.
- `supabase_admin` default privileges are not changed on live Supabase. Only `postgres` defaults are fixed. See `docs/jobs/S2.md`.

## S3: shows writes are owner or admin

### What was built

Only an owner or an admin can write a show through the edit, enrich, import, and create routes. `canEditShow` allows an internal admin (`INTERNAL_ADMIN_EMAILS` or profile role `admin`), an agent with an approved `agent_show_relationships` row, or a show user tied by `getVerifiedProfileTies`. `shows.agent_id` alone is not a grant. A pending or rejected roster link is not. `show_profiles.podscan_id` is not a tie. `updateShow`, `importShows`, and `updateShowEnrichment` write through `supabaseAdmin`. Import sets `agent_id` from the session and ignores a body value. A non-admin import inserts `is_discoverable` false. An admin import is discoverable unless the row sets it false. `approveRosterLink` approves a pending link and sets `is_discoverable` true only when `shows.agent_id` equals that link's `agent_id`. `GET /api/shows/[id]` returns a hidden show to the creating agent or an admin, and 404s it for everyone else. `POST /api/shows/[id]/claim` does the same 404 check and does not return the hidden row. The PATCH denylist adds `agent_id`, `is_verified`, `is_claimed`, `podscan_id`, and `is_discoverable` unless the caller is an admin. `POST /api/shows` allows an agent or an admin. Everyone else gets 403. A non-admin create forces `is_discoverable` false and `agent_id` to the caller, and ignores `is_verified`, `is_claimed`, and `podscan_id`. `POST /api/shows/enrich-batch` skips a show that fails `canEditShow`, reports it as `not_permitted`, and keeps going.

Migration 066 drops "Shows insert by authenticated" and "Shows update by authenticated" and revokes insert, update, and delete on `public.shows` from authenticated. Authenticated keeps SELECT. "Shows are publicly readable" stays. 066 is not applied.

A search for cookie-client `insert`, `update`, `upsert`, or `delete` on `shows` found none after this change. The remaining writers are already on `supabaseAdmin`, or are scripts that use the service role key. The list is in `docs/jobs/S3.md`.

### Where

- `lib/shows/can-edit-show.ts`
- `lib/data/queries.ts` (`updateShow`, `importShows`, `updateShowEnrichment`)
- `lib/reps/store.ts` (`approveRosterLink`)
- `app/api/shows/[id]/route.ts` (`GET`, `PATCH`)
- `app/api/shows/[id]/enrich/route.ts`
- `app/api/shows/enrich-batch/route.ts`
- `app/api/shows/import/route.ts`
- `supabase/migrations/066_shows_write_policy.sql`
- `docs/jobs/S3.md`

### Tests

`lib/shows/can-edit-show.test.ts`, the four route test files, `lib/data/roster-links.test.ts`, and `066_shows_write_policy.test.ts`. The throwaway Postgres checks skip when binaries are absent. No UI change.

### Known gaps

- `createShow` without an `actor` option, the backfill helpers, `lib/shows/apply-geography.ts`, and `app/api/admin/seed-deal` still write `shows` as service_role. Those callers were left as they were.

## B3: admin roster-link approval

### What was built

Admins get `/admin/roster-requests`. It lists pending roster links, oldest first, with the agent email, show name, discoverable flag, source, exclusive flag, created time, and live conflict context. Approve calls `approveRosterLink` and does not edit that helper. A link that is not pending shows "Not pending" and writes nothing. Discoverable still flips only when `shows.agent_id` matches the link's agent. Reject requires a note of 1 to 500 characters, sets status `rejected` only while the row is pending, and writes nothing on `shows`. An exclusive conflict asks for a confirm before approve.

The page 404s unless `isShowsAdmin` is true. The routes return 401 signed out and 403 for anyone else. Writes use `supabaseAdmin`.

Migration 067 adds nullable `review_note`, `rejected_by`, and `rejected_at`. It is not applied. The list does not select those columns, so it works before the paste. Reject returns 503 until the paste.

### Where

- `app/(dashboard)/admin/roster-requests/page.tsx` at `/admin/roster-requests`
- `app/(dashboard)/admin/roster-requests/roster-requests-client.tsx`
- `app/api/admin/roster-links/route.ts` (`GET`)
- `app/api/admin/roster-links/[id]/route.ts` (`POST` approve or reject)
- `lib/reps/roster-review.ts`
- `supabase/migrations/067_roster_link_review_note.sql` (not applied)
- `docs/jobs/B3.md`

### Tests

`lib/reps/roster-review.test.ts`, `app/api/admin/roster-links/route.test.ts`, `app/api/admin/roster-links/[id]/route.test.ts`, `app/(dashboard)/admin/roster-requests/roster-requests.test.tsx`, and `supabase/migrations/067_roster_link_review_note.test.ts`.

The throwaway Postgres applied 001 through 067 and then 067 again. anon and PUBLIC have no grants on `agent_show_relationships`. authenticated has SELECT. service_role has SELECT, INSERT, UPDATE, and DELETE. That matches what 065 left.

### Known gaps

- Ownership proof is omitted. `lib/ownership` is not on this branch. This job does not import it. Wire the pending or verified proof after O1 merges.
- The page is not in the sidebar. `lib/nav/items.ts` was left alone. Open `/admin/roster-requests` directly.
- Migration 067 is not applied on `ldtmhafewfifdizgfrnn`. Apply only after merge and Chris's OK. Until then, reject returns "Roster review notes are not available yet."
- No email is sent. Other roster links are not changed. Conflicts are not auto-resolved.
- The mockup at `/admin/mockups/roster-requests` is unchanged.

## I2b: confident past-campaign show match

### What was built

The past-campaign save stores `matched_show_id` only when the normalized show name matches exactly one eligible show. Eligible means `shows.is_discoverable` is true, or the show is hidden and `shows.agent_id` is the signed-in caller. That is the creator stored on a non-admin show create. Zero matches and two or more matches leave `matched_show_id` null and mark the row `ambiguous` with confidence `0`. A unique match stores confidence `1` and reason `unique_normalized_name`.

The key folds U+2019 to an apostrophe and U+00A0 to a space, replaces U+0130 with i plus a combining dot, then lowercases one code point at a time. A final capital sigma stays σ. `ΣΊΣΥΦΟΣ` becomes `σίσυφοσ`. ASCII punctuation is removed, a leading `the` is removed, and a trailing `podcast` or `show` is removed. The same rules are in `normalizeShowMatchKey` and in `normalize_show_match_key`. That SQL function sets `search_path` to empty. A body `matched_show_id` is ignored. A before-write trigger overwrites a brand insert or update. It leaves the row unchanged when `auth.role()` is `service_role`, or when `current_user` is `service_role` or `postgres`. The status check still applies. The trigger and the route do not write `shows`.

A `service_role` or `postgres` write skips matching. A row that write leaves with a null status and a set show id enters the pool when the show is discoverable. The user-session save route is the only writer today. A `service_role` or `postgres` insert is a trust boundary.

Ambiguous rows stay on the brand's private records. `refresh_pooled_import_priors` skips status `ambiguous` and skips a show that is not discoverable. A pre-068 row has a null status and still enters the pool when `matched_show_id` is already set and the show is discoverable. If a show is hidden later, its rows leave the pool on the next refresh. That is intended. There is no brand matching screen.

Migration 068 is not applied. A read-only count on `ldtmhafewfifdizgfrnn`, taken before this renumber, found 0 `past_campaign_records` rows and 0 with `matched_show_id` set. Nothing was rewritten. 067 on main is the roster-link review note.

### Where

- `lib/imports/past-campaigns.ts`
- `app/api/imports/past-campaigns/route.ts`
- `supabase/migrations/068_past_campaign_show_match.sql`
- `docs/jobs/I2b.md`

### Tests

`lib/imports/past-campaigns.test.ts`, `app/api/imports/past-campaigns/route.test.ts`, and `068_past_campaign_show_match.test.ts`. The throwaway Postgres checks ran here. `npx vitest run` passed 2198 tests. `npx tsc --noEmit` was clean. `npx next build` succeeded. No UI change.

### Known gaps

- Apply 068 after 067, only after merge and Chris's OK. Until then the save route writes columns and calls a function the live database does not have.
- Ambiguous rows are not resolved. They stay private and out of the pool.
- `lib/imports/review.ts` still labels an exact case-insensitive name. That label is not the stored link.
- A consented unique match of a discoverable show can feed the pool. The pool does not store the show id. A hidden show does not enter.
- Suffix stripping means `My Show` normalizes to `my`. An em dash stays in the key.
- Outreach-materialized hidden shows have no `agent_id`, so they are not matched.

## O1: show ownership status, proofs, and the verified tie

### What was built

Two states, unclaimed and verified, plus a Pending tag. `shows.ownership_status` defaults to `unclaimed` and only allows those two values. Pending is not stored as a state. `getOwnershipState` sets `pending` when a `show_ownership_proofs` row is pending or an `agent_show_relationships` row is pending. The labels Verified, Unclaimed, and Pending are exported for owner and admin views. No screen renders them. There is no public badge. Discovery, scoring, booking, and visibility do not read the state.

`public.show_ownership_proofs` is the table O2 and O4 will write. This job does not write rows. Columns cover the code check (`code_hash` is sha256, never the plaintext), the target feed or channel, check and miss counts, and the decision fields. One verified proof per show. `getVerifiedProfileTies` treats a verified row as a tie on `(show_id, show_profile_id)`. Pending, rejected, contested, and expired rows are not ties. A null `show_profile_id` is not a tie. `podscan_id` is not read.

`isPayoutOwnerVerified(showId, showProfileId)` is true only when a verified proof ties that pair. It is not imported by `lib/payouts`, and it does not import payout, Stripe, billing, or aircheck code. Wiring it before the first payout is a separate job.

The three production writers that set `is_claimed: true` now pass false, matching `createShow`'s default. Search, not the stale line numbers in the job note: `importShows` in `lib/data/queries.ts`, `buildShowFromForm` in `app/(dashboard)/shows/shows-client.tsx` (add and edit), and `resolveOwnerShowId` in `lib/data/show-surfaces.ts`. The Shows form does not render the flag. `shows.is_claimed` is not dropped. The column comment marks it deprecated. `show_claims` is dropped at the end of 061. A DO block raises and stops the paste if the table has any rows. The check uses `to_regclass('public.show_claims')`, so a rerun after the drop still succeeds. It had 0 rows on Oct 24, 2026. Re-confirm that count read-only before applying.

Migration 061 is not applied. 065 and 066 are already on main. 061 does not grant or revoke on `shows`, so authenticated keeps SELECT only from 066.

### Where

- `supabase/migrations/061_show_ownership.sql`
- `supabase/migrations/061_show_ownership.test.ts`
- `lib/ownership/status.ts`
- `lib/ownership/status.test.ts`
- `lib/ownership/payout-gate.ts`
- `lib/ownership/payout-gate.test.ts`
- `lib/shows/apply-geography.ts` (third tie branch only)
- `lib/shows/apply-geography.test.ts`
- `lib/data/queries.ts` (`importShows` `is_claimed`)
- `app/(dashboard)/shows/shows-client.tsx` (`buildShowFromForm` `is_claimed`)
- `lib/data/show-surfaces.ts` (`resolveOwnerShowId` `is_claimed`)
- `docs/jobs/O1.md`

### Tests

`npx vitest run`: 2135 passed. The throwaway Postgres suite applies 001 through 060, then 065, then 066, then 061 twice. Anon cannot read proofs. Authenticated can read only its own proofs and cannot write. The policy `Owners read own ownership proofs` exists. Seeding one `show_claims` row makes 061 fail and leaves that row in place. Grant rows are in `docs/jobs/O1.md`. `npx tsc --noEmit` is clean and `npx next build` is green. No live writes.

### Known gaps

- `isPayoutOwnerVerified` is not called from `lib/payouts`. A payout can still run for an unverified owner until a separate job wires the helper. Do not wire it without Chris's OK.
- `lib/data/seed.ts` still sets `is_claimed: true` on demo rows. `scripts/seed-from-podscan.ts` and `scripts/seed-shows-only.ts` copy the field through. Those files are outside this job.
- No `updated_at` trigger on `show_ownership_proofs`. O2 sets `updated_at` when it writes.
- Ownership labels are not on any screen. Brand-facing UI must not grow a badge from this export.
- 061 is not applied on `ldtmhafewfifdizgfrnn`.

## L2

### What was built

Anonymized priors from booked on-platform deals. Booked means `signed`, `live`, `delivering`, or `completed`, with `cancelled_at` null. `show_signed` does not enter. A hidden show does not enter. A group needs at least 5 distinct brands (`coalesce(brand_profile_id, brand_id)`). The deal table stores no brand, deal, show, or user id. `agreed_cpm`, `agreed_placement`, and `agreed_episode_count` win when set. Outcome impressions are used only when `outcomes.booking_id` matches the deal. 069 does not replace `refresh_pooled_import_priors`. 068 is the only definition. A row stays out unless `matched_show_id` is set, `show_match_status` is null or `matched`, and the show is discoverable. Ambiguous rows and hidden shows stay out.

`loadPooledPriors` merges the two tables. Deal priors win on a shared key. Import priors fill the rest. Discovery already calls that loader. A daily cron rebuilds both tables behind `CRON_SECRET`. `/terms` shows the approved consent line.

### Where

- `supabase/migrations/069_pooled_deal_priors.sql` (not applied)
- `supabase/migrations/069_pooled_deal_priors.test.ts`
- `lib/learning/pooled-deal-priors.ts`
- `lib/learning/pooled-deal-priors.test.ts`
- `lib/learning/pooled-priors.ts`
- `lib/learning/pooled-priors.test.ts`
- `app/api/cron/pooled-priors/route.ts`
- `app/api/cron/pooled-priors/route.test.ts`
- `vercel.json` (one cron, `0 16 * * *`)
- `app/terms/page.tsx`
- `docs/jobs/L2.md`

### Tests

`npx vitest run supabase/migrations/069_pooled_deal_priors.test.ts lib/learning/pooled-deal-priors.test.ts lib/learning/pooled-priors.test.ts app/api/cron/pooled-priors/route.test.ts`

The throwaway Postgres suite applies 001 through 069, including 061 from main `4c5aa7b`. It checks 4 brands against 5, ignores cancelled, `show_signed`, and unsigned deals, drops five booked brands on a hidden show, keeps ambiguous and hidden-show rows out of the import pool, denies anon and authenticated select, execute, and truncate, and re-runs 069. It is skipped when Postgres binaries are absent. No live writes.

### Known gaps

- 069 is not applied. Do not refresh the hosted pool until Chris says so. 068 is on main.
- Backlog item j. On main `4c5aa7b`, `/terms` is not in `proxy.ts` `isPublicRoute`, and the footer Terms link is still `#`.
- The two pools are not summed. Each source keeps its own 5-brand bar so one brand cannot be counted twice.
- `outcomes` is joined on `booking_id = deals.id`. A `show_id`-only join is not used.

## A3: public API v1 writes recorded as pending actions (migration 070)

### What was built

The first public API v1 writes. `POST /api/v1/campaigns` (`write:campaigns`) and `POST /api/v1/outreach` (`write:outreach`) validate a JSON body and insert one `api_write_actions` row. The response is `202` with `{ action_id, status: "pending" }`. The same `Idempotency-Key` and the same payload hash returns that row with `200`. The same key with a different payload returns `409`. A unique-violation race re-reads and settles the same way.

Nothing is executed. These routes do not insert or update campaigns, deals, outreach, shows, or `agent_show_relationships`. They do not send email and they do not charge.

`withApiWrite` sits next to `withApiRead`. It resolves the bearer key, applies the same per-key rate limit, then requires the named scope. `Idempotency-Key` must be 1 to 128 printable ASCII characters after trim. A body over 64 KB is `413`. A body that is not `application/json`, or that fails `JSON.parse`, is `415`. Scope is checked before the body, so a read-only key is `403` without a body. A key whose `brand_id` is not a `profiles` row is `401` through the existing `keyTiedToUser` check.

`GET /api/v1/actions` and `GET /api/v1/actions/{id}` use `withApiRead` and the `read` scope. They return only the calling brand's rows, newest first, with the same cursor as the other lists. Another brand's id is `404`.

An outreach draft's show must be discoverable, or owned by the brand through a deal (`deals.brand_id` or a `brand_profiles` row for that user). Otherwise the response is `404` and no row is inserted. A replay of an already stored action skips that check.

The campaign body matches the manual brief submit checks: product, customer text or a reused pattern uuid, one to three goals, budget at least $5,000, and a flight preset or dates. Unknown keys are `422`. The outreach body requires a show id, a subject of 1 to 200 printable characters, and a body of 30 to 5000 characters.

Migration 070 creates `api_write_actions` with RLS on and zero policies. `service_role` is granted all privileges. `anon`, `public`, and `authenticated` are revoked, including `truncate`, `references`, and `trigger` on `authenticated`. The job placeholder was 069. That file was not created. 070 is not applied.

### Where

- `supabase/migrations/070_api_write_actions.sql`
- `supabase/migrations/070_api_write_actions.test.ts`
- `lib/api/v1/writes.ts`
- `lib/api/v1/writes.test.ts`
- `lib/api/v1/handler.ts` (`withApiWrite` added; `withApiRead` unchanged)
- `lib/api/v1/openapi.ts`
- `lib/api/v1/openapi.test.ts`
- `app/api/v1/campaigns/route.ts` (`POST` added; `GET` unchanged)
- `app/api/v1/outreach/route.ts`
- `app/api/v1/actions/route.ts`
- `app/api/v1/actions/[id]/route.ts`
- `app/api/v1/writes.route.test.ts`
- `docs/jobs/A3.md`

### Tests

`lib/api/v1/writes.test.ts`, `app/api/v1/writes.route.test.ts`, `supabase/migrations/070_api_write_actions.test.ts`, and `lib/api/v1/openapi.test.ts`. The route test asserts the only mutation is an insert into `api_write_actions`. The throwaway Postgres suite applies migrations 001 through 070, then applies 070 again, and checks RLS, constraints, and grants. No UI change, so no screenshots.

### Known gaps

- Approve and reject are on `/settings/agent-actions` (A4). A pending row stays pending until the brand decides there.
- A reused campaign pattern id is checked as a uuid. It is not loaded, so ownership of that pattern is not checked until something executes the action.
- `api_key_id` does not cascade when a key row is deleted. Deleting the profile still cascades the action through `brand_id`.
- The campaign payload has no derived name. The manual brief route builds that name when it creates the row. This route only records the brief fields.

## S4: signed-in shows SELECT

### What was built

Migration 071 replaces "Shows are publicly readable" (`USING (true)`) with "Shows readable by signed-in participants" `FOR SELECT TO authenticated`. A signed-in user sees a `shows` row when it is discoverable, when `shows.agent_id` is the caller, when the caller has an approved roster link, when the caller is `brand_id`, `agency_id`, or `agent_id` on a deal for that show, or when the caller has a verified tie. The tie is a deal whose `show_profile_id` is the caller's `show_profiles` row, or a `show_owner` row whose `contact_email` matches the caller's `profiles.email` and the caller has a `show_profiles` row. `show_profiles.podscan_id` is not a tie. There is no admin branch. The live `profiles_role_check` allows `brand`, `agency`, `agent`, and `show`.

O1 has not merged and `show_ownership_proofs` does not exist, so that third tie is a follow-up. Policies on `agent_show_relationships`, `deals`, `show_profiles`, and `profiles` do not read `shows`, so the checks stay inline. `idx_agent_shows_show_agent_approved` is new. Anon and public still have nothing on `shows`. Authenticated keeps `SELECT` only. `service_role` is unchanged. 071 is not applied.

No app code was edited. The session-read audit is in `docs/jobs/S4.md`.

### Where

- `supabase/migrations/071_shows_select_policy.sql`
- `supabase/migrations/071_shows_select_policy.test.ts`
- `docs/jobs/S4.md`

### Tests

`supabase/migrations/071_shows_select_policy.test.ts`. SQL checks always run. The throwaway Postgres suite applies 001 through 066, adds `shows.agent_id`, then main's 067 and every migration up to 070 that exists on disk, including PR 42's `068_past_campaign_show_match.sql`, then 071 twice. The #42 case fails when that 068 file is missing. The suite is skipped when Postgres binaries are absent. No UI change. Screenshots are not applicable.

### Known gaps

- An admin who is not the creator, an approved rep, a deal participant, or a verified tie no longer receives a hidden show from the session client. `GET` and `PATCH /api/shows/[id]`, `POST /api/shows/[id]/claim`, and `POST /api/shows/[id]/enrich` read `shows` before `isShowsAdmin` / `canEditShow`, so those routes 404 that case. Those files were not edited. There is no database admin signal to add to the policy.
- `getShowBySlug` (`lib/data/queries.ts:1113`) is a session read. A hidden show the caller cannot see returns null, including `createShow`'s slug-conflict return. `queries.ts` belongs to O1 and was not edited.
- The `show_ownership_proofs` branch waits until O1 has merged and the table exists.
- `001_initial_schema.sql` omits `shows.agent_id`. The live table has it. 071 reads it and does not add it.

## S-B: Secret scan

### What was built

A docs-only scan of the working tree and of every commit reachable from this clone (426 commits, 2655 blobs). Gitleaks 8.30.1 reported no leaks. The required prefix grep found zero credential-shaped values: no live Stripe key, no test Stripe key, no webhook secret with a real body, no JWT, no PEM private key, and no long `api_key` assignment. The report lists every prefix hit with file, commit, a 4-character prefix, and whether the line is in HEAD. The rotation list is empty. The report also records the GitHub clicks for Secret Protection and push protection, and the clicks to install the Socket GitHub app on `taylslate/taylslate`. No setting was changed.

### Where

- `docs/security/S-B_SECRET_SCAN.md`

### Tests

No vitest test. The check is re-running the two gitleaks commands in the report (history walk and `--no-git` tree walk) and `npx next build`. No page or component was edited. Screenshots are not applicable.

### Known gaps

- Gitleaks reports 401 commits scanned. `git rev-list --all` is 426, including 22 merges. The blob walk covers every object those 426 commits reach.
- Vercel env, Stripe, Supabase, DocuSign, and Resend dashboards were not read. A key that never entered git is outside this result.
- GitHub secret-scanning alerts were not downloaded, because the alert payload can contain the secret.
- `.gitignore` does not name `*.key`, `*.p12`, `*.pfx`, or `id_rsa`. None of those names are in history. The file was not edited.
- After `npx next build`, `gitleaks detect --no-git` also walks gitignored `.next` and flags local Next preview and cache keys. Those values are not in git. The clean-tree result is 0.

## H1

### What was built

Migration 072 locks the money columns on `profiles` and the writes on `payments`. `profiles_protect_money_columns` rejects a change to `platform_fee_percentage`, `plan`, `subscription_status`, `stripe_customer_id`, `stripe_subscription_id`, `stripe_connect_account_id`, `role`, `tier`, `seat_count`, or `campaigns_this_month` unless the caller is `service_role` or a migration role. A non-service insert may only start as `tier` `free`, `role` `brand` or `show`, and the defaults for the fee, plan, subscription status, Stripe ids, seat count, and monthly counter. `ensureProfile` still inserts `role` `brand` and `tier` `free` through the cookie client. Authenticated loses insert, update, delete, truncate, references, and trigger on `payments`. INSERT and UPDATE policies on `payments` are dropped. SELECT policies stay. Column UPDATE on the locked profile columns is revoked from authenticated. The table-level UPDATE grant stays so `full_name` still updates. The trigger is the enforcement.

`POST /api/onboarding/role` takes `{role}` for the signed-in user and writes `role` plus `tier` `free` with `supabaseAdmin`. The allowlist is `brand`, `agency`, and `agent`. `admin` is rejected. The write is allowed only before brand or show `onboarded_at` is set, and only while `role` is null or `brand` and the user has no campaigns, show profile, or roster link. `handleRoleSelect` calls this route. The picker, loading, and redirects are unchanged.

`POST /api/campaigns/outreach/send` requires `getAuthenticatedUser`, a `campaign_id`, and ownership (`campaigns.user_id`). It sends only when `show_id` and `contact_email` match a recommendation, YouTube recommendation, or expansion row stored on that campaign. Anything else is dropped. Caps are 50 drafts, 200 characters per subject, 10 KB per body, and 512 KB for the request. The From address and the email template are unchanged. Both outreach fetches in `campaign-detail.tsx` now send `campaign_id`.

072 is applied and verified on 2026-10-26: `payments` is SELECT-only for authenticated, trigger `profiles_protect_money_columns` exists, and a fee update as authenticated is rejected with 42501.

### Where

- `supabase/migrations/072_lock_money_columns.sql`
- `supabase/migrations/072_lock_money_columns.test.ts`
- `app/api/onboarding/role/route.ts`
- `app/api/onboarding/role/route.test.ts`
- `app/api/campaigns/outreach/send/route.ts`
- `app/api/campaigns/outreach/send/route.test.ts`
- `app/onboarding/page.tsx` (`handleRoleSelect` only)
- `app/(dashboard)/campaigns/[id]/campaign-detail.tsx` (the two outreach/send bodies only)
- `docs/security/S-A_FINDINGS.md` (copied from open PR 50, then SA-01, SA-02, and SA-03 status lines)
- `package.json` and `package-lock.json` (`@electric-sql/pglite`, dev dependency for the migration test)

### Tests

`npx vitest run supabase/migrations/072_lock_money_columns.test.ts app/api/onboarding/role/route.test.ts app/api/campaigns/outreach/send/route.test.ts`

PGlite proves an authenticated user cannot insert or update `payments`, cannot change any locked profile column, can update `full_name`, and `service_role` can change the fee. The `ensureProfile` insert passes. `tier` `pro` and `role` `agent` inserts from authenticated fail. Route tests cover 401, 403, the caps, 413, a dropped recipient, and the mocked Resend happy path. No live database write and no real email.

### Known gaps

- 072 is applied and verified on 2026-10-26. SA-01 and SA-02 are closed on `ldtmhafewfifdizgfrnn`.
- SA-03's route checks ship with this PR and do not wait on 072. There is still no cross-request rate limit. The per-request caps are the limit this job adds.
- The recipient allowlist is the contact email stored on the campaign JSON. The owner can still edit that JSON through the campaigns update policy, then send. Shows are not re-read from `shows.contact_email`.
- `ensureProfile` remains a cookie-client insert of `role` `brand` and `tier` `free`. The insert guard allows that shape and rejects anything else.
- A table-level UPDATE grant still covers the locked columns. The column revoke does not remove it. The trigger rejects the write.
- `reset_monthly_campaigns` is invoker and updates `campaigns_this_month`. Nothing in the app calls it. An authenticated call would now fail the trigger.

## S-A

### What was built

Read-only security inventory. Live `SELECT` against project `ldtmhafewfifdizgfrnn` on 2026-10-26. 43 public tables, 120 `app/api` routes, findings SA-01 through SA-24. No app code, migration, config, or settings change. No live writes, charges, or sends.

### Where

- `docs/security/S-A_FINDINGS.md`

### Tests

No new vitest tests. This job is docs only. Verification: the table count in the doc is 43, matching `pg_tables` for `public`. The route table has 120 rows, matching `route.ts` files under `app/api`. `git diff --stat` is only this file and the findings doc. `npx next build` is recorded on the PR. No page or component was touched. Screenshots are not applicable.

### Known gaps

- The audit did not send a user JWT. PostgREST writes in SA-01 through SA-05 and SA-24 are inferred from grants, policies, and the charge code, not from a live probe.
- `/callback` was not re-walked.
- `lib/stripe`, `lib/payouts`, `lib/billing`, and `lib/airchecks` were read and not edited.
- No migration was applied. Paul reviews. Do not merge.

## U1

### What was built

A brand or agency can search discoverable shows by name at `/shows/search`. The page calls the existing `GET /api/shows?search=` with `limit=50`. The typed value is trimmed, cut at 100 characters, and `%`, `_`, and `\` are escaped before they are sent. Results show name, platform, audience size, and category. Each row links to the existing brand show page at `/crm/[showId]`. Empty, loading, and error states are on the page. A hidden show (`is_discoverable` false) is dropped before render. Contact email, rate card, and the rest of the catalog payload are not rendered. An agent or a show who opens the URL is sent to `/dashboard`. `/shows` is unchanged.

The brand and agency nav in `lib/nav/items.ts` gained one entry, Search, pointing at `/shows/search`. Show and agent nav are the same list as before.

### Where

- `app/(dashboard)/shows/search/page.tsx`
- `app/(dashboard)/shows/search/search-client.tsx`
- `app/(dashboard)/shows/search/search-client.test.tsx`
- `lib/nav/items.ts` (the `BRAND_NAV` line only)
- `lib/nav/items.test.ts` (brand label list now includes Search; show and agent assertions are unchanged)
- `PRODUCT_BACKLOG.md` (Direct show search)

### Tests

`app/(dashboard)/shows/search/search-client.test.tsx` and `lib/nav/items.test.ts`.

Covers a hidden show excluded from the list, a brand seeing name, platform, audience, and category, the CRM link, an empty query making no request, a 401 response rendering the sign-in error, a failed search, wildcard escaping on the query string, the 50 row cap, and role gates: brand and agency render the page, signed-out goes to `/login`, no role goes to `/onboarding`, agent and show go to `/dashboard`. `GET /api/shows` already returns 401 with no session (`app/api/shows/route.test.ts`). No live writes.

### Known gaps

- `GET /api/shows` and `GET /api/shows/[id]` still return the full show, including contact and rate card, to any signed-in caller. This page does not render those fields. Those routes were not edited.
- Name search is `ilike` on `shows.name` only. A topic that is not in the name does not match. The API category param is an exact `categories` contains check and is not wired to this one box.
- `limit=50` is what this page sends. Other callers can still pass a limit up to 100.
- Wildcard escaping is on this page's request. A direct call to `GET /api/shows?search=` can still pass raw `%` and `_`.
- `/crm/[showId]` is the existing brand show page. It 404s unless that brand already has a contact, note, or deal for the show. There is no catalog profile route, and this job could not add one.
- `isRouteAllowedForRole("/shows/search", "brand")` stays false. The segment rule was not changed. This page checks brand or agency itself.
- `lib/brand/tokens.css` still does not list `/shows/search` in its page comment. That file was not edited.

## R1a: Onboarding rename: Sales Agent / Manager

### What was built

The onboarding role picker label for role id `agent` now reads "Sales Agent / Manager". The role value stays `agent`. Routes, the H1 role allowlist, login, OTP, and the show option are unchanged. Show self-sign-up stays out of this job.

The only user-facing copy of that label was the role card title in `app/onboarding/roles.tsx`. A search of the repo found no other "Agent / Talent Manager" or "Talent Agent" string. Fixture names such as "Northwind Talent" and the IO line "Publisher / Talent Representative" are not this label and were left alone.

### Where

- `app/onboarding/roles.tsx` (title text only)
- `docs/SENIOR_DEV_HANDOFF.md` (this section)

### Tests

`npx vitest run` (255 files, 2245 passed, 40 skipped), `npx tsc --noEmit`, and `npx next build` all passed. `app/onboarding/roles.test.tsx` still asserts the ids are brand, agency, and agent, with show excluded. No migration. No live data writes.

### Known gaps

- The card description is still "I represent shows and manage their ad inventory". Only the title changed.
- R1b (show self-sign-up) is not in this change. It waits for S-E rate limits.
- Screenshots were taken against a local mock auth server so the signed-in picker could render without a live Supabase write.

## S-K

### What was built

`GET /api/shows`, `GET /api/shows/[id]`, `GET /api/v1/shows`, and `GET /api/v1/shows/[id]` no longer return the show object to every caller. The JSON is built from an allowlist: `id`, `name`, `platform`, `audience_size`, `categories`, plus `image_url` and `description` when those values are non-empty strings. `image_url` is the existing image column. Contact, rate card, sponsors, slots, demographics, and every other key are absent for a caller with no tie.

The full show object is still returned for a show the caller owns or is otherwise tied to. A tie is the caller's `show_profiles` row in `getVerifiedProfileTies` (a deal `show_profile_id`, a `show_owner` contact email, or a verified ownership proof). `show_profiles.podscan_id` is not read and is not a tie. A brand or agency with a `deals` row on that show (`brand_id`, `agency_id`, or the caller's `brand_profile_id`) also receives the full object for that show only. An approved `agent_show_relationships` row does too. An agent still receives their own roster from the approved-link query on `GET /api/shows`, in full, and that path does not call `getVerifiedProfileTies`. A requested `limit` is still forwarded and still clamps at 100. There is no new default of 50. The U1 search client sends `limit=50`. Signed-out callers still receive 401. A missing API key on `/api/v1/shows` still receives 401. A key without `read` still receives 403. `POST /api/shows` and `PATCH /api/shows/[id]` are unchanged. Hidden-show visibility on `GET /api/shows/[id]` is unchanged: a non-creator who is not an admin still gets 404. A creator or admin with no tie gets the public allowlist.

New Deal reads `rate_card` only through an optional lookup. With no rate card the CPM field stays empty and the page does not throw. A present card still fills the CPM for the selected placement.

SA-25 is marked fixed for those four GET handlers.

### Where

- `app/api/shows/route.ts` (`GET` only)
- `app/api/shows/route.test.ts`
- `app/api/shows/[id]/route.ts` (`GET` only)
- `app/api/shows/[id]/route.test.ts`
- `app/api/v1/shows/route.ts` (`GET` only)
- `app/api/v1/shows/[id]/route.ts` (`GET` only)
- `app/api/v1/reads.route.test.ts` (show field assertions and owner / verified-rep cases; scope test unchanged)
- `app/(dashboard)/deals/new/page.tsx` (rate card handling only)
- `app/(dashboard)/deals/new/page.test.tsx`
- `lib/shows/public-fields.ts`
- `lib/shows/public-fields.test.ts`
- `docs/security/S-A_FINDINGS.md` (SA-25)

### Tests

`npx vitest run lib/shows/public-fields.test.ts app/api/shows/route.test.ts app/api/shows/[id]/route.test.ts app/api/v1/reads.route.test.ts app/(dashboard)/deals/new/page.test.tsx`

Covers a brand with no tie (public fields only, no contact, no rate card, podscan id not passed into the tie lookup), an owner (full row), a verified rep (full row), and an anonymous caller (401) on `GET /api/shows`, `GET /api/shows/[id]`, and both `/api/v1/shows` handlers. The v1 scope test still expects 403 `API key lacks the required scope.` for a write-only key. New Deal renders when the catalog row has no `rate_card`, leaves the CPM input empty, and still fills 25 when `midroll_cpm` is present.

Clients of `GET /api/shows` on this branch:

- `app/(dashboard)/dashboard/dashboard-client.tsx` reads `length` and `platform` only. Both remain.
- `app/(dashboard)/deals/new/page.tsx` reads `name`, `audience_size`, and `rate_card`. A missing card leaves the rate empty.
- `app/(dashboard)/shows/shows-client.tsx` fetches `GET /api/shows` only when `initialShows` is omitted. `/shows` always passes `initialShows` from the server query, so that fetch does not run. The fallback would read `contact` and `rate_card`. Not edited.
- U1 (`origin/cursor/u1-brand-show-search-4cb2`, not on main) `toPublicShow` reads `id`, `name`, `platform`, `audience_size`, `categories`, and `is_discoverable`. It does not read `contact` or `rate_card`. A missing `is_discoverable` does not drop the row. That file was not edited.

`/deals/new` is behind the auth gate, so this run did not capture a signed-in before/after screenshot. The page layout is unchanged. The rate field behavior is covered by `page.test.tsx`.

### Known gaps

- The server does not add a 50-row cap. `limit` still clamps at 100, and a request with no limit still returns the discoverable catalog. The 50 cap lives on the U1 search client, which is not merged.
- An admin or creating agent with no tie receives public fields on `GET /api/shows/[id]`. There is no admin branch for the field allowlist, matching the shows SELECT policy. Hidden-show visibility is unchanged.
- A tie lookup that throws returns public fields for that request. The sensitive keys stay off the JSON.
- `shows-client.tsx` still has an unused fallback that would read `contact` and `rate_card`. It does not run while `/shows` passes `initialShows`.
- No migration. Nothing was applied to `ldtmhafewfifdizgfrnn`. No live write, charge, or send.

## V1

### What was built

An internal admin can switch the dashboard between Brand, Show, and Sales Agent from the signed-in admin account. The session user does not change. The view is one of the admin-owned test accounts in `lib/admin/test-accounts.ts` (Test Brand 1, Test Show 1). The cookie value is `test:<key>`. It is not a user id. Every read of that cookie checks the verified session email against `INTERNAL_ADMIN_EMAILS` again.

Non-admins keep the existing brand/show switch. A non-admin who posts `agent`, or a role they do not own, is rejected. Agent has an entry, `ADMIN_VIEW_AGENT`, whose user id is the empty constant `ADMIN_TEST_AGENT_USER_ID`. While that constant is empty, the Agent control is disabled with "No test agent configured" and `POST /api/view-mode` rejects `agent`. No user or profile is created.

The sidebar (`components/layout/Sidebar.tsx`) shows "Viewing as Test Brand 1" or "Viewing as Test Show 1" and an Exit button that clears the cookie. Admin pages still check `isInternalAdmin` on the session email. The view cookie does not open them.

Charges, payouts, and card changes return 403 while that admin view cookie is active. A forged `test:` cookie on a non-admin session is ignored, and those routes keep their previous behavior. The existing `brand` / `show` cookie is not a money block.

There is no `audit_log` table (S-F has not shipped one). TODO: when `audit_log` exists, write one row for each admin view switch (who, from, to, when).

### Where

- `app/api/view-mode/route.ts` (POST admin branch and GET)
- `components/layout/Sidebar.tsx` (view switch and banner)
- `lib/admin/test-accounts.ts` (`ADMIN_TEST_AGENT_USER_ID`, `ADMIN_VIEW_AGENT`)
- `lib/admin/view-guard.ts`
- `lib/data/queries.ts` (`getEffectiveRole` only)
- `app/(dashboard)/layout.tsx` (stale view cookie clear only)
- Guard at the top of `app/api/deals/[id]/charge-episode/route.ts`, `app/api/deals/[id]/setup-intent/route.ts`, `app/api/payouts/early/route.ts`, `app/api/stripe/payment-method/setup-intent/route.ts`, `app/api/stripe/payment-method/[id]/route.ts`, `app/api/stripe/customer/create/route.ts`

### Tests

`npx vitest run app/api/view-mode/route.test.ts lib/data/effective-role.test.ts lib/admin/view-guard.test.ts components/layout/Sidebar.test.tsx`

Covers a non-admin rejected for agent and for a role they do not own, a forged `test:` cookie ignored without an admin session, admin brand and show switches, agent rejected while `ADMIN_TEST_AGENT_USER_ID` is empty, and each listed money route returning 403 in the switched view and the previous result outside it.

### Known gaps

- TODO: log each admin view switch to `audit_log` when S-F adds that table. Nothing is written today.
- `ADMIN_TEST_AGENT_USER_ID` is empty. Agent cannot be selected. No agent user was created.
- The view changes the dashboard role and the banner. Reads and writes stay on the signed-in admin id. Test Show 1's rows are not loaded, and nothing is written as that user.
- `lib/stripe`, `lib/payouts`, and `lib/billing` were not changed. No migration.

## S-E: Rate limits

### What was built

Migration 073 adds `public.rate_limit_events` and `public.rate_limit_hit(bucket, key, max, window_seconds)`. The function is `SECURITY DEFINER` with `search_path = public`. It locks the bucket and key, deletes rows older than 2 days, and inserts a hit only when the count inside the window is still under max. RLS is on with no policy. `service_role` has select, insert, update, delete, and execute. anon, authenticated, and public have none. Authenticated also has truncate, references, and trigger revoked. 073 is not applied. Nothing was run against `ldtmhafewfifdizgfrnn`.

`lib/security/rate-limit.ts` calls that function through `supabaseAdmin`. Email keys are the SHA-256 of the lowercased address. User keys are the user id. IP keys are the first `x-forwarded-for` hop, then `x-real-ip`. Over the limit the route returns 429, `Retry-After`, and `Too many requests. Try again later.` A database error fails closed on code send, verify, magic, outreach send, and uploads (503 `unavailable`). `failureMode: "open"` is for a read. No read route uses it.

Checks sit at the top of the handler, after the existing auth or token gate where that gate has to run first. Login code send runs before the profile lookup, so a known email and an unknown email get the same 429. The existing `login_otp_consume` rules are unchanged.

### Where

- `supabase/migrations/073_rate_limits.sql`
- `supabase/migrations/073_rate_limits.test.ts`
- `lib/security/rate-limit.ts`
- `lib/security/rate-limit.test.ts`
- `docs/security/RATE_LIMITS.md`
- `app/api/auth/magic/route.ts` (10 per IP per hour)
- `app/api/auth/login/otp/route.ts` (3 per email per 15 minutes, 10 per IP per hour)
- `app/api/auth/login/otp/verify/route.ts` (5 per email per 15 minutes)
- `app/api/campaigns/outreach/send/route.ts` (20 per user per hour, 100 per user per day)
- `app/api/outreach/route.ts` (same outreach caps)
- `app/api/deals/import/route.ts` (20 per IP per hour)
- `app/api/shows/import/route.ts` (20 per user per hour)
- `app/api/show-profile/media-kit/route.ts` (20 per user per hour)

B1 route, not on this branch: `POST /api/reps/roster/import` (open PR 48). The limit is 10 per user per hour via `enforceRosterImport`. Its 500-row and 1 MB caps stay on that branch.

Route tests that already mocked `rpc` or `supabaseAdmin` now let `rate_limit_hit` return true, or mock `enforceUpload` as allowed, so the previous success responses stay. Those files are `app/api/auth/login/otp/route.test.ts`, `app/api/auth/login/otp/verify/route.test.ts`, `app/api/campaigns/outreach/send/route.test.ts`, `app/api/outreach/route.test.ts`, `app/api/deals/import/route.test.ts`, `app/api/shows/import/route.test.ts`, and `app/api/show-profile/media-kit/route.test.ts`.

### Tests

`npx vitest run lib/security/rate-limit.test.ts supabase/migrations/073_rate_limits.test.ts`

The helper test trips and resets every constant, checks email-hash and IP keys, verify lockout, identical 429 bodies for a known and an unknown email, fail-closed send and outreach, fail-open reads, and unchanged under-limit responses for magic, campaign outreach send, deal import, media kit, and show import. PGlite applies 073 twice and shows anon and authenticated cannot select, insert, update, delete, or execute. `service_role` can execute and select. Each window denies at max and allows again after the rows are older than the window. No live database write and no real email.

No page or component was edited. Screenshots are not applicable.

### Known gaps

- 073 is not applied. Wired routes fail closed until Chris applies it after merge.
- `POST /api/reps/roster/import` is not in this tree. The one-line `enforceRosterImport` call is still to be added on that branch. The 500-row and 1 MB caps were not edited.
- `POST /api/deals/import` is limited by IP. Adding `getAuthenticatedUser` on the PDF branch would change a path that currently does not load a session.
- Verify counts every 6-digit attempt, including one that will succeed. `login_otp_consume` still locks wrong codes until a later send.
- `POST /api/auth/magic/start`, outreach generate, pitch accept/counter/decline, and the discovery, interpret, and enrich routes are outside this job's file list and are still unlimited.
- Show CSV import still has no byte or row cap. Media-kit inflate still has no output cap.

## D1

### What was built

A new campaign created by `POST /api/campaigns/brief` stores `platforms: ["podcast", "youtube"]` on both inserts (draft, and submit when no campaign id exists). Conviction discovery still uses the stored list when it is non-empty, so that new campaign's `discover()` brief includes `youtube`. When `platforms` is missing or empty, the fallback is `["podcast", "youtube"]`. A campaign that already stores `["podcast"]` stays podcast-only. Seed and admin routes are unchanged. No platform picker. Scoring, YouTube filters, quotas, and enrichment are unchanged. No backfill.

### Where

- `app/api/campaigns/brief/route.ts` (both `createCampaign` platform defaults)
- `app/api/campaigns/brief/route.test.ts`
- `lib/discovery/conviction-discovery.ts` (empty-platforms fallback only)
- `lib/discovery/conviction-discovery.test.ts`
- `docs/SENIOR_DEV_HANDOFF.md`

### Tests

`npx vitest run app/api/campaigns/brief/route.test.ts lib/discovery/conviction-discovery.test.ts` (75 passed).

The brief route test asserts both inserts pass `platforms: ["podcast", "youtube"]`. Conviction discovery asserts a new campaign (`["podcast", "youtube"]`) and an empty platform list both pass `youtube` into `discover()`, and a stored `["podcast"]` list does not.

Full `npx vitest run`: 263 files, 2338 passed, 40 skipped. `npx tsc --noEmit` clean. `npx next build` compiled and generated 134 pages.

No page or component was edited. Screenshots are not applicable.

### Known gaps

- Existing campaigns are not backfilled. Discovery for a row that already stores `["podcast"]` does not call YouTube.
- There is still no platform picker. Every new brief-route campaign searches both.
- YouTube filters, quotas, and enrichment are unchanged. A YouTube API error still lands in discovery `errors` and `sources.youtube` can stay 0.
- Live confirmation waits on deploy. Chris runs a new campaign. YouTube calls should show in the runtime logs within the hour, and the discovery report should have `sources.youtube > 0` or a YouTube error.
- No migration. Nothing was applied to `ldtmhafewfifdizgfrnn`. No live write, charge, or send.

## D2

### What was built

YouTube discovery search now sends `regionCode=US` and `relevanceLanguage=en`. That covers both `search.list` calls in `YouTubeClient`: channel search (`searchChannels`) and the recent-video search inside `getRecentVideoStats`. The same two methods are what `discoverFromYoutube` calls. Min-views, video-count, quotas, weights, bands, and tiering are unchanged.

Audience fit was not changed. A YouTube channel with no demographics already takes the podcast path: no age, gender, or country signal means audience fit 50, `degraded: true`, `coverage: 0` (`NEUTRAL_DEGRADED_SCORE`). A structured target on the brief does not turn that gap into a low measured score. `hydrateCandidateDemographics` already skips non-podcast platforms on the Podscan fetch, so a discovered YouTube channel stays at `{}` unless a same-slug catalog row already has demographics.

What pulled campaign `17e94ff3`'s YouTube channels into the low band is not missing audience data. `youtubeChannelToShow` copies YouTube topic categories into `categories` and `audience_interests`. Those categories are a measured topical score: zero token overlap with the ring scores 20 and `degraded: false`, while a channel with no categories stays unmeasured at 50. `fillPurchasePower` then writes a purchase-power proxy from the same categories before scoring. The exact topic `Entertainment` maps to 25. With audience pinned at the unmeasured 50, a low measured topical score (and, when the topic is low-tier, purchase power 25) composites under the medium floor of 50. Off-market channels from the unfiltered search are the inventory that hits that path. The US/English search params are the change that should shrink that inventory. Scoring was left alone.

### Where

- `lib/enrichment/youtube.ts` (search params on both `/search` calls only)
- `lib/enrichment/youtube.test.ts`
- `lib/scoring/conviction.test.ts` (missing-data equality only; `conviction.ts` unchanged)
- `docs/SENIOR_DEV_HANDOFF.md`

`lib/discovery/hydrate-demographics.ts` was read and not edited. Its existing test already skips a YouTube candidate with a podscan id.

### Tests

`npx vitest run lib/enrichment/youtube.test.ts lib/scoring/conviction.test.ts` (29 passed).

Channel search and recent-video search both assert `regionCode=US` and `relevanceLanguage=en`. Conviction asserts a YouTube channel with empty demographics matches a podcast with the same inputs on audience fit, degraded flag, coverage, and composite, including when the brief has an age and gender target. A third case shows an `Entertainment` topic drops topical relevance and the composite while audience fit stays 50.

Full `npx vitest run`: 264 files, 2343 passed, 40 skipped. `npx tsc --noEmit` clean. `npx next build` compiled and generated 134 pages.

No page or component was edited. Screenshots are not applicable.

### Known gaps

- `searchChannels` and `getRecentVideoStats` are shared with `POST /api/shows/[id]/enrich` and the enrich-batch route. Those admin searches now send the same US/English params. A non-US channel looked up by name can miss.
- `regionCode` on the recent-video search can drop videos that are not viewable in the US. That can change average views. The 10,000-view and 20-video filters were not edited.
- `relevanceLanguage` is a YouTube relevance hint, not a hard language filter. `regionCode` is the country constraint.
- Same-slug DB hydration can still copy a catalog show's demographics onto a YouTube candidate. That is measured data, not the missing-data path.
- Weights, band thresholds, and tiering were not changed. A US/English channel whose topics do not overlap the ring can still land in the low band.
- No migration. Nothing was applied to `ldtmhafewfifdizgfrnn`. No live write, charge, or send.
- Live confirmation waits on deploy. Chris runs a new campaign. Compare that run's YouTube band spread, read-only, to campaign `17e94ff3` (18 YouTube channels, all low, average composite 42, against 152 medium or high podcasts).

## D3

### What was built

The "Scoring the show universe" state now leaves on its own when discovery finishes. Campaign `17e94ff3` had already finished discover with no errors, and the scoring state stayed up until a reload.

`runDiscovery` was calling `startTransition(() => router.refresh())` and treating `useTransition`'s `isPending` as the bridge until the server component re-read. On Next 16 that pending flag does not settle, so the scoring branch stayed true and the refreshed props did not replace it. A reload worked because it never entered that transition.

The success path now calls `router.refresh()` on its own. `discovering` stays true until the server props (`universe`, `discoveryRan`, or `tiered`) change identity, which is the re-read landing. Results render then, and the re-run button returns to "Re-run discovery". An HTTP error, a thrown request, and a 409 clear `discovering` immediately and do not refresh. Layout, copy, styles, animations, and the discover API are unchanged.

### Where

- `app/(dashboard)/campaigns/[id]/conviction-discovery-view.tsx` (discover-completion state only)
- `app/(dashboard)/campaigns/[id]/conviction-discovery-view.test.tsx`
- `docs/SENIOR_DEV_HANDOFF.md`

### Tests

`npx vitest run "app/(dashboard)/campaigns/[id]/conviction-discovery-view.test.tsx"` (35 passed).

The new cases cover a refresh that never resolves: scored props replace the scoring state and show the result, an empty re-read shows the empty copy, an HTTP 500 shows the error, and a thrown request shows the network error. In each failure the scoring state is gone and `router.refresh` is not called. The 409 notice still replaces the scoring state.

Full `npx vitest run`: 264 files, 2347 passed, 40 skipped. `npx tsc --noEmit` clean. `npx next build` compiled and generated 134 pages.

A local render of this component (fetch stubbed, so no discover POST) went from "Scoring the show universe" to The Recovery Lab with "Re-run discovery" enabled, without a reload. The error query cleared the scoring state to "Discovery didn't complete". Shots: `d3-before-scoring.png`, `d3-after-results.png`, `d3-error-cleared.png`.

### Known gaps

- Completion is a change in server prop identity. If `router.refresh()` bails out because the RSC payload is unchanged, `discovering` stays true. A discover that writes scores, or that flips `discoveryRan`, changes that payload.
- The portfolio-override refresh still uses its own `startTransition`. It keys the busy state off `recomputing`, which is cleared in `finally`, not off `isPending`.
- No live discover was run. Campaign `17e94ff3` was not loaded. No migration. Nothing was applied to `ldtmhafewfifdizgfrnn`. No live write, charge, or send.

## D4

### What was built

YouTube discovery runs one search per confirmed ring, from that ring's own label, capped at `MAX_YOUTUBE_SEARCHES = 4`. Each search uses `maxResults` 25. `searchChannels` still sends `regionCode=US` and `relevanceLanguage=en`. Channels are deduped by channel id across the searches. A brief with no ring labels still uses the single interest/keyword query.

After the channel-details call, a channel is kept only when `snippet.country` is US, or when country is missing and `snippet.defaultLanguage` or the title/description reads as English. Any other set country (IN, GB, and the rest) is dropped before the view and video filters and before scoring. The min average views, video-count, and brand-channel filters are unchanged. The zero-view YouTube filter and simulcast merge are unchanged. Podcast query building is unchanged.

Channel details now request `snippet,statistics,topicDetails,brandingSettings`. `statistics` stays because the video-count and view filters read it. Wikipedia topic URLs become readable labels. `brandingSettings.channel.keywords` is split (quoted phrases stay together). Both land on `categories` and `audience_interests`, the same fields a podcast's genres use. Topical relevance reads those two fields and nothing else. A channel with neither topics nor keywords stays on the unmeasured path (topical relevance 50, degraded).

Quota per run, Data API units (`search.list` = 100, `channels.list` = 1, `videos.list` = 1): channel search 4 x 100 = 400; channel details 1 per batch of 50 ids, worst case 4 x 25 = 100 channels = 2; recent video stats still run for the top 3 channels that pass the market filter, each one search.list (100) plus one videos.list (1) = 303. Worst case 400 + 2 + 303 = 705. A failed ring search is recorded on `errors` and the other rings still return.

### Where

- `lib/discovery/category-mapping.ts` (`buildYouTubeQueries`, `MAX_YOUTUBE_SEARCHES`)
- `lib/discovery/category-mapping.test.ts`
- `lib/discovery/discover-shows.ts` (per-ring search, dedupe, market filter, quota constant)
- `lib/discovery/discover-shows.test.ts`
- `lib/enrichment/youtube.ts` (detail parts, topic labels, keywords, `defaultLanguage`)
- `lib/enrichment/youtube.test.ts`
- `lib/discovery/format-discovered-show.ts` (`youtubeChannelToShow` topic mapping)
- `lib/discovery/format-discovered-show.test.ts`
- `lib/discovery/conviction-discovery.ts` (`ring_terms` on the brief only)
- `lib/discovery/conviction-discovery.test.ts` (that field only)
- `lib/scoring/conviction.ts` (`topicalRelevanceInputs` only)
- `lib/scoring/conviction.test.ts`
- `docs/SENIOR_DEV_HANDOFF.md`

### Tests

`npx vitest run lib/discovery/category-mapping.test.ts lib/discovery/discover-shows.test.ts lib/discovery/format-discovered-show.test.ts lib/enrichment/youtube.test.ts lib/scoring/conviction.test.ts lib/discovery/conviction-discovery.test.ts` (120 passed).

Covers the 4-search cap, per-ring queries that do not mix in other rings' keywords, duplicate labels, dedupe across searches, detail batches of 50, US kept, IN dropped, missing country + English kept, missing country + non-English dropped, a failed ring search, topic URL to label, keyword splitting, the detail `part` list, and a YouTube show with fitness/nutrition topics scoring topical relevance 85 on the same inputs as a podcast with those genres. A recovery podcast fixture stays at topical relevance 85, audience fit 50, purchase power 50. The podcast query list for a health brief is unchanged.

Full `npx vitest run`: 265 files, 2371 passed, 40 skipped. `npx tsc --noEmit` clean. `npx next build` compiled and generated 134 pages.

No page or component was edited. Screenshots are not applicable.

### Known gaps

- Country other than US is dropped even when the copy is English. A UK, CA, or AU channel with `snippet.country` set does not reach scoring. A channel with no country and English copy does.
- When country and `defaultLanguage` are both missing, Latin-script titles with no foreign function words are treated as English. A non-English name in Latin letters can pass. Devanagari, Arabic, CJK, and Latin function words such as para/los/und are dropped.
- If `defaultLanguage` is not English but the title or description reads as English, the channel is kept. The rule is country missing AND (language tag OR the text).
- Recent video stats still cost 3 search.list calls (300 units) on top of the 400 channel-search units. The documented worst case is 705, not 400.
- `searchChannels` is shared with the enrich routes. Those admin lookups still send `regionCode=US` and `relevanceLanguage=en` (D2).
- A channel whose topics do not overlap the ring can still score topical relevance at 20 (measured, not degraded) and land in the low band. Weights, band thresholds, and tiering were not changed.
- No migration. `categories` is already `string[]` and holds the labels. Nothing was applied to `ldtmhafewfifdizgfrnn`. No live write, charge, or send.
- Live confirmation waits on deploy. Chris or Angus runs a new More/Less campaign. Compare, read-only, to `cd7d3972`: YouTube channel count, countries, band spread, and topical relevance average. Quota errors show on the discovery `errors` list and in the runtime log as `YouTube query ... failed`.

## D5

### What was built

YouTube discovery was searching one raw ring label. Campaign `25f63dd0` sent `ingredient-literate women's wellness`, got 0 channels, and never reached the market filter. D4 builds queries from ring labels only and drops the interest query whenever any ring exists.

`buildYouTubeQueries` now normalizes each ring label before search. Hyphens and slashes become spaces, possessive `'s` is removed, other punctuation is dropped, and only the first 5 words are kept. `ingredient-literate women's wellness` becomes `ingredient literate women wellness`. A curly apostrophe is treated the same way.

When that list is shorter than `MAX_YOUTUBE_SEARCHES` (4), the function tops up with `buildYouTubeQuery(brief)` (the existing interest and keyword query), then shorter tails of each ring: the last 3 words, then the last 2. A tail drops punctuation but keeps the letter s, so `women's wellness` becomes `womens wellness`. Duplicates are skipped. The list never exceeds 4. Four ring queries still do not take a top-up. A brief with no ring labels still uses the single interest query.

`discoverFromYoutube` still logs each query and its channel count. If every search returns 0 channels, it runs the interest query once more when that string was not already searched and the run is still under 4 searches. Four empty searches do not add a fifth. Channels from that retry go through the same dedupe and market filter, then the same view and video filters. Those filters, scoring, weights, bands, podcast queries, the UI, env, and the database were not changed. The quota worst case stays 4 channel searches (705 units).

### Where

- `lib/discovery/category-mapping.ts` (`buildYouTubeQueries`, label normalization, top-up)
- `lib/discovery/category-mapping.test.ts`
- `lib/discovery/discover-shows.ts` (YouTube query loop and the empty retry only)
- `lib/discovery/discover-shows.test.ts`
- `docs/SENIOR_DEV_HANDOFF.md`

### Tests

`npx vitest run lib/discovery/category-mapping.test.ts lib/discovery/discover-shows.test.ts` (2 files, 27 passed).

Covers label normalization (hyphen, slash, straight and curly possessive `'s`, punctuation, 5-word cap), top-up for one ring `ingredient-literate women's wellness` plus Health & Wellness (`ingredient literate women wellness`, `fitness workout`, `literate womens wellness`, `womens wellness`), 4 rings with no top-up, the cap when tails would exceed 4, blank labels, the no-ring interest fallback, the podcast query list unchanged, one empty retry, no second interest search, no fifth search, no retry after a hit, and retry hits still passing the market filter.

Full `npx vitest run`: 265 files, 2380 passed, 40 skipped. `npx tsc --noEmit` clean. `npx next build` compiled and generated 134 pages.

No page or component was edited. Screenshots are not applicable.

### Known gaps

- Four ring queries that all return 0 do not get the interest retry. That would be a fifth `search.list` (100 more units). The cap stays at 4.
- When top-up already included the interest query, the empty retry does not search it again.
- A ring brief with no mapped interests and no keywords tops up with `buildYouTubeQuery`'s existing fallback, `popular creator`.
- The full ring query drops possessive `'s` (`women`). The shorter tail keeps the s (`womens`). Both can run when the cap has room.
- Normalization changes search text only. Stored ring labels are unchanged.
- Market filter, min views, video count, brand-channel filter, scoring, weights, bands, and podcast query building were not changed.
- No migration. Nothing was applied to `ldtmhafewfifdizgfrnn`. No live write, charge, or send.
- Live confirmation waits on deploy. Rerun a 1-ring campaign. Read-only: more than one YouTube query in the logs, a nonzero channel count, then the market filter count and YouTube rows in `conviction_scores`. Campaign `25f63dd0` is the reference (one query, `ingredient-literate women's wellness`, 0 channels).

## D6

### What was built

YouTube discovery now logs every stage where a channel can disappear. Filters, thresholds, scoring, weights, the returned shows, the UI, env, and the database are unchanged.

`discoverFromYoutube`, after the existing market-filter line, logs exclusive drop counts for the three post-filters in the same order they already ran: `videoCount < 20`, brand-keyword description match, and `avgViews < 10000`. A channel dropped by an earlier check is not counted again. The brand-keyword line names the first matching keyword for the first 5 channels (channel title and keyword). It also logs the median average views of the channels that survive all three, and the count returned. The median of an even count is the average of the two middle values. When nothing survives, the median is `n/a`.

The outer catch still pushes `YouTube discovery failed: ...` and returns `[]`. It also `console.error`s the message and stack. A `key=` value in that message, in a per-query YouTube error, and in the stack is replaced with `key=[redacted]` before it is logged or pushed onto `errors`.

`runConvictionDiscovery` logs podcast and YouTube counts at five points: after discover, after `excludeExcludedGenres`, after `excludeDeadYouTube`, after `mergeSimulcasts`, and after scoring. The scoring line counts kept entries, so a show on two rings is counted twice. A simulcast YouTube row counts as podcast after the merge, because the podcast row is the one that remains. Each string in `discovery.errors` is redacted with the same helper, `console.warn`ed, and copied onto the result `errors` array. `redactSecretParams` lives in `lib/discovery/redact-secrets.ts`.

### Where

- `lib/discovery/discover-shows.ts` (log lines and the catch only)
- `lib/discovery/conviction-discovery.ts` (log lines only)
- `lib/discovery/redact-secrets.ts` (`redactSecretParams`)
- `lib/discovery/discover-shows.test.ts`
- `lib/discovery/conviction-discovery.test.ts`
- `docs/SENIOR_DEV_HANDOFF.md`

### Tests

`npx vitest run lib/discovery/discover-shows.test.ts lib/discovery/conviction-discovery.test.ts` (2 files, 74 passed).

The YouTube fixture asserts the returned shows equal the shows `youtubeChannelToShow` builds for the four survivors (including a channel at exactly 20 videos and exactly 10,000 average views). The same run asserts the drop counts, the two named keywords, the survivor median, and the returned count. A six-channel brand fixture returns `[]` and names only the first 5 keywords. A thrown channel-details error returns `[]`, stores the redacted message on `errors`, and logs the message and stack with `key=` redacted. A non-Error throw logs `unknown error`. A conviction run whose discovery error is `key=ABC` warns and stores `key=[redacted]` and does not contain `ABC`.

The conviction fixture runs the same shows through `excludeExcludedGenres`, `excludeDeadYouTube`, `mergeSimulcasts`, `fillPurchasePower`, and `scoreCandidatesAgainstRings`, and asserts the orchestrator returns those shows and scores. The five log lines are `podcast=1 youtube=4`, then `1/3`, `1/2`, `1/1`, and after two rings `podcast=2 youtube=2`. Both discovery errors are warned and still present on the result.

Full `npx vitest run`: 265 files, 2386 passed, 40 skipped. `npx tsc --noEmit` clean. `npx next build` compiled and generated 134 pages.

No page or component was edited. Screenshots are not applicable.

### Known gaps

- These lines go to the runtime log only. They are not stored on the campaign.
- Early returns before the post-filters (no client, no queries, no channel ids, no details, or zero channels after the market filter) do not print the post-filter lines. The market-filter line still prints when channel details came back.
- The brand-keyword line uses the first keyword in the existing list, and only the first 5 dropped channels. Later matches are a count only.
- `key=` values are redacted in the YouTube error log, the per-query YouTube warning, and the discovery `errors` entries those paths produce. Other error strings are unchanged.
- The scoring count is entries, not distinct shows. A simulcast's YouTube row is gone after merge and the podcast row carries that surface.
- Filters, thresholds, scoring, weights, and the shows returned were not changed. This does not fix campaign `ce672dc1`. It names the stage.
- No migration. Nothing was applied to `ldtmhafewfifdizgfrnn`. No live write, charge, or send.
- Live confirmation waits on deploy. Rerun `ce672dc1` or a new 1-ring campaign within the hour. Read the YouTube count at each logged stage, and any `YouTube discovery failed` error. D7 is the fix against that stage.

## D7

### What was built

YouTube pre-filters keep more real US creators. The dead-YouTube filter, the market filter, scoring, weights, bands, tiers, podcast discovery, the UI, env, and the database are unchanged.

Brand check is `youtubeBrandMatch`. Phrases match on word boundaries. Bare "shop" and "store" are not description keywords, so "shop my favorites" and "merch store" stay, and so do "workshop" and "restore". A description marks a brand only when it has a strong commercial phrase and no creator signal. The phrases are "official website", "our products", "buy now", "free shipping", "use code", "customer service", and "order now". Creator signals, also word boundaries in the description, are: i, i'm, i am, my, me, host, creator, podcast, youtuber, vlog, vlogs, vlogger, merch, favorite, favorites. A title that ends with Inc, LLC, Official, Store, Shop, or Co is a brand even when the description has a creator signal. A trailing period on the title is ignored. The D6 match log is the same shape: the drop count, then the first 5 `"title" matched "keyword"` pairs. The logged keyword is the first matching phrase, or the title marker when the phrase did not fire.

`MIN_YOUTUBE_VIDEO_COUNT` is 10 (was 20). A channel with 10 videos can pass. 9 still drops.

Recent video stats are fetched for the top 10 market survivors by subscriber count (was 3). When that call returns stats, the average-views floor stays 10,000. When it does not (the channel is outside the top 10, or the call returns null or throws), the floor is 5,000 on total views divided by video count. The views drop line names both floors. A separate line logs how many channels that reached the views check used each method, including channels the views check then dropped. Channels dropped earlier for video count or brand are not in that count.

Quota, Data API units: channel search 4 x 100 = 400; channel details worst case 2; recent stats 10 x (search.list 100 + videos.list 1) = 1,010. 1,010 + 402 = 1,412, about 1.4k per run. A cap of 6 would be 6 x 101 + 402 = 1,008, about 1k. This change uses 10.

`key=` redaction on the YouTube error path is unchanged. This change does not log the API key.

### Where

- `lib/discovery/discover-shows.ts` (post-filter block, brand match, video-count floor, average-views floors, quota)
- `lib/discovery/discover-shows.test.ts`
- `docs/SENIOR_DEV_HANDOFF.md`

### Tests

`npx vitest run lib/discovery/discover-shows.test.ts` (29 passed).

Brand cases: "shop my favorites" and "merch store" stay, including The Dr. Gundry Podcast and Jordan Dorn | Zuma Nutrition titles; bare "shop" and "store" stay; "workshop" and "restore" stay; "official website" plus "use code" drops as "official website"; each strong phrase drops on its own; "buy nowadays", "use codec", "unofficial website", and "our production" stay; a creator signal ("I'm", "my", "merch") keeps a commercial phrase; title endings Inc, LLC, Official, Store, Shop, and Co drop even with "shop my favorites"; "founded in", "we manufacture", "shop now", and "discount code" no longer drop. "Costco", "Shop Talk", and "Official Gear" do not match a title marker.

Funnel fixture: video count 9 drops and 10 stays; video count 19 stays; recent stats 6,000 and 9,999 drop while 10,000 stays; catalog fallback 6,000 and 5,000 stay while 4,999 drops. Recent stats are requested for the top 10 market survivors only. The log lines assert both floors, the method counts (recent=6, fallback=3), the two named brand matches, and the survivor median. A six-channel brand fixture still returns none and names only the first 5. The redacted `key=` error cases are unchanged.

Full `npx vitest run`: 265 files, 2393 passed, 40 skipped. `npx tsc --noEmit` clean. `npx next build` compiled and generated 134 pages.

No page or component was edited. Screenshots are not applicable.

### Known gaps

- A brand description that also says I, my, me, host, creator, podcast, merch, favorite, or vlog is not dropped by the phrase list. A title marker still drops it.
- "discount code", "shop now", "our company", "founded in", and "we manufacture" no longer drop a channel. "use code" still does, when the description has no creator signal.
- Recent stats still run on the top 10 after the market filter, before the video-count and brand checks. A tiny or brand channel in that ten uses a stats call (101 units) and can push a real creator onto the 5,000 fallback.
- The fallback divides lifetime views by every video, so a long back catalog still looks smaller than recent uploads. The 5,000 floor is the allowance for that. Channels inside the top 10 use the 10,000 floor on the fetched stats.
- A title that ends in the word Co is dropped. "Costco" is not, because Co is not its own word.
- The method line counts channels that reached the views check, not every market survivor.
- No migration. Nothing was applied to `ldtmhafewfifdizgfrnn`. No live write, charge, or send.
- Live confirmation waits on deploy. Rerun a 1-ring Ritual campaign within the hour. Target: at least 10 YouTube channels returned, no obvious brand channels, and YouTube rows in `conviction_scores`. Campaign `67cada7c` is the reference (3 returned: Healing Cave Lady, KenDBerryMD, Brandon Shepherd).

## D8

### What was built

YouTube discovery finds creators from popular videos. `search.list` with `type=channel` was matching channel names, so niche phrases returned small channels. `YouTubeClient.searchVideos` calls `search.list` with `part=snippet`, `type=video`, `order=viewCount`, `videoDuration=medium`, `publishedAfter` set to 12 months before the call, `regionCode=US`, `relevanceLanguage=en`, and `maxResults` 50. It costs 100 units, the same as a channel search. Each hit keeps `snippet.channelId` in the order YouTube returned. A video with no channel id is dropped. A channel that appears twice on one page is kept twice so the caller can take the first occurrence.

`discoverFromYoutube` runs each planned query through `searchVideos` only. It does not also call `searchChannels`. The cap stays at 4 searches, including the empty-result interest retry. Unique channel ids are collected in rank order: query order, then view-count order inside that query, first occurrence wins. Each query logs how many distinct channels it found. After dedupe the run logs `YouTube unique channels: N`. Channel details still batch at 50. The market filter, the D7 brand check, the video-count floor, the two view floors, and recent stats for the top 10 are unchanged. `searchChannels` remains for the enrich routes.

Quota, Data API units: video search 4 x 100 = 400; channel details worst case is 4 x 50 = 200 unique channels, which is 4 calls; recent stats 10 x (search.list 100 + videos.list 1) = 1,010. 400 + 4 + 1,010 = 1,414, about 1.4k per run. `YOUTUBE_DISCOVERY_QUOTA.videoSearch` replaces `channelSearch`. This path does not log the API key. `key=` redaction on the YouTube error path is unchanged.

### Where

- `lib/enrichment/youtube.ts` (`searchVideos`)
- `lib/enrichment/youtube.test.ts`
- `lib/discovery/discover-shows.ts` (the `discoverFromYoutube` search step and `YOUTUBE_DISCOVERY_QUOTA`)
- `lib/discovery/discover-shows.test.ts`
- `docs/SENIOR_DEV_HANDOFF.md`

### Tests

`npx vitest run lib/enrichment/youtube.test.ts lib/discovery/discover-shows.test.ts` (2 files, 37 passed).

`searchVideos` asserts `part=snippet`, `type=video`, `order=viewCount`, `videoDuration=medium`, `publishedAfter` of `2025-10-26T21:46:00.000Z` when the clock is `2026-10-26T21:46:00.000Z`, `regionCode=US`, `relevanceLanguage=en`, and `maxResults=50`. Duplicate channel ids stay in that rank order. A video with no channel id is dropped. The request sends the key. The test does not log it.

Discovery turns 4 queries of 50 videos into 196 deduped channel ids in rank order. The shared channel is first. The second video of the first query repeats that channel and is dropped. Detail calls batch at 50 (50, 50, 50, 46). A fifth ring is not searched. `searchChannels` is not called. `maxResults` is 50 on every call. The log names 49 channels on the first query, 50 on each of the other three, and a unique total of 196. The 4-search cap, the empty retry, the market filter, the brand check, the floors, and the top-10 recent-stats fixture still pass. Quota worst case is 1,414.

Full `npx vitest run`: 265 files, 2395 passed, 40 skipped. `npx tsc --noEmit` clean. `npx next build` compiled and generated 134 pages.

No page or component was edited. Screenshots are not applicable.

### Known gaps

- `videoDuration=medium` is 4 to 20 minutes. A popular video longer than 20 minutes is not in this search.
- `publishedAfter` uses calendar months. A February 29 call looks back to March 1 of the previous year.
- The 1,414 worst case assumes 200 unique channels. Overlap spends fewer `channels.list` units.
- `searchChannels` is still what `POST /api/shows/[id]/enrich` and the enrich-batch route call. Those lookups are unchanged.
- `lib/discovery/category-mapping.ts` comments still say channel search. The cap constant was not edited. The search that runs is `searchVideos`.
- Recent stats still run on the top 10 after the market filter, before the video-count and brand checks (D7). A tiny or brand channel in that ten can still use a stats call.
- No migration. Nothing was applied to `ldtmhafewfifdizgfrnn`. No live write, charge, or send.
- Live confirmation waits on deploy. This PR does not merge and does not rerun a campaign. After deploy, rerun the 1-ring Ritual campaign within the hour. Target: at least 10 YouTube channels reach scoring. Read the funnel logs. Campaign `48925bc6` is the reference (4 channel searches, 3 returned, the views floors dropped 47).

## L1 YouTube channel library

### What was built

A private YouTube creator catalog. Discovery reads it before a live search. The rows are not shows. `show_id` is set only when `shows.youtube_channel_id` matches, or a podcast show's stored YouTube link resolves to that channel exactly once. Zero matches and two or more matches stay unlinked. The pull never inserts a `shows` row.

Migration 074 adds `public.youtube_channels` and `public.youtube_pull_queue`. RLS is on. There are no policies. `service_role` has select, insert, update, and delete. `anon`, `authenticated`, and `public` have nothing. `authenticated` also has truncate, references, and trigger revoked. `youtube_pull_queue.created_at` is the resume order. The pull stamps it one millisecond apart so a single insert keeps category order.

Twenty category sets (4 to 6 phrases each) and `data/youtube-seeds.csv` (header only) seed the queue on the first pull. The daily pull budget is 8,000 units. A video search is 100. `searchVideos` takes an `order` argument and defaults to `relevance`. The category pull and the live discovery top-up both pass `relevance`. `channels.list` is 1 per 50 ids. A search that would pass the budget is not started, and that queue row stays pending. Seed handles and usernames resolve with one `channels.list` (1 unit). A bare channel id costs 0 to resolve, then 1 to fetch details. Each channel is stored whether or not it passes the same market filter, brand check, and view floors discovery already uses. The API key is never logged. Cron and tag errors go through `redactSecretParams` before they are logged. Pull errors keep the HTTP status and a quota reason only.

Step A writes deterministic niche tags from topic labels and keywords onto the existing 17-name taxonomy. Step B runs inside the refresh cron. Untagged or old-version rows go to the existing LLM (`callLLMWithFallback`, `maxRetries: 0`) in batches of 50. The daily cap is 400 channels. Tags outside the taxonomy are dropped. `niche_tags_version` and `tagged_at` are set.

The refresh cron walks oldest `stats_refreshed_at` first, 1,000 units a day. A row older than 30 days that this run did not refresh is deleted when it has no show, or has its YouTube-sourced fields cleared when it does. A channel missing from `channels.list`, or a 404, is deleted.

`discoverFromYoutube` reads eligible library rows first: passed the market filter, no brand flag, same video-count and view floors, stats under 30 days, scored by niche tag and topic overlap with the ring terms and interests, top 60. The live video search runs only when fewer than 10 match, with `order=relevance`. Those live results are upserted with source `discovery`. The returned shape is still `Show`. Scoring, weights, bands, and tiers are unchanged. This does not re-add the D8 channel-to-video search or the `maxResults` change. Those already shipped on main. A missing table, or no Supabase service key, is a no-op and discovery falls through to the live search.

Crons: `GET /api/cron/youtube-library-pull` at 17:00 UTC and `GET /api/cron/youtube-library-refresh` at 18:00 UTC. Both require `Authorization: Bearer <CRON_SECRET>`. A missing secret is 401. `vercel.json` regions are unchanged. `app/api/cron/pooled-priors/route.test.ts` asserts the full cron list, so those two entries were added there.

### Where

- `supabase/migrations/074_youtube_channels.sql`
- `supabase/migrations/074_youtube_channels.test.ts`
- `lib/youtube-library/categories.ts`, `seeds.ts`, `pull.ts`, `store.ts`, `tags.ts`, `refresh.ts`, `read.ts`, and each `.test.ts`
- `data/youtube-seeds.csv`
- `app/api/cron/youtube-library-pull/route.ts` and `route.test.ts`
- `app/api/cron/youtube-library-refresh/route.ts` and `route.test.ts`
- `vercel.json` (two cron entries only)
- `app/api/cron/pooled-priors/route.test.ts` (cron-list assertion)
- `lib/discovery/discover-shows.ts` (`discoverFromYoutube` reads the library first; live top-up uses `order=relevance`)
- `lib/discovery/discover-shows.test.ts` (live top-up passes `relevance`)
- `lib/enrichment/youtube.ts` (`searchVideos` `order` argument, default `relevance`)
- `lib/enrichment/youtube.test.ts`
- `docs/SENIOR_DEV_HANDOFF.md`

### Tests

`npx vitest run supabase/migrations/074_youtube_channels.test.ts lib/youtube-library app/api/cron/youtube-library-pull app/api/cron/youtube-library-refresh lib/discovery/discover-shows.test.ts app/api/cron/pooled-priors/route.test.ts` (12 files, 66 passed).

PGlite: RLS on for both tables; `anon` and `authenticated` denied; `service_role` allowed; queue unique on kind and value; `show_id` `on delete set null`.

Unit: budget stop at 250 units (two searches, 202 units, the third query stays pending and runs the next day); queue dedupe; handle resolution without the API key in the error; unique-only show linking; deterministic tag mapping; batch cap of 400; refresh order, 30-day null or delete, and 404 delete; cron auth; library-first reads with and without the live top-up. Existing discovery fixtures still pass because a missing library returns no rows and the live search runs.

Full `npx vitest run`: 275 files, 2429 passed, 40 skipped. `npx tsc --noEmit` clean. `npx next build` compiled and generated 136 pages. The live top-up asserts `searchVideos` is called with `relevance`. `searchVideos` still sends `viewCount` when that order is passed.

No page or component was edited. Screenshots are not applicable.

### Known gaps

- Migration 074 is in the PR and was not applied. Apply on `ldtmhafewfifdizgfrnn` only after merge and Chris's own-words OK. Until then both crons no-op when the table is missing.
- `data/youtube-seeds.csv` is a header. Chris fills channel URLs or ids. An empty file still queues the category phrases.
- A category query that spends its search (100) and then runs out of budget before `channels.list` stays pending and is searched again the next day.
- Refresh treats every id omitted from a `channels.list` response as gone and deletes it. A 404 on the batch deletes that batch.
- Deterministic tags that match the current taxonomy version are kept. The LLM runs only for untagged rows and rows below `niche_tags_version`.
- Library reads page at most 50,000 eligible rows. C1 replaced the top-60 rank cap with a 500 safety cap.
- `custom_url` is used in memory for the show-link check. It is not a column. The database link uses `shows.youtube_channel_id` and stored surface links.
- No live write, charge, or send. This PR does not merge. After 074 is applied, the day-1 check is row count, units logged, and category spread. Do not rerun a campaign to prove the library until that apply.
- KIDS-FILTER1 excludes made-for-kids channels from brand results. See that section. Migration 095 is not applied.

## C1

### What was built

Confirmed rings now map onto broad YouTube library categories, plus a fixed set of neighbors. A ring is matched, with no LLM call, against each category's pull phrases, the niche-tag taxonomy, and a synonym table. Health includes wellness and supplements. Fitness includes workout and gym. Lifestyle includes daily routine and women's lifestyle. Health's neighbors are fitness, nutrition, lifestyle, women's health, and mental health. Finance's neighbors are business and investing. A ring that matches nothing falls back to the brief's top-level category.

Discovery selects eligible library channels for every confirmed ring: passed the market filter, no brand flag, stats under 30 days, and the same video-count and view floors as live YouTube discovery. A channel matches when its niche tags or its source category (the pull phrase, or the discovery query stored on the row) sit in that ring's primary or adjacent categories. Results are combined and deduped by channel id. Each channel records the rings it matched and whether each ring was primary or adjacent. Primary sorts ahead of adjacent. Within a level, higher views sort first, then subscriber count, then channel id. The old top-60 keyword cap is gone. A named safety cap, `YOUTUBE_LIBRARY_CAP`, stops the list at 500. The live video search still runs only when the combined total is under 10.

A library channel that matched at either level gets the same topical input: the matched ring's terms, added to `audience_interests`. The channel's own topic labels stay on `categories`, so purchase power still reads those. Scoring weights, bands, thresholds, and the topical formula are unchanged. Podcast discovery is unchanged.

### Where

- `lib/youtube-library/ring-categories.ts`
- `lib/youtube-library/ring-categories.test.ts`
- `lib/youtube-library/read.ts`
- `lib/youtube-library/read.test.ts`
- `lib/discovery/discover-shows.ts` (YouTube library topical input only)
- `lib/discovery/discover-shows.test.ts`
- `docs/SENIOR_DEV_HANDOFF.md`

### Tests

`npx vitest run lib/youtube-library/ring-categories.test.ts lib/youtube-library/read.test.ts lib/discovery/discover-shows.test.ts` (3 files, 50 passed).

Full `npx vitest run`: 276 files, 2443 passed, 40 skipped. `npx tsc --noEmit` clean. `npx next build` compiled and generated 136 pages.

Ring map: protein gummies; "women's daily-wellness routine buyers"; a personal-finance ring; a ring that matches nothing and falls back to "Business & Finance". Channel categories from niche tags and source phrases.

Read: protein gummies returns health, wellness, fitness, and lifestyle channels and drops music. Rings combine. A duplicate channel id is one row and keeps both ring hits. Primary sorts ahead of a higher-view adjacent channel. The cap is 500. Live top-up runs at 9 matches and does not run at 10. A category match with a keyword score of 0 is kept.

Topical input: primary and adjacent both receive `["protein gummies"]`. Their topical scores are both 85. Weights equal `convictionWeights("mid")`. The fitness channel's categories stay `["Gym workout"]`. Without the shared input that channel scores 20. A podcast fixture snapshot is byte-identical for the stable show fields (`discovered-podscan-pd_fixture`, Health Cast, audience 20,000, CPM 22/15/10).

No page or component was edited. Screenshots are not applicable.

### Known gaps

- Lifestyle is not one of the 20 pull categories. A channel counts as lifestyle when its niche tag is Self-Improvement or Fashion & Beauty, or when its source query hits a lifestyle phrase (daily routine, wellness routine, vlog, lifestyle). An entertainment-tagged vlog with none of those signals is not included.
- Niche tags still collapse fitness, nutrition, and wellness into "Health & Wellness". Source category is what separates a gym channel from a health channel. A discovery row whose `source_query` is a long joined query can pick up every category phrase inside that string.
- The video-count and view floors still drop a category match that would not survive live discovery. The 500 cap is a safety stop, not a rank of the best 500.
- Keyword overlap (`libraryMatchScore`) is no longer the selection or the sort. It remains in the module and is not called on the read path.
- Adjacent and primary matches share ring terms on `audience_interests`. They do not share the full `topicalRelevanceInputs` list, because categories stay the channel's own topics. The direct-match rule then scores both at 85 for that ring.
- No migration. Nothing was applied to `ldtmhafewfifdizgfrnn`. No live write, charge, or send. This PR does not merge. After the library has rows, rerun the c0be25d4-style brief and report the YouTube count. Do not rerun it from this PR.

## C2 Cheaper recent-views stats from the uploads playlist

### What was built

Recent average views now come from the channel uploads playlist instead of a `search.list` (100 units). `YouTubeClient.recentUploadsStats` derives the playlist id by replacing the channel id's `UC` prefix with `UU`, or uses `contentDetails.relatedPlaylists.uploads` when the caller already has it. It calls `playlistItems.list` with `maxResults` 15, then one `videos.list` for `statistics` and `contentDetails`. That is 2 units.

The mean and the median are taken from long-form videos published in the last 90 days. A video of 60 seconds or less is a Short and is left out. A video with no duration is left out. `uploadCount` is how many of those long-form videos were in the window, on that page of 15. `avg_recent_views` stores the mean. `averageViews` is the same mean, so the existing floors still compare one number.

On an API error the call returns method `estimate` on the stats object and the catalog average (total views divided by video count). The row stores `avg_views_method` `estimated`. The warning goes through `redactSecretParams`. A successful call with no qualifying long-form video returns method `uploads` on the stats object and a mean of 0, and the row stores `recent`, so the 10,000 floor applies.

Call sites:

- Discovery asks for every channel that passes the market filter. The top-10 cap is gone. Floors stay 10,000 on an uploads measurement and 5,000 on the estimate. Worst case is 200 channels x 2 = 400, plus video search 400 and channel details 4. 804, down from 1,414.
- The daily pull charges 2 units per channel at upsert, and only when those 2 units still fit in the 8,000 budget. The constants stay 8,000 and 1,000.
- The daily refresh does the same inside the 1,000 budget. A channel it cannot afford is left unstamped so the next run still sees it as oldest.

`avg_views_method` is `recent` when the playlist measurement is stored, and `estimated` when that call fell back or never ran. Those are the only values migration 074 allows. The 10,000 floor applies to `recent`. The 5,000 floor applies to `estimated`. The stats object's own `method` stays `uploads` or `estimate` so callers can tell a playlist read from the catalog fallback before they write the row.

### Where

- `lib/enrichment/youtube.ts` (`recentUploadsStats`, playlist id, Shorts and 90-day summary)
- `lib/enrichment/youtube.test.ts`
- `lib/youtube-library/store.ts` (method on the upsert record, 2-unit budget check)
- `lib/youtube-library/store.test.ts`
- `lib/youtube-library/pull.ts` (charge 2 units per upsert inside the 8,000 budget)
- `lib/youtube-library/pull.test.ts`
- `lib/youtube-library/refresh.ts`
- `lib/youtube-library/refresh.test.ts`
- `lib/youtube-library/read.ts` (10,000 floor stays on `recent`)
- `lib/youtube-library/read.test.ts`
- `lib/discovery/discover-shows.ts` (the recent-stats call and the quota constant)
- `lib/discovery/discover-shows.test.ts`
- `docs/SENIOR_DEV_HANDOFF.md`

`pull.ts` and `read.ts` are outside the original owns list. The pull loop is what holds the 8,000 budget, and the library floor only treated `recent` as a real measurement. Both had to change for the new method to be counted and floored.

### Tests

`npx vitest run lib/enrichment/youtube.test.ts lib/youtube-library/store.test.ts lib/youtube-library/pull.test.ts lib/youtube-library/refresh.test.ts lib/youtube-library/read.test.ts lib/discovery/discover-shows.test.ts` (6 files, 63 passed).

UU id derivation, a known uploads playlist id, Shorts at 60 seconds, the 90-day window, median and mean, the error fallback, `key=` redaction, pull and refresh budget accounting, and discovery calling recent stats for every market survivor (not the top 10, and not the search.list stats call). Quota worst case is 804.

Full `npx vitest run`: 275 files, 2438 passed, 40 skipped. `npx tsc --noEmit` clean. `npx next build` compiled and generated 136 pages.

No page or component was edited. Screenshots are not applicable.

### Known gaps

- No migration. `avg_views_method` is only `recent` or `estimated`, which is what migration 074 already allows. Nothing was applied on `ldtmhafewfifdizgfrnn`. After a refresh run, the read-only check is `avg_views_method` counts on `youtube_channels`, plus the units logged per pull and per discovery run.
- The caller reserves 2 units even when the playlist is empty (1 unit) or the first call fails before `videos.list` (1 unit).
- Only the newest 15 uploads are read. A long-form video older than that page, inside 90 days, is not in the mean.
- A successful read with zero qualifying videos stores mean 0 and `avg_views_method` `recent`. The 10,000 floor drops that channel. An API error stores `estimated` and uses the 5,000 catalog floor.
- Discovery still fetches stats before the video-count and brand checks, now for every market survivor. A brand channel still spends 2 units.
- `getRecentVideoStats` (the 100-unit search) remains for the enrich routes. Discovery, pull, and refresh do not call it.
- No live write, charge, or send. This PR does not merge.

## L3

### What was built

After Send code, `/login` shows: "If an account exists for this email, we sent a 6-digit code. New here? Sign up." Sign up links to `/signup`. The same sentence shows for every email. The page does not say whether that address has an account.

`POST /api/auth/login/otp` is unchanged. A known email and an unknown email both get `{ ok: true }`. An unknown email still sends nothing.

### Where

- `app/(auth)/login/page.tsx` (the sentence and the link)
- `app/(auth)/login/page.test.tsx`
- `components/auth/show-email-code.tsx`
- `docs/SENIOR_DEV_HANDOFF.md`

`show-email-code.tsx` is outside the owns list. That component renders the sentence, and the pitch page uses it too. `/login` passes `sentNotice`. The pitch page leaves it unset and keeps "If there's an account for that email, we sent a 6-digit code."

### Tests

`npx vitest run`: 276 files, 2452 passed, 40 skipped. `npx tsc --noEmit` clean. `npx next build` compiled and generated 136 pages.

The login page test checks the sentence and the `/signup` link after submit for `jane@example.com` and `nobody@example.com`.

Review of `app/api/auth/login/otp/route.test.ts` (not edited): "emails a 6-digit code for an existing show", "emails a 6-digit code for an existing brand", and "returns ok for an unknown email and does not create a user or send mail" all expect status 200 and `{ ok: true }`. The route file is not in the diff.

### Known gaps

- The line above the form still says "We'll email a 6-digit code." This job only changes the sentence after submit.
- The footer "Don't have an account? Sign up" is unchanged.
- The pitch page code form keeps the previous sentence. That screen can create a show from an outreach token.
- No migration. Nothing was applied on `ldtmhafewfifdizgfrnn`. No live write, charge, or send. Screenshots intercepted the code request. This PR does not merge.

## V2-test-agent-account

### What was built

The admin view switch can open Chris's test agent account. `ADMIN_TEST_AGENT_USER_ID` is `e0592378-1981-4f44-98a1-db67fee0ea79`. `ADMIN_VIEW_AGENT` keeps key `agent1` and label `Test Agent 1`, and its email is `chris+agent@taylslate.com`. That account was created Oct 29 2026. It is confirmed, and its profile role is agent.

`configuredAdminViewAccount("agent")` returns that account. The view-mode route and sidebar already enable Agent when that lookup returns an account, so those files were not edited. The cookie value is `test:agent1`. The account is not on `TEST_ACCOUNTS`, so test-login impersonation is unchanged.

The view guard source is unchanged. A configured `test:agent1` cookie now resolves, so the existing money block applies to an admin agent view the same way it applies to brand and show.

### Where

- `lib/admin/test-accounts.ts` (`ADMIN_TEST_AGENT_USER_ID`, `ADMIN_VIEW_AGENT.email`)
- `lib/admin/test-accounts.test.ts`
- `docs/SENIOR_DEV_HANDOFF.md`

Three tests asserted the empty id and would have failed `npx vitest run`. They were updated. No production file outside `lib/admin/test-accounts.ts` changed:

- `app/api/view-mode/route.test.ts` (admin agent view sets `test:agent1` and GET reports `agentConfigured: true`; a non-admin still gets `agentConfigured: false` and `POST` agent is still `Invalid mode`)
- `lib/data/effective-role.test.ts` (admin `test:agent1` resolves to Test Agent 1)
- `lib/admin/view-guard.test.ts` (admin `test:agent1` is blocked by the existing guard)

`components/layout/Sidebar.test.tsx` was not edited. The disabled-agent case stubs `agentConfigured: false` from the view-mode response, so it does not depend on the empty id and still passes.

### Tests

`npx vitest run lib/admin/test-accounts.test.ts`

Covers `configuredAdminViewAccount("agent")`, key `agent1`, label `Test Agent 1`, the user id and email above, cookie `test:agent1`, and that the test-login list stays `brand1` and `show1`.

`npx vitest run app/api/view-mode/route.test.ts lib/data/effective-role.test.ts lib/admin/view-guard.test.ts components/layout/Sidebar.test.tsx` (48 passed).

Full `npx vitest run`: 277 files, 2456 passed, 40 skipped. `npx tsc --noEmit` clean. `npx next build` compiled and generated 136 pages.

### Known gaps

- Reads and writes stay on the signed-in admin id. The view changes the dashboard role and the banner. Test Agent 1's rows are not loaded, and nothing is written as that user.
- The guard, cookie format, sidebar styles, and payments and payouts code were not edited. Once the agent account is configured, the existing money block includes that view.
- No migration. Nothing was applied to `ldtmhafewfifdizgfrnn`. No charge. This PR does not merge.
- Two sign-in codes were emailed so the preview check could open a session: one to chris@taylslate.com and one to chris+agent@taylslate.com. No product email was sent.
- Local preview on this branch, signed in as chris@taylslate.com: Agent is enabled, the agent view shows "Viewing as Test Agent 1" with Import Shows, and Exit returns to the brand admin view. Signed in as chris+agent@taylslate.com, the switch is absent. `GET /api/view-mode` returns `agentConfigured: false`, and `POST` mode `agent` returns 400 `Invalid mode`. Production, before this branch, still shows "No test agent configured".

## D0 DocuSign envelope counter

### What was built

An admin-only read of how many DocuSign envelopes the app has sent in the current America/Denver calendar month, against the Starter allowance of 40. The line warns at 35 or more. Sends are not blocked, and nothing is emailed, posted, or pushed.

`GET /api/admin/docusign-usage` checks the session with `getAuthenticatedUser` and `isInternalAdmin` before any database call. No session is 401. A signed-in brand, show, or agent is 403. An admin gets the usage object. A failed read is 500 with `{ error: "Could not read DocuSign usage" }`, never a zero count. The route is node, force-dynamic, and `Cache-Control: no-store`.

The count is one head query on `domain_events`: `event_type` `io.sent_for_signature`, `created_at` from the Denver month start inclusive to the next month start exclusive. `DOCUSIGN_ENV` is read in `lib/docusign/usage.ts` and defaults to sandbox, same as the DocuSign client. Sandbox state is always `ok`. Production state is `ok` below 35, `warn` from 35 through 40, and `over` above 40.

`/admin/brands` renders the line once, above `ManagedBrandsClient`, inside the admin branch only. The non-admin branch is unchanged. A 401 or 403 renders nothing. A 500 renders "DocuSign usage unavailable". One fetch on mount. No polling.

### Where

- `lib/docusign/usage.ts`
- `lib/docusign/usage.test.ts`
- `app/api/admin/docusign-usage/route.ts`
- `app/api/admin/docusign-usage/route.test.ts`
- `app/(dashboard)/admin/brands/docusign-usage-line.tsx`
- `app/(dashboard)/admin/brands/docusign-usage-line.test.tsx`
- `app/(dashboard)/admin/brands/page.tsx` (the one admin line only)
- `app/(dashboard)/admin/brands/page.test.tsx`
- `docs/SENIOR_DEV_HANDOFF.md`

### Tests

`npx vitest run` : 280 files, 2480 passed, 40 skipped. `rm -rf .next && npx tsc --noEmit` clean. `npx next build` compiled and generated 136 pages.

The usage tests assert one head count on `domain_events` for `io.sent_for_signature` and the Denver bounds, with a mocked `supabaseAdmin`. They cover 2026-11-01 05:59:59 UTC (still October) versus 2026-11-01 06:00:00 UTC (November 1 00:00 MDT), November 2026 (`2026-11-01T06:00:00.000Z` to `2026-12-01T07:00:00.000Z`), March 2027 (`2027-03-01T07:00:00.000Z` to `2027-04-01T06:00:00.000Z`), states at 34, 35, 40, and 41, sandbox staying `ok`, and a thrown read error. The route test proves 401 and 403 make no database call, and a failed read returns 500 rather than `used: 0`. The page test renders a signed-in non-admin and finds only "This page is for Taylslate admins."

Read-only live count of `io.sent_for_signature` on `ldtmhafewfifdizgfrnn`: 0. No live write, charge, or send. This PR does not merge.

### Known gaps

- The count comes from `io.sent_for_signature` rows only, so an envelope created while `logEvent` failed (it never throws) would be missed.
- The window is the America/Denver calendar month. DocuSign bills on its own plan period, which may not start on the 1st.
- `domain_events` has no `event_type` index. The table is small today, so the count query is fine. Do not add an index in this job.
- Sandbox rows are not separable in past months because the payload does not record the environment. The current `DOCUSIGN_ENV` decides whether this month's count warns.
- No allowance error exists in the code to surface at 40. Sends stay unblocked.
- Embedded signing stays parked.

## P1 YouTube library pull: stop the 300 second timeout

### What was built

`GET /api/cron/youtube-library-pull` still has `maxDuration` 300. That is the Hobby plan Fluid Compute cap. A production run on Oct 29 2026 was killed at 300 seconds. The route now stops on a 240 second wall clock (`YOUTUBE_LIBRARY_PULL_TIME_BUDGET_MS`) before that kill. A time stop is a normal HTTP 200. `stopped` is `"time"`, `"budget"`, `"quota"`, or null.

The pull no longer awaits one channel at a time. After `channels.list`, found channels are taken in chunks of 10. Show linking and saves run at a concurrency of 4. Uploads stats for the channels in a chunk that are not already fresh go through `recentUploadsStatsBatch`: one `playlistItems.list` per channel, four at a time, then `videos.list` in groups of 50 across those videos. `channels.list` and `videos.list` never send more than 50 ids. Each YouTube call from the library client is bounded at 20 seconds. A timed out stats call stores `avg_views_method` `estimated`. A timed out search or `channels.list` leaves that queue row pending, adds one attempt, and the run continues.

A stats chunk also gets its own deadline: the lesser of the time still left and 40 seconds (`YOUTUBE_LIBRARY_PULL_CHUNK_STATS_MS`). `recentUploadsStatsBatch` receives that absolute time. Once it passes, remaining playlist and `videos.list` calls are not started. Channels that did not get a finished read are `estimated`, including through the existing `failedVideoIds` path when the playlist was already read. The pull also wraps the batch in `withTimeout` of at most 45 seconds, so a client that ignores the deadline still cannot add the ~120 seconds a fully stalled chunk would take. A chunk that starts at 239 seconds therefore ends well under the 300 second function limit. The clock is also checked before search and before `channels.list`, and either of those stops the run with `stopped: "time"`.

An empty uploads page, or a page with no qualifying long-form video, used to come back as method `uploads` with mean 0. `draftToRecord` then stored `avg_views_method` `recent` and `avg_recent_views` 0, including for channels that have videos. That 0 is not a measurement. It is now stored as `estimated` (the catalog average, total views divided by video count) or left null when that average cannot be computed. A recent mean above the channel's lifetime `total_view_count` is stored as `estimated` as well, not capped and labeled recent. A positive mean that does not exceed the lifetime total is still `recent`.

Units are the calls that actually ran: 100 per search, 1 per `channels.list`, 1 per `playlistItems.list`, 1 per `videos.list`. Before a chunk, the worst case (one playlist per channel that needs stats, plus the `videos.list` calls for 15 uploads each) has to fit in the remaining 8,000. Otherwise the run stops with `stopped: "budget"`. The 8,000 and 1,000 budgets are unchanged. `UPLOADS_STATS_UNITS` stays exported for refresh.

A channel whose `stats_refreshed_at` is within 24 hours and whose `avg_views_method` is set does not spend uploads stats units again. The row is still upserted, so `first_seen_at`, `created_at`, and `source` stay as saved. `saveChannel` skips its extra read when the caller passes the existing row. There is no new table or column. A query stays pending until every channel from that search is saved. The next run continues from `youtube_pull_queue`. The JSON report and the `[youtube-library] pull` log line include `elapsedMs`, `searched`, and `chunks`. Errors go through `redactSecretParams` or `scrubYoutubeError`. The API key is not logged, returned, or stored on `last_error`.

### Where

- `app/api/cron/youtube-library-pull/route.ts` and `route.test.ts`
- `lib/youtube-library/pull.ts` and `pull.test.ts`
- `lib/youtube-library/store.ts` and `store.test.ts` (`getChannels`, `saveChannel` skips the extra read when the row is passed)
- `lib/enrichment/youtube.ts` and `youtube.test.ts` (`chunk`, `recentUploadsStatsBatch`; `recentUploadsStats` is unchanged)
- `docs/SENIOR_DEV_HANDOFF.md`

`vercel.json`, refresh, discovery callers, scoring, categories, seeds, and the UI were not edited.

### Tests

`npx vitest run lib/enrichment/youtube.test.ts lib/youtube-library/pull.test.ts lib/youtube-library/store.test.ts app/api/cron/youtube-library-pull/route.test.ts lib/youtube-library/refresh.test.ts` (5 files, 51 passed).

Clock stop leaves the current queue row pending and earlier rows done. A second `runPullQueue` on the same memory store continues from the pending rows and does not insert a duplicate channel. A time stop before search does not call search. A time stop during search does not call `channels.list`. A channel refreshed in the last 24 hours spends no stats units. `chunk` makes 1 `channels.list` call for 50 ids and 2 for 51. Batched `videos.list` never receives more than 50 ids. The concurrency helper never has more than 4 in flight and keeps order. A timed out playlist call is `estimated` for that channel and the other channel is still measured. A stalled YouTube client finishes the run in under 300 seconds, and a stats batch that ignores its deadline is cut when the chunk starts near 240 seconds. Ten stalled playlist calls stop at the 40 second chunk deadline (8 calls, the rest skipped, all `estimated`). An empty uploads page is `estimate`, not a recent mean of 0. A mean of 0 or a mean above lifetime total views is stored as `estimated`. Real calls are what the unit total counts, and the total does not pass 8,000. A quota error stops cleanly. A thrown message containing `key=TESTKEY` is redacted in the log, the report, and `last_error`. The route returns 200 for a time stop and 401 without the bearer token.

Full `npx vitest run`: 276 files, 2474 passed, 40 skipped. `npx tsc --noEmit` clean. `npx next build` compiled and generated 136 pages.

No page or component was edited. Screenshots are not applicable.

### Known gaps

- Refresh (`lib/youtube-library/refresh.ts`, `GET /api/cron/youtube-library-refresh`, 18:00 UTC) still walks channels one at a time inside a 1,000 unit budget, about 450 channels. It can time out the same way. A separate job, P2, should give it the same deadline and batch. This job did not change `refresh.ts`. Calls that refresh makes through `createLibraryYoutubeApi` are now bounded at 20 seconds, because that factory is shared. A stats timeout there still falls through to the existing estimate path. A `channels.list` timeout stops that refresh run with `stopped: "error"`.
- The 8,000 pull budget and the 1,000 refresh budget are per run, not per day. YouTube's free daily quota is 10,000 units. A manual pull plus the 17:00 cron plus the 18:00 refresh can pass it. This job does not add a daily quota tracker and does not raise either budget.
- No migration. Nothing was applied on `ldtmhafewfifdizgfrnn`. No live write, charge, or send. This PR does not merge. After merge and Chris's OK, Chris runs the two pulls from his own shell (the agent does not read `CRON_SECRET`): `time curl -s -o /tmp/pull1.json -w "%{http_code} %{time_total}\n" -H "Authorization: Bearer $CRON_SECRET" https://www.taylslate.com/api/cron/youtube-library-pull`, then the same for `/tmp/pull2.json`. Expect HTTP 200 and under 300 seconds on both, with `elapsedMs` at or under about 255000. Read-only counts before and after each run: `youtube_channels` count, `youtube_pull_queue` by status, channels updated in the last 10 minutes, and `avg_views_method` counts. Rows should grow or pending should shrink. Baseline on Oct 29 2026 before this fix: 403 channels, 100 queue rows (11 done, 89 pending), `avg_views_method` recent 403. Vercel runtime logs for those two runs should not contain "Task timed out".

## B1: bulk roster import API for reps

### What was built

`POST /api/reps/roster/import` previews a rep's show list or commits it. Preview is the default and writes nothing. Commit creates pending `agent_show_relationships` rows with `source` `import` and `is_exclusive` true unless the row opts out. The agent id is the session from `requireAgent`. New shows go through `supabaseAdmin` with the caller's `agent_id`, `is_discoverable` false unless `isShowsAdmin`, and no `is_exclusive` on the show. `is_claimed` and `ownership_status` are not set. An existing show is not updated. A name match is a suggestion until `confirm` is set. Hidden shows owned by another agent match only on feed, YouTube `UC` id, or `shows.apple_id`, and the result returns their id and name only. `podscan_id` is ignored. Nothing is approved.

`enforceRosterImport` runs after `requireAgent` and before the body is read. The limit is 10 requests per hour per session user id, closed on failure. A 429 (with `Retry-After`) or a 503 is returned as is, and the body is not read. A `Content-Length` above 1 MB is 413 before the body is read. The read counts bytes and returns 413 as soon as the running total passes 1 MB, so a missing or low `Content-Length` cannot buffer the rest. The 500-row cap stays.

No migration. The next free number is 075. Grants on `shows` and `agent_show_relationships` were read and are unchanged: anon and public have nothing, authenticated has `SELECT` only on `shows`. Nothing was written to `ldtmhafewfifdizgfrnn`.

Rebased onto main `08d9bc4`. The only rebase conflict was this file. Main's sections stay, and this section is last.

### Where

- `lib/reps/roster-import.ts`
- `lib/reps/roster-import.test.ts`
- `app/api/reps/roster/import/route.ts`
- `app/api/reps/roster/import/route.test.ts`
- `docs/jobs/B1.md`
- `docs/security/RATE_LIMITS.md` (the roster import row and the paragraph under the table)
- `docs/SENIOR_DEV_HANDOFF.md`

### Tests

`npx vitest run lib/reps/roster-import.test.ts app/api/reps/roster/import/route.test.ts`

Covers each match tier and class, both caps, idempotent commit, `podscan_id` ignored, no `is_claimed` write, no show update on `link_existing`, caller `agent_id` and non-discoverable insert, `exclusive_conflict`, 401, 403, preview with no writes, and commit on a mocked `supabaseAdmin` with no authenticated-client use. The route test mocks `@/lib/security/rate-limit` and checks that the limiter is called with the session agent id after auth and before the body is read, that 429 and 503 pass through with no read and no write, that an oversized `Content-Length` is 413 before the body is read, and that a body without `Content-Length` (and one whose `Content-Length` is lower than the real size) returns 413 once the running count passes 1 MB.

`npx vitest run`: 283 files, 2542 passed, 40 skipped. `npx tsc --noEmit` clean. `npx next build` compiled and generated 137 pages. No UI change. Screenshots are not applicable. No throwaway database. No live writes.

### Known gaps

- The docblock on `enforceRosterImport` in `lib/security/rate-limit.ts` still says `POST /api/reps/roster/import` is not on this branch. That file was not edited. The route does call it.
- Migration 073 must be applied live before this route can pass the limiter. Until `rate_limit_hit` exists, `enforceRosterImport` fails closed with 503.
- `exclusive_conflict` tells the importing rep that an approved exclusive link exists. It is a boolean and nothing more about the other link. That flag is the original B1 spec.
- A name lookup that hits 50 rows is treated as ambiguous. A feed or Apple lookup that hits 1,000 rows fails the request.
- An unconfirmed name match is not inserted as a new show.
- YouTube handles are not resolved. Multipart upload is not accepted.
- No domain event on the pending link.

## P2 YouTube library refresh: stop the 300 second timeout

### What was built

`GET /api/cron/youtube-library-refresh` still has `maxDuration` 300. That is the Hobby plan Fluid Compute cap. Do not raise it. The route now stops on a wall clock before that kill. A time stop is a normal HTTP 200. `stopped` is `"time"`, `"budget"`, `"quota"`, `"error"`, or null.

The refresh pass stops starting new work at 200 seconds (`YOUTUBE_LIBRARY_REFRESH_PASS_BUDGET_MS`). The 30-day sweep and niche tagging stop at 240 seconds (`YOUTUBE_LIBRARY_REFRESH_TIME_BUDGET_MS`), so they keep about 40 seconds after the pass. The unit budget stays 1,000. There is no new table or column. A channel this run does not save keeps its old `stats_refreshed_at`, so the next run starts at the oldest remaining rows. `oldestChannels(50)` is unchanged.

After `channels.list` (at most 50 ids), found channels are taken in chunks of 10. Existing rows are read once with `getChannels`. Show linking and saves run at a concurrency of 4. `saveChannel` receives the existing row, so it does not read the channel again. Uploads stats for a chunk go through `recentUploadsBatch` (imported from the pull client, not copied). The chunk deadline is the lesser of the time still left before the pass deadline and 40 seconds. The batch is also wrapped in `withTimeout` of at most 45 seconds. A batch that throws or times out stores `avg_views_method` `estimated` for that chunk. A fake API with no `recentUploadsBatch` still uses per-channel `recentUploads`, with a clock check before each call, and still charges 2 units per read.

Units are the calls that actually ran: 1 per `channels.list`, then `playlistCalls` + `videoListCalls` from the batch. Before a chunk, the worst case (`uploadsBatchWorstCaseUnits`) has to fit in the remaining 1,000, or the run stops with `stopped: "budget"`. Before a new group, 1 unit has to be left for `channels.list`. A quota error stops with `"quota"`. A 404 on `channels.list` still deletes that group's ids. Ids missing from `channels.list` are still deleted. Any other `channels.list` error, including a timeout, stops with `"error"`.

`draftToRecord` is unchanged. A recent mean of 0, or a mean above the channel's lifetime `total_view_count`, is stored as `estimated` (the catalog average). A positive mean that does not exceed the lifetime total is `recent`. The only values written are null, `recent`, and `estimated`.

The 30-day sweep runs only when the pass finishes with `stopped` null. A time, budget, quota, or error stop skips it and logs one line, because rows the run did not reach are not stale. When it does run, deletes go out as one `deleteChannels` call per 50 ids, and nulls run at a concurrency of 4. The clock is checked between those batches. The 30-day rule itself is unchanged: delete when there is no show, clear YouTube fields when there is a show.

`runNicheTagBatches` takes an optional `deadlineMs` and `clock`. It does not start a call when under 15 seconds remain. Each call is wrapped in `withTimeout` of the lesser of the time left and 40 seconds. A timeout is `stopped: "time"`. Those rows stay untagged and are retried next run. Saves in a batch run at a concurrency of 4. `TAG_DAILY_CAP` stays 400. The taxonomy, prompt, parsing, and version are unchanged.

The JSON report and the single `[youtube-library] refresh` log line include `elapsedMs` and `chunks`. Errors go through `redactSecretParams` or `queueErrorText` / `scrubYoutubeError`. The API key is not logged or returned. The bearer check is unchanged: a missing `CRON_SECRET`, or a missing or wrong bearer, is 401, and the refresh is not called.

### Where

- `app/api/cron/youtube-library-refresh/route.ts` and `route.test.ts`
- `lib/youtube-library/refresh.ts` and `refresh.test.ts`
- `lib/youtube-library/tags.ts` and `tags.test.ts` (deadline, clock, and the per-call timeout only)
- `docs/SENIOR_DEV_HANDOFF.md`

`lib/youtube-library/pull.ts`, `lib/enrichment/youtube.ts`, the pull route, `vercel.json`, discovery, scoring, the tag taxonomy, and the UI were not edited. No migration.

### Tests

`npx vitest run lib/youtube-library/refresh.test.ts lib/youtube-library/tags.test.ts app/api/cron/youtube-library-refresh/route.test.ts` (3 files, 26 passed).

The clock stops the loop with `stopped: "time"` before the next `channels.list` and leaves unreached rows on their old `stats_refreshed_at`. A second `runRefreshQueue` on the same memory store starts at those oldest rows and does not insert a duplicate channel. After a time stop or a budget stop the sweep does not run, and no unreached row is deleted or nulled. A finished pass still deletes a 404, deletes ids missing from `channels.list`, and deletes or nulls rows older than 30 days. A stalled stats batch is cut at `min(remaining, 40 seconds)` and those channels are `estimated`. A mean of 0 and a mean above `total_view_count` are stored as `estimated`. A good mean is `recent`. Show linking and saves never have more than 4 in flight, and each channel keeps the show id from its own lookup. `saveChannel` receives the existing row, and `getChannel` is not called per channel. Real batch calls are what the unit total counts, and the run stops at 1,000 with `stopped: "budget"`. `channels.list` is never given more than 50 ids, and a stats batch is never given more than 10 channels. A quota error stops cleanly. Tagging stops with `stopped: "time"` before an LLM call it cannot finish, and a stalled LLM call is cut and leaves rows untagged. A thrown message containing `key=TESTKEY` is redacted in the log and the report. The route returns 200 for a time stop, 401 without the bearer, and 401 when `CRON_SECRET` is missing. It calls nothing without auth.

Full `npx vitest run`: 281 files, 2521 passed, 40 skipped. `npx tsc --noEmit` clean. `npx next build` compiled and generated 136 pages.

No page or component was edited. Screenshots are not applicable.

### Known gaps

- The 1,000 refresh budget and the 8,000 pull budget are per run, not per day. YouTube's free daily quota is 10,000 units. A manual pull plus the 17:00 cron plus the 18:00 refresh can pass it. This job does not add a daily quota tracker and does not raise either budget.
- A stats chunk that starts with 40 seconds of pass time left can still run about 45 seconds, because the backstop is `min(45 seconds, chunk budget + 5 seconds)`. The pass deadline is 200 seconds so that overshoot still lands inside the 240 second route budget.
- No migration. Nothing was applied on `ldtmhafewfifdizgfrnn`. No live write, charge, or send. This PR does not merge. After merge and Chris's OK, Chris runs the two refreshes from his own shell (the agent does not read `CRON_SECRET`): `time curl -s -o /tmp/refresh1.json -w "%{http_code} %{time_total}\n" -H "Authorization: Bearer $CRON_SECRET" https://www.taylslate.com/api/cron/youtube-library-refresh`, then the same for `/tmp/refresh2.json`. Expect HTTP 200 and under 300 seconds both times, with `elapsedMs` at or under about 255000. Read-only SQL before and after each run: `select count(*) from youtube_channels`; `select count(*) from youtube_channels where stats_refreshed_at >= now() - interval '10 minutes'`; `select avg_views_method, count(*) from youtube_channels group by 1`; `select min(stats_refreshed_at) from youtube_channels`. The count must not drop after a time stop. The refreshed count must be above 0 on both runs. `min(stats_refreshed_at)` must move forward across the two runs. `avg_views_method` may only show null, recent, and estimated. Vercel runtime logs for those two runs should not contain "Task timed out".

## LG1

### What was built

Public draft Terms of Service (`/terms`) and Privacy Policy (`/privacy`). A signed-out visit no longer redirects to `/login`. The marketing footer Terms and Privacy links go to those pages. The approved L2 consent line is `CONSENT_LINE` in `app/terms/page.tsx`. Privacy imports that constant. The visible banner lives in `components/marketing/legal-document.tsx` so the terms page file can stay free of the word "draft", which `lib/learning/pooled-deal-priors.test.ts` rejects. Both pages show a draft banner and square-bracket placeholders. Both are `noindex` and out of the sitemap while `marketing` is false.

The sentences under "How the product applies that line" describe the pooled dataset, the import checkbox (off by default, terms version `pooling-v1`), and that an upload stays private unless the brand opted in. Those sentences are not the approved consent line.

### Where

- `app/terms/page.tsx`
- `app/privacy/page.tsx`
- `app/terms/page.test.tsx`
- `app/privacy/page.test.tsx`
- `components/marketing/legal-document.tsx`
- `components/marketing/marketing-chrome.tsx` (the two footer hrefs only)
- `proxy.ts` (`/terms` and `/privacy` exact matches)
- `proxy.test.ts`
- `lib/marketing/site.ts`
- `lib/marketing/site.test.ts`
- `docs/jobs/LG1.md`
- `PRODUCT_BACKLOG.md` (item j)
- `docs/SENIOR_DEV_HANDOFF.md`

### Tests

Page tests assert the exact consent string, the draft banner, the placeholders, the footer hrefs, and no em dash in the rendered text. The terms test also asserts no percentage figure. The proxy test allows `/terms` and `/privacy` while signed out, still redirects `/dashboard`, and redirects `/terms/extra`. `lib/marketing/site.test.ts` expects the new paths with `marketing: false`, so they stay out of the sitemap. `lib/learning/pooled-deal-priors.test.ts` still requires the consent sentence inside `app/terms/page.tsx` and rejects the word "draft" in that file.

`npx vitest run`: 283 files, 2512 passed, 40 skipped. `npx tsc --noEmit` clean. `npx next build` compiled and generated 137 pages.

No migration. `lib/stripe`, `lib/payouts`, `lib/billing`, and `lib/airchecks` were not edited.

### Known gaps

- Every legal conclusion that is not already in the repo is marked [CONFIRM WITH COUNSEL]. The list is in `docs/jobs/LG1.md`.
- Placeholders for the legal entity, address, governing law, venue, effective date, and contact emails are still empty. `ops@taylslate.com` was not used.
- Fee percentages and plan prices are not on the page. The payments section says to see the pricing shown in the account, with [CONFIRM CURRENT PRICING].
- The draft banner stays until Chris removes `LEGAL_DRAFT_BANNER` and sets `marketing: true` if these pages should be indexed.
- No signup checkbox and no new consent capture. Login and signup behavior are unchanged apart from the shared footer hrefs.
- This PR does not merge. A lawyer should review the draft before launch.

## N1: Roster link notifications

### What was built

After a roster import commit that creates at least one pending link, Taylslate sends one admin email. It names the rep (company, else full name, else "A Taylslate sales agent"), the count, how many rows are new shows, and how many link to shows already in the catalog. It names at most five shows. The button goes to `https://www.taylslate.com/admin/roster-requests`. Preview sends nothing. A retry sends nothing, because those rows are not `committed`. A daily digest was considered and skipped: it would need a cron, a state table, and it can repeat. This job adds no cron.

The same commit emails each verified owner of a show that already existed (`link_existing` or `exclusive_conflict`, not `new_show`). A verified owner is `shows.ownership_status = verified` and a `show_ownership_proofs` row for that show with `status = verified`. The address is `profiles.email` on `user_id`. This is the proof branch of `getVerifiedProfileTies` only. Deal ties and show-owner contact-email ties from that helper are not mailed. An unclaimed show gets no email and no proof lookup. The rep is skipped when `user_id` is the rep. One owner with several shows gets one email. The cap is 50 owner emails per commit; the overflow count is logged with no address. The mail says the rep listed the show, Taylslate is reviewing it, and nothing is live yet. "This is not right" goes to `https://www.taylslate.com/shows/roster-links/<link id>`. It does not include another rep, a rep email, commission, exclusivity, any other show, or an admin note. There is no second email on approval.

`/admin/roster-requests` shows "N pending" from the rows already loaded, and a "Disputed by owner" badge when that link has an open dispute. In N1 the badge was not a block. Q12 blocks approve while that dispute is open. See Q12.

After approve or reject flips a pending link, the rep gets one email. Approve has no note. Reject includes the stored trimmed note, HTML escaped, at most 500 characters. `recipientProfileId` is the rep. A second call is 409 and sends nothing. If the rep has no email, the send is skipped and the log has no address. A rejected link is still `already_on_roster` on re-import, with `committed` false and no insert. The existing test around the pending, approved, and rejected cases already asserts both. It was not duplicated.

`POST /api/roster-links/[id]/dispute` is signed in. The limit is 10 per hour per user, closed on failure. An optional note is trimmed and must be 1 to 500 characters when set. The caller must be a verified owner of that link's show, same check as the owner email. A missing link and a non-owner both return 404 `{ error: "Not found" }`. A rejected link returns 200 `{ ok: true, result: "already declined" }` and writes nothing. The first insert returns 200 `{ ok: true, result: "flagged" }` and emails the admin (show name, rep company or name, owner email, note, review link). A unique violation returns 200 `{ ok: true, result: "already flagged" }` when the row is still open, and sends nothing. The link status does not change. N1 left rows `open`. Q12 adds resolve. See Q12.

`/shows/roster-links/[id]` is the page the owner email links to. Signed out and anyone who is not a verified owner get `notFound()`. The page shows the show name, the rep's company or name, a short explanation, and "Flag this to Taylslate" with an optional note. A rejected link shows "This link was already declined." and hides the form.

Import `parseRecord` rejects a name over 300 characters, an `rss_url` over 2000, and a contact email over 320, and an `rss_url` that does not parse as http or https. `POST /api/reps/roster/import` exports `maxDuration = 60`. The stale docblock on `enforceRosterImport` now says the route exists and calls it.

Every send runs after the database write succeeded. A send that returns not ok, or that throws, is logged as a name, a code, or a reason. The log does not include an address, a note, a token, or a row. The import, approve, reject, and dispute responses do not change. Mail uses the default sender, `notifications@taylslate.com`. `auth@taylslate.com` is sign-in only. No new env var. The admin address is `INTERNAL_ALERT_EMAIL`, or `chris@taylslate.com`.

At most once is the design. The call that wins the write sends. A crash between the write and the send loses that email. There is no sent-mail log and no retry queue.

### Where

- `lib/reps/roster-notify.ts` and `lib/reps/roster-notify.test.ts`
- `lib/email/templates/roster-links.ts` and `lib/email/templates/roster-links.test.ts`
- `lib/email/preview.ts` and `lib/email/preview.test.ts` (four templates)
- `docs/EMAILS.md`
- `lib/reps/roster-import.ts` and `lib/reps/roster-import.test.ts` (caps and scheme only)
- `app/api/reps/roster/import/route.ts` and `route.test.ts`
- `app/api/admin/roster-links/[id]/route.ts` and `route.test.ts`
- `lib/reps/roster-review.ts` and `lib/reps/roster-review.test.ts`
- `app/(dashboard)/admin/roster-requests/page.tsx` is unchanged. `roster-requests-client.tsx` and `roster-requests.test.tsx` gained the count and the badge
- `app/api/roster-links/[id]/dispute/route.ts` and `route.test.ts`
- `app/(dashboard)/shows/roster-links/[id]/page.tsx`, `owner-roster-link-client.tsx`, and `page.test.tsx`
- `lib/security/rate-limit.ts` and `lib/security/rate-limit.test.ts`
- `supabase/migrations/075_roster_link_disputes.sql` and `075_roster_link_disputes.test.ts`
- `docs/SENIOR_DEV_HANDOFF.md`

`lib/stripe`, `lib/payouts`, `lib/billing`, `lib/airchecks`, and `lib/billing/plans.ts` were not edited. No Vercel env change. No live write, charge, or send.

### Tests

`npx vitest run`: 288 files, 2601 passed, 40 skipped. `npx tsc --noEmit` clean. `npx next build` compiled and generated 137 pages.

Covers a commit of three pending links sending one admin email, a retry and a zero-commit sending none, five names and not a sixth, send failure and a thrown send leaving the HTTP body alone and logging no address or note, one rep email on approve and none on the 409, the stored note HTML escaped, a 501-character reject note before any send, `recipientProfileId` on the rep mail, owner mail only for a verified proof, not an unclaimed show, a pending proof, a contact email, or the rep who is also the owner, two shows for one owner in one email, no other rep, rep email, commission, or exclusivity in that mail, a cap of 50, dispute 401, identical 404 bodies, 429, one insert and one admin email, already flagged with no second email, already declined with no insert, the migration grants (authenticated cannot select), RLS, the unique key, and the note check, name 301, rss 2001, email 321, `ftp://` and `javascript:` feeds, and `maxDuration` on the import route. The sender is mocked. Nothing was applied on `ldtmhafewfifdizgfrnn`.

Screenshots of `/admin/roster-requests` before and after, and of the new owner page, are the real components with the production CSS. The routes require a signed-in session. This run did not sign in and did not write a session.

### Known gaps

- Migration 075 is live on `ldtmhafewfifdizgfrnn`. Q12 does not edit it.
- Q12 closed the open-dispute gap. Approve reads the dispute and a trigger blocks the status change. An internal admin can resolve it. See Q12.
- Q12 closed the later-verification gap for a pending or approved link. The daily sweep and `notifyRepsOfOwnerVerification` send one heads-up. O2 and O4 should call that helper when they write a verified proof. They are still unmerged, so live data still has a verified owner only by an admin SQL insert.
- Unclaimed shows get no email, including no mail to `contact_email`. That is intentional.
- At most once. A crash after the write and before the send drops that email. A digest was skipped on purpose.
- `docs/security/RATE_LIMITS.md` lists the dispute bucket: 10 per hour per user id, closed on failure.
- The owner page is under the dashboard layout. A profile with no role, or a show profile that has not finished onboarding, is redirected by that layout before this page renders.

### Choices to confirm

- (a) Owner email goes out on creation, while the link is pending, and not again on approval.
- (b) The rep shown to the owner is company name, else full name, else "A Taylslate sales agent". No rep email.
- (c) The admin alert goes to `INTERNAL_ALERT_EMAIL` (fallback `chris@taylslate.com`) from `notifications@taylslate.com`, not `auth@`.
- (d) N1 did not block approve. Q12 changed that. An open dispute blocks approve until an admin resolves it.
- (e) Owner recipients are verified proofs only (`ownership_status` verified plus a verified proof, `user_id`). Not deal ties or contact-email ties from `getVerifiedProfileTies`.
- (f) Cap of 50 owner emails per commit.
- (g) A daily digest was skipped.
- (h) N1 left the later owner notice unbuilt. Q12 sends one heads-up for a verified proof. A pending claim still sends nothing.

## DOC1: Multi-channel creator profiles and the restyle pass (Nov 1, 2026)

### What was built

Docs only. Recorded two launch-build additions Chris approved on Nov 1, 2026. No code, migrations, styles, or plan changes.

**Multi-channel creator profiles (approved Nov 1, 2026, launch foundation)** sits under Foundational Architecture in `PRODUCT_BACKLOG.md`. "Show" generalizes to "creator". One creator profile holds any number of channels: podcast, YouTube, newsletter, Rumble, Twitch, Kick, Instagram, TikTok, own site. Each channel carries its own audience numbers and its own ad formats. Content labels sit on the creator and the channel, so each brand sets its own brand-safety line (Taylslate labels, the brand decides). Launch scope is the foundation only: data model, profile, display, discovery reading channels. Platform connectors follow after launch, one at a time, newsletters first.

This entry supersedes and absorbs "Multi-medium creator inventory abstraction" and "Creator-attached sellable surfaces". Both are marked "Folded into Multi-channel creator profiles (Nov 1, 2026)". Their original text is kept for reference.

**Restyle and design polish pass (approved Nov 1, 2026, last on the build list)** is the last item under Polish. Ink & Gold palette (navy #1B2A4A, ink #141C2B, canvas #F6F5F2, gold #8C6E1F), HubSpot-style layout (crisp white cards, strong contrast, Fraunces headings), via theme tokens. It runs after all feature lanes finish. One surface per job. No new features in a restyle job.

### Where

- `PRODUCT_BACKLOG.md`
- `docs/SENIOR_DEV_HANDOFF.md`

### Tests

No application code changed. `git diff --stat` is these two docs only.

`npx vitest run`: 290 files, 2613 passed, 40 skipped. `npx tsc --noEmit` clean. `npx next build` compiled and generated 138 pages.

Screenshots are not applicable. No page or component was touched.

### Known gaps

- No schema, column names, or connector details were added. Those were not in the approved note.
- The two folded entries keep their original text. They are not deleted.
- The restyle pass is last on the build list. It is not started here.
- This PR does not merge. Paul reviews.

## YT2 YouTube library contact emails, daily quota, and queue refill (Nov 2, 2026)

### What was built

Three additions to the YouTube channel library. No screen, style, or animation was edited. `lib/stripe`, `lib/payouts`, `lib/billing`, and `lib/airchecks` were not edited.

**Contact emails.** For each channel, addresses are taken from the stored channel description, from About links inside that text, and from recent upload descriptions. About links mean `mailto:` URLs, an email in a URL query string, and the `q` target of a `youtube.com/redirect` link. Those URLs are parsed. They are not fetched. There is no YouTube HTML scrape and no captcha path. Recent upload text comes from `playlistItems.list` plus `videos.list` with `part=snippet` (2 units). Rows go to `youtube_channel_emails` with `source` (`channel_description`, `about_link`, or `video_description`) and `found_at`. A repeat of the same channel, address, and source keeps the original `found_at`. Junk addresses (`noreply@youtube.com`, `example.com`, and similar) are dropped.

The description pass reads `youtube_channels.description` and spends 0 units. `emails_checked_at` marks a channel done. The video pass sets `video_emails_checked_at`. A video read that fails three times is marked checked so one dead channel cannot block the rest. The live library is about 3,102 channels. The description pass covers that set on the first email cron after migration 076 is applied. The video pass continues across Pacific days inside the cap.

**Daily quota.** `youtube_quota_days` stores units for one Pacific calendar day (`America/Los_Angeles`, the YouTube Data API reset). `youtube_quota_commit` adds units up to the cap and writes `youtube_quota_log`. The cap is `YOUTUBE_DAILY_QUOTA_CAP`. Unset or invalid uses 8,000, which is 80% of the default 10,000 unit day. The pull stops before a call that would pass its spend cap. It leaves 1,000 units for the refresh cron. While any channel still needs a video-description scan, it also leaves 2,000 units for the email cron. The email cron may spend up to 2,000 units above the total it sees at start, and never past the hard cap. Each job logs one `[youtube-library] quota day=... job=... total=... cap=...` line. The API key is not logged. Email addresses are not logged. A stop for this cap is `stopped: "cap"`. A YouTube `quotaExceeded` response is still `stopped: "quota"`.

**Queue refill.** When `youtube_pull_queue` has no pending rows, the pull inserts the next searches before it spends units. A finished search with `next_page_token` gets a follow-up row. A finished first page (`page_token` empty) also gets `order:date` and `order:viewCount`. Phrases come from keywords, niche tags, and topic labels on channels that passed the market filter, have no brand flag, and have `avg_recent_views` above 0. At most 10 page rows and 20 phrases per refill. Dedupe is `(kind, value, page_token)`, case-insensitive on the phrase. Real YouTube page tokens are stored as `page:...` so they are not read as an order variant.

Until migration 076 is applied, `yt2Ready()` is false. The pull and refresh keep the previous budgets, do not write page tokens, and do not open the ledger. The email cron returns `missing_yt2`.

Cron: `GET /api/cron/youtube-library-emails` at 19:00 UTC. Bearer `CRON_SECRET`, same as the other library crons. `maxDuration` stays 300. `vercel.json` regions stay `pdx1`.

### Where

- `supabase/migrations/076_youtube_library_yt2.sql`
- `supabase/migrations/076_youtube_library_yt2.test.ts`
- `lib/youtube-library/emails.ts` and `emails.test.ts`
- `lib/youtube-library/emails-backfill.ts` and `emails-backfill.test.ts`
- `lib/youtube-library/quota.ts` and `quota.test.ts`
- `lib/youtube-library/refill.ts` and `refill.test.ts`
- `lib/youtube-library/page-token.ts`
- `lib/youtube-library/store.ts` (queue page fields, email rows, quota ledger; channel upsert columns unchanged)
- `lib/youtube-library/pull.ts` and `pull.test.ts` (daily cap, refill when the pending queue is empty, next page token)
- `lib/youtube-library/refresh.ts` (same ledger)
- `lib/enrichment/youtube.ts` and `youtube.test.ts` (`searchLibraryPage`, `listRecentVideoDescriptions`)
- `app/api/cron/youtube-library-emails/route.ts` and `route.test.ts`
- `vercel.json` (one cron entry)
- `app/api/cron/pooled-priors/route.test.ts` (cron list)
- `STATUS.md`, `PRODUCT_BACKLOG.md`, `docs/SENIOR_DEV_HANDOFF.md`

### Tests

`npx vitest run`: 296 files, 2639 passed, 40 skipped. `npx tsc --noEmit` clean.

PGlite runs 074 then 076 twice. RLS on for the three new tables. `anon` and `authenticated` cannot read them or execute `youtube_quota_commit`. `service_role` can. The quota function accepts 100 then 50 against a cap of 150 and writes two log rows. A second email of the same source is rejected. A different source is allowed. Deleting the channel deletes the emails. The queue unique key is `(kind, value, page_token)`.

Unit: description, mailto, redirect, and obfuscated addresses; junk dropped; video descriptions stay `video_description`; Pacific midnight in November (PST) and July (PDT); cap default 8000; commit stops at the cap and the next day starts at 0; pull spend cap 5000 while video scans remain and 7000 after; refill pages and keywords, and a second call while those rows are pending adds nothing; email backfill stores `found_at` and does not log the address; a cap stop does not call YouTube, and the next Pacific day reads the video description; pull stops with `stopped: "cap"` and the pending query runs the next day.

No page or component was edited. Screenshots are not applicable.

### Known gaps

- Migration 076 is in the repo and is not applied. Apply it on `ldtmhafewfifdizgfrnn` only after merge and Chris's OK, naming 076, in the same release as this deploy. 076 drops `youtube_pull_queue_kind_value_uidx`. The previous pull upserts on `(kind, value)` and fails once that index is gone. Do not apply 076 while that deploy is still serving. Until 076 is applied, both existing crons behave as they do today, and the email cron no-ops with `missing_yt2`.
- A refresh stats read that stops for time, quota, or an error keeps the stored `avg_recent_views`, `avg_views_method`, and `stats_refreshed_at`. Other channel fields from `channels.list` still update. The 30-day sweep runs whenever the sweep clock has room, including after a budget, cap, or quota stop. Rows this run failed to remeasure are left for the next run. Rows it did not reach that are older than 30 days are still deleted or nulled.
- Refill keywords rotate through the top 200 high-scoring channels, 40 at a time. Queue reads page past 1,000 rows.
- The description pass covers the stored 3,102 channels without API units once 076 is applied. Video descriptions are 2 units each, about 6,204 units, spread across days. The email job takes at most 2,000 units on a day. A time stop at 240 seconds can scan fewer than that.
- Discovery's live video search is not on this ledger. A campaign that still calls `search.list` can spend units outside the 8,000 library cap.
- A stored YouTube page token can expire before the next pull. That queue row then fails like any other search error and stops after 3 attempts. Order variants do not depend on a page token.
- `custom_url` is still not a column. This change does not add it.
- No live write, charge, or send. This PR does not merge. After 076 is applied, the read-only checks are `youtube_channel_emails` count by source, `youtube_quota_days` for the Pacific day, and `youtube_pull_queue` pending count after a pull that emptied the previous queue. Do not print API keys or the addresses in those checks; count rows instead.

### Env

`YOUTUBE_DAILY_QUOTA_CAP` is optional. Unset uses 8000. This PR does not change Vercel env vars.

### Choices to confirm

- (a) Default cap is 8,000 units, not the full 10,000.
- (b) The pull leaves 1,000 for refresh and 2,000 for video-email backfill while scans remain.
- (c) High-scoring channels for refill are market-filter passes with no brand flag and `avg_recent_views` above 0.
- (d) About links are parsed from API text. The YouTube website is not fetched.
- (e) Paul Jones reviews. This PR does not merge.

## SEC1: profiles.email is not an authorization source

### What was built

`profiles.email` is updated by the signed-in user. Several checks treated that column as the login. A user who stored another person's address could pass them. A known user id is read with `getUserById`. An email is resolved with `public.auth_user_ids_for_email`, which is `service_role` only. Session checks use `supabase.auth.getUser().email`.

`isShowsAdmin` no longer treats `profiles.role = admin` as a grant. That value is not in `profiles_role_check`. Admin is `INTERNAL_ADMIN_EMAILS` on the auth email only.

Migration 077 copies `auth.users.email` onto `profiles.email` on profile insert and update, and again when `auth.users.email` changes. The trigger overwrite is the protection. A column `REVOKE UPDATE (email)` does nothing while `authenticated` still has table `UPDATE`, so 077 does not revoke the column and does not replace that table grant. The trigger function has no `EXECUTE` grant. 077 must ship with the deploy. It is not applied yet. Until it is applied, live `user_owns_show`, the outreach read policy, the shows participant policy, and the podscan guard still trust `profiles.email`.

071 is already applied on `ldtmhafewfifdizgfrnn`. This PR also edits that file. Those edits only affect a fresh database that runs 071 again. Live policies change when 077 is applied.

No screen, style, or animation change. `lib/stripe`, `lib/payouts`, `lib/billing`, and `lib/airchecks` were not edited. No Vercel env change.

### Audit

| Place | Result |
| --- | --- |
| `lib/shows/can-edit-show.ts` `isShowsAdmin` / `canEditShow` | Fixed. Auth email. Role admin branch removed. |
| `lib/data/queries.ts` `importShows` | Fixed. `user.email` from `getUser()`. |
| `lib/data/queries.ts` `backfillShowProfileOnAcceptedDeals` | Fixed. Auth email. Profile-email shareholder scan removed. |
| `lib/shows/apply-geography.ts` show-owner ties and geography writes | Fixed. Auth email. |
| `app/api/auth/login/otp/route.ts` and `verify/route.ts` | Fixed. Account exists when `auth.users` has the address. Profile is loaded by that user id. |
| `app/api/auth/magic/route.ts` | Fixed. Same directory. A profile row does not skip creating the auth user. |
| `app/outreach/[token]/page.tsx`, `app/api/outreach/[token]/_shared.ts`, `accept-counter/route.ts` | Fixed. Show party is `profileByLoginEmail`. |
| `app/api/deals/[id]/send-to-docusign/route.ts` show signer | Fixed. Auth email, then the outreach address if the directory read fails. |
| `lib/accounts/handoff.ts` | Before the login moves, the audit records the auth login. If the login already moved, the audit records the address still stored on the profile. The taken check reads both. Not an access grant. |
| `app/(dashboard)/admin/page.tsx` | Already session email. Does not call `isShowsAdmin`. |
| Admin API routes, `lib/admin/view-guard.ts`, `lib/learning/load.ts`, `getEffectiveRole` | Already `getUser().email` or `getUserById`. |
| `profiles.role` on brand, agent, and show gates | Left. Migration 072 locks role (applied 2026-10-26). `is_managed` is locked by 041. |
| `full_name`, `company_name` | Display and labels only. Not access. |
| `lib/email/send.ts` managed lookup by email | Left. `is_managed` is trigger-locked, so a copied address does not flip the flag. |
| `lib/alerts/conversion.ts`, roster owner mail, IO contact fields, layout display name | Left. Delivery or document text, not access. |
| `lib/stripe/customer.ts`, `app/api/stripe/*`, `app/api/deals/[id]/setup-intent`, DocuSign webhook SetupIntent | Not changed. `profiles.email` is the Stripe customer contact. Not an access check. Listed here instead of editing `lib/stripe`. After 077 the column matches the login. |
| `lib/payouts`, `lib/billing`, `lib/airchecks` | No `profiles.email` access check found. Not edited. |
| RLS `user_owns_show` (050), outreach policy (011), shows policy (071), podscan guard (046) | Fixed in 077, which must ship with the deploy. 071 is already applied. The 071 file edit only affects a fresh database. |

### Where

- `lib/auth/auth-email.ts` and `auth-email.test.ts`
- `lib/shows/can-edit-show.ts` and its test
- `lib/shows/apply-geography.ts` and its test
- `lib/data/queries.ts`, `lib/data/backfill-login.test.ts`, `lib/data/roster-links.test.ts`
- `lib/accounts/handoff.ts`
- login OTP routes and tests, magic route and test, rate-limit test mock
- outreach pitch page, `_shared.ts`, accept-counter route and test
- `app/api/deals/[id]/send-to-docusign/route.ts` and its test
- `app/api/v1/reads.route.test.ts`
- `supabase/migrations/071_shows_select_policy.sql` and its test
- `supabase/migrations/077_lock_profile_email.sql` and its test
- `STATUS.md`, `PRODUCT_BACKLOG.md`, `docs/SENIOR_DEV_HANDOFF.md`

### Tests

Regression: `profiles.email` set to the victim while the session or auth login differs is denied for show edit, roster discoverability, geography ties, deal backfill, login verify, magic account lookup, the API show row, and the DocuSign show signer. PGlite covers the email trigger, `user_owns_show`, outreach select, shows select, and the podscan guard.

### Known gaps

- Migration 077 is applied. Migration 078 is written and not applied. It stops a null `auth.users.email` from raising 42501 through the profile sync. Apply 078 on `ldtmhafewfifdizgfrnn` only after merge and Chris's OK.
- 071 is already applied. This PR edits that file. Re-running the edited 071 only changes a fresh database. Live rows change when 077 replaces those policies.
- Stripe customer creation still passes `profiles.email` until 077 is applied. After that the column matches the login, including when the auth email changes.
- A directory error fails closed (no tie, login returns 500).

### Choices to confirm

- (a) Paul Jones reviews. This PR does not merge.
- (b) 077 is not applied from this run.
- (c) Show signer falls back to the outreach address only when the auth read fails, not to `profiles.email`.

## SEC1 follow-up: null auth email and handoff audit

### What was built

Migration 078 replaces `private.sync_profile_email_from_auth_user`. A null or blank `auth.users.email` returns without updating `profiles` and without raising 42501. A real address is still copied. 078 is not applied.

Handoff writes the previous login to `domain_events` before `updateUserById`. A retry, after the auth trigger has already copied the new address onto `profiles.email`, reads that row for `old_email`.

`anon` and `authenticated` cannot execute `auth_user_ids_for_email`. That grant was already revoked in 077. The test now asserts it.

### Where

- `supabase/migrations/078_auth_email_null_guard.sql` and its test
- `lib/accounts/handoff.ts` and `app/api/admin/managed-brands/[id]/handoff/route.test.ts`
- `supabase/migrations/077_lock_profile_email.test.ts` (execute privilege assertion)
- `STATUS.md`, `PRODUCT_BACKLOG.md`, `docs/SENIOR_DEV_HANDOFF.md`

### Known gaps

- 078 is not applied. Until it is, clearing `auth.users.email` can still roll back through the 077 profile trigger.

## M1: MCP tool layer over the public API v1

### What was built

`POST /api/v1/mcp` is a stateless MCP server over the existing public API. One JSON-RPC 2.0 message per POST. The response is JSON, or `202` with an empty body for a notification. No SSE, no session, no server-initiated request. No new business action. No migration. No screen, style, or animation change. `lib/stripe`, `lib/payouts`, `lib/billing`, `lib/airchecks`, `proxy.ts`, and the existing `/api/v1` routes were not edited.

The server speaks `2026-07-28`, `2025-11-25`, and `2025-06-18`. The current version uses `server/discover`. The 2025 versions use `initialize`. All three support `ping`, `tools/list`, and `tools/call`. Capabilities advertise tools only. `serverInfo.name` is `taylslate`.

Request order matches `withApiRead`: Origin, then `resolveApiRequest`, then `enforceApiRateLimit`, then the 64 KB body cap and JSON content type, then dispatch. A foreign Origin is `403`. Auth failures are `401` with `WWW-Authenticate: Bearer` and the existing `ApiAuthError` message, including a revoked key and a key whose `brand_id` is not a `profiles` row. The limit is 60 POSTs per key per UTC minute, with `Retry-After`. `GET`, `PUT`, `PATCH`, and `DELETE` are `405` with `Allow: POST`.

`tools/list` returns only the tools the key's scopes allow. A `tools/call` the key cannot use is a tool error, `API key lacks the required scope.`, and does not read or write the row. Read tools call `listShows`, `getShow`, `listCampaigns`, `getCampaign`, `listScores`, `getPlan`, `listDeals`, `getDeal`, `listWriteActions`, and `getWriteAction`. Show results use the same `fullShowIdsForCaller` projection as `GET /api/v1/shows`, so contact and rates stay off an untied show. `propose_campaign` calls `recordCampaignCreate`. `propose_outreach` calls `recordOutreachDraft`. Both only insert one pending `api_write_actions` row. A replay of the same idempotency key and payload returns that `action_id` with `replayed: true`. A changed payload is `isError` with status `409`. Nothing is sent, created, signed, or charged.

`callTool(ctx, name, args)` is the in-process entry. `ctx` is `{ brandId, keyId, scopes }`. The HTTP request does not reach a handler. The route uses `callTool` too. Arguments cannot carry a brand id, user id, or key id.

Each request logs one line: method, tool name, outcome code, elapsed ms. Arguments, outreach text, and the Authorization value are not logged. `resolveApiRequest` still writes the single `api_call` row. This job does not add a second metering write.

### Where

- `app/api/v1/mcp/route.ts` and `route.test.ts`
- `lib/mcp/protocol.ts` and `protocol.test.ts`
- `lib/mcp/tools.ts` and `tools.test.ts`
- `lib/mcp/args.ts` and `args.test.ts`
- `docs/api/MCP.md`
- `docs/jobs/M1.md`
- `docs/SENIOR_DEV_HANDOFF.md` (this section)

### Tests

`npx vitest run lib/mcp app/api/v1/mcp`: 4 files, 22 passed. Covers 401 (missing, bad format, revoked, untied), 403 foreign Origin, 429 with Retry-After, 413, 415, 405 on GET/PUT/PATCH/DELETE, batch 400, notification 202, unsupported version 400, initialize and tools/list per version, tools/list filtered by scope, tool scope error, cross-brand id not found, limit clamp at 100, propose replay and conflict, the only domain write is one `api_write_actions` insert, and no Authorization value or argument text in console output. A test asserts each tool's output keys equal the matching v1 serializer allowlist and that no output key matches stripe, payment, payout, fee, card, setup_intent, or envelope.

`npx tsc --noEmit` clean. `npx vitest run`: 319 files, 2774 passed, 40 skipped. `npx next build` compiled and generated 140 pages. `/api/v1/mcp` is dynamic. No page or component was edited. Screenshots are not applicable.

### Known gaps

- CA1 records a command-agent action with `api_key_id` null, `source` `command_agent`, and `requested_by` equal to the brand id. `callTool` accepts that actor. The insert needs migration 083, which is applied (Nov 11, 2026 UTC). An API key caller is unchanged.
- No OAuth, dynamic client registration, or protected-resource metadata.
- No tool approves, sends, signs, charges, or pays.
- `tools/list` is one page. A non-empty cursor is invalid params.
- `lib/data/event-log.ts` still has the MCP TODO. That file is outside this job. The `api_call` row is the existing `resolveApiRequest` write.
- No Vercel env change. No migration to apply.

### Choices to confirm

- (a) Paul reviews. This PR does not merge.
- (b) Protocol versions are `2026-07-28`, `2025-11-25`, and `2025-06-18`. JSON only. No session.
- (c) `propose_campaign` and `propose_outreach` stay pending until a later job approves them.

## Q12: Roster dispute block and rep owner heads-up

### What was built

An open owner dispute blocks approve. `assertNoOpenDispute` runs after the admin check. A read error fails closed. Migration 081 adds `resolution_note`, a resolved-state check, and a BEFORE UPDATE OF status trigger on `agent_show_relationships` that raises P0001 `roster link has an open dispute`. The trigger does not fire on reject or on other columns. `approveRosterLink` maps that error and does not publish. 081 also adds `roster_owner_verified_notices` (unique link and proof, RLS on, no policy, service_role only). 081 is not applied. 075 is live and was not edited.

Resolve is `POST /api/admin/roster-links/[id]` with `{ action: "resolve_dispute", note }`. The note is 1 to 500 characters. `resolved_by` is the session user. A non-admin is 403. A repeat or a link with no open dispute is 409. A missing `resolution_note` column is 503. Resolve does not change the link and sends no email.

The dispute route writes `roster_link.dispute_opened` on the first insert. A 23505 on an open row stays "already flagged". A 23505 on a resolved row is "already reviewed" with no email. Approve blocked, resolve, and the rep heads-up write `roster_link.approve_blocked`, `roster_link.dispute_resolved`, and `roster_link.owner_heads_up`. Payloads are ids, counts, and lengths.

The admin list disables Approve on a disputed row, shows the blocked line, and opens a resolve dialog. Success clears the pill locally and leaves the row pending. Reject stays available.

The rep heads-up goes out once per link and verified proof. Import commit sends the import variant for `link_existing` and `exclusive_conflict` after the owner notice. The 7-day sweep sends the verified-later variant. `GET /api/cron/roster-owner-notices` runs daily at 21:00 UTC. `POST /api/admin/roster-links/owner-notices` is the admin trigger. `send_failed` deletes the claim. `no_api_key` and `managed_inbox_unset` are not retried. The owner-as-rep is skipped. A missing notices table sends nothing.

O2 and O4 should call `notifyRepsOfOwnerVerification` after they write a verified proof. They were not edited.

### Where

- `supabase/migrations/081_roster_dispute_block.sql` and `081_roster_dispute_block.test.ts`
- `lib/reps/roster-disputes.ts` and `roster-disputes.test.ts`
- `lib/reps/store.ts` (`approveRosterLink` only) and `lib/reps/store.test.ts`
- `lib/reps/roster-notify.ts` and `roster-notify.test.ts`
- `lib/email/templates/roster-links.ts` and `roster-links.test.ts`
- `lib/email/preview.ts` and `preview.test.ts`
- `docs/email-previews/roster-rep-owner-heads-up-import.html` and `roster-rep-owner-heads-up-verified.html`
- `app/api/admin/roster-links/[id]/route.ts` and `route.test.ts`
- `app/api/admin/roster-links/owner-notices/route.ts` and `route.test.ts`
- `app/api/cron/roster-owner-notices/route.ts` and `route.test.ts`
- `app/api/roster-links/[id]/dispute/route.ts` and `route.test.ts`
- `app/(dashboard)/admin/roster-requests/roster-requests-client.tsx` and `roster-requests.test.tsx`
- `lib/data/types.ts` (event strings and `roster_link`)
- `vercel.json` (one cron entry, regions unchanged)
- `app/api/cron/pooled-priors/route.test.ts` (one expectation: that test freezes the full cron list, so the new 21:00 entry had to be added there or vitest fails. No route behavior changed.)
- `docs/EMAILS.md`, `docs/jobs/Q12.md`, `STATUS.md`, `PRODUCT_BACKLOG.md`, `docs/SENIOR_DEV_HANDOFF.md`

`lib/stripe`, `lib/payouts`, `lib/billing`, `lib/airchecks`, and `lib/billing/plans.ts` were not edited. No Vercel env change. No live write, charge, or send. 081 was not applied.

### Tests

`npx vitest run`: 334 files, 2903 passed, 40 skipped. `npx tsc --noEmit` clean. `npx next build` compiled and generated 142 pages.

Covers open, none, and read-error dispute checks; approve blocked with no update and no publish; trigger P0001 mapped to 409; route 401, 403, 409 disputed, 503, 400 note, resolve 200, 403, 409 repeat, 409 none, 503 without 081; `resolved_by` from the session; no link change and no email on resolve; dispute 23505 open and resolved; the opened event once; import heads-up for an owned link and an exclusive conflict; none for a new show, a retry, the owner-as-rep, or an unclaimed show; pending and approved links; rejected skipped; one send on a double call; `send_failed` retry; `no_api_key` and `managed_inbox_unset` kept; missing table sends nothing; the cap of 50; sweep window and rerun; cron 401; admin sweep 401 and 403; the blocked line, disabled Approve, resolve dialog, local re-enable, other rows unchanged, and no em dash; both template variants escaped with no owner data; preview registration; migration grants, RLS, the trigger, the unique key, and a rerun.

### Known gaps

- Migration 081 is not applied. Apply it on `ldtmhafewfifdizgfrnn` only after merge and Chris's OK, naming 081. Until then resolve returns 503 and the heads-up sends nothing.
- The same owner cannot flag again after a resolve. That is the 075 unique key. Withdraw is not built.
- A dispute on an already approved link does not demote the link.
- The admin page does not show the owner's dispute note.
- The legacy `/shows` CSV upload (`POST /api/shows/import`) still inserts a new show. No owner notice, dispute, or heads-up runs from that screen. Out of scope.
- O2 and O4 are unmerged. Until they call `notifyRepsOfOwnerVerification`, a later verification is picked up only by the 7-day sweep.
- Open questions 1 through 7 and 9 are defaults pending Chris. Question 8 is noted only. See `docs/jobs/Q12.md`.
- This PR does not merge. Paul reviews.

### Choices to confirm

- (a) Any `INTERNAL_ADMIN_EMAILS` user resolves. There is no teammate table.
- (b) The owner cannot withdraw, and cannot flag again after resolve.
- (c) An approved link is not demoted by a later dispute.
- (d) The dispute note stays off the admin page.
- (e) The heads-up is the import email plus the 7-day sweep. The copy says the owner was told only when that notice was sent. It does not mention a dispute. A claimed notice older than one hour is retried.
- (f) Preview setup is a throwaway project, not a Supabase branch.
- (g) Test Agent 1 is not added to "Log in as".

## A4: brand approvals inbox for agent actions (migration 082)

### What was built

A brand can open `/settings/agent-actions` and review the pending rows its API keys recorded through `/api/v1`. The screen has Pending, Approved, Rejected, and Expired tabs. Approve and Reject take an optional note and a confirm step. The actor is the session user id. Role is read from `profiles` by that id and must be `brand`. Another brand's action id is 404.

Approving `campaign.create` creates one draft campaign through `createCampaign`, the same insert the manual brief submit uses: status `draft`, platforms podcast and youtube, recommendations empty, brief version 2. The brief stores `source_action_id`. Before creating, execution looks up `campaigns` for this user with `brief->>source_action_id` equal to the action id and links that row when it exists. The campaign name follows `deriveCampaignName`, with ` - ` in place of the em dash that route uses. A reused pattern id is loaded with `getCampaignPatternById` and must have `customer_id` equal to the session user. A foreign or missing pattern leaves the row approved, stores a generic `execution_error`, and returns 502. Retry is allowed only for an approved `campaign.create` whose `result_campaign_id` and `executed_at` are both null. The claim and the error write use the same `executed_at` check.

Approving `outreach.draft` checks the show is still visible with `getShow` and then records the decision only. Nothing is sent. The row and the screen say "Approved. Nothing was sent." A missing show returns 409 and leaves the row pending. A show check that fails for another reason returns 500 and leaves the row pending.

A pending row older than 14 days is shown as expired. Deciding one returns 409 and sets status `expired`. The decision update matches `status = pending` and `created_at` inside 14 days, so two approvals produce one decision.

Migration 082 is in the PR and is not applied. Apply it on `ldtmhafewfifdizgfrnn` only after merge and Chris's OK.

### Where

- `supabase/migrations/082_api_write_action_decisions.sql` (not applied)
- `supabase/migrations/082_api_write_action_decisions.test.ts`
- `lib/api/approvals/list.ts` and `list.test.ts`
- `lib/api/approvals/decide.ts` and `decide.test.ts`
- `lib/api/approvals/execute.ts` and `execute.test.ts`
- `app/api/settings/agent-actions/route.ts` and `route.test.ts`
- `app/api/settings/agent-actions/[id]/route.ts` and `[id]/route.test.ts`
- `app/(dashboard)/settings/agent-actions/page.tsx`
- `app/(dashboard)/settings/agent-actions/agent-actions-client.tsx` and `agent-actions.test.tsx`
- `lib/data/types.ts` (the four `api_action.*` event types and the `api_action` entity type)
- `docs/jobs/A4.md`

### Tests

`npx vitest run supabase/migrations/082_api_write_action_decisions.test.ts lib/api/approvals app/api/settings/agent-actions "app/(dashboard)/settings/agent-actions"`

The PGlite suite applies the on-disk migrations through 082 (080 and 081 are absent), applies 082 again, and checks the new columns, checks, service_role-only grants, RLS, and zero policies. No live database write.

### Known gaps

- 082 is not applied. Do not approve live rows until Chris says so.
- Approving outreach does not send email and does not insert an outreach row. Sending needs a later job and Chris's OK.
- The page is reachable by URL. A5 adds the link from the API keys page. This job does not edit settings or nav.
- The draft campaign name uses ` - ` instead of the em dash in `deriveCampaignName`.
- There is no unique index on `campaigns`. A retry finds the draft by `brief.source_action_id` before it inserts. A deleted draft clears `result_campaign_id` and leaves `executed_at` set, so retry does not create another. If the brand manually re-submits that draft after a failed link, `source_action_id` is lost.

## A5: API key settings for brands

### What was built

A brand can create, list, and revoke its own API keys at `/settings/api-keys`. The plaintext secret is returned once from `POST /api/settings/api-keys` and is not stored, logged, or shown again. `/settings` has one new brand-only link card, placed directly after Brand profile. Show, agent, and agency do not see it. Nothing else on that page changed.

The brand id is the session user id. Role and plan are read from `profiles` by that id. A role other than `brand` is 403 on the routes and `notFound` on the page. No session is 401 on the routes and a redirect to `/login?next=/settings/api-keys` on the page.

Creating a key requires `PLANS[plan].features.apiAccess` (Operator, and the legacy agency plan). Free and Starter can still list and revoke. They see "API keys are part of the Operator plan." with a link to `/settings/billing`, and `POST` returns 403. `plans.ts` was not edited.

`POST` accepts `{ name, scopes }` only. The name is trimmed to 1-60 printable characters. Scopes are a non-empty deduped subset of `read`, `write:campaigns`, and `write:outreach`. Ten active keys is the cap (409). The response is `{ key, secret }` with `Cache-Control: no-store`. `key` is `id, name, prefix, scopes, created_at, last_used_at, revoked_at`. `GET` returns `{ keys }` on that allowlist. `DELETE` revokes one active key owned by this brand. A foreign id, a bad id, and an already revoked id are 404.

`POST` and `DELETE` require the Origin host to match the request host. Create is 10 per user per hour (`api_key_create_user_hour`). Revoke is 30 per user per hour (`api_key_revoke_user_hour`). Both use `enforceRules` with `failureMode: "closed"`. `lib/security/rate-limit.ts` was not edited. The JSON body cap is 8 KB.

The client keeps the secret in component state, in a read-only field with Copy, until Done or unmount. It is not put in a URL, storage, a cookie, or a log. A revoked key then gets 401 from `GET /api/v1/health` in the route test, using the existing in-memory admin double.

### Where

- `app/(dashboard)/settings/api-keys/page.tsx`
- `app/(dashboard)/settings/api-keys/api-keys-client.tsx`
- `app/(dashboard)/settings/api-keys/api-keys.test.tsx`
- `app/api/settings/api-keys/route.ts`
- `app/api/settings/api-keys/route.test.ts`
- `app/api/settings/api-keys/[id]/route.ts`
- `app/api/settings/api-keys/[id]/route.test.ts`
- `lib/api/key-settings.ts`
- `lib/api/key-settings.test.ts`
- `app/(dashboard)/settings/page.tsx` (one brand link card)
- `docs/jobs/A5.md`

### Tests

`npx vitest run lib/api/key-settings "app/api/settings/api-keys" "app/(dashboard)/settings/api-keys" "app/(dashboard)/settings"`

Covers 401, 403 for show and agent, 403 without `apiAccess`, 422 on a bad name and an unknown scope, 409 at 10 active keys, 429 on both buckets, 503 when the rate-limit RPC fails, a foreign id and an already revoked id as 404, cross-origin 403, response keys equal to the allowlist with no `key_hash`, the secret only in the POST body and never in a console call, the client clearing the secret on Done, and the settings card for brand only. The settings page source with that card removed hashes to the pre-change file. `npx tsc --noEmit` is clean. `npx vitest run` passed 2789 tests (40 skipped). `npx next build` completed.

### Known gaps

- Request-time plan checks on `/api/v1` and MCP are A7. A key minted on Operator still resolves after a downgrade until it is revoked. List and revoke keep working.
- `/settings/agent-actions` is a static link. A4 builds that page.
- The disabled Generate API Key button on `/settings` is unchanged.
- Two overlapping revokes can both see the key as active and both return 200. A later revoke is 404.
- No migration. If `api_keys` from A1 is not on the database, the page shows a generic load error and the routes return 500.
- A brand whose plan is the legacy agency record can create keys, because that plan's `apiAccess` is true. The agency role cannot open the page.

## CA1: brand command agent (Tay)

### What was built

A signed-in brand can open `/assistant` and talk to Tay. Tay calls the M1 registry in process. Reads answer directly. `propose_campaign` and `propose_outreach` insert one pending `api_write_actions` row with `source` `command_agent`, `api_key_id` null, and `requested_by` equal to the brand. The brand approves or rejects it on the existing `/settings/agent-actions` screen, which was not edited. The row's key name is Tay. Approving `campaign.create` still creates one draft through A4. Approving `outreach.draft` still sends nothing.

The page is URL-only. Nav, layout, settings, and the inbox client were not edited. Discovery, `lib/stripe`, `lib/payouts`, `lib/billing`, `lib/airchecks`, and `plans.ts` were not edited. `lib/llm/client.ts` was not edited. The model is `getLLMModel()`.

083 is applied on `ldtmhafewfifdizgfrnn` (Nov 11, 2026 UTC). It makes `api_key_id` nullable, adds `source` and `requested_by` with the actor check, and adds `command_agent_conversations`, `command_agent_messages`, and `command_agent_usage`. `turn_started_at` is the one-turn marker for the whole brand. Usage rows are append-only and are not tied to a conversation. RLS is on, there are no policies, and only `service_role` is granted. `anon`, `public`, and `authenticated` have nothing, including `truncate`, `references`, and `trigger`.

Caps: 20 messages an hour, 60 a day, 300000 tokens a day, 6 model calls and 8 tool calls a turn, 90 second deadline. The daily cap sums `command_agent_usage`, which has no conversation foreign key, so a delete does not reset it. The loop checks that sum before every model call and writes one usage row after each call. A fresh turn anywhere for the brand is 409. A foreign conversation is 404. `DELETE` checks Origin and returns 409 while that conversation's turn is fresh. Full tool results are `tool_result` blocks only in the turn that produced them. Later turns send the tool name and status as their own turn, not concatenated with the brand's message, and not copied into the system prompt. The thread shows a short line such as "Looked up a show" instead of the raw tool JSON.

Chris named the agent Tay. Decisions (a) through (f) in `docs/jobs/CA1.md` are defaults pending confirmation.

### Where

- `supabase/migrations/083_command_agent.sql` and `083_command_agent.test.ts`
- `lib/command-agent/run.ts`, `tools.ts`, `store.ts`, `limits.ts`, and their tests
- `lib/prompts/command-agent.md`
- `app/api/assistant/route.ts`, `app/api/assistant/[id]/route.ts`, `app/api/assistant/[id]/messages/route.ts`, and their tests
- `app/(dashboard)/assistant/page.tsx`, `assistant-client.tsx`, `assistant.test.tsx`
- `lib/mcp/tools.ts` (`ToolContext.source`, propose handlers pass the actor)
- `lib/api/v1/writes.ts` (command agent actor on `recordAction`; API key inserts are unchanged)
- `lib/api/approvals/list.ts` (null `api_key_id` kept, Tay label, key lookup skipped)
- `lib/data/types.ts` (`command_agent.turn`, `command_agent.cap_hit`, `command_agent_conversation`)
- `docs/api/MCP.md`, `docs/jobs/M1.md`, `docs/jobs/A4.md`, `docs/jobs/CA1.md`

### Tests

`npx tsc --noEmit` is clean.

`npx vitest run supabase/migrations/083_command_agent.test.ts lib/command-agent lib/mcp lib/api/v1 lib/api/approvals app/api/assistant app/api/v1 app/api/settings/agent-actions "app/(dashboard)/assistant" "app/(dashboard)/settings/agent-actions"` passed. The PGlite suite applies on-disk migrations through 083 (059, 062, 063, 064, and 080 are absent), applies 083 again, and checks columns, both actor checks, a valid command agent insert as `service_role`, permission denied for `anon` and `authenticated`, RLS, zero policies, and `service_role`-only grants.

Security coverage: 401 and 403 for show, agent, and admin on every assistant handler and the page gate; foreign Origin 403 on both POSTs; brand B's id is 404; tool context brand id is the session user when the model sends `brand_id`; unknown tools never reach `callTool`; the tool list matches the M1 names; a propose inserts one pending command agent row and nothing into campaigns, outreach, deals, or shows; the same message id replays the action id; approving that outreach row returns "Approved. Nothing was sent." with Resend, email, and outreach generate/send uncalled; `lib/command-agent` does not import decide or execute; an injected tool result stays inside a `tool_result` block and out of the system prompt; a stored tool result does not appear in user-role content on the next turn; a script tag renders as text and a tool row renders as a short line; hour and day buckets return 429 with Retry-After; the token cap returns 429 at 300000 and 503 on a read error; deleting a conversation leaves the usage sum in place; the loop stops before the next model call once the cap is reached; per-turn caps store the stop message; a second conversation is 409 while a turn runs; `DELETE` is 403 for a foreign Origin and 409 during a fresh turn; console output and events omit message text.

`npx vitest run`: 343 files, 2965 passed, 40 skipped. `npx next build` completed. `/assistant` and `/api/assistant` are dynamic. The messages route `maxDuration` is 120.

### Known gaps

- 083 is applied (Nov 11, 2026 UTC). Tay can insert pending rows.
- `/assistant` is not in the nav and is not linked from an existing screen.
- No 90-day purge. The brand deletes a conversation with DELETE.
- An API caller who sends the same `ca:{message id}:{n}` idempotency key can collide with Tay. The API key insert path was not changed.
- A crashed turn holds `turn_started_at` for up to 120 seconds, and that fresh lock blocks every conversation for the brand.
- A model call killed before its usage row is inserted is not counted. The next call is checked against the rows that were written.
- Plan campaign caps are still not enforced on approval. That pairs with A7.
- This environment has no Supabase or app env, so the signed-in `/assistant` and inbox screenshots could not be taken against a live session. The page tests cover the gate, the Tay empty state, literal model text, and the approval link.

## DOC3

### What changed

Docs only. Recorded Chris's November 4, 2026 approval of the LG1 data-pooling narrowing, and corrected the live migration claims on `ldtmhafewfifdizgfrnn`. No code, test, or migration file was edited. Nothing was applied.

LG1 (`docs/jobs/LG1.md`):

- Line 88. "Chris has not approved them." is now "Chris approved the data-pooling narrowing in the upload and imported-IO sentences below on 2026-11-04 (relayed by Angus). See CB-D-002 in company-brain/DECISION_INDEX.md." The sentences are still not the approved L2 line.
- Line 92. "This narrowing still needs Chris's approval." is now "Chris approved this narrowing on 2026-11-04." The narrowing itself is unchanged: an uploaded past-campaign file stays out of the pool unless the brand opted in, and an imported insertion-order PDF becomes an ordinary deal and is pooled once it is signed.

`company-brain/DECISION_INDEX.md`: CB-D-002 is appended after CB-D-001.

`STATUS.md` (line numbers unchanged):

- :5 `OPENAI_API_KEY` is confirmed not set in Vercel as of November 10, 2026 (Chris). The airchecks cron returns 200 and skips, so it cannot transcribe yet.
- :7 Migration 079 is applied (Nov 2, 2026 UTC).
- :11 Migration 081 is applied (Nov 10, 2026 UTC).
- :15 Migration 078 is applied (Nov 2, 2026 UTC). The "do not paste" sentence is removed.
- :33 Migrations 065 and 066 are applied. 061 (`show_ownership`) is applied. 041, 042, and 053 to 058 were applied by hand and are not in the tracked migration list. 082 is applied (Nov 10, 2026 UTC). 083 (CA1 command agent) is applied (Nov 11, 2026 UTC). 080 is reserved for AC3. "001–051 applied" is unchanged. 052 is not stated.
- :36 Migration 076 is applied (Nov 2, 2026 UTC). The library pull and refresh write the new tables.
- :46 Migration 076 is applied (Nov 2, 2026 UTC). The dropped-index sentence now says 076 shipped with the deploy.
- :58 and :68 Migration 040 is applied. The rg pass: those lines still said 040 was written and not applied, and the live list says 040 is tracked as applied. On :58 the em dash before "the columns inherit" is now a period, so the edited line adds no em dash. The words are the same.
- :74 Migration 040 is applied. The five review columns are on the live table. The stale Supabase MCP auth sentence is removed. The old "cannot record success" sentence was the false not-applied claim, so it is removed.

`PRODUCT_BACKLOG.md`:

- :109 Migration 079 is applied (Nov 2, 2026 UTC).
- :110 `OPENAI_API_KEY` is confirmed not set in Vercel as of November 10, 2026 (Chris). The cron cannot transcribe until it is.
- :114 Migration 081 is applied (Nov 10, 2026 UTC).
- :119 Migration 078 is applied (Nov 2, 2026 UTC).
- :306 The YT2 heading now says applied Nov 2, 2026 UTC.
- :308 Migration 076 is applied (Nov 2, 2026 UTC).
- :311 Tense only: "after 076 was applied."
- :315 Tense only: "076 was applied together with the deploy."

### Where

- `docs/jobs/LG1.md`
- `company-brain/DECISION_INDEX.md`
- `STATUS.md`
- `PRODUCT_BACKLOG.md`
- `docs/SENIOR_DEV_HANDOFF.md`

### Tests

None. Docs only. No page or component was edited. Screenshots are not applicable.

Commands: `git diff --stat main` (five Owns files only), `rg -n -i "not applied|written and not|apply .* only after" STATUS.md PRODUCT_BACKLOG.md` (no hits), `rg -n "still needs Chris's approval|Chris has not approved them" docs/jobs/LG1.md` (no hits), `git diff main | rg "^\+.*\x{2014}"` (empty). `npx vitest run`: 343 files, 2965 passed, 40 skipped. `npx next build` compiled and generated 142 pages.

### Known gaps

- The November 4, 2026 approval is second-hand through Angus. This file does not quote Chris directly.
- 052 only revokes and was not verified. It is not stated as applied or not applied.
- 041, 042, and 053 to 058 were applied by hand and are not in the tracked `schema_migrations` list.
- 059 and 062 to 064 are not in the repo. 080 is reserved for AC3 and is not in the repo.
- `OPENAI_API_KEY` is confirmed not set in Vercel as of November 10, 2026 (Chris). The airchecks cron cannot transcribe yet.
- STATUS.md:154 still contains the words "not yet applied" inside a superseded note about migration 033. 033 is applied. That line was left.

## A7: Plan gate on every API key use

### What was built

Every API key request now checks the brand's plan at request time. `assertBrandApiAccess` reads `profiles.role` and `profiles.plan` with the service-role client. The key is allowed only when the role is `brand` and `PLANS[plan].features.apiAccess` is true, the same rule as `brandHasApiAccess`. Operator and the legacy agency plan pass. Free, Starter, an unknown plan, a missing profile, and any other role are HTTP 403 `{ "error": "Your plan does not include API access.", "code": "plan_no_api_access" }`. Auth errors without a code still return `{ "error": "<message>" }`.

The check runs after the key is tied to a user and before `last_used_at` and the `api_call` event. A denied call does not touch either. A profiles read error throws a plain Error and the route returns 500. The key and the brand email are not logged.

Tay is unchanged. It calls `callTool` in process with `keyId: null` and does not go through `resolveApiRequest`, so it still works on Free. `lib/billing/plans.ts` was not edited. No migration.

This closes the A5 gap where a key minted on Operator kept resolving after a downgrade.

### Where

- `lib/api/plan-gate.ts` and `lib/api/plan-gate.test.ts`
- `lib/api/plan-gate.route.test.ts`
- `lib/api/auth.ts` (`ApiAuthError` optional `code`, gate before `last_used_at`)
- `lib/api/v1/handler.ts`, `app/api/v1/mcp/route.ts`, `app/api/v1/health/route.ts` (include `code` only when set)
- `lib/api/memory-admin.ts` (profile selects return the requested columns, so a fixture's `role` and `plan` are visible)
- `docs/api/MCP.md`, `docs/jobs/A5.md`, `docs/jobs/A7.md`

Existing v1 and MCP fixtures that seeded `{ id }` now seed `{ id, role: "brand", plan: "operator" }`. Assertions were not changed. The same data-only edit is in `app/api/settings/api-keys/route.test.ts` because that file calls `GET /api/v1/health`.

### Tests

`npx tsc --noEmit` is clean.

`npx vitest run lib/api app/api/v1 lib/command-agent` passed 153 tests.

`npx vitest run` passed 2974 tests (40 skipped). `npx next build` completed.

Covers operator and agency allowed; Free, Starter, unknown plan, missing row, agent, and admin denied with 403 `plan_no_api_access`; a profiles read error is not an `ApiAuthError` and does not log the email; `brandHasApiAccess` and the gate agree for every `PlanId` plus an unknown plan; a starter key is 403 with `code` on a v1 read, a v1 write, MCP `tools/call`, and `/api/v1/health`, with `last_used_at` unchanged and no `api_call` event; the same key returns 200 on health, the read, and MCP after the plan is operator, and the write returns 202 then 200 on replay; a revoked key is still 401 with no `code`. Tay's `list_campaigns` call succeeds for a Free brand with `keyId: null` and does not call the gate. `lib/command-agent` and `lib/mcp/tools.ts` do not import `lib/api/auth` or `lib/api/plan-gate`.

No page or component changed, so there are no before/after screenshots.

### Known gaps

- Tay is not plan-gated. Every brand plan can use the assistant.
- Key creation is still A5. This job does not change who can mint a key.
- The per-key rate limit is unchanged.
- `plans.ts` was not edited.
- No migration and no live data write.

## IO1

### What was built

The deal IO PDF prints `deals.promo_code` when the brand and show have agreed one. `generateIoPdfFromDeal` draws one terms row, label `Promo Code:`, after the last term and before Standard Terms. The printed value is the normalized slug (`[A-Z0-9]`, at most 24 characters, no spaces), in the same value column as the other terms.

`normalizePromoCode` is the blank check and the value that is drawn. Null, a missing field, an empty string, whitespace, and punctuation-only input draw nothing, and `y` does not move. The raw stored string is not drawn. An authenticated user can update `deals.promo_code` through the Data API, so a value such as `X Publisher Signature Tab` must not become a second DocuSign anchor. That input prints `X`. The full jsPDF text-call list for a blank code equals `lib/pdf/__fixtures__/io-anchor-baseline.json`, recorded from the generator on `dc67a96` before this row existed. Each anchor string, x, y, and page is in that list.

Preview and send already pass the deal from `getWave12DealById` (`select *`), which includes `promo_code`. Those routes were not edited. No screen was edited.

### Where

- `lib/pdf/io-generator.ts` (one row after the terms loop)
- `lib/pdf/io-generator.anchors.test.ts`
- `lib/pdf/__fixtures__/io-anchor-baseline.json` (committed from the pre-change generator)
- `docs/jobs/IO1.md`

`lib/docusign`, `lib/pdf/io-terms.ts`, `lib/pdf/io-pdf.ts`, `lib/stripe`, `lib/payouts`, `lib/billing`, and `plans.ts` were not edited. No migration. Nothing was applied on `ldtmhafewfifdizgfrnn`. No live write, charge, or DocuSign send.

### Tests

`npx tsc --noEmit` is clean. `npx vitest run`: 346 files, 2982 passed, 41 skipped. `npx next build` completed and generated 142 pages before the slug fix.

`lib/pdf/io-generator.anchors.test.ts` covers a null, missing, empty, and blank code against the baseline, the four anchor strings, `SHOW20` once between Make-Good and Standard Terms, anchor x/y/page/font/color, a 64-character code printing as its 24-character slug on one line, and the injection input `X Advertiser Signature Tab Publisher Date Tab` drawing `X` with each of the four anchor strings present exactly once. `lib/pdf/io-generator.test.ts` was not edited.

`RECORD_IO_BASELINE=1` rewrites the fixture. It is skipped otherwise. The committed fixture was taken before the generator change.

Local fixture PDFs: with no code, page 1 and page 2 pixels match the pre-change PDF. With `SHOW20`, the code is a terms row and the signature page pixels still match.

### Known gaps

- The backlog line for this gap is left for a later docs pass. `PRODUCT_BACKLOG.md` was not edited.
- No envelope was sent. Preview and send pick the code up because they already pass the deal row.

### Follow-ups, not built here

- (a) `app/(dashboard)/deals/deals-client.tsx` line 192, View IO, opens the legacy PDF at `/deals/${id}/io` even on DocuSign deals. It should point at `/preview` or the signed PDF.
- (b) Legacy `lib/pdf/io-pdf.ts` (the `io/pdf` download and the `io/send` email attachment) has no promo code.

## SEC2: constant-time cron auth and a race-free turn lock

### What was built

Five crons now compare `Authorization: Bearer <CRON_SECRET>` with `timingSafeEqual` through `isCronAuthorized`. A missing secret is unauthorized. Both sides are buffered, and a different length returns false before the compare. The header and the secret are not logged. `conversion-alerts` and `deal-timeouts` still allow an unset secret when `NODE_ENV` is not `production`. `pooled-priors`, `youtube-library-pull`, and `youtube-library-refresh` stay fail-closed. Status codes and 401 bodies are unchanged. `airchecks`, `roster-owner-notices`, and `youtube-library-emails` were not edited.

`claimTurn` nulls this brand's locks older than 120 seconds, keeps the fresh pre-check, then sets `turn_started_at` only where it is null. A unique violation 23505 is busy. Zero rows still falls back to the conversation check. After a successful claim, the earliest-turn post-check remains. Without 084 it releases the later lock. With 084 it sees one row and changes nothing. Return values are unchanged. The assistant route and `run.ts` were not edited.

A refusal fallback now has a test. The primary call records 11 in and 7 out. The fallback call records 13 in and 5 out on `FALLBACK_MODEL`, and that text is the turn reply. `command_agent_usage` has no model column, so the model is asserted on the fallback `messages.create` call that produced the second usage row.

No page or component was edited. Screenshots are not applicable.

083 is applied on `ldtmhafewfifdizgfrnn`. 084 is in this PR and was not applied to any database. Merge first, then apply 084 any time after Chris names it.

### Where

- `lib/security/cron-auth.ts` and `cron-auth.test.ts`
- `app/api/cron/conversion-alerts/route.ts`
- `app/api/cron/deal-timeouts/route.ts`
- `app/api/cron/pooled-priors/route.ts`
- `app/api/cron/youtube-library-pull/route.ts`
- `app/api/cron/youtube-library-refresh/route.ts`
- `app/api/cron/cron-auth.routes.test.ts`
- `app/api/cron/youtube-library-pull/route.test.ts` and `youtube-library-refresh/route.test.ts` (one assertion each: the source check now looks for `isCronAuthorized`, because `` Bearer ${secret} `` moved into the helper)
- `lib/command-agent/store.ts`
- `lib/command-agent/claim-turn.test.ts` (084 suite, plus one case on migrations through 083 only)
- `lib/command-agent/run.test.ts` (one new test)
- `supabase/migrations/084_command_agent_turn_lock.sql` and its test
- `docs/jobs/SEC2.md`
- `docs/jobs/CA1.md` (turn-lock note)

### Tests

`npx tsc --noEmit` is clean.

`npx vitest run`: 347 files, 2982 passed, 40 skipped.

PGlite covers two parallel claims on one brand with 084, the same case with migrations through 083 only, the same conversation twice, a lock older than 120 seconds, release then claim, and a second brand. 084 applies twice. The index is unique and partial. Anon holds nothing on `command_agent_conversations`. No live database write. `npx next build` was not rerun for this review fix.

### Known gaps

- 084 is not applied. Merge first, then apply 084 any time after Chris names it. Do not apply 084 before this code is live. The claim path on production today treats 23505 as an error, so a stale lock under the new index would return 503.
- A crashed turn still holds `turn_started_at` for up to 120 seconds, and that fresh lock still blocks every conversation for the brand.
- The two youtube route tests above are outside the Owns list. Only the source assertion changed.
- No page or component was edited. This PR does not merge. Paul reviews.

## SEC6: Bind the pitch magic link to the outreach recipient

### What was built

`POST /api/auth/magic/start` emails a sign-in link only to `outreaches.sent_to_email`. The posted address is normalized the same way as the email-code route. A missing address, bad JSON, or an invalid address is still 400. A bad outreach token is still 401. An unknown outreach is still 404. After the outreach loads, the route limits the request and then compares the address. A mismatch, including an empty recipient, logs `[magic.start] recipient mismatch` with the outreach id only, sends nothing, and returns `{ ok: true }`. A match signs a magic token for the recipient with a 1 hour expiry, sends it to that address, and returns `{ ok: true }` even when the send fails. `email_sent` and `email_reason` are gone. The pitch page still treats `res.ok` as "check your inbox".

The limit is `enforceMagicStart`, failure closed, in this order: IP (`magic_start_ip`, 10 per hour), outreach (`magic_start_outreach`, 5 per hour, key the outreach id), email (`magic_start_email`, 3 per 15 minutes, key the email hash). A mismatch consumes those buckets too. A `rate_limit_hit` error is 503 and sends nothing. No new table. `rate_limit_hit` already accepts a bucket name.

`GET /api/auth/magic` checks the magic token, then parses `return_url` before any user lookup or create. The URL must be this origin and the path must be exactly `/outreach/<token>`. That token must verify, the outreach must exist, and `sent_to_email` must be the magic email. Any failure redirects to `/auth/magic?error=invalid_or_expired` and creates nothing. A match still signs in, still sets the onboarding return cookie from that URL, and still sends the browser to `/callback` with `next=/onboarding/show`.

Links are not single-use. Mail scanners that prefetch GET links would burn a one-time token. The expiry is 1 hour instead. The token helper's default stays 24 hours. This caller passes 3600. The setup email and `/auth/magic` now say 1 hour. Supabase confirm, magic, and recovery copy, and the account-handoff login link, still say 24 hours.

Anyone who knows a show's address can exhaust its limits and block that show's sign-in link for up to 1 hour.

Copy only on `/auth/magic`. No style change. `lib/stripe`, `lib/payouts`, `lib/billing`, `lib/airchecks`, `lib/io/tokens.ts`, `lib/email/templates/auth.ts`, and `lib/email/templates/login-magic.ts` were not edited. No migration. Nothing was applied on `ldtmhafewfifdizgfrnn`. No live write and no email send. `scripts/apply-auth-email-templates.ts` was not run.

Precheck (read only, Nov 11, 2026): outreaches 1, outreaches without a recipient 0, magic_link users 0, `rate_limit_hit(text,text,integer,integer)` present, `rate_limit_events` 5.

### Where

- `app/api/auth/magic/start/route.ts` and `app/api/auth/magic/start/route.test.ts`
- `app/api/auth/magic/route.ts` and `app/api/auth/magic/route.test.ts`
- `lib/security/rate-limit.ts` (`enforceMagicStart` and `MAGIC_START_OUTREACH_MAX` only) and `lib/security/rate-limit.test.ts`
- `docs/jobs/SEC6.md`
- `docs/security/S-A_FINDINGS.md` (SA-09 status, SA-29)
- `lib/email/templates/magic-link.ts` and `lib/email/templates/outreach.test.ts` (1 hour)
- `app/auth/magic/page.tsx` (1 hour, no em dash)
- `docs/email-previews/show-setup-magic.html`
- `docs/SENIOR_DEV_HANDOFF.md`

### Tests

`npx tsc --noEmit` is clean.

`npx vitest run` after the rebase onto main (`3c11f4f`): 358 files, 3061 passed, 41 skipped. `npx next build` compiled and generated 142 pages.

Covers a mismatch with a body identical to the match and no send, case and whitespace on the recipient, an empty recipient, the 6th outreach call, the 4th email call, the 11th IP call, a mismatch filling the outreach and IP buckets, a limiter error returning 503, unchanged 400/401/404, a failed send still returning `{ ok: true }`, and an emailed token that lands on `/callback` with `token_hash` and `next=/onboarding/show`. GET refuses a different email, another origin, a path that is not `/outreach/<token>`, and a bad outreach signature, and does not call `createUser`, `generateLink`, or the profiles insert. A match still sets the return cookie. `enforceMagicStart` sends the three buckets and fails closed.

### Known gaps

- `docs/security/RATE_LIMITS.md` still lists `POST /api/auth/magic/start` as unlimited. That file is outside this job. The limit is `enforceMagicStart`.
- Anyone who knows a show's address can exhaust its limits and block that show's sign-in link for up to 1 hour.
- The pitch page still shows `sent_to_email` to anyone holding the outreach token. Masking it is a later UI job. SEC5 owns `app/outreach/[token]/page.tsx`.
- The mismatch path skips the brand lookup and the send, so it answers faster. That matters once the address is no longer on the page.
- A brand chooses `sent_to_email`, so one invite can still open a show account at that inbox. Same as the email-code path. A confirm step before account creation is not in this job.
- `siteOrigin` uses the request host when `NEXT_PUBLIC_SITE_URL` is unset. Confirm that variable is set in production.
- Magic links are reusable until they expire. Not single-use, so a scanner prefetch does not burn the link.
- A show whose real inbox differs from the address the brand typed gets no link and no error. The brand resends to the right address.
- SEC5 follow-up "magic/start sends to any address" is closed by SEC6. SA-29 records it. `docs/jobs/SEC5.md` marks that follow-up closed by SEC6 (PR 93).
- This PR does not merge. Paul reviews.


## SEC3

### What was built

Migration 085 locks Data API writes on deals, insertion orders, IO line items, invoices, invoice line items, and outreaches. `authenticated` loses UPDATE and DELETE on deals, and INSERT is limited to the legacy columns `createDeal` and `addDeals` write. The two deal UPDATE policies and the two outreach write policies are dropped. A security definer trigger, `private.reject_client_write_on_docusign_deal`, rejects an insert or update of an IO, line, invoice, or invoice line when the parent deal is missing or has `outreach_id`, `brand_profile_id`, or `docusign_envelope_id` set. `service_role`, `postgres`, and `supabase_admin` are allowed, and so is a `service_role` JWT. The legacy IO editor can still update `IO_FIELDS`, the three totals, `updated_at`, and `LINE_FIELDS` on a legacy deal. `updateInvoiceStatus` can still set `status`, `sent_at`, `paid_at`, `payment_method`, and `updated_at`. Outreach and payout writes are revoked. SELECT grants and SELECT policies stay. `service_role` grants are untouched.

085 is written and not applied. Apply it on `ldtmhafewfifdizgfrnn` only after merge and Chris's OK. The live precheck on 2026-11-11 was SELECT only: 0 deals, 0 line items, 0 invoices, 0 payouts. No backfill.

No route, lib, or component file was edited. `lib/stripe`, `lib/payouts`, `lib/billing`, `lib/airchecks`, and `plans.ts` were not edited. No screen, style, or animation was changed.

### Where

- `supabase/migrations/085_lock_deal_io_writes.sql` (not applied)
- `supabase/migrations/085_lock_deal_io_writes.test.ts`
- `docs/jobs/SEC3.md`
- `docs/security/S-A_FINDINGS.md` (SA-26 under section 6)
- `docs/SENIOR_DEV_HANDOFF.md` (this section)

### Tests

`npx tsc --noEmit` is clean.

`npx vitest run supabase/migrations/085_lock_deal_io_writes.test.ts supabase/migrations/072_lock_money_columns.test.ts supabase/migrations/083_command_agent.test.ts app/api/deals app/api/invoices app/api/campaigns lib/data` passed 393 tests in 40 files.

`npx vitest run`: 351 files, 3008 passed, 41 skipped. `npx next build` completed and generated 142 pages.

The PGlite suite loads on-disk migrations through 085 (059, 062, 063, 064, and 080 may be absent; 084 is on main), applies 085 again, and checks the legacy insert key sets, the legacy IO and invoice writes, the DocuSign-flow rejections, outreach and payout denials, the profile money-column regression, and `service_role` writes. No hosted database is used.

### Known gaps

- 085 is not applied. Do not paste it until Chris says so.
- Service-only tables with stray authenticated grants stay as they are: `analog_matches`, `campaign_patterns`, `conviction_scores`, `discovery_locks`, `founder_annotations`, `interpretation_locks`, `ring_hypotheses`, `show_sponsors`. RLS blocks them. Grant hygiene is a follow-up.
- `deals.setup_intent_client_secret` is still selected by a participant. Column-level SELECT is a follow-up.
- `chargeForEpisode` loads `io_line_items.gross_rate` by line id and does not check that the line belongs to the deal (`lib/stripe/payment-intent.ts:240-244`). Needs Chris's OK before a code change.
- The legacy IO page's generate path uses the user client. On a DocuSign-flow deal that insert now fails. That default was accepted. The service-role create in `persistIoForDeal` is unchanged.
- Invoices page and IO form: Generate invoice (POST /api/invoices/generate, createInvoiceFromIO, which inserts with the user client at lib/data/queries.ts:462) now fails on a DocuSign-flow deal. app/(dashboard)/invoices/page.tsx:100-124 offers it for any live or completed deal whose IO has a verified or posted line, and Wave12 deals reach live and completed. createInvoice returns null on the 42501, so the route answers 400 'No delivered line items found', which is misleading. Default: accept. DocuSign deals are charged per episode through Stripe, and no DocuSign invoice exists live (0 invoices). If Chris wants invoices on DocuSign deals, a follow-up job moves that insert to the service client behind a party check.

## SEC4: card-setup client secret off deals

### What was built

`deals.setup_intent_client_secret` is a confirmable Stripe credential, and every deals SELECT policy returns it. It now lives on `deal_payment_secrets`, which is service_role only. RLS is on. There are no policies. Anon, public, and authenticated have nothing on the table, including truncate, references, and trigger.

`getDealSetupSecret` and `saveDealSetupSecret` are the only server read and write. Both fail soft when the table is missing, which is the state until 086 is applied. They log a fixed outcome line and never log the secret or the driver error.

The DocuSign webhook and `POST /api/deals/[id]/setup-intent` write `setup_intent_id` on deals and the secret on `deal_payment_secrets`. A failed secret save still returns the client secret to the brand. The deal page passes the stored secret only when the viewer owns the deal as the brand. The show viewer gets null. `Wave12DealClient` was not edited. It already POSTs the setup-intent route when the prop is null.

086 is not applied. Nothing was written on `ldtmhafewfifdizgfrnn`. Read-only precheck on Nov 11, 2026: 0 deals, 0 secrets, `deal_payment_secrets` does not exist, and the three deals SELECT policies are unchanged.

085 (SEC3, PR 90) grants deals INSERT on the legacy column list. That list does not include `setup_intent_client_secret`. 086 does not change deals grants. Either apply order works. If a later 085 draft adds the column to the GRANT, that draft has to drop the name, or the GRANT fails after 086. This PR does not edit 085.

### Where

- `supabase/migrations/086_deal_payment_secrets.sql` and `086_deal_payment_secrets.test.ts`
- `lib/deals/payment-secrets.ts` and `payment-secrets.test.ts`
- `app/api/deals/[id]/setup-intent/route.ts` and `route.test.ts`
- `app/api/webhooks/docusign/route.ts` (the SetupIntent persist block) and `route.test.ts`
- `app/(dashboard)/deals/[id]/page.tsx` (the `deal` prop only) and `page.test.tsx`
- `docs/jobs/SEC4.md`
- `docs/security/S-A_FINDINGS.md` (SA-27, after SA-26)
- `docs/SENIOR_DEV_HANDOFF.md`

`page.test.tsx` is outside the Owns list. No deal page test existed. `STATUS.md` was reverted. `lib/stripe`, `lib/payouts`, `lib/billing`, `lib/airchecks`, `plans.ts`, `lib/data/types.ts`, `lib/data/queries.ts`, and `components/deals/Wave12DealClient.tsx` were not edited.

### Tests

`npx tsc --noEmit` is clean.

PGlite covers the backfill, a second apply, 42703 on the dropped column, permission denied for the brand owner, the show owner, and anon, a deals `select *` with no secret column, service_role insert, upsert, and select, RLS with zero policies, service_role-only grants, and cascade on deal delete. A minimal database grants INSERT on another column and on the secret, then applies 086: the other grant remains, and a GRANT that names the dropped column fails. The full schema then grants 085's exact legacy list and inserts as the brand. Reapplying 086 leaves that grant working.

The helper test checks that a missing-table error returns null or false and that the log never contains the secret. The route tests keep the old response bodies. A failed secret save is still 200. A non-brand caller is still 403. The page test checks the show and brand props. `Wave12DealClient.test.tsx` was not edited and passes.

`npx vitest run`: 353 files, 3015 passed, 41 skipped. `npx next build` compiled successfully and generated 142 static pages. `/deals/[id]` stays dynamic.

### Known gaps

- 086 is not applied. Merge first, then apply it after Chris names it. Do not apply it before this code is live. Until it is applied, `GET /api/deals` and `GET /api/deals/[id]` can still return the column through `select *`. The precheck found no stored secret. The show viewer's page payload is null either way.
- `outreaches.token` is still readable by the sending brand, including through `GET /api/deals/[id]`. That is a separate job, plus SEC3's write lock.
- The page and `GET /api/deals/[id]` still send `setup_intent_id`, `payment_method_id`, and `docusign_envelope_id` to the show viewer. Those are ids. The show does not use them.
- `app/api/admin/seed-deal/route.ts:529` mentions a `deal_setup_intents` table that does not exist.
- No page markup changed. Screenshots are not applicable. This PR does not merge. Paul reviews.

## SEC5: stop storing the outreach response token

### What was built

The signed outreach link is no longer stored, and no API response or page prop returns it. `redactOutreach` / `redactOutreaches` set `token` to `""`. `POST /api/outreach` inserts `retired:<uuid>`, updates `sent_at` only, still signs the email link, and drops `pitch_url`. Accept, counter, and decline return the redacted row. The campaign outreach list, the campaign outreach page prop, the pitch page's outreach prop, and the Wave 12 deal GET do the same. The pitch page still passes the URL token separately. The admin seed route inserts the same placeholder, does not write the signed token, and still returns the signed URL to the admin caller.

Verification stays signature-only. `lib/io/tokens.ts`, `lib/data/queries.ts`, and `lib/data/types.ts` were not edited.

087 overwrites every stored token with `retired:<id>` and drops NOT NULL, only if the column exists. `outreaches_token_key` stays. No grant change, no policy change, no new table. It was not applied. Precheck on `ldtmhafewfifdizgfrnn` (11 Nov 2026, read only): 1 outreach, 0 unexpected tokens, `token` not nullable, `outreach_tokens` absent, select policies "Brand reads own outreach, Show reads outreach to their email".

No markup or copy changed. Screenshots are not included. The two page edits are the outreach prop only, and both pages need a live session or a live signed link.

### Where

- `lib/outreach/public.ts` and `public.test.ts`
- `app/api/outreach/route.ts` and `route.test.ts`
- `app/api/outreach/[token]/accept/route.ts`, `counter/route.ts`, `decline/route.ts`, and `actions.test.ts`
- `app/api/campaigns/[id]/outreach/route.ts` and `route.test.ts`
- `app/(dashboard)/campaigns/[id]/outreach/page.tsx` (the `initialOutreaches` prop)
- `app/outreach/[token]/page.tsx` (the `outreach` prop; the URL `token` prop is unchanged)
- `app/api/deals/[id]/route.ts` (the Wave 12 `outreach` field) and `route.test.ts`
- `app/api/admin/seed-outreach/route.ts`
- `app/api/admin/seed-outreach/route.test.ts` (outside the Owns list: the old assertion required storing the signed token, and the `single()` queue assumed that update)
- `supabase/migrations/087_outreach_token_retire.sql` and its test
- `docs/jobs/SEC5.md`
- `docs/security/S-A_FINDINGS.md` (SA-28)

### Tests

`npx tsc --noEmit` is clean.

`npx vitest run` after the rebase onto main (`cb12449`): 357 files, 3042 passed, 41 skipped. `npx next build` completed.

PGlite loads migrations 001 through 084, seeds two JWT-shaped tokens, and applies 087. The same assertions pass after loading through 085, which is on main. Both tokens become `retired:<id>`, `token` is nullable, and `outreaches_token_key` remains. A brand JWT sees only `retired:` values. Show A sees only the row sent to its login email. Anon is permission denied. `service_role` can select and can insert a row with no token. A second apply leaves the retired values unchanged. No hosted database.

Route tests: the send response has no `pitch_url` and `outreach.token` is `""`; the update payload has no `token`; the insert placeholder starts with `retired:`; the email html and text contain `/outreach/<jwt>` and `verifyOutreachToken` returns the new outreach id. Accept, counter, and decline still return 200 with the same status transitions and emails, with `token: ""`. A bad signature is still 401. The campaign outreach owner gets empty tokens; a non-owner gets 404. The Wave 12 deal GET redacts `outreach.token` for the brand and for the show.

### Known gaps

- 087 is not applied. Merge first, then apply it after Chris names it. Until then, the one live row still holds its JWT in the column. No response or prop returns it.
- Tokens still do not expire and cannot be revoked without rotating `OUTREACH_TOKEN_SECRET`. Default: no rotation. One live outreach, internal taylslate.com recipient.
- Contract migration (drop the column and the placeholder writes) waits until 087 is live and this code is deployed.
- `setup_intent_id`, `payment_method_id`, and `docusign_envelope_id` still reach the show viewer. SEC4 owns that. Ids, not credentials.
- `POST /api/auth/magic/start` still sends a magic link to any address for any valid outreach token. Behavior review, not this job.
- `app/api/admin/seed-outreach/route.test.ts` is outside the Owns list. Only the token-persist assertion and the `single()` queue changed.
- This PR does not merge. Paul reviews.

## LG2

### What was built

`/privacy` and `/terms` now say what Taylslate reads from a creator's Google account through YouTube. Copy only. No route, style, component, or code path changed. `LEGAL_DRAFT_BANNER`, `CONSENT_LINE`, and `DataUseCopy` are unchanged.

`/privacy` has a section "Google and YouTube data" after "How we use it". It names YouTube API Services, links the YouTube Terms of Service and the Google Privacy Policy, states the two permissions (`youtube.force-ssl` and `yt-analytics.readonly`), what is stored, why, who sees it, the 30-day caption deletion, the 30-day authorization re-check, token deletion on disconnect, deletion of the remaining Google data within 7 days, the revoke URL, the Limited Use sentence verbatim, and the public channel data kept by the YouTube library. The service-provider line for YouTube now names Google, the Data API, and the Analytics API. Cookies gains the 10-minute Google sign-in cookie sentence. Your rights gains the disconnect sentence. [PRIVACY CONTACT EMAIL] stays.

`/terms` has a section "YouTube" after "What Taylslate does". It binds a connected channel, and any feature that shows YouTube data, to the YouTube Terms of Service, and links `/privacy`. The terms page file still does not contain the word "draft".

External URLs are the link text and open in the same tab.

Paul's review on PR 97 labeled the store, use, and visibility paragraphs ("What we store:", "Why we use it:", "Who can see it:"), with a lowercase word after each colon. Disconnect is at www.taylslate.com/settings/youtube. If you disconnect in Taylslate, we revoke our access at Google, delete your tokens right away, and delete the remaining Google data within 7 days. Removing Taylslate at Google is a lapsed authorization: tokens are deleted when the daily check detects it, and the 30-day deletion still applies. [CONFIRM WITH COUNSEL] on YouTube API policy III.D.3. Analytics reads are limited to videos on Taylslate deals. Results from Google data are not used in pooled anonymized data or to improve Taylslate for other users.

### Where

- `app/privacy/page.tsx`
- `app/privacy/page.test.tsx`
- `app/terms/page.tsx`
- `app/terms/page.test.tsx`
- `docs/jobs/LG2.md`
- `docs/jobs/LG1.md` (one cross-reference line)
- `docs/SENIOR_DEV_HANDOFF.md`

### Tests

Privacy page test keeps the draft banner, consent line, placeholders, and no em dash, and adds the exact Limited Use sentence, the four https links, and "30 days" and "7 days" in the Google section. Terms page test adds the YouTube section and the YouTube Terms link, and still rejects a percentage figure. `lib/learning/pooled-deal-priors.test.ts` still passes.

`npx tsc --noEmit` clean. `npx vitest run app/privacy app/terms lib/learning/pooled-deal-priors.test.ts lib/marketing`: 5 files, 22 passed. Full `npx vitest run`: 358 files, 3063 passed, 41 skipped. `npx next build` compiled and generated 142 pages. `rg` for an em dash in `app/privacy`, `app/terms`, and `docs/jobs/LG2.md` is empty.

Signed-out before and after screenshots of `/privacy` and `/terms`.

### Known gaps

- Placeholders are still empty: [COMPANY LEGAL NAME], [MAILING ADDRESS], [PRIVACY CONTACT EMAIL], and the terms placeholders from LG1 ([ENTITY TYPE AND STATE OF FORMATION], [LEGAL CONTACT EMAIL], [GOVERNING LAW STATE], [VENUE], [EFFECTIVE DATE], [CONFIRM CURRENT PRICING]). This job does not invent them.
- [CONFIRM WITH COUNSEL] remains on the staff-review sentence (Google human-reading rules) and on every LG1 item that was already marked.
- `LEGAL_DRAFT_BANNER` stays. Removing it is a one-line change in `components/marketing/legal-document.tsx`, which this job does not own. A reviewer may treat a draft policy as no policy.
- Chris must approve every new sentence before merge. Merging is publishing. Legal copy: Chris must approve the text before merge.
- The retention periods are the AC-YT periods. This copy does not promise a shorter one. AC-YT itself is not in this PR.
- No migration. Nothing was applied on `ldtmhafewfifdizgfrnn`. No live write, charge, or send. This PR does not merge. Paul reviews.

## CLEAN1: CSV catalog match, one API profile read, Tay nav link

### What was built

The legacy `/shows` import no longer inserts a second `shows` row when the catalog already has that show. `findCatalogDuplicates` matches a normalized name when the show is discoverable or owned by the caller, and matches a normalized feed against any show. A match is skipped. A new name still inserts one show and one pending `source` `import` link. The modal adds `data.shows` and closes. Skipped rows stay off the modal.

`ApiAuthError` lives in `lib/api/errors.ts`. `plan-gate.ts` does not import `auth.ts`. `resolveApiRequest` reads `profiles` once (`id, role, plan`) and calls `assertProfileApiAccess` with that row. `assertBrandApiAccess` still reads, then calls the same rule. Outcomes are unchanged.

Brand users whose profile role and effective role are both `brand` see Tay after Search and before Invoices. The item uses the existing link, icon, and active classes. The icon is the existing `shows` icon. Agency, show, agent, and view-as brand do not see it. No rendered "command agent" text was added, and none was found in `app` or `components` tsx.

No migration. No live write. Precheck on `ldtmhafewfifdizgfrnn` (Nov 11, 2026, read only): 205 shows, 0 duplicate name keys, 0 import links, index `command_agent_conversations_one_turn_per_brand` present. `lib/stripe`, `lib/payouts`, `lib/billing`, `lib/airchecks`, and `plans.ts` were not edited.

### Where

- `lib/shows/import-catalog-match.ts` and `import-catalog-match.test.ts`
- `lib/data/queries.ts` (`importShows` only) and `lib/data/roster-links.test.ts`
- `app/api/shows/import/route.test.ts`
- `app/(dashboard)/shows/shows-client.tsx` (the `onImported` argument) and `import-modal.test.tsx`
- `lib/api/errors.ts`, `lib/api/auth.ts`, `lib/api/plan-gate.ts`, `lib/api/plan-gate.test.ts`, `lib/api/public-api.test.ts`
- `lib/nav/items.ts`, `lib/nav/items.test.ts`
- `components/layout/Sidebar.tsx`, `components/layout/Sidebar.test.tsx`
- `app/(dashboard)/layout.tsx` (one prop)
- `docs/jobs/CLEAN1.md`, `docs/jobs/A5.md`, `docs/jobs/A7.md`, `docs/jobs/CA1.md`
- `docs/SENIOR_DEV_HANDOFF.md` (this section)

### Tests

`npx tsc --noEmit` is clean.

`npx vitest run`: 360 files, 3079 passed, 41 skipped.

`npx vitest run lib/shows lib/data/roster-links.test.ts app/api/shows lib/api lib/nav components/layout 'app/(dashboard)/shows'`: 31 files, 266 passed.

`npx next build` compiled successfully and generated 142 static pages.

Covers a discoverable normalized name, the caller's hidden show, another rep's hidden show, an http/https feed with a trailing slash, an empty set, a lookup error that does not log the show, a skipped catalog row with no insert, one insert for two normalized names in one file, the existing rollback, the import response counts and `skipped_names`, the modal closing on `{ imported: 2, shows: [a, b] }`, one profiles read, 401 before the plan check, 403 `plan_no_api_access` with no `last_used_at` and no `api_call` event, plan parity, Tay only for brand with the option, the same classes as Search, active on `/assistant`, and no rendered "command agent" text.

### Known gaps

- Pointing `/shows` at `/api/reps/roster/import` is still open (Q12 question 8). Chris decides.
- SA-14 (no size or row cap, CSV formula cells) is a separate hardening job. The citation is `app/api/shows/import/route.ts:41`.
- Skipped rows are not shown in the modal. Insert errors still include `showError.message`.
- The legacy modal does not send `rss_url`, so a feed-only duplicate can still insert from that screen.
- Name lookup is capped at 25 and feed lookup at 10. A full cap can miss a duplicate. This path does not fail closed on the cap.
- Tay is not plan-gated. The icon is the shared `shows` icon.
- CA1 claim race and the fallback usage test were already shipped in SEC2. Nothing changed there.
- This PR does not merge. Paul reviews.

## AC-TX: Deepgram Nova-3 for aircheck transcription

### What was built

The automated aircheck runner transcribes through Deepgram Nova-3 when `DEEPGRAM_API_KEY` is set. Utterances become timestamped segments, so `locateAdRead` still finds the ad start, checks placement and length, and the review screen is unchanged. The request sends `mip_opt_out=true` and `redact_usage=true`. Brand names, the promo code, and the brand URL host are keyterms, capped at 20 terms of 60 characters.

If `DEEPGRAM_API_KEY` is missing, the runner uses whisper-1 only when `OPENAI_API_KEY` is set and the time is before `2027-02-26T00:00:00Z`, and it logs `[aircheck] provider=whisper-1 fallback (DEEPGRAM_API_KEY unset)` once per run. Otherwise it skips with `missing_transcription_api_key` and logs the reason. The cron route was not edited. It still returns the report with 200. A provider error on one spot stays on that spot.

The cost cap and the stored `estimated_cost_usd` use the active provider's rate. Nova-3 with keyterms is $0.0056 per minute. whisper-1 stays $0.006 and is only priced when that fallback is selected. `openai-whisper.ts` was not edited.

No migration. No live write. Read-only precheck on `ldtmhafewfifdizgfrnn` (Nov 11, 2026): 0 airchecks, no provider values, 0 booked lines with a post date in the last 14 days. `lib/stripe`, `lib/payouts`, `lib/billing`, and `plans.ts` were not edited. No screen, style, or animation was changed. No Vercel env change.

### Where

- `lib/airchecks/deepgram.ts` and `deepgram.test.ts`
- `lib/airchecks/provider-select.ts` and `provider-select.test.ts`
- `lib/airchecks/provider.ts` (`hints` on `TranscriptionAudio`)
- `lib/airchecks/cost.ts` and `cost.test.ts` (`DEEPGRAM_USD_PER_MINUTE`, `estimateTranscriptCostUsd`)
- `lib/airchecks/run.ts` and `run.test.ts` (provider choice, skip reason, cost lines, hints)
- `docs/jobs/AC-TX.md`
- `docs/SENIOR_DEV_HANDOFF.md` (transcription and cost paragraphs, and this section)

### Tests

`npx tsc --noEmit` is clean.

`npx vitest run`: 362 files, 3098 passed, 41 skipped.

`npx vitest run lib/airchecks app/api/cron/airchecks app/api/admin/aircheck`: 18 files, 98 passed.

`npx next build` compiled successfully and generated 142 static pages.

Covers Nova-3 query params (`model`, `utterances`, `mip_opt_out`, `redact_usage`, one encoded keyterm per hint, capped at 20), the Token header, utterance segments, missing key with no fetch, redacted 4xx and 5xx, bad JSON, an empty transcript, and a timeout message that contains "timed out". Provider selection covers Deepgram when both keys are set, whisper before the shutdown, none on 2027-02-26, none with no keys, a whitespace key, and a throwing env. The runner skips with `missing_transcription_api_key` and fetches nothing when no key is set, logs and uses the whisper fallback when only `OPENAI_API_KEY` is set, keeps the next spot when one call throws, prices a 0.0056 provider inside a cap that 0.006 misses, passes hints, and still sums segment offsets across two split pieces.

### Known gaps

- `DEEPGRAM_API_KEY` is not set by this PR. Chris opens the Deepgram account, accepts the DPA, and sets the key in Vercel Production. Until then the cron skips, unless `OPENAI_API_KEY` is set before Feb 26, 2027.
- `.env.example` is owned by AC-YT. This job does not add the key name there. `docs/jobs/AC-TX.md` lists `DEEPGRAM_API_KEY` as the one new env name.
- After Feb 26, 2027: delete `openai-whisper.ts`, the `WHISPER_*` constants, and the Whisper name on the splitter. Keep the splitter.
- `lib/airchecks/transcribe-audio.ts` (the admin step) still uses its own provider. It was not switched.
- `AircheckRunReport.skipped` still includes the old `missing_openai_api_key` literal. The cron route test mocks that string. Nothing in the runner sets it now.
- No page or component was edited. Screenshots are not applicable. This PR does not merge. Paul reviews.

## STRIPE1: the charged line must belong to the deal

### What was built

`chargeForEpisode` now refuses to charge an `io_line_items` row unless that line's insertion order belongs to the deal passed in. A missing line (no row, or PostgREST `PGRST116`) throws `ChargeOwnershipError`. Any other line-read error logs only the error code and throws `Error("Charge lookup failed.")`. After the line loads (`id,gross_rate,io_id`) and before `loadBrandProfile`, it loads `insertion_orders` `id,deal_id` by `io_id`. `ChargeOwnershipError` (message `IO line item does not belong to this deal.`) is thrown when `io_id` is null, the insertion order is missing (no row, or PostgREST `PGRST116`), or `io.deal_id` is not `deal.id`. An insertion-order read error logs only `ioErr.code` and throws `Error("Charge lookup failed.")`. That message has no database text and no id. These throws happen before `customers.retrieve`, `paymentIntents.create`, and the payments insert.

`findExistingPayment` stays first and unchanged. Amount math, fee, payment-method fallback, metadata, the payments row, the `23505` replay, and the idempotency key `pi:v3:{dealId}:{ioLineItemId}` are unchanged. The charged customer is still the deal's brand from `loadBrandProfile`. The input still does not supply a brand, customer, or amount.

`POST /api/deals/[id]/charge-episode` catches `ChargeOwnershipError` and returns 404 `{ error: "IO line item not found" }` with no amount. A missing line gets that same body. The log is one line and does not include the foreign line's amount. A lookup failure is 502 `{ error: "Charge lookup failed." }`, with no database text and no id in the body. Other errors stay 502. The route still requires the session user to own `deals.brand_profile_id`, or to be an internal admin.

No page or component was edited. Screenshots are not applicable. No migration. Nothing was written on `ldtmhafewfifdizgfrnn`. No Stripe call was made. `lib/payouts`, `lib/billing`, `lib/billing/plans.ts`, `lib/delivery/mark-delivered.ts`, and the rest of `lib/stripe` were not edited.

Precheck (read only, Nov 11, 2026): payments 0, payments whose line belongs to another deal 0, insertion orders without a deal 0.

### Where

- `lib/stripe/payment-intent.ts` (`ChargeOwnershipError`, `IoLineItemRow.io_id`, the line select, and the ownership check)
- `lib/stripe/payment-intent.test.ts`
- `app/api/deals/[id]/charge-episode/route.ts` (map `ChargeOwnershipError` to 404 only)
- `app/api/deals/[id]/charge-episode/route.test.ts`
- `docs/jobs/STRIPE1.md`
- `docs/security/S-A_FINDINGS.md` (SA-30)
- `docs/SENIOR_DEV_HANDOFF.md`

### Tests

`npx tsc --noEmit` is clean.

`npx vitest run`: 358 files, 3069 passed, 41 skipped.

`npx vitest run lib/stripe app/api/deals lib/delivery`: 15 files, 163 passed.

`npx next build` compiled successfully and generated 142 pages.

Existing charge cases still pass: $275 at 10%, $270 at 8%, $265 at 6%, the legacy default card, no card, no customer, the pre-check short-circuit, the pre-check error, the 23505 replay, and a non-23505 persist error. The happy path asserts `paymentIntents.create` once with today's params and idempotency key `pi:v3:deal_1:li_1`. New cases: another deal's insertion order, a null `io_id`, a missing insertion order, and a missing line (`PGRST116`) throw `ChargeOwnershipError` with no `customers.retrieve`, no `paymentIntents.create`, and no payments insert. An insertion-order read error and any other line-read error throw `Error("Charge lookup failed.")`, log only the error code, and do not call Stripe. That message does not contain the database text or the id. The route returns 404 `{ error: "IO line item not found" }` for `ChargeOwnershipError`. A lookup failure is 502 `{ error: "Charge lookup failed." }`, and that body does not contain the database text or the line id. A generic throw is still 502. The owning brand and admin cases are unchanged. `lib/delivery` has no test file. Review and admin mark-delivered tests mock the charge and passed with the full suite.

### Known gaps

- No database constraint ties `payments.deal_id` to the line's insertion order. A service-role insert outside `chargeForEpisode` could still write a mismatched pair. This job adds no migration.
- `findExistingPayment` still returns before the ownership check. A mismatched row that already existed would short-circuit without a new charge. The precheck found none, and this path can no longer write one.
- The deal load still throws `Deal ${id} not found: ${dealErr.message}`. The route copies that message into a 502. That line is outside this change. A later `lib/stripe` pass should log only the code and throw `Charge lookup failed.` there too.
- `lib/delivery/mark-delivered.ts` already charges the line's own deal. It was not edited. A `ChargeOwnershipError` from that path still uses the existing delivery rollback.
- SA-26 (Data API writes on `gross_rate` and deal columns) is migration 085, not this job.
- No page or component was edited. Screenshots are not applicable. This PR does not merge. Paul reviews.

## LRN-YT: keep YouTube caption airchecks out of learning

### What was built

Airchecks with provider `youtube-captions` are dropped before they can enter a learning review. `isGoogleDerivedAircheck` matches that string exactly. Null, a missing provider, `podscan`, `deepgram`, `whisper`, and `YouTube-Captions` still count.

`load.ts` selects `provider` on both aircheck reads and runs `filterLearningAirchecks` on both result sets before the merge. If the provider column cannot be read, `selectInOptional` already returns `[]`. There is no second read that omits `provider`.

`assemble.ts` adds `provider` on `RawAircheck` and skips a Google-derived row when building the per-line map. A delivering deal whose only aircheck is `youtube-captions`, confirmed with a code found, gets `codeOnAir` null and `aircheckDecision` null, and that row does not mark the deal aired. The same deal with a `podscan` row, or a null provider, still gets `codeOnAir` `found`, `aircheckDecision` `confirmed`, and `aired` true. A mixed deal (podscan rejected, plus youtube-captions confirmed) shows only the podscan result. A completed deal or a verified line can still be aired from those other signals. `review.ts` was not edited. It still reads the assembled fields.

Pooled jobs do not read airchecks. `pooled-guard.test.ts` fails if `pooled-deal-priors.ts`, `pooled-priors.ts`, `post-air-outcomes.ts`, or migration 069 contains `airchecks` or `youtube_aircheck_metrics`. The failure message says to read `docs/jobs/LRN-YT.md` first.

No migration. No live write. Read-only precheck on `ldtmhafewfifdizgfrnn` (Nov 11, 2026): 0 rows in `airchecks`, so no provider values and no `youtube-captions` rows. `lib/stripe`, `lib/payouts`, `lib/billing`, `lib/airchecks`, and `plans.ts` were not edited. No screen, style, or animation was changed. No Vercel env change.

`/campaigns/[id]/learning` was not edited. It still loads through `resolveLearningPage` and `buildLearningReview`. With no YouTube caption aircheck, the assembled review is the same as before this change. The existing assemble fixture (no provider) still passes. The page was not opened in a browser: it requires a signed-in session, and the live table has no aircheck rows to differ on.

### Where

- `lib/learning/google-data.ts` and `google-data.test.ts`
- `lib/learning/load.ts` (`filterLearningAirchecks`, both aircheck selects)
- `lib/learning/assemble.ts` and `assemble.test.ts`
- `lib/learning/pooled-guard.test.ts`
- `docs/jobs/LRN-YT.md`
- `docs/SENIOR_DEV_HANDOFF.md` (this section)

### Tests

`npx tsc --noEmit` is clean.

`npx vitest run lib/learning`: 10 files, 70 passed.

`npx vitest run`: 364 files, 3115 passed, 41 skipped.

`npx next build` compiled successfully and generated 142 static pages. `/campaigns/[id]/learning` stays dynamic.

`rg -n "youtube-captions" lib/learning --glob '!*.test.ts'` matches only `lib/learning/google-data.ts`. `rg -n "airchecks" lib/learning/pooled-deal-priors.ts lib/learning/pooled-priors.ts lib/learning/post-air-outcomes.ts` is empty.

Covers `youtube-captions` true, and null, undefined, `podscan`, `deepgram`, `whisper`, and `YouTube-Captions` false. The load helper drops only `youtube-captions`. Both load selects include `provider` and both results are filtered. Assemble covers a youtube-captions-only deal, the same deal with podscan, a null provider, and a mixed deal. The existing assemble tests are unchanged and passed. The pooled guard passes on these sources.

### Known gaps

- AC-YT has not written a row yet. This filter is in place before that write.
- A failed provider-column read drops every aircheck on that load, because both reads return `[]`. There is no fallback. `provider` is live on migration 038.
- `review.ts` still treats a confirmed aircheck as aired. It only sees rows assemble kept.
- A future job that reads `airchecks` or `youtube_aircheck_metrics` for learning or pooling needs Chris's OK plus a Limited Use review.
- No page or component was edited. Screenshots are not applicable. This PR does not merge. Paul reviews.

## AC3

### What was built

A person confirms or rejects one aircheck. Confirm is the only new way a charge starts, and it calls the existing `deliverAndChargeLine` once. Nothing in the cron confirms or charges.

Confirm loads the row. An already confirmed row returns `alreadyCharged` and does not charge. A rejected row is 409: reopening a rejected line is not supported. A non-failed payment on the same `deal_id` and `io_line_item_id` is saved as `confirmed` and does not charge. A payment for that line on a different deal does not count. `lineAlreadyCharged` in `lib/airchecks/review.ts` was re-keyed onto that pair. `lib/stripe` was not edited.

The row must be `transcribed` with `match_result` `matched` or `not_matched`, and the deal must be booked (`show_signed`, `delivering`, `completed`, `signed`, `live`) with `cancelled_at` empty. A `not_matched` confirm needs no typed reason. `aircheck.confirmed` sets `override: true`. Skipped, failed, pending, unjudged, and a cancelled or unbooked deal are 409 and do not charge.

Confirm and reject then take one claim. The update matches `review_decision is null` and a null or stale `confirm_claimed_at` (older than 5 minutes). Zero rows is 409 and does not charge. Inside the claim, confirm calls `deliverAndChargeLine` only. The success write sets `confirmed` and clears the claim. A failed charge stores `charge_error`, emits `aircheck.charge_failed`, releases the claim, and leaves the decision empty. If the charge succeeded and saving `confirmed` throws, the claim is released. A retry reconciles from the payment and does not charge again.

Reject claims, then refuses a confirmed row or a non-failed payment. It stores `rejected`, emits `aircheck.rejected`, and runs the make-good hook once. It never calls `deliverAndChargeLine`.

If `confirm_claimed_at` is missing (`42703` or `PGRST204`), confirm and reject return 503 and do not charge.

`/admin/airchecks` is a new read-only queue. Same admin gate and the same "This page is for Taylslate admins." copy as the review page. Up to 50 ready rows, newest `matched_at` first, plus rows with `charge_error` and no decision. Columns are show, advertiser, placement, match result, confidence, matched date, and a link to `/admin/airchecks/[ioLineItemId]`. The query does not select `transcript_text`, `audio_url`, or `decided_by`. The page is URL only. The admin dashboard was not edited. `review-client.tsx` and the `[ioLineItemId]` page were not edited. A blocked confirm shows in the existing error notice.

Events added: `aircheck.confirm_blocked` and `aircheck.charge_failed`. `aircheck.confirmed` now also carries `match_result`, `confidence`, `override`, and `payment_id`. Every event uses `actorId` from the session. No transcript, audio URL, or client secret is in a payload or a response.

Migration 080 adds `confirm_claimed_at` and `confirm_claimed_by`, re-asserts RLS, revokes `public`, `anon`, and `authenticated`, and grants `service_role` select, insert, update, and delete. No policy. No backfill. It is not applied.

Decisions Chris locked: rejected is final; a `not_matched` override needs no reason; the three Stripe limits stay out; 040 and 079 are already live; the queue is URL only.

### Where

- `lib/airchecks/review.ts` and `review.test.ts`
- `lib/airchecks/eligibility.ts` and `eligibility.test.ts`
- `lib/airchecks/store.ts` (claim, release, queue loader) and `store.test.ts`
- `lib/airchecks/types.ts` (`AircheckQueueRow`, claim fields)
- `lib/airchecks/boundaries.test.ts`
- `app/api/admin/aircheck/review/route.ts` and `route.test.ts`
- `app/(dashboard)/admin/airchecks/page.tsx` and `page.test.tsx`
- `lib/data/types.ts` (`aircheck.confirm_blocked`, `aircheck.charge_failed`)
- `supabase/migrations/080_airchecks_confirm_claim.sql` and its test
- `docs/jobs/AC3.md`, `STATUS.md`, `PRODUCT_BACKLOG.md`, `docs/SENIOR_DEV_HANDOFF.md`

`lib/stripe`, `lib/payouts`, `lib/billing`, and `lib/delivery` were not edited.

### Tests

`npx tsc --noEmit` is clean.

`npx vitest run`: 367 files, 3154 passed, 41 skipped.

`npx vitest run lib/airchecks app/api/admin/aircheck 'app/(dashboard)/admin/airchecks' supabase/migrations`: 62 files, 342 passed, 40 skipped.

`npx next build` compiled successfully and generated 143 pages. `/admin/airchecks` is dynamic.

Covers eligibility branches, a payment on the same line under a different deal, two concurrent confirms with `deliverAndChargeLine` called once, charge failure and `aircheck.charge_failed`, a failed confirmed-save then a retry that does not charge, rejected then confirm is 409, reject during an active claim is 409, a stale claim can be taken, missing-column 503, route 401, 403, 400, 404, 409, 502, and 503, the queue gate and columns, the boundary scan, and the 080 PGlite test. No added line contains an em dash.

Screenshots are the real review component (unchanged source) and the new queue, rendered with the production stylesheet. The review screen before and after the idle state match. One shot shows the existing error notice after a 409. The queue shot is after only. A live admin session was not used.

### Known gaps

- Migration 080 is not applied. Apply it on `ldtmhafewfifdizgfrnn` only after merge, only when Chris names 080, in the same release as the deploy, and only after 079 and 040, which are already live. Until then confirm and reject return 503 and do not charge.
- Rejected is final. There is no reopen path.
- The three Stripe limits stay out. A retry after a decline within 24 hours can replay Stripe's idempotent decline. A PaymentIntent created but not persisted, retried after the 24 hour key window, could double charge. `isPayoutOwnerVerified` is not wired into payouts.
- The queue is not linked from the admin dashboard or any existing screen.
- No auto-confirm, auto-reject, or batch confirm. The cron still does not charge.
- This PR does not merge. Paul reviews.

## AC-YT: Creator YouTube connection for caption airchecks

### What was built

A show user can connect their own YouTube channel. For a booked YouTube spot on a deal where that user's `show_profiles.id` is `deals.show_profile_id` and the connected channel is the show's channel, the daily aircheck cron downloads the creator's caption track, judges it with `locateAdRead`, and stores the row through `saveAircheckRun` with provider `youtube-captions`. That is the exact string LRN-YT excludes from `lib/learning`. Raw YouTube Analytics (views, estimated minutes watched, average view duration, and the retention points around the ad read) go in `youtube_aircheck_metrics`. No derived score.

One live connection per user. The partial unique index `youtube_oauth_connections_one_live_user` allows a single row in `active` or `reauth_required`. Switching channels retires the previous grant. The callback checks whether another user already holds the channel before that retire, so `channel_taken` leaves the working connection in place.

Tokens are AES-256-GCM ciphertext in `youtube_oauth_connections`, which is service_role only. Disconnect revokes at Google, nulls both token columns, deletes metrics, and clears caption text and the excerpt. A daily OAuth refresh probe (no Data API quota) refreshes every active connection, including one verified yesterday. `invalid_grant` sets `status` to `reauth_required`, nulls `refresh_token_enc`, `access_token_enc`, and `access_token_expires_at`, sets `reauth_required_at`, and updates only a row that is still `active`. Reconnect clears `reauth_required_at`. Housekeeping deletes that connection, its metrics, and its captions 30 days after `reauth_required_at`. A revoked row is deleted after 7 days. Those caption clears skip a show profile that still has an active connection, so a retired row does not wipe the new channel's captions. Caption text is also purged from `created_at` 30 days after fetch, not `updated_at`. The code only reads. `youtube.force-ssl` is requested because captions.list and captions.download accept no narrower scope. Taylslate never uploads, edits, deletes, or posts.

The analytics pass is separate from caption download. It loads transcribed `youtube-captions` rows with `airchecks.created_at` inside 16 days. A complete row, and a row outside the 48-hour to 14-day publish window, is skipped before `videos.list` and before a ledger unit. `videos.list` must return the connected `channelId` before `reports.query`. `reports.query` is not written to the Data API ledger.

`www.taylslate.com` is the canonical host. Vercel 307s the bare domain to www at the domain level. `readYoutubeOauthConfig` rewrites an apex `NEXT_PUBLIC_SITE_URL` to www, so the redirect URI, the disconnect Origin check, and the callback cookie use www. `proxy.ts` does not redirect.

`/settings/youtube` is a new show-only page. It is not linked from any existing screen. Consent copy says what is read, why, that staff review sponsor-read excerpts, that analytics values stay while the channel is connected, that the grant is checked every day, and how to disconnect here or at Google's permissions page. It links the YouTube Terms and the Google Privacy Policy. The button says Connect YouTube. When the daily check finds the grant has lapsed, the page says reconnect.

The library quota cap becomes `min(daily cap, 9800 - aircheck_reserve)`. Caption checks commit with job `aircheck_captions` against 9,800. A missing reserve read stays at today's 8,000 cap. Analytics `reports.query` is not written to the Data API ledger.

No live write. Migration 088 is in the PR and is not applied. Read-only precheck on `ldtmhafewfifdizgfrnn` (Nov 11, 2026): 0 YouTube IO lines, 0 airchecks, 14 shows with a channel id, 2 library channels linked to a show, no oauth tables, job check `pull` / `refresh` / `email_backfill`, max units 6693, no `aircheck_reserve` column. `lib/stripe`, `lib/payouts`, `lib/billing`, `lib/airchecks`, and `plans.ts` were not edited. No existing screen, style, or animation was changed. No Vercel env change.

`DEEPGRAM_API_KEY` is named in `.env.example` because this job owns that file.

### Where

- `supabase/migrations/088_youtube_oauth.sql` and `088_youtube_oauth.test.ts`
- `lib/youtube-oauth/` (`config`, `crypto`, `google`, `store`, `captions`, `analytics`, `quota`, `limits`, `feed`, and their tests)
- `lib/youtube-library/quota.ts`, `quota.test.ts`, and `store.ts` (the `aircheckReserve` read only)
- `app/api/youtube/connect`, `callback`, `disconnect`, `status`
- `app/api/cron/airchecks/route.ts` (the caption feed runs first, then the existing transcription run)
- `app/(dashboard)/settings/youtube/page.tsx` and `youtube-connect-client.tsx`
- `.env.example`
- `docs/jobs/AC-YT.md`
- `docs/integrations/youtube-oauth-verification.md`
- `docs/SENIOR_DEV_HANDOFF.md` (this section)

### Tests

`npx tsc --noEmit` is clean.

`npx vitest run`: 384 files, 3227 passed, 41 skipped.

`npx next build` compiled successfully. `/settings/youtube` is dynamic.

Covers encrypted token round trip, tampered ciphertext, the two OAuth scopes, PKCE, the secret staying out of the authorize URL, connect 401 / 403 / 503 / cookie flags / 429, callback state mismatch with no token exchange, encrypted storage, channel taken before any retire, a channel switch that retires the old row once, disconnect revoke and cross-origin refusal, status without token fields, a caption row the runner then skips, quota shortfall, the 403 attempt prefix, the daily probe refreshing a connection verified yesterday, `invalid_grant` reauth with both tokens nulled, complete and 20-day-old analytics rows skipped before `videos.list`, raw retention points around the ad, the 30-day text purge, an active connection keeping captions when a retired row is cleaned up, library caps with and without a reserve, and PGlite grants plus applying 088 twice.

### Known gaps

- Migration 088 is not applied. Apply it on `ldtmhafewfifdizgfrnn` only after merge and Chris's OK. Until then the routes return unavailable and the feed skips.
- Chris sets `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, and `YOUTUBE_TOKEN_ENC_KEY` in Vercel Production. This PR does not change Vercel env. The console steps are in `docs/integrations/youtube-oauth-verification.md`.
- Launch mode is Testing. Creators must reconnect every 7 days. This job sends no email. The settings page shows reconnect when the daily check finds the grant has lapsed.
- LG2 (PR 97) was still open. The settings consent follows that draft. After it merges, match `/settings/youtube` to the final `/privacy` text.
- `/settings/youtube` is not linked from show settings. That would edit an existing screen.
- `share_with_brand` is stored. No brand sees captions or analytics. A connected channel is not show-ownership verification. The log event is `youtube.channel_connected` only.
- Live discovery searches and the runner's YouTube lookups still do not commit to `youtube_quota_days`. A Google `quotaExceeded` stops the feed for the day.
- Screenshots are the rendered settings page (not connected, and connected). A signed-in production session was not available here. This PR does not merge. Paul reviews.

## AC-YT2: clear a retired or lapsed channel's captions by channel

### What was built

`youtube_oauth_housekeeping` now clears caption text and the sponsor-read excerpt for the channel on a revoked or lapsed connection, not for every line on that show profile. After a channel switch, the old channel's captions are cleared 7 days after `revoked_at`, or 30 days after `reauth_required_at`. Captions whose resolved channel is the one that is active now stay. A line whose channel resolves to null is left for the 30-day `created_at` purge. Match judgments stay.

The resolved channel is `shows.youtube_channel_id` (trimmed, non-empty) for `deals.show_id`, otherwise the lowest `youtube_channels.channel_id` for that show. That is the same resolution the caption feed uses. `airchecks` has no channel column. The clear also requires the deal's `show_profile_id` to be the connection's, a `youtube-captions` aircheck on the line, and no active connection on that `channel_id`.

The rest of the function is the 088 body, in the same order: the 30-day `created_at` purge, the metric deletes, and the connection row deletes. `youtube_oauth_disconnect` and `youtube_oauth_clear_captions` are unchanged. No table, column, table grant, or policy. `anon` and `authenticated` cannot execute the function. `service_role` can. Running 089 twice is a no-op.

`loadAnalyticsCandidateRows` was not edited. Its test now checks the real 16-day `created_at` filter and that a non-11-character `episode_identifier` is dropped.

No screen, style, or animation changed. No UI, so there are no screenshots. No live write. Read-only precheck on `ldtmhafewfifdizgfrnn`: `youtube_oauth_connections` is absent, and `airchecks` count is 0. 088 is not applied.

### Where

- `supabase/migrations/089_youtube_caption_clear_by_channel.sql`
- `supabase/migrations/089_youtube_caption_clear_by_channel.test.ts`
- `lib/youtube-oauth/store.test.ts` (cases only)
- `docs/jobs/AC-YT2.md`
- `docs/jobs/AC-YT.md` (one housekeeping line)
- `docs/SENIOR_DEV_HANDOFF.md` (this section)

### Tests

`npx tsc --noEmit` is clean.

`npx vitest run`: 385 files, 3231 passed, 41 skipped.

`npx vitest run supabase/migrations/088_youtube_oauth.test.ts supabase/migrations/089_youtube_caption_clear_by_channel.test.ts lib/youtube-oauth`: 11 files, 42 passed.

`npx next build` compiled successfully.

PGlite loads 001 through 088, then 089 twice. A profile with a revoked `UCold` connection and an active `UCnew` connection clears the old channel (including a show that resolves `UCold` only through `youtube_channels`) and leaves `UCnew` and a null channel alone. Judgments stay. The same split holds for `reauth_required_at` 31 days ago. An active connection on `UCold` blocks that clear. The 30-day `created_at` purge still runs. anon and authenticated are denied. service_role can execute.

### Known gaps

- 088 and 089 are not applied. Apply 088, then 089, on `ldtmhafewfifdizgfrnn` only after merge and only after Chris names each file.
- `youtube_oauth_disconnect` still clears caption text for the whole show profile at disconnect time. This job does not change that function. A channel switch uses `retireConnection`, which leaves captions for this housekeeping pass.
- A line whose channel resolves to null still waits for the 30-day `created_at` purge.
- No screen changed. Screenshots are not applicable. This PR does not merge. Paul reviews.

## U1b

### What was built

A brand or agency search at `/shows/search` also lists matching YouTube creators from the L1 library. The creator must have passed the market filter, have no brand flag, have stats refreshed within 30 days (`statsFreshCutoff`, the YouTube III.E.4 stored-statistics window), and clear `channelPassesLibraryFloors`. A channel already linked by `youtube_channels.show_id` or `shows.youtube_channel_id` is dropped, so it does not appear twice next to its show row.

The browser never queries `youtube_channels`. `lib/youtube-library/brand-read.ts` reads with `supabaseAdmin` and `SAFE_COLUMNS`, then returns a fixed public shape: channel id, title, thumbnail, country, subscribers, video count, average views, a recent or average label, niche tags, and a YouTube channel URL. The profile adds a description cut to 300 characters. No contact table, no source, no keywords, no brand flag, and no show id leave the server. There is no view and no migration. A `security definer` function for a later `/api/v1` read is described as the next free migration (090 at the time of writing) in `docs/jobs/U1b.md` and is not built.

`GET /api/library/creators` is brand or agency only, rejects a query over 100 characters, and rate limits at 30 per minute and 1,000 per day per user. The limiter fails closed. The response is `Cache-Control: no-store`.

`/shows/search/youtube/[channelId]` uses the same gate as the search page and calls `notFound()` when the channel is not eligible. It shows the public fields, a "View on YouTube" link, and "Channel data from YouTube". There is no outreach or add-to-campaign action. The existing show results, copy, 50-row cap, and CRM links are unchanged. A library error hides only the new group.

Read-only precheck on `ldtmhafewfifdizgfrnn` (Nov 11, 2026): 5,442 passed with no brand flag, 2 library rows linked to a show, 14 shows with a channel id, 0 grants to anon, authenticated, or PUBLIC. No live write.

### Where

- `lib/youtube-library/brand-read.ts` and `brand-read.test.ts`
- `app/api/library/creators/route.ts` and `route.test.ts`
- `app/(dashboard)/shows/search/youtube/[channelId]/page.tsx` and `page.test.tsx`
- `app/(dashboard)/shows/search/search-client.tsx` and `search-client.test.tsx`
- `docs/jobs/U1b.md`
- `docs/SENIOR_DEV_HANDOFF.md` (this section)

`read.ts`, `store.ts`, `quota.ts`, `lib/nav`, `lib/security/rate-limit.ts`, `app/api/shows`, `lib/stripe`, `lib/payouts`, `lib/billing`, and `lib/airchecks` were not edited.

### Tests

`npx tsc --noEmit` is clean.

`npx vitest run`: 387 files, 3262 passed, 41 skipped.

`npx vitest run lib/youtube-library/brand-read.test.ts app/api/library 'app/(dashboard)/shows/search'`: 4 files, 47 passed.

`npx next build` compiled successfully and generated 147 pages. `/shows/search`, `/shows/search/youtube/[channelId]`, and `/api/library/creators` are dynamic.

Covers the allowlist, every exclusion (market filter, brand flag, 31-day stats, both floors, both link directions), wildcard escaping, the 20-row cap, a missing table, a bad channel id with no query, route 401 / 403 / 400 / 429 / 503 / 200 with exact keys and `no-store`, the profile gate and attribution, and a library failure that leaves the show list in place. No live write.

Screenshots are the search page before the new group, the same page after, and the new profile. They use the production stylesheet. A signed-in session was not available, so the shots render the page markup rather than a live login.

### Known gaps

- The profile is read-only. There is no outreach, contact, or add-to-campaign action.
- Title search is `ilike` only. The database page is 20 rows before the floor check and the show-link drop, so fewer than 20 can come back.
- The next free migration (090 at the time of writing) is not written. No view, policy, or grant. Apply nothing on `ldtmhafewfifdizgfrnn` for this job.
- The Search nav item was not changed.
- This PR does not merge. Paul reviews.
- KIDS-FILTER1 drops made-for-kids channels from this search. See that section. Migration 095 is not applied.

## SEC7

### What was built

Migration 090 pins `search_path` to `''` on `update_updated_at()`, `reset_monthly_campaigns()`, and `get_avg_negotiated_cpm(uuid)`. It revokes EXECUTE on `get_avg_negotiated_cpm(uuid)` from PUBLIC, anon, and authenticated, and grants EXECUTE to service_role. `auth_login_email()` grants are restated as live: anon and PUBLIC stay revoked, authenticated and service_role keep EXECUTE. The three RLS callers are the shows SELECT policy, the outreaches SELECT policy, and `user_owns_show` (called by the show_surfaces policy). The authenticated advisor warning for `auth_login_email` is accepted. Function bodies, owners, and security mode are unchanged. Grants on `update_updated_at` and `reset_monthly_campaigns` are unchanged. No table, policy, trigger, or app code change.

090 is not applied. Apply it on `ldtmhafewfifdizgfrnn` after merge, when Chris names 090. The apply does not depend on a deploy.

### Where

- `supabase/migrations/090_function_grants_search_path.sql`
- `supabase/migrations/090_function_grants_search_path.test.ts`
- `docs/jobs/SEC7.md`
- `docs/security/S-A_FINDINGS.md` (the three function rows, SA-06, and SA-19)
- `docs/SENIOR_DEV_HANDOFF.md` (this section)

### Tests

`npx tsc --noEmit` is clean.

`npx vitest run supabase/migrations/090_function_grants_search_path.test.ts` passed twice in a row (8 tests).

`npx vitest run`: 389 files, 3274 passed, 41 skipped.

`npx next build` compiled successfully and generated 147 pages.

PGlite loads 001 through 089, then 090 twice. The three pinned functions have one proconfig element, `search_path=""`, which prints as `{"search_path=\"\""}`. `auth_login_email` keeps `search_path=auth, public, pg_temp`. Bodies and security mode match the pre-090 rows. anon and authenticated are denied on `get_avg_negotiated_cpm`. service_role is allowed, and three signed deals at 100, 200, and 300 return 200. Two deals return null. `auth_login_email` denies anon and allows authenticated and service_role. A service_role update advances `updated_at` on `profiles` and `deals`. A signed-in `select count(*)` on `shows` and `outreaches` runs, and `user_owns_show` still returns true for the owner row. The SQL has no `create or replace`, no grant to anon, and no security mode clause.

No page or component was edited. Screenshots are not applicable. No live write.

### Known gaps

- 090 is not applied. Until Chris applies it, the advisor findings stay. After apply, `authenticated_security_definer_function_executable` should list only `auth_login_email`. That warning is accepted.
- SA-19 EXECUTE cleanup for `persist_confirmation`, `persist_interpretation`, `persist_refinement`, `reset_monthly_campaigns`, and `private.show_profiles_guard_podscan_id` is a follow-up. 090 does not change those grants.
- Leaked-password protection is a Supabase Auth dashboard setting. It is off. This job does not turn it on.
- The U1b handoff note that 090 was the next free migration for a library read is stale. 090 is this grants file. The next free number is 091.
- This PR does not merge. Paul reviews.

## AC3b

### What was built

Three follow-ups to AC3, with no migration.

A confirm that already finds a payment can no longer overwrite a concurrent reject. `saveAircheckConfirmedIfUndecided` updates the row only while `review_decision` is null. Zero rows returns null. The reconcile path then returns 409, "This line was already decided. No new charge was made.", writes no `aircheck.confirmed` event, and does not charge. If the charge already succeeded and the guarded save loses, the code logs `aircheck.confirm_blocked` with `decided_during_charge` and returns 409, "This line was decided while it was being charged. The charge stands. Check this line before doing anything else." It does not retry, charge again, or overwrite the row. `deliverAndChargeLine` is still called only under the claim, and only once.

The confirm route no longer returns raw Stripe or database text. A 502 body uses a fixed `chargeError`. `charge_error` is hidden on every response body. The stored `charge_error` and the `aircheck.charge_failed` payload still keep the full detail, including a rollback sentence. Every response from this route is `Cache-Control: no-store`. A 500 still says "Review failed." and the log is only the error name or code.

The YouTube caption fallback in `buildDueSpots` keeps the lowest `channel_id` per show, using `localeCompare` with `en-US`, which matches migration 089. The chunked library query is unchanged.

Chris approved these `lib/airchecks` edits on 2026-11-11 (Angus relayed "yes its ok"). That approval does not cover any other file in `lib/airchecks`. No screen, style, or animation changed. No live write and no charge. `lib/stripe`, `lib/payouts`, `lib/billing`, `lib/delivery`, `plans.ts`, and `lib/data/types.ts` were not edited.

### Where

- `lib/airchecks/store.ts` and `store.test.ts` (`saveAircheckConfirmedIfUndecided`)
- `lib/airchecks/review.ts` and `review.test.ts`
- `lib/airchecks/select.ts` and `select.test.ts` (`compareCaptionChannelId`)
- `app/api/admin/aircheck/review/route.ts` and `route.test.ts`
- `docs/jobs/AC3b.md`
- `docs/SENIOR_DEV_HANDOFF.md` (this section)

### Tests

`npx tsc --noEmit` is clean.

`npx vitest run lib/airchecks app/api/admin/aircheck`: 20 files, 150 passed.

`npx vitest run`: 388 files, 3275 passed, 41 skipped.

`npx next build` compiled successfully and generated 147 pages. `/api/admin/aircheck/review` is dynamic.

Covers a payment that exists while the row turns rejected before the save (409, no confirmed event, no charge), the same race under the claim with the claim released, a guarded save that returns null after one charge (`aircheck.confirm_blocked`, row not overwritten), two confirms where the second finds the payment and `deliverAndChargeLine` runs once, the full "card declined ... Delivery rollback failed: ..." text still stored on the row and the event, `.is("review_decision", null)` plus null on 0 rows and a plain `Error` otherwise, the 502 body with the fixed sentence and no `charge_error` key, the 409 fixed text, `Cache-Control: no-store` on every response from the route, and the lowest channel id in both input orders including the mixed-case pair `"UCa..."` before `"UCB..."`. The old route assertion that expected raw "card declined" in the 502 body was replaced on purpose.

No UI file changed, so there are no screenshots.

### Known gaps

- The stale-claim clock still uses `Date.now()` for the cutoff and for `confirm_claimed_at`. A PostgREST filter cannot reference database `now()`. Moving it needs an RPC or SQL function, which is a migration, so it was skipped.
- `app/api/admin/mark-delivered` still returns the raw `chargeError` on a 502. That route wraps the charge path, so the same fixed-text change needs the same Chris OK. It was not edited.
- `decided_by` still stores the session email.
- The admin review page still renders the saved `charge_error` for an internal admin. That page was not edited. The POST body does not carry it.
- No migration. Apply nothing for this job.
- This PR does not merge. Paul reviews.

## HARDEN1

### What was built

Six review follow-ups from CLEAN1, AC-YT, and U1b. No migration.

A feed match in the legacy `/shows` import counts only when the show is discoverable or owned by the caller. Another rep's hidden show with the same feed is not a duplicate, so the row imports as a new hidden show for the caller. Roster import still matches that hidden show on a strong tier and still writes the pending link, because an admin reviews every roster link. The preview and commit result leaves `show_id` and `show_name` empty for that row. The class, the tier, and the reasons stay. A discoverable show or the caller's own show still returns the id and name. The roster-import test change that used to expect the hidden id and name is intended.

`POST /api/shows/import` rejects a Content-Length over 1 MB with 413 before reading the body, then counts bytes while reading. It also checks `file.size` and the length of the text. Over 1 MB returns "This file is larger than 1 MB." More than 500 parsed shows returns "Send at most 500 shows." Name and feed lookups run in chunks of 20 with `Promise.all` per chunk. `importShows` error strings are fixed text with the row name only. A cleanup failure says "could not be imported. Contact support." Logs record `error.code` only. CSV formula cells are not neutralized.

`revokeGoogleToken` returns a boolean. It tries at once, after 250 ms, and after 1000 ms, and only retries a network error or a 5xx. A 200 returns true. A 400 `invalid_token` counts as revoked. Anything else returns false. It never throws. Disconnect still revokes and then deletes the tokens. When revoke fails, the tokens are still deleted, a `youtube.google_revoke_failed` event stores `{ connection_id, attempts }` only, and the response is `{ ok: true, google_revoke: "failed" }`. The settings client shows one line telling the creator to remove Taylslate from Google Account permissions, with a new-tab link to `https://myaccount.google.com/permissions`. A channel switch logs the same event when revoke returns false. The other callback revoke calls stay best-effort.

`GET /api/youtube/status` returns 503 `{ error: "unavailable" }` with `Cache-Control: no-store` when the read throws. `/settings/youtube` requires a show profile after the role check, and calls `notFound()` without one. A read failure renders "We could not load your YouTube connection. Refresh to try again." and hides Connect and Disconnect. `youtube.channel_connected` and `youtube.google_revoke_failed` are on `DomainEventType`. The callback cast is gone.

Library search selects 60 rows, applies the floor check and the show-link drop, then slices to at most 20. `escapeLibrarySearch` removes every `*` after trimming. A term that is empty after that returns `[]` with no query. `a*b` is sent as `%ab%`.

### Where

- `lib/shows/import-catalog-match.ts` and `import-catalog-match.test.ts`
- `lib/reps/roster-import.ts` and `roster-import.test.ts` (hidden-show result shape only)
- `lib/data/queries.ts` (`importShows` only) and `lib/data/roster-links.test.ts` (`importShows` cases only)
- `app/api/shows/import/route.ts` and `route.test.ts`
- `lib/youtube-oauth/google.ts` and `google.test.ts` (`revokeGoogleToken` only)
- `app/api/youtube/disconnect/route.ts` and `route.test.ts`
- `app/api/youtube/callback/route.ts` and `route.test.ts` (revoke calls and the cast)
- `app/api/youtube/status/route.ts` and `route.test.ts`
- `app/(dashboard)/settings/youtube/page.tsx`, `page.test.tsx`, and `youtube-connect-client.tsx`
- `lib/data/types.ts` (two `DomainEventType` strings)
- `lib/youtube-library/brand-read.ts` and `brand-read.test.ts`
- `docs/jobs/HARDEN1.md`, `docs/jobs/AC-YT.md`, `docs/jobs/U1b.md`, `docs/jobs/CLEAN1.md`
- `docs/SENIOR_DEV_HANDOFF.md` (this section)

`lib/stripe`, `lib/airchecks`, `lib/billing`, `lib/payouts`, `plans.ts`, `supabase/**`, `proxy.ts`, `vercel.json`, `lib/youtube-oauth/store.ts`, and `lib/youtube-oauth/feed.ts` were not edited. No Vercel env change. No live write.

### Tests

`npx tsc --noEmit` is clean.

`npx vitest run`: 388 files, 3286 passed, 41 skipped.

`npx vitest run lib/shows lib/reps app/api/shows/import lib/data/roster-links.test.ts lib/youtube-oauth app/api/youtube 'app/(dashboard)/settings/youtube' lib/youtube-library/brand-read.test.ts`: 30 files, 264 passed.

`npx next build` compiled successfully and generated 147 pages. `/settings/youtube` stays dynamic.

Covers a hidden feed that is not a catalog duplicate, a discoverable or own feed that is, chunked lookups, roster id and name hidden with the pending link still written, 413 and 500-row caps, fixed import errors with code-only logs, revoke retry timing, disconnect and channel-switch failure events, status 503, the settings load error, the show-profile gate, the disconnect notice, the 60-row fetch, and `*` stripped from library search.

Screenshots of `/settings/youtube`: normal state before, normal state after, the load error, and the disconnect notice. They use the production stylesheet. A signed-in session was not available, so the shots render the page markup rather than a live login.

### Known gaps

- SA-14 caps and batched lookups are done. Formula-cell neutralizing is still open.
- The same `*` wildcard in `/api/shows` search is still open. That route is outside this job.
- Name and feed lookups still do not fail closed when a query hits its row cap.
- Keeping the Google ciphertext until a later revoke succeeds is not built. It would contradict the LG2 privacy copy. It is on the Chris list in `docs/jobs/HARDEN1.md`.
- This PR does not merge. Paul reviews.

## O2

### What was built

A signed-in show owner can prove they control a podcast feed or a YouTube channel. They get one code, `TAYLSLATE-` plus 6 characters from a 31-symbol alphabet (A-Z and 2-9, without 0, O, 1, I, or L). They paste it into the RSS channel description or the notes of one of the latest 10 episodes, or into the YouTube channel description. A check that finds the code writes a verified `show_ownership_proofs` row, clears `code_hash`, and sets `shows.ownership_status` to `verified`. The owner is told the code can be deleted after that.

The plaintext is returned once, from `POST /api/ownership/start`. Only the sha256 hex of the uppercase code is stored. Comparison uses `timingSafeEqual`. The code expires after 7 days. Five misses, expiry, an approved exclusive rep who is someone else, a show that already has a verified proof, and a `23505` race go to `contested` (expiry is `expired`) for the O4 queue. There is no public badge.

Podcast targets `normalizeRssUrl(show_profiles.feed_url)`. YouTube accepts a bare `UC` id or `youtube.com/channel/UC...`. A handle is refused. Matching catalog rows are capped at 5. Each row verifies or goes to review on its own. The page and the responses show the feed URL or channel id only.

`/settings` gains one Verify ownership card for `role === "show"`, after Sellable surfaces. `/settings/ownership` is show-only. Brands see nothing new. The page reads the caller's proofs with the session client and never selects `code_hash`.

No migration. 061 is already live and has every column this job writes. 091 was not written. Read-only check on `ldtmhafewfifdizgfrnn` confirmed the proof columns, the status and method checks, and the one-verified-per-show index. Nothing was written.

Payouts are not wired. A verified row is what `getVerifiedProfileTies` and `isPayoutOwnerVerified` already read. `lib/payouts` does not call them.

### Where

- `lib/ownership/code.ts` and `code.test.ts`
- `lib/ownership/rss-proof.ts` and `rss-proof.test.ts`
- `lib/ownership/youtube-proof.ts` and `youtube-proof.test.ts`
- `lib/ownership/check.ts` and `check.test.ts`
- `app/api/ownership/start/route.ts` and `route.test.ts`
- `app/api/ownership/check/route.ts` and `route.test.ts`
- `app/(dashboard)/settings/ownership/page.tsx`, `ownership-client.tsx`, and `ownership.test.tsx`
- `app/(dashboard)/settings/page.tsx` (one show link card)
- `app/(dashboard)/settings/api-keys/api-keys.test.tsx` (the settings-page snapshot hash, because that test locks the file this card changes)
- `docs/jobs/O2.md`
- `docs/SENIOR_DEV_HANDOFF.md` (this section)

### Tests

`npx tsc --noEmit` is clean.

`npx vitest run`: 396 files, 3364 passed, 41 skipped. That run is after the merge of main at 3bb8179 (SEC7, AC3b, and HARDEN1).

`npx vitest run lib/ownership app/api/ownership 'app/(dashboard)/settings'` covers 401, 403 for a brand and for a show with no profile, cross-origin 403, start 400 with no feed, 409 with no catalog match, the code returned once and only its hash stored, a channel-description hit, an episode-notes hit, an HTML-entity-encoded code, a miss and the 5th miss going to contested, expiry, 429 per minute and per day, 503 when the limiter fails closed, exclusive-rep contested, already-verified contested, the 23505 race, YouTube with no key (no miss), a blocked 127.0.0.1 and 10.1.2.3 feed with no network call, another user's proof left unchanged, and no code or hash in a console call.

`npx next build` compiled successfully after the merge of main at 3bb8179. `/settings/ownership` is dynamic.

`git diff --stat origin/main -- supabase lib/payouts lib/stripe lib/billing lib/airchecks lib/reps lib/shows lib/data/types.ts lib/youtube-oauth app/api/youtube proxy.ts vercel.json` is empty.

Screenshots are the show settings page before and after the card, and `/settings/ownership` for not started, the code just issued, pending without the code, verified, in review, expired, and YouTube unavailable. They use the production stylesheet and the real components. A signed-in session was not used. No live write, charge, or send.

Review fixes: both ownership routes set `Cache-Control: no-store` on every response, including 429, 4xx, and 503. A podcast row is verified only when its own `shows.rss_url` still normalizes to the proof target and that exact feed contains the code. A case-variant sibling does not ride along, and a cleared or changed feed is a miss. Each distinct URL is fetched once. The profile feed is not read again. A proof or profile read error on the page shows "We could not load your ownership check. Refresh to try again." and hides Start. `matchingShowIds` is unchanged.

### Known gaps

- `isPayoutOwnerVerified` is still not called from `lib/payouts`. A payout can still run for an unverified owner until that separate job, which needs Chris's OK.
- O4 is the admin queue for `contested` rows. This job does not build it and does not send email. The rep heads-up stays on the existing daily sweep.
- YouTube checks are 1 unit each and are not recorded on `youtube_quota_days`.
- A failed or blocked feed read counts as a miss. Five of those send the proof to review.
- Refreshing the page hides the code. The owner can start again, which expires the pending code and issues a new one. The check itself does not need the plaintext.
- No migration. Apply nothing on `ldtmhafewfifdizgfrnn` for this job. The next free number after SEC7 is 091. This PR does not merge. Paul reviews.

## O4

### What was built

An internal admin can open `/admin/ownership` and decide ownership proofs that need a person. The queue lists `contested` proofs, and `expired` proofs when that user has no newer proof for the same show. Oldest first, 100 at a time, with a contested or expired filter. Approve sets that proof to `verified`, sets `shows.ownership_status` to `verified`, and rejects the other open proofs for the show with `decision_note` "Another owner was verified." Reject requires a reason of 1 to 500 characters. A second approve, or an approve when the show already has a verified owner, returns 409 and changes nothing. Rep links are not written.

The owner page at `/settings/ownership` shows "Not verified" and the decision note, with Start again. An admin-approved row shows Verified, the same state O2 already used. A user with no verified proof and no contested proof can ask for manual review. That inserts one `method` `admin`, `status` `contested` proof per matching show. The optional link is stored as text and is never fetched. YouTube also takes `channel`, because the merged O2 code resolves a channel with `parseYoutubeChannelTarget(input)` and `matchingShowIds(medium, target)`.

Migration 091 adds `decision_note` (null, or 1 to 500 characters) and restates the 061 grants. `note` stays the reason the row reached review. The owner can read `decision_note` through the existing SELECT policy. 091 is in the repo and is not applied. Apply it on `ldtmhafewfifdizgfrnn` only after merge and when Chris names it. It is safe to deploy before 091. The owner page falls back to the O2 view with no decision reason. The admin queue returns 503 "Ownership review needs migration 091." until 091 is applied.

Approve is safe to retry. If the show update or the sibling rejection fails after the proof is already `verified` with `decided_by` set, approving that proof again finishes those two steps. A verified proof from the O2 code path has no `decided_by` and still returns 409. Admin POST checks the same origin as the owner routes. GET does not.

O2 on main `444a88d` (PR 106) already used these names. The only `lib/ownership/check.ts` edit is `export` on `matchingShowIds`. Its check still reads `status` `pending`, so an admin row is not picked up. `docs/jobs/O2.md` now says O4 resolves contested and expired rows.

`/admin/ownership` is URL only. The admin home and the nav were not edited. `lib/stripe`, `lib/payouts`, `lib/billing`, and `lib/airchecks` were not edited. The payout gate is not wired.

### Where

- `supabase/migrations/091_ownership_decision_note.sql` and its test
- `lib/ownership/review.ts` and `review.test.ts`
- `lib/ownership/check.ts` (`export` on `matchingShowIds` only)
- `app/api/admin/ownership/route.ts` and `route.test.ts`
- `app/api/admin/ownership/[id]/route.ts` and `route.test.ts`
- `app/api/ownership/manual/route.ts` and `route.test.ts`
- `app/(dashboard)/admin/ownership/page.tsx`, `ownership-review-client.tsx`, and `ownership-review.test.tsx`
- `app/(dashboard)/settings/ownership/page.tsx`, `ownership-client.tsx`, and `ownership.test.tsx`
- `docs/jobs/O4.md`
- `docs/jobs/O2.md` (one line: contested and expired)
- `docs/SENIOR_DEV_HANDOFF.md` (this section)

### Tests

`npx tsc --noEmit` is clean.

`npx vitest run`: 402 files, 3399 passed, 41 skipped.

`npx vitest run supabase/migrations/091_ownership_decision_note.test.ts lib/ownership app/api/admin/ownership app/api/ownership 'app/(dashboard)/admin/ownership' 'app/(dashboard)/settings/ownership'` covers the 091 column, the 501-character refusal, the 061 grants, anon denied, an owner reading only their own `decision_note`, authenticated unable to update, 401, 403, the page `notFound`, 429, closed 503, 413, 415, a bad id, an unknown id, approve success, the lost race, 23505, sibling proofs rejected, rep links not written, reject without a reason and with 501 characters, manual success, a duplicate, no catalog match, an http link refused, no-store, and `decided_by` as the session user id.

`npx next build` compiled successfully. `/admin/ownership` and `/settings/ownership` are dynamic.

`git diff --stat main -- lib/payouts lib/stripe lib/billing lib/airchecks lib/data/types.ts lib/reps lib/shows lib/auth proxy.ts vercel.json` is empty. The only supabase change is 091.

Screenshots use the production stylesheet and the real components. A signed-in session was not used. No live write, charge, or send. Before shots are O2's owner states. After shots add "Not verified", the manual review form, and the admin queue (empty, list, detail, decided).

### Known gaps

- No email to the owner or the rep. The daily sweep still covers a proof verified in the last 7 days.
- No domain event. `lib/data/types.ts` was not edited. `ownership.approved` and `ownership.rejected` are a follow-up.
- The rep link is reviewed by hand. This job does not change `agent_show_relationships`.
- `isPayoutOwnerVerified` is still not called from `lib/payouts`. That needs Chris's OK.
- There is no undo. The owner can start a new proof.
- The admin gate is still the auth login email through `isShowsAdmin`, not a user-id allowlist.
- If a retry of approve still returns 500 after the proof is already `verified`, set the show to `verified` and reject the other open proofs by hand. The repair is in `docs/jobs/O4.md`.
- Migration 091 is not applied. This PR does not merge. Paul reviews.

## PAYGATE1

### What was built

A show payout does not transfer until `isPayoutOwnerVerified(deal.show_id, deal.show_profile_id)` is true. The brand is still charged on delivery. An unverified owner gets one held `payouts` row (`stripe_transfer_id` null, `transferred_at` null, `amount_cents` equal to the payment gross, `early_payout_fee_cents` 0), one `payout.held` event, and one email. Stripe is not called. Verifying through the O2 code check or an O4 admin approve releases that row once, with `source_transaction` and the existing `transfer:v2:{paymentId}` key. A daily cron sweeps held rows the hooks missed. It skips failed and disputed payments, orders by updated_at, and bumps updated_at when a retry stays held. O2 and O4 schedule that release after the response. A still-unverified owner stays held without a transfer id.

A verified owner's fresh payout uses the same create params, key, insert, and `payout.transferred` event as before. Early payout is 409 while the owner is unverified or any payout row already exists, and 502 with fixed text if the transfer throws. `/settings/ownership` shows "You have a payout waiting. Verify you own your show to receive it." when this user has a held row and the view is not verified.

No migration. No Vercel env change. Nothing was applied live.

### Where

- `lib/payouts/transfer.ts` and `transfer.test.ts`
- `lib/payouts/release.ts` and `release.test.ts`
- `lib/ownership/payout-gate.ts` and `payout-gate.test.ts` (header and error code only)
- `lib/ownership/check.ts` (one fail-soft call after `markShowVerified`) and `check.test.ts`
- `lib/ownership/review.ts` (one fail-soft call at the end of `finishAdminVerify`) and `review.test.ts`
- `app/api/payouts/early/route.ts` and `route.test.ts`
- `app/api/cron/payout-releases/route.ts` and `route.test.ts`
- `app/api/cron/cron-auth.routes.test.ts`
- `app/api/cron/pooled-priors/route.test.ts` (the existing cron-list snapshot, so the new daily entry does not fail CI)
- `vercel.json` cron `0 22 * * *`
- `lib/email/templates/payout-held.ts` and `payout-held.test.ts`
- `lib/data/types.ts` (`payout.held`, `payout.released`)
- `app/(dashboard)/settings/ownership/page.tsx`, `ownership-client.tsx`, `ownership.test.tsx` (banner only)
- `docs/jobs/PAYGATE1.md`
- one line each in `docs/jobs/O1.md`, `O2.md`, `O4.md`, `AC3.md`
- `PRODUCT_BACKLOG.md` (sweep half of stranded payouts)

`lib/stripe`, `lib/billing`, `lib/airchecks`, `lib/delivery`, and `plans.ts` were not edited. The webhook already calls `transferPayoutForPayment`, so the gate sits inside that helper.

### Tests

`npx tsc --noEmit` is clean.

`npx vitest run`: 405 files, 3429 passed, 41 skipped.

`npx next build` compiled successfully. `/settings/ownership` and `/api/cron/payout-releases` are dynamic.

Screenshots use the production stylesheet and the real ownership component, rendered without a signed-in session. No live write, charge, or send. The before shot is the page with no held payout. The after shot adds the waiting banner. The rest of the page is unchanged.

### Known gaps

- A held payout can stay held forever if that show profile never verifies, or if a different profile verifies the show. Refund vs admin release is open. This job only holds.
- A verified owner with no Stripe Connect account still throws and leaves no row. The sweep only retries rows.
- The email does not include the amount. Copy is open.
- No admin release route.
- No migration. This PR does not merge. Paul reviews.

## R1

### What was built

Show / creator self-sign-up with an email code (no password). A new public page `/signup/show` asks for an email, posts `intent: "show_signup"` to the existing `POST /api/auth/login/otp`, and an address with no auth user and no outreach token gets a locally minted 6-digit code stored hashed in `login_otp_limits` with the literal `show_signup` in `pending_outreach_id` (outreach ids are UUIDs, so no collision). Verifying that code at `POST /api/auth/login/otp/verify` creates the account through `createShowAccount(email, "show_signup")` with `role: "show"` and `tier: "free"` hard-coded, opens the session, and defaults `next` to `/onboarding/show`. An existing user who uses the page gets a normal login code, keeps their role, and no `profiles` write happens; the send response is `{ ok: true }` either way. Both code routes now set `Cache-Control: no-store` on every response, and the send route adds one closed rate-limit rule (`show_signup_ip_day`, 10 per IP per day) that is spent on every show-signup request whether or not the address has an account.

Links to `/signup/show` were added on `/signup`, `/login`, and the role picker. The picker's Show / Creator card (`SHOW_SIGNUP_OPTION`) stays out of `ONBOARDING_ROLES`, never calls `/api/onboarding/role`, and signs the password session out before navigating. After the show onboarding summary, `complete()` with no pitch `redirect_to` now pushes `/settings/ownership` (the existing O2/O4 proof flow) instead of `/dashboard`. The show stays unverified until ownership is proven there.

### Where

- `app/api/auth/login/otp/route.ts` and `route.test.ts`
- `app/api/auth/login/otp/verify/route.ts` and `route.test.ts`
- `lib/auth/login-otp.ts` (`SHOW_SIGNUP_INTENT`, `SHOW_SIGNUP_PENDING`) and `login-otp.test.ts`
- `lib/auth/login-otp-show.ts` (optional `source` argument) and new `login-otp-show.test.ts`
- `components/auth/show-email-code.tsx` (optional `intent` prop) and `show-email-code.test.tsx`
- `app/(auth)/signup/show/page.tsx` and `page.test.tsx` (new)
- `app/(auth)/signup/page.tsx` and `page.test.tsx` (one link)
- `app/(auth)/login/page.tsx` and `page.test.tsx` (one link)
- `app/onboarding/roles.tsx`, `app/onboarding/page.tsx`, `roles.test.tsx` (the Show / Creator card)
- `app/onboarding/show/summary/summary-client.tsx` and new `summary-client.test.tsx` (final redirect only)
- `app/api/onboarding/role/route.test.ts` (tests only; the route is not edited)
- `proxy.ts` (ONE LINE OUTSIDE THE OWNS LIST: `/signup/show` in the public-route allowlist; without it the proxy bounces signed-out visitors to `/login` and the page is unreachable; flagged for review)
- `docs/jobs/R1.md` (new)

`lib/stripe`, `lib/payouts`, `lib/billing`, `lib/airchecks`, `lib/security/rate-limit.ts`, `app/api/onboarding/role/route.ts`, and every PAYGATE1 file were not edited. No migration.

### Tests

`npx tsc --noEmit` clean. `npx vitest run`: 408 files, 3480 passed, 41 skipped. `npx eslint` on changed files: 0 errors. `npx next build` compiled. Security coverage: role/tier/intent fields in request bodies never change the created role; `secret-db-text` injected into every Supabase and RPC mock appears in no response body or rendered page; the send response body is identical for existing and unknown addresses; both code routes send `Cache-Control: no-store` on every response; the `show_signup_ip_day` and existing limiters 429 and fail closed.

### Known gaps

- `proxy.ts` was touched outside Owns (one allowlist line, see above).
- `/signup/show` inherits `/signup` metadata (no `PUBLIC_PAGES` entry; that file is not owned here).
- No captcha on `/signup/show`; the rate limits are the only brake, by design.
- The summary button copy still says "take me to my dashboard" while landing on `/settings/ownership`.
- No migration. This PR does not merge. Paul reviews.

## MCP-OAUTH1

### What was built

Remote MCP clients can connect with OAuth 2.1. A client reads the protected-resource and authorization-server metadata, registers as a public client (no secret), sends the brand to `/oauth/consent/<id>`, and exchanges a PKCE S256 code for an access token (`ts_oat_`) and a refresh token (`ts_ort_`). The access token calls `POST /api/v1/mcp` only. Allow creates one real `api_keys` row named `MCP: <client name>` and throws away the `ts_live_` secret. Revoking that key in Settings, API keys, stops the next call and the next refresh. Bearer keys are unchanged. `lib/api/auth.ts` is not edited, so `ts_oat_` on any other `/api/v1` route stays 401.

The code is safe to deploy before migration 092. Metadata never touches the database. Every OAuth table call goes through one helper that maps `42P01`, `PGRST205`, and any other database error to 503 `temporarily_unavailable`. A `ts_live_` key never reads an OAuth table. A `ts_oat_` token on `/api/v1/mcp` before 092 is 503 `{ "error": "API request failed." }`.

### Where

- `supabase/migrations/092_mcp_oauth.sql` and `092_mcp_oauth.test.ts` (repo only, not applied)
- `lib/mcp-oauth/*`
- `app/.well-known/oauth-protected-resource/route.ts` and `[...path]/route.ts`
- `app/.well-known/oauth-authorization-server/route.ts`
- `app/api/oauth/register`, `authorize`, `consent`, `token`, `revoke`
- `app/oauth/consent/[requestId]/page.tsx` and `consent-client.tsx`
- `app/api/v1/mcp/route.ts` and `route.test.ts` (dispatch and the 401 `WWW-Authenticate` header only)
- `proxy.ts` and `proxy.test.ts` (three public `/.well-known` lines; `/oauth/consent` stays signed-in)
- `docs/api/MCP.md`, `docs/jobs/M1.md` (one known-gap line), `docs/jobs/MCP-OAUTH1.md`

`lib/api/auth.ts`, `lib/api/keys.ts`, `lib/api/plan-gate.ts`, `lib/api/rate-limit.ts`, `lib/security/rate-limit.ts`, `lib/mcp/*`, `lib/stripe`, `lib/payouts`, `lib/billing`, `lib/airchecks`, and settings pages were not edited.

### Tests

`npx tsc --noEmit` clean. `npx vitest run`: 427 files, 3546 passed, 41 skipped. `npx eslint` on changed files: 0 errors. `npx next build` compiled and lists `/.well-known/oauth-protected-resource`, `/.well-known/oauth-protected-resource/[...path]`, `/.well-known/oauth-authorization-server`, `/api/oauth/register`, `/api/oauth/authorize`, `/api/oauth/consent`, `/api/oauth/token`, `/api/oauth/revoke`, and `/oauth/consent/[requestId]`.

Security coverage: PKCE S256 is compared with `timingSafeEqual`. A reused authorization code is `invalid_grant` and revokes that code's tokens. A reused refresh token revokes the family. A revoked backing key or a plan without API access stops refresh. MCP scopes are the intersection of the token and the key. Registration rejects `javascript:`, `data:`, `file:`, non-loopback `http:`, fragments, more than 5 URIs, and a client secret. A bad client or redirect is 400 with no `Location`. Consent is 401 without a session and 403 on a foreign Origin. The client name renders as text. Every OAuth route returns 429 when limited and 503 when the rate-limit store errors. No insert or happy-path log contains a plaintext token, code, verifier, state, or `createKey` secret. `secret-db-text` appears in no response body. A `ts_live_` key never queries an OAuth table. A `ts_oat_` token before the tables exist is 503 with the existing MCP error text. Signed-out visitors reach the three `/.well-known` paths and are sent to login on `/oauth/consent/<id>`.

### Known gaps

- Consent copy shipped as written. Chris can change it.
- Migration 092 is not applied. Apply only after merge and Chris's OK.
- Public clients only. No client secret, no `plain` PKCE, no implicit, password, or client-credentials grant.
- Access tokens work only on `POST /api/v1/mcp`.
- Disconnect is revoking the backing API key. There is no separate OAuth screen in Settings.
- Two refreshes that both pass the unused check can race. The loser revokes the family.
- No captcha. The rate limits are the only brake.
- This PR does not merge. Paul reviews.

## DISC-SEARCH1

### What was built

On `/campaigns/[id]/plan`, a brand or agency can search a show by name and add it to the media plan in one click. Results come from the Taylslate catalog (`getShowsFiltered`, 10 rows) and a Podscan name search (10 rows). A catalog row wins when both sides share a `podscan_id`. The added show is a normal builder line. The builder reads its props once, so the page remounts it with `key={selectedShows.map((show) => show.podcastId).join(",")}`. The empty-selection redirect is unchanged.

The server trusts only `key`. A `show:<uuid>` must be discoverable. A `podscan:<id>` uses an existing catalog row when one is discoverable, and otherwise saves through `podscanPodcastToShow` and `createShow` (`data_sources: ["direct_search"]`, unclaimed, unverified, no actor). The plan write sets only `scored_shows`, `selected_show_ids`, and `updated_at`, filtered on `id`, `user_id`, and the `updated_at` just read. Zero rows is a 409 and is not retried. 50 selected shows is 409 and does not insert. Responses are a fixed public shape, fixed error strings, and `Cache-Control: no-store`.

### Where

- `lib/discovery/direct-search.ts` and `direct-search.test.ts`
- `app/api/campaigns/[id]/show-search/route.ts` and `route.test.ts` (GET)
- `app/api/campaigns/[id]/show-search/add/route.ts` and `route.test.ts` (POST)
- `app/(dashboard)/campaigns/[id]/plan/direct-show-search.tsx` and `direct-show-search.test.tsx`
- `app/(dashboard)/campaigns/[id]/plan/page.tsx` (entry point and remount key only) and `page.test.tsx`
- `PRODUCT_BACKLOG.md` (the "Direct show search" entry only)
- `docs/jobs/DISC-SEARCH1.md`

`media-plan-builder.tsx`, discovery views, `/shows/search`, `/api/shows`, plan handoff, selections, `lib/data/*`, `lib/podscan/*`, `lib/shows/*`, `lib/security/rate-limit.ts`, `lib/stripe`, `lib/payouts`, `lib/billing`, and `lib/airchecks` were not edited. No migration.

### Tests

`npx tsc --noEmit` clean. `npx vitest run`: 432 files, 3607 passed, 41 skipped. `npx eslint` on changed files: 0 errors. `npx next build` compiled. Coverage includes the role and owner gates, the public result keys, catalog-over-Podscan dedupe, the three-column plan update, the 50-show cap, closed rate limits (429 and 503), and `secret-db-text` absent from every response body and from rendered text. `MediaPlanBuilder` prices a searched catalog show at audience 200,000 and CPM 40 as a $24,000 line with no estimate tag.

### Known gaps

- Copy shipped as written. Chris can change it.
- No plan gate. Every brand and agency account gets the search, the same as `/shows/search`. Podscan cost is bounded by the rate limits. `lib/billing/plans.ts` was not read or changed.
- `getShowsFiltered` still swallows a catalog database error as an empty list.
- If `GET /podcasts/:id` is not on the plan, the fallback queries the podcast id and can miss.
- The button is above the builder, not in the builder header. The discovery list has no second search bar.
- No migration. This PR does not merge. Paul reviews.

## R1-FIX

### What was built

A password sign-up can leave an auth user with no `profiles` row. `/signup/show` with that same email used to die at verify with `verify_failed` 403. Send now keeps a `show_signup` marker for an existing auth user (no outreach token) without reading or writing `profiles`, and still emails the `generateLink` code. The marker hash is of a code that is never emailed. Verify, after a successful code, leaves any existing profile alone. A row with a role finishes as that role. A row with no role still 403s. No row, plus a `show_signup` marker that has not expired, inserts a `show` / `free` profile keyed only by user id (`upsert` on `id`, `ignoreDuplicates`, then a re-read) and finishes at `/onboarding/show` unless `next` is already set. A race that stores some other role is not updated; verify finishes as that stored role. No `createUser` on this path.

The show onboarding summary button now says `Next: prove you own the show` and still goes to `/settings/ownership`. `show_signup_ip_day` uses `loginOtpClientIp`, so `x-vercel-forwarded-for` wins over `x-forwarded-for`. `/signup/show` has its own `PUBLIC_PAGES` title, `Sign up as a show or creator | Taylslate`, from a server layout.

### Where

- `lib/auth/login-otp-show.ts` (`insertShowProfile`, used by `createShowAccount`) and `login-otp-show.test.ts`
- `app/api/auth/login/otp/route.ts` and `route.test.ts`
- `app/api/auth/login/otp/verify/route.ts` and `route.test.ts`
- `app/onboarding/show/summary/summary-client.tsx` and `summary-client.test.tsx` (button label only)
- `lib/marketing/site.ts` and `site.test.ts`
- `app/(auth)/signup/show/layout.tsx` (new)
- `docs/jobs/R1.md` (the summary-copy and `PUBLIC_PAGES` gaps point here)
- `docs/jobs/R1-FIX.md` (new)

`components/auth/show-email-code.tsx`, `proxy.ts`, `lib/stripe`, `lib/payouts`, `lib/billing`, `lib/airchecks`, and `lib/security/rate-limit.ts` were not edited. No migration.

### Tests

`npx tsc --noEmit` clean. `npx vitest run`: 432 files, 3620 passed, 41 skipped. `npx eslint` on changed files: 0 errors. `npx next build` compiled, including `/signup/show`. Coverage: a no-profile auth user with a valid marker becomes `show` / `free` and `next` is `/onboarding/show`; a brand, agent, or show profile with the same marker is not written; no profile and no valid marker still 403s; an expired marker still 403s; an empty role still 403s; a race insert keeps the other role; send still returns `{ ok: true }` for existing and unknown addresses, does not call `from()` or `createUser`, and emails code `482913` while storing `show_signup` and a hash; `show_signup_ip_day` is keyed `198.51.100.20` when `x-vercel-forwarded-for` is that address and `x-forwarded-for` is `203.0.113.5, 10.0.0.1`.

### Known gaps

- No captcha on `/signup/show`. The existing send limits are the only brake.
- An existing profile that uses `/signup/show` still signs in as that role. The page does not say the address already had an account.
- A `profiles` row with an empty role still 403s, marker or not.
- A show sign-up `next` that fails `safeLoginNext` still falls back to `/dashboard`.
- No migration. This PR does not merge. Paul reviews.

## MCP-OAUTH2

### What was built

Follow-ups from the PR 110 review, plus real consent screenshots for Chris to check before migration 092 is applied. Client names lose Unicode format characters before the length check. Redirects omit an empty parameter, so a missing state is not sent as `state=`, and a sent state is echoed. Metadata sets `authorization_response_iss_parameter_supported`. A family revoke also sets `revoked_at` on that grant's backing `api_keys` row, filtered by id and `brand_id`, and only when `revoked_at` is null. One access-token revoke does not revoke the key. A failed key write is a fixed log line and does not change the response. A resolved OAuth call updates `api_keys.last_used_at` after the plan check, and a failed touch is logged and ignored. `/oauth/consent/:path*` sends `X-Frame-Options: DENY` and `frame-ancestors 'none'`.

### Where

- `lib/mcp-oauth/clients.ts`, `errors.ts`, `config.ts`, `grants.ts`, `resolve.ts`, `test-store.ts`, and the OAuth tests
- `app/api/oauth/token/route.test.ts`, `app/api/oauth/revoke/route.test.ts`
- `next.config.ts` (one `headers()` entry)
- `docs/screenshots/MCP-OAUTH2/` (five PNGs)
- `docs/jobs/MCP-OAUTH2.md`

`proxy.ts`, `lib/stripe`, `lib/payouts`, `lib/billing`, `lib/airchecks`, `lib/api/auth.ts`, `lib/security/rate-limit.ts`, the consent page, and `supabase/migrations` were not edited. No migration.

### Tests

`npx tsc --noEmit` clean. `npx vitest run`: 432 files, 3634 passed, 41 skipped. `npx eslint` on changed files: 0 errors. `npx next build` compiled. Coverage: format characters stripped from client names; missing state omitted and a sent state echoed with `iss`; each family revoke path revokes only that key; another user's same-id key is untouched; an access-token revoke leaves the key; a failed key write and a failed `last_used_at` touch stay out of the response; `secret-db-text` is absent from token, revoke, and grants responses.

### Known gaps

- Migration 092 is not applied. Apply only after merge and Chris's OK.
- A failed backing-key update leaves that key live until a later family revoke or Settings. The token rows are already revoked.
- Revoking one access token does not revoke the backing key.
- Framing protection is only on `/oauth/consent/:path*`.
- No cleanup job. This PR does not merge. Paul reviews.

## MCP-OAUTH3

### What was built

Family revoke and code replay now set `mcp_oauth_tokens.revoked_at` before any backing-key write. That update returns `api_key_id` and `user_id`, and those rows are what the key revoke uses. There is no separate select before the update. If the update fails, the error still throws. If the returned rows are missing or malformed, the key is left alone, a fixed log line is written, and the call does not throw. A failed key write still leaves the token rows revoked.

### Where

- `lib/mcp-oauth/grants.ts` and `lib/mcp-oauth/grants.test.ts`

`proxy.ts`, `next.config.ts`, `lib/stripe`, `lib/payouts`, `lib/billing`, `lib/airchecks`, `lib/security/rate-limit.ts`, and `supabase/migrations` were not edited. No migration. Migration 092 is not applied.

### Tests

`npx tsc --noEmit` clean. `npx vitest run`: 432 files, 3637 passed, 41 skipped. `npx eslint` on changed files: 0 errors. `npx next build` compiled. Coverage: the token update runs before any key write on family revoke and on code replay; a failed key write still revokes the tokens and returns `invalid_grant`; family revoke and code replay still revoke only that user's backing key; `secret-db-text` stays out of response bodies and headers.

### Known gaps

- A failed token update still leaves those tokens live.
- A missing or malformed update payload leaves the backing key live. The token rows are already revoked.
- No migration. This PR does not merge. Paul reviews.

## CONSENT-STYLE1

### What was built

The OAuth consent screen uses the signed-in Ink & Gold shell. `brand-app` loads Fraunces and Figtree. The canvas is warm, the card is white, and Allow and Billing are navy. Deny stays white with a hairline. Each scope row has a gold dot. The existing mark sits above the heading and is hidden from assistive tech. Copy, the allow and deny posts, and the billing link are unchanged.

### Where

- `app/oauth/consent/[requestId]/consent-client.tsx`
- `app/oauth/consent/[requestId]/consent.test.tsx`
- `docs/screenshots/CONSENT-STYLE1/` (five PNGs)
- `docs/jobs/CONSENT-STYLE1.md`

`page.tsx` was not edited. `lib/mcp-oauth/*`, `app/api/oauth`, `next.config.ts`, `proxy.ts`, `lib/brand/tokens.css`, `lib/brand/app-fonts.ts`, `lib/stripe`, `lib/payouts`, `lib/billing`, `lib/airchecks`, and `supabase/migrations` were not edited. No migration. Migration 092 is not applied.

### Tests

`npx tsc --noEmit` clean. `npx vitest run`: 432 files, 3637 passed, 41 skipped. `npx eslint` on the two changed TypeScript files: 0 errors. `npx next build` compiled.

### Known gaps

- Dashboard cards are flat hairline panels. This card uses Tailwind `shadow-sm` for the soft lift.
- Migration 092 is not applied.
- No migration. This PR does not merge. Paul reviews.

## WALK-FIX1

### What was built

Get started on `/for-shows` goes to show sign-up at `/signup/show`. Log in in that header stays on `/login`. Company Name on `/settings` loads `profiles.company_name` and saves it through `PATCH /api/settings/profile`. The route updates only that column on the caller's own row. A blank name stores null. The value is trimmed, whitespace runs collapse to one space, and control characters are stripped. Over 120 characters after trim is rejected.

The missing-logo report on `/for-shows` is not a bug. The page uses the same `MarketingChrome` and `/mark.png` as the homepage. A regression check was added. The header was not changed.

### Where

- `lib/marketing/shows-copy.ts` (`ctaHref`)
- `components/marketing/shows-home.tsx` (header Log in uses `LAUNCH.loginHref`)
- `components/marketing/shows-home.test.tsx`
- `app/(dashboard)/settings/page.tsx`
- `app/(dashboard)/settings/page.test.tsx`
- `app/api/settings/profile/route.ts`
- `app/api/settings/profile/route.test.ts`
- `app/(dashboard)/settings/api-keys/api-keys.test.tsx` (expected source hash only)
- `docs/screenshots/WALK-FIX1/`
- `docs/jobs/WALK-FIX1.md`

`proxy.ts`, `lib/marketing/site.ts`, `lib/marketing/launch-copy.ts`, `lib/stripe`, `lib/payouts`, `lib/billing`, `lib/airchecks`, `lib/security/rate-limit.ts`, and the privacy and terms pages were not edited. No migration. No new table and no new read path. The only new write is `profiles.company_name` through the user-scoped client under the existing "Users update own profile" policy.

### Tests

`npx tsc --noEmit` clean. `npx vitest run`: 434 files, 3647 passed, 41 skipped. `npx eslint` on changed files: 0 errors. `npx next build` compiled and generated 149 pages.

Coverage: 401 without a session; 403 for a missing or foreign Origin; 429 when the limiter denies and 503 when it is unavailable; extra keys rejected; only `{ company_name }` updated on `id = auth.uid()`; a database error returns "Could not save. Try again." with no database text in the body. The settings page loads a saved name, sends one PATCH, shows "Saved.", and shows the route error on failure. Save stays disabled until the value changes.

### Known gaps

- "Saved." stays until the next save attempt.
- A sidebar name that falls back to `company_name` updates on the next full load.
- The plan summary line still has its existing em dash. That line was not edited.
- 30 saves an hour per user. Over the limit, the shared rate-limit response is returned.
- No migration. Nothing was applied on `ldtmhafewfifdizgfrnn`. No live write, charge, or send. This PR does not merge. Paul reviews.

## QUIET1

### What was built

Show name search is a literal contains match. `GET /api/shows?search=`, the catalog half of direct show search, and `getShowsFiltered` no longer pass a raw `%`, `_`, or `*` into PostgREST `ilike`. `*` is removed, because PostgREST maps it to `%` and a backslash does not escape it. One escape pass is undone first, so the search page and direct show search, which already escape `\`, `%`, and `_`, come out the same. A term that is empty after that returns `[]` with no query. A comma and a closing parenthesis stay literal on `.ilike()`.

`POST /api/deals` looks up `show_name` with the same literal rules. A name that contains `*` uses `.eq`, because that character cannot be escaped in `ilike`. `GET /api/deals` returns `{ error: "Failed to fetch deals" }` and logs the error code only.

The U1 wildcard gap, the U1b `*` gap on `/api/shows`, and the PR 101 cross-profile test item are closed. Migration 089's PGlite test now shows that another profile's caption on the same channel stays when one profile's connection is revoked or needs reauth. A third case pins the channel-wide active block. The SQL file was not edited.

No screen, copy, or style changed. No live write.

### Where

- `lib/shows/search-pattern.ts` and `search-pattern.test.ts`
- `lib/data/queries.ts` (`getShowsFiltered` search lines only) and `lib/data/show-search.test.ts`
- `app/api/shows/route.test.ts`
- `app/api/deals/route.ts` (`resolveShowId` and the GET catch) and `route.test.ts`
- `supabase/migrations/089_youtube_caption_clear_by_channel.test.ts` (cases only)
- `docs/jobs/QUIET1.md`
- `docs/SENIOR_DEV_HANDOFF.md` (this section)

`lib/stripe`, `lib/payouts`, `lib/billing`, and `lib/airchecks` were not edited. No `.sql` file was edited. No migration.

### Tests

`npx tsc --noEmit` is clean.

`npx vitest run`: 434 files, 3655 passed, 41 skipped.

`npx eslint` on the changed files: 0 errors. Main's pre-existing lint errors are untouched.

`npx next build` compiled successfully.

Covers `*` returning `[]` with no query, no double escape of an already escaped percent, a comma and a closing parenthesis staying literal, `GET /api/shows` forwarding the raw search param on the brand and agent branches, a deals `show_name` of `%` sent as `\%`, a deals `show_name` of `Show*` using `.eq` and not `.ilike`, `GET /api/deals` returning the fixed error with no database text, 089 keeping the other profile's caption for a revoked connection and for `reauth_required`, and 089's channel-wide active block.

No UI change, so there are no screenshots.

### Known gaps

- 089's active-connection block is channel-wide across profiles, by design, pinned by test. Any active connection on that channel keeps the captions. The SQL was not changed.
- `POST /api/deals` still returns `Failed to create deal:` plus the thrown message. This job changes the GET catch only.
- No migration. This PR does not merge. Paul reviews.

## PODSCAN-IMPORT1

PODSCAN-IMPORT2 is the current import note. It keeps this checkpoint, adds the enrich gate, analysis, scoring fields, and the optional backfill. The paragraph below is the IMPORT1 behavior those changes sit on.

### What was built

A local command, `npm run podscan:import`, pulls Podscan shows worth keeping into `podscan_catalog` and `show_contacts`. Dry run is the default and writes nothing. `--commit` upserts those two tables only, and only after migration 093 is present, with `--floor` and `--confirm` equal to that floor's kept count. Search sends `a OR b OR ... OR z`, slices a 10,000 cap by audience band then category, and logs a category that is still at the cap. Sponsored shows are kept even when audience is 0 or null. Other shows need the floor. Emails come from `reach.email` and from `itunes:owner` on the feed. `reach.feed_email` is unused. Podcast detail is skipped when the search hit already has `listener_engagement`.

### Where

- `supabase/migrations/093_podscan_import.sql` and `093_podscan_import.test.ts`
- `lib/podscan-import/**`
- `scripts/podscan-import.ts`
- `package.json` (one script) and `.gitignore` (`/.podscan-import/`)
- `docs/jobs/PODSCAN-IMPORT1.md`

`lib/podscan/client.ts`, `lib/enrichment/podscan.ts`, discovery, scoring, UI, API routes, `lib/stripe`, `lib/payouts`, `lib/billing`, and `lib/airchecks` were not edited by the import lane. Migration 093 was applied on 2026-11-20 by apply_migration. Migration 096 is not applied.

### Tests

`npx tsc --noEmit` clean. `npx vitest run`: 449 files, 3707 passed, 41 skipped. `npx eslint` on the importer TypeScript files: 0 errors. `npx next build` compiled.

Sample dry run `--dry-run --sample 25` against Podscan and Apple, no database writes: 25 sponsored and 25 unsponsored candidates, 39 sponsored in the last 12 months, kept 50 at 1000, 2500, and 5000. Email coverage at each floor: Podscan only 3, Apple only 0, both 46, neither 1. Syntax 69 pass / 26 fail. MX 69 pass / 0 fail / 26 unknown. `DEMOGRAPHICS: PASS`, `LISTENER DATA: PASS`, `SPONSOR PROBE: PASS` (20 checked, no mismatches). Rate limit first 120 remaining 119, last 120 remaining 92. Podscan calls used: 28. Two capped slices, both sampled. Already in shows: 1 at each floor. A full write from this checkpoint is 45 enrich calls, 1 day at the 4500 budget. The sample is not the catalog.

### Known gaps

- No letters a-z. A show with none of those letters in the searched text is missed.
- The sponsored pass also walks categories with no audience filter. A category still at 10,000 can still miss a null audience. A dry run does not drop a finished or stale checkpoint. `--fresh` drops it. A budget or daily stop upserts shows that already have an enrich entry.
- `reach.feed_email` is unused.
- A category still at 10,000 is logged and the run continues.
- `latest_sponsored_at` is set only for the 20 shows in the sponsor check.
- Reruns upsert. They do not delete an email the source dropped.
- Migration 093 was applied on 2026-11-20. Migration 096 is not applied. Apply 096 only after merge and Chris's OK.
- This lane does not touch `public.shows`.

### Note

The checkpoint now stores the sample size that produced it. A full run, or a commit, does not reuse a sample checkpoint. `GET /categories` is the documented object `{ categories: [{ category_id, category_name, category_display_name }] }`. If that call throws, or the body is not a category list, the run logs one scrubbed line and continues without category slicing. Failure lines name the step, the error name, and a short scrubbed reason. Chris needs to re-run the full dry run on his Mac.

A dropped socket (`TypeError: terminated`, `fetch failed`, ECONNRESET, ETIMEDOUT, socket hang up) or a 5xx on search, categories, probe, probe check, or enrich is retried up to 5 times with increasing delay. Each try counts toward the Podscan budget and the 100 per minute gate. A 4xx other than 429 is not retried. The full dry run still has to be re-run on Chris's Mac.

## KIDS-FILTER1

### What was built

Made-for-kids YouTube channels stay out of brand-facing results. Migration 095 adds nullable `youtube_channels.made_for_kids` and a partial index on the true rows. It does not change grants or policies. `service_role` already holds the table privileges, and a new column inherits them. The file is in the repo and is not applied. 092 is the latest migration on main. 093 is not in the repo. 094 is reserved for RELAY1, so 095 is the next free number.

The library pull and the stats refresh request `channels.list` part `status` on the same call that already requests `snippet`, `statistics`, `topicDetails`, and `brandingSettings`. Google prices `channels.list` at 1 unit per call. Parts do not add units (https://developers.google.com/youtube/v3/docs/channels/list). `status.madeForKids` is stored on `made_for_kids`. True and false are stored. A missing flag is null. The pull budget, the refresh budget, and the quota reserve are unchanged because the call count is unchanged.

`passesYouTubeMarketFilter` fails when the channel is made for kids. That is the filter the pull, the refresh, and the live discovery search already use. A true flag fails even when the country is US. A false flag stays in, including when a topic string also looks like children's content. A null flag fails only when `topic_categories` or niche tags contain a narrow phrase that is already on the row: children's music, kids music, or nursery rhyme, including the Wikipedia URL forms (`Children%27s_music`, `Nursery_rhyme`). Parenting & Family, Toy, Hobby, and Entertainment do not match.

Until 095 is applied, the code does not crash and adult channels still return. The store probes `select made_for_kids limit 1`. A missing-column error is recognized before `isMissingLibraryTable`, because that helper also matches "does not exist" and "schema cache" and would otherwise stop the pull. Selects and upserts omit the column. An upsert that still hits the missing column retries without it. Brand search selects the column and, on that same error, retries without it. The topic fallback still runs, because `topic_categories` already exists. The store caches a missing column for the life of that process. A cron run is a new process, so the first refresh after apply stores the flag. Brand search does not cache the miss.

### Where

- `supabase/migrations/095_youtube_made_for_kids.sql` and `095_youtube_made_for_kids.test.ts` (repo only, not applied)
- `lib/youtube-library/kids.ts` and `kids.test.ts`
- `lib/enrichment/youtube.ts` (`status` on `channels.list`, `madeForKids` on the mapped channel) and `youtube.test.ts`
- `lib/discovery/discover-shows.ts` (`passesYouTubeMarketFilter`) and `discover-shows.test.ts`
- `lib/youtube-library/store.ts` (column on the upsert, `listEligible`, `listHighScoringChannels`)
- `lib/youtube-library/pull.ts` (unchanged caller; the market filter and the mapped channel store the flag) and `pull.test.ts`
- `lib/youtube-library/refresh.ts` (unchanged caller) and `refresh.test.ts`
- `lib/youtube-library/read.ts` (`rankLibraryMatches`) and `read.test.ts`
- `lib/youtube-library/brand-read.ts` and `brand-read.test.ts`
- `docs/jobs/KIDS-FILTER1.md`
- `docs/SENIOR_DEV_HANDOFF.md` (this section, plus one line each on L1 and U1b)

`lib/stripe`, `lib/payouts`, `lib/billing`, `lib/airchecks`, and `lib/billing/plans.ts` were not edited. No screen, style, copy, or animation was edited. No Vercel env change. Nothing was applied on `ldtmhafewfifdizgfrnn`.

Brand read paths that now exclude kids channels:

- U1b brand search: `searchLibraryCreators` and `getLibraryCreator` (`GET /api/library/creators` and `/shows/search/youtube/[channelId]`).
- Discovery: `listEligible` and `rankLibraryMatches`, which feed `takeLibraryThenLive`.
- Scoring: conviction scoring consumes that discovery list. Kids channels are removed before the list is returned. `lib/scoring` was not edited.
- Library fallback: the live YouTube search inside `discoverFromYoutubeLive` uses `passesYouTubeMarketFilter` before a channel can be returned. That search runs when the library has fewer than 10 matches.
- Refill: `listHighScoringChannels` drops the same rows so the pull does not mine them for the next searches.

### Tests

`npx tsc --noEmit` is clean.

`npx vitest run`: 438 files, 3682 passed, 41 skipped.

`npx eslint` on the changed TypeScript files: 0 errors. The 19 warnings are existing unused arguments in tests this job did not introduce.

`npx next build` compiled successfully and generated 149 pages.

Covers true excluded, false kept (including a children's-music topic on a false flag), and the null fallback for a Wikipedia children's-music URL and for nursery rhyme. Parenting & Family, Toy, and Hobby stay. The pull stores the flag and still spends `SEARCH_UNITS + CHANNELS_LIST_UNITS` (101) for one search and one details call. The refresh stores the flag in 1 unit, one `channels.list` for the batch. Brand search and the profile return null for a kids row, retry without the column when it is missing, and still return an adult row. Library discovery keeps the false row and drops the true row and the null nursery-rhyme row. No UI change, so there are no screenshots.

### Known gaps

- Migration 095 is not applied. Apply on `ldtmhafewfifdizgfrnn` only after merge and Chris's own-words OK.
- About 11,000 existing rows stay null until the normal refresh reaches them. The flag does not add API calls. `channels.list` is already 1 unit per 50 ids, and `status` is another part on that call. Covering about 11,000 rows is 220 of those calls, 220 units, for the flag itself. The refresh also reserves uploads-playlist stats: `uploadsBatchWorstCaseUnits(10)` is 13, five groups per 50 channels is 65, plus the 1 unit details call is 66. The daily refresh budget is 1,000 units, so that reservation covers 750 channels a day (15 batches). About 11,000 rows take 15 refresh days at that ceiling. The 200 second pass can stop a run sooner. The next day continues from the oldest `stats_refreshed_at`. There is no separate backfill job. The pull's 1,000 unit refresh reserve and the 2,000 unit email reserve are unchanged.
- Until a row is refreshed, only the narrow topic fallback drops it. A kids channel whose topics are Toy, Hobby, or Entertainment (Vlad and Niki, Kids Diana Show, and similar) stays in brand results until `made_for_kids` is stored true and the market filter fails it.
- A store process that probed before 095 was applied keeps omitting the column until that process restarts.
- This PR does not merge. Paul reviews.

## DEAL-RECORD1: Booked deal price record

### What was built

`PATCH /api/deals/[id]` no longer writes the request body through the service role. Each party has an allowlist. The check uses the auth user id, not an email.

A buyer (`brand_id`, `agency_id`, or the user on the brand profile) may set notes, the legacy status moves, placement, ad format, flight dates, the content flags, competitor names, exclusivity days, and ROFR days. A show (`agent_id`, or the user on the show profile) may set notes and those same status moves. Money, identity, payment, and signature columns are refused. The legacy screen always resends `price_type`, `cpm_rate`, `guaranteed_downloads`, `num_episodes`, and on a flat deal `net_per_episode` and `total_net`. Those keys are dropped when the value equals the stored value, and they are not written. A flat-rate save sends `cpm_rate` 0. That 0 is dropped when the stored `price_type` is `flat_rate`, because the stored rate is the computed CPM. A different value is 400. `planning` to `io_sent` and `io_sent` to `live` still work. Setting `completed` is 403 when the stored status is not already `completed`. A resent `completed` is dropped. After `brand_signed_at`, `show_signed_at`, or `docusign_envelope_id` is set, every edit is 403. There is no post-signing field on this route. A disallowed key rejects the whole body. The JSON error is a fixed sentence with no database text and no ids. GET and DELETE errors are fixed sentences too.

`updateDeal` refuses the write if any key is outside that buyer list, so a body cannot ride through the admin client. The IO send route still sets status to `io_sent`.

Migration 099 adds `public.deal_price_records`, one row per deal. The header says NOT APPLIED LIVE, CHRIS MUST NAME IT. It is not applied. `deal_id` references `deals` on delete restrict. Price, terms, unit, and flight are inserted once. A trigger blocks later updates to those columns. `signed_io_pdf_url` may change only from null to a value. Outcome and rebook columns stay writable by `service_role`.

RLS is on. `service_role` has select, insert, update, and delete. `authenticated` has select only. `anon` has nothing. The select policy mirrors the deals select policies: `auth.uid()` is the legacy brand, agent, or agency, or the user on the brand profile, or the user on the show profile. There is no authenticated write policy.

The snapshot is taken from the deal, the insertion order whose number is `IO-` plus the first 8 characters of the deal id, and that order's lines. A legacy yearly IO number on the same deal is left out. `flat_rate` is stored as `flat`.

The DocuSign `show_signed` / `completed` branch creates the row and the rebook link after the IO is marked signed. The first pass runs after the signed PDF path is stored. A retry runs on the idempotent path. If the row's `signed_io_pdf_url` is still null and the deal now has a path, that retry writes the path. `linkRebook` points the new row at the latest earlier row for the same show and the same brand, and sets `rebooked` on that earlier row.

After a successful `deliverAndChargeLine` charge, `delivered_units` is the count of verified lines, `actual_downloads` is their sum, and `delivered_at` is the time of this delivery. `make_good` stays until every line is delivered, then it becomes `delivered`. `cancelled` stays. The charge and the rollback are unchanged. After a make-good approval, the approved count, the credit total, and `outcome_status` `make_good` are stored. A decline does not change the row. Saving or clearing a conversion report writes `reported_conversions`.

`DELETE /api/deals/[id]` returns 403 once either party has signed, once `docusign_envelope_id` is set, or once a price record exists.

A record failure is logged as a fixed scope and a short code. The log does not include the database message. The parent flow still returns success.

`GET /api/v1` and MCP `get_deal` were not extended. Those reads are a fixed brand-key allowlist, and the show party is not a caller there. A party-scoped price-record read is a follow-up.

### Where

- `app/api/deals/[id]/route.ts` and `route.test.ts`
- `lib/data/queries.ts` (`updateDeal` only) and `lib/data/update-deal.test.ts`
- `lib/deal-records/**`
- `app/api/webhooks/docusign/route.ts` and `route.test.ts`
- `lib/delivery/mark-delivered.ts` and `mark-delivered.test.ts`
- `lib/make-goods/decide.ts` and `decide.test.ts`
- `lib/learning/store.ts` and `store.test.ts`
- `supabase/migrations/099_deal_price_records.sql` and its test
- `docs/jobs/DEAL-RECORD1.md`
- `docs/WAVE_HISTORY.md` (one schema bullet)
- `docs/SENIOR_DEV_HANDOFF.md` (this section)

No screen, style, or animation was edited. `lib/stripe`, `lib/payouts`, `lib/billing`, `plans.ts`, `lib/airchecks`, and the invoice mark-paid path were not edited. `payment_off_platform` is copied into the terms snapshot and otherwise unchanged. No Vercel env change. Nothing was applied on `ldtmhafewfifdizgfrnn`.

### Tests

`npx tsc --noEmit` is clean.

`npx vitest run`: 463 files, 3822 passed, 41 skipped.

`npx eslint` on the changed TypeScript files: 0 errors.

`npx next build` compiled successfully and generated 149 pages.

Covers an allowed note, a refused money field, a refused edit after `brand_signed_at`, a non-party 404, a generic error body, `updateDeal` refusing `agreed_cpm` before a query, snapshot choice of the signed IO, a second insert that does not rewrite the total, rebook linking, outcome updates, a thrown record write that leaves the charge, the approval, the conversion save, and the DocuSign 200 in place, and the migration grants plus a non-party select. No UI change, so there are no screenshots.

### Known gaps

- Migration 099 is not applied. Apply on `ldtmhafewfifdizgfrnn` only after merge and only when Chris names 099.
- Until 099 is applied, the hooks log a failure code and the booking, delivery, make-good, and conversion flows continue.
- The legacy deal screen was not changed. An unchanged price echo is ignored. A changed CPM, download count, or episode count on that screen still returns 400.
- A party cannot mark a deal `completed` on this route. The IO screen that sent that status was not changed.
- v1 and MCP do not return the price record yet.
- Rebook races are a follow-up. Two bookings for the same brand and show can both take the same `prior_record_id` if they link at the same time. The next change should add a partial unique index on `prior_record_id` where it is not null, so only one later row can point at a given earlier row.
- This PR does not merge. Paul reviews.

## VERIFY-RANK1: claimed ownership feeds ranking

### What was built

`shows.ownership_status` can be `unclaimed`, `claimed`, or `verified`. Claimed is not a deal profile id and not a brand-typed email. A deal counts only when the show accepted or signed, the deal is not declined or cancelled, `show_profiles.user_id` is the `domain_events.actor_id` on that action, `sent_to_email` matches a `show_contacts` row with source `podscan` or `apple_rss`, and that auth user has `email_confirmed_at`. An owner row counts only when `slug` is `owner-` plus that user's id, the slug `resolveOwnerShowId` writes, and the contact email is that confirmed login. A verified proof stays `verified`. A pending proof stays a tag. An agent roster claim does not set this column. `shows.is_claimed` stays deprecated. `shows.is_verified` stays and is not read.

Ranking uses `ownershipTier` in `lib/scoring/conviction.ts`. The bonus is `OWNERSHIP_RANK_BONUS`: unclaimed 0, claimed 1, verified 3, on the 0-100 composite, then clamped. It is a sort nudge on every campaign. Unclaimed shows stay in the list. Brand-facing guidance does not say claimed or verified. `/api/v1/shows` and MCP do not return `ownership_status`. Whether they should is an open decision for Chris. The first-campaign trusted-host bump still adds 2 points for a recorded sponsor. A verified host does not also take that 2 for verification, because the ranking bonus already counted it. The live sort is `scoreCandidatesAgainstRings`. `lib/scoring/index.ts` is the old Podscan scorer and was left alone.

`syncShowClaim` runs when a deal is created with a show profile, when onboarding backfills that profile onto accepted deals, when a show account resolves or creates its owner show, and when a deal is deleted. The backfill still links the profile. That link does not by itself mark the show claimed. If the tight rule no longer holds, claimed goes back to unclaimed. A claimed or unclaimed update also requires `ownership_status <> verified`, so a verify that lands between the read and the write is kept. O2 and O4 still write `verified` through `writeOwnershipStatus`. Non-admin patches cannot set `data_sources`. `importShows` drops `data_sources`.

Before migration 100, a `claimed` write hits check constraint `23514`. That write logs `[ownership] 23514` and continues. Claim, verify, and profile flows still succeed. Ranking applies the tight rule in memory. A stored `unclaimed` is not reported as claimed on the public API.

Migration 100 widens the check and backfills claimed where the rule holds. It does not downgrade verified. No new table, function, grant, or RLS change. The header says NOT APPLIED LIVE, CHRIS MUST NAME IT. It was not applied.

No screen, style, or animation was edited. `lib/stripe`, `lib/payouts`, `lib/billing`, `plans.ts`, `lib/airchecks`, and `lib/podscan-import` were not edited. Migrations 097 to 099 were not edited. No Vercel env change. Nothing was written to the live database.

### Where

- `supabase/migrations/100_ownership_claimed_state.sql` and its test
- `lib/ownership/tier.ts` and `tier.test.ts`
- `lib/ownership/persist.ts` and `persist.test.ts`
- `lib/ownership/status.ts` and `status.test.ts`
- `lib/ownership/check.ts` and `lib/ownership/review.ts` (verified writes go through `writeOwnershipStatus`)
- `lib/scoring/conviction.ts`, `conviction.test.ts`, and `lib/scoring/trusted-host.ts`
- `lib/discovery/hydrate-demographics.ts` (copies the tier onto candidates before scoring)
- `lib/discovery/conviction-discovery.test.ts` (unclaimed stays, and better fit still ranks first)
- `lib/data/queries.ts` (deal create, onboarding backfill, deal delete, and stripping the column from show writes)
- `lib/data/show-surfaces.ts` (owner show resolve)
- `lib/data/show-transform.ts` and `lib/data/types.ts`
- `lib/shows/can-edit-show.ts` (client patches cannot set `ownership_status` or, unless admin, `data_sources`)
- `lib/api/v1/serializers.ts`, `reads.ts`, and `openapi.ts`
- `docs/jobs/VERIFY-RANK1.md`, plus short pointers in `docs/jobs/O1.md`, `O2.md`, `O4.md`, `docs/api/MCP.md`, and `SCORING_CALIBRATION.md`
- `docs/SENIOR_DEV_HANDOFF.md` (this section)

### Tests

`npx tsc --noEmit` is clean.

`npx vitest run`: 468 files, 3856 passed, 41 skipped.

`npx eslint` on the changed TypeScript files: 0 errors. One warning is the pre-existing unused `genres` binding in `lib/scoring/conviction.test.ts`. This job did not add it.

`npx next build` compiled successfully and generated 149 pages.

Covers a bare deal profile that stays unclaimed, a sourced accept whose recorded actor is the confirmed show user, a declined deal, a brand actor, a brand-typed email, an unconfirmed login, a server owner slug next to a forged slug with one profile query and one auth query, the 23514 claimed write, a stale read that does not downgrade verified, no claimed or verified sentence in guidance, an unclaimed show with better fit still ranking first, a non-admin patch and an import dropping `data_sources`, and no `ownership_status` on the v1 show payload. No UI change, so there are no screenshots.

### Known gaps

- Migration 100 is not applied. Apply on `ldtmhafewfifdizgfrnn` only after merge and only when Chris names 100.
- Until 100 is applied, the column stays `unclaimed` or `verified`. Ranking still applies the tight rule in memory. The log line is `[ownership] 23514`. The public API does not report claimed from an unclaimed column.
- `lib/scoring/index.ts` does not apply the bonus. Live discovery does not use that scorer.
- An agent roster claim is still a pending rep link. It does not set `ownership_status`.
- Deal-based claims stay off until a signed-in show action records `auth.uid()` as `domain_events.actor_id`. Token accept logs `deal.created` with no actor. Accept-counter records the brand. The DocuSign webhook logs `io.show_signed` with no actor. This lane does not add that plumbing. Until then, claimed comes only from the owner-row branch. The deal-branch test covers that future event, not a current route. Confirmed logins are read with `auth.admin.getUserById`, not the auth schema.
- Edit rights from a deal `show_profile_id` or a `show_owner` contact email are closed in SHOW-EDIT-SEC1, pending migration 101. `canEditShow` and `user_owns_show` use the same rule as the claimed ranking check. `getVerifiedProfileTies` is unchanged and is no longer the edit check. Apply 101 only after Chris names it.
- Whether `/api/v1/shows` and MCP should return `ownership_status` is an open decision for Chris. They do not, in this lane. `transformShow` also leaves the column off, so the brand campaign page does not receive it. Scoring reads the raw row in `getShowsBySlugs`. `GET /api/shows` and `GET /api/shows/[id]` still return it to the show owner or an admin.
- This PR does not merge. Paul reviews.

## SHOW-EDIT-SEC1: close forgeable show edit rights

### What was built

Catalog edit is limited to the real show owner or an admin. A brand can no longer gain edit rights by sending outreach to an email it controls and accepting it. `deals.show_profile_id` and a `show_owner` contact email are not enough.

`showEditGrant` in `lib/ownership/edit-rights.ts` is the shared check. `canEditShow` calls it. `ownershipVisibleIds` calls it before `ownership_status` is returned. `fullShowIdsForCaller` calls it, so a deal profile id does not unlock contact or the rate card. `replaceOwnerSurfaces` calls it, and a verified proof is a catalog candidate, so those surfaces land on the catalog show. Identity is `auth.uid()` through `getUserById`. `profiles.email` is not read. An admin grant also requires `email_confirmed_at`.

The rule matches claimed ranking in `lib/ownership/persist.ts`, plus a verified `show_ownership_proofs` row whose `user_id` is this auth user. The verify flow already stores that id. Admin approve stores the admin on `decided_by` and leaves `user_id` in place. A verified column with no proof for this user does not grant edit. The deal branch requires an accepted or signed deal, a sourced `show_contacts` email (`podscan` or `apple_rss`), a confirmed login, and `domain_events.actor_id` equal to this user. No current route records that actor, so the branch is dormant. An approved roster link is not an edit grant. Create, import, and claim are unchanged.

Geography writes return immediately when the profile has no `user_id`, and they write only shows `showEditGrantIds` grants. Scoring geography and market-signal profile ties use that same filter. A bare deal or a show_owner email without the server slug does not change `shows.demographics` and does not add host history. The v1 `verified` flag is true only when `ownership_status` is `verified` and a verified proof row exists for that show.

Migration 101 replaces `user_owns_show` and is not applied. The header says NOT APPLIED LIVE, CHRIS MUST NAME IT. The function stays security invoker and calls `private.show_edit_grant`, a security definer with `search_path = ''`, because authenticated cannot read `show_contacts`, `domain_events`, or `auth.users`. The helper returns a boolean only. Execute stays with authenticated and service_role. anon and public stay revoked. No new table. Apply 101 in the same step as the merge. Until then, a direct PostgREST write to `show_surfaces` still uses the old body, and that path is exploitable. App edits already use the helper.

`getVerifiedProfileTies` itself is unchanged. Callers that used to trust it for edit, geography, the full show, or verified no longer do.

No screen, style, or animation was edited. `lib/stripe`, `lib/payouts`, `lib/billing`, `lib/airchecks`, and `plans.ts` were not edited. The importer was not edited. The exposure allowlist adds `supabase/migrations/101_` so the migration may name `show_contacts`. Nothing was written to `ldtmhafewfifdizgfrnn`.

### Where

- `lib/ownership/edit-rights.ts`
- `lib/shows/can-edit-show.ts` and its test
- `lib/shows/public-fields.ts` owner check and its test
- `lib/data/show-surfaces.ts` and its test
- `app/api/shows/route.test.ts` and `app/api/shows/[id]/route.test.ts` (ownership visibility mock)
- `supabase/migrations/101_show_edit_ownership.sql` and its test
- `lib/podscan-import/exposure.test.ts` (allowlist only)
- `docs/jobs/SHOW-EDIT-SEC1.md`
- `docs/jobs/VERIFY-RANK1.md` (one sentence points here)
- `docs/SENIOR_DEV_HANDOFF.md` (this section)

### Tests

Covered here: a second account that accepts a brand outreach cannot edit; the same accept with no recorded actor cannot edit; a future sourced show action can; the server owner slug can; a forged slug cannot; an unconfirmed login cannot, including an unconfirmed admin; a verified proof grants only the stored user id; an admin grant uses the confirmed auth login and does not read `profiles.email`; an approved roster link does not edit; a bare deal does not receive surfaces; a verified proof does; a bare deal and a show_owner email without the server slug leave demographics unchanged; a granted owner still writes; a deal-only tie adds no scoring geography and no market-signal host history; v1 `verified` stays false for a deal or an email tie and turns true only with the column and a proof; PGlite shows the same results for `user_owns_show`, including a blocked surface insert.

### Known gaps

- Migration 101 is not applied. Apply it on `ldtmhafewfifdizgfrnn` in the same step as the merge, and only when Chris names 101. Until then, direct PostgREST writes to `show_surfaces` still use the previous `user_owns_show` body, and that path is exploitable. App edits already use the new helper.
- Deal-based edit stays off until a signed-in show action records `auth.uid()` as `domain_events.actor_id`.
- Later: clearing `verified` when a verified owner changes `rss_url`, `youtube_channel_id`, or `name`. Not this PR.
- Later: `addDealGrants` reads `domain_events` for the actor with no row limit. The branch is dormant because no current route records that actor. Not this PR.

## VERIFY-BADGE1

### What was built

Brands see a small "Verified" badge next to a show name only when that show proved ownership. Claimed and unclaimed shows show nothing.

`verifiedShowIds` in `lib/shows/verified-flag.ts` is the one rule. It uses the service-role client. An id is included only when `shows.ownership_status` is `verified` and a `show_ownership_proofs` row for that show has `status` `verified`. Reads use `.in()` in chunks of 80. Any read error returns an empty set. The log is `[shows] verified read` plus a Postgres code, or `unknown`. It does not include a show id.

A deal, a show profile, a contact email, `shows.is_claimed`, `shows.is_verified`, and `getVerifiedProfileTies` are not read. `/api/v1` calls the same helper. Its `verified` boolean is unchanged. `ownership_status` stays off the v1 payload and off the brand search payload.

The campaign page stamps `verified` onto the test, scale, and bench cards after the tier read. Ranking does not use the flag. The conviction bonus from VERIFY-RANK1 is unchanged. `GET /api/shows` adds the boolean on the brand and show paths that feed search. The agent roster body is unchanged. The badge renders only when `verified === true`. The accessible name is "Verified show". Colors are existing `--ts-*` tokens. No new animation.

No migration. Nothing was written to `ldtmhafewfifdizgfrnn`. `lib/stripe`, `lib/payouts`, `lib/billing`, `lib/airchecks`, and `plans.ts` were not edited. No Vercel env change.

### Where

- `lib/shows/verified-flag.ts` and its test
- `components/shows/VerifiedBadge.tsx` and its test
- `lib/api/v1/reads.ts` (calls the helper)
- `lib/discovery/tiered-universe.ts` (optional `verified` on the card type; the tier reader does not set it)
- `app/(dashboard)/campaigns/[id]/page.tsx` (stamps the flag)
- `app/(dashboard)/campaigns/[id]/conviction-discovery-view.tsx` and its test
- `app/(dashboard)/shows/search/search-client.tsx` and its test
- `app/api/shows/route.ts` and its test
- `docs/jobs/VERIFY-BADGE1.md`
- `docs/SENIOR_DEV_HANDOFF.md` (this section)

### Tests

`npx tsc --noEmit` is clean.

`npx vitest run`: 473 files, 3890 passed, 41 skipped.

`npx eslint` on the changed TypeScript files: the new files are clean. `search-client.tsx` still reports the pre-existing `react-hooks/set-state-in-effect` error on the idle branch of the search effect. That line is unchanged from main. `conviction-discovery-view.test.tsx` still has two pre-existing unused-var warnings (`score`, `entry`).

`npx next build` compiled successfully and generated 149 pages.

Covers a verified column plus a verified proof, a verified column with no proof, claimed and unclaimed rows, a verified proof on a claimed or unclaimed show, `is_verified` and `is_claimed` alone, a read error, a thrown read, chunked `.in()` calls, v1 `verified` still false for a deal or an email and true only with the column and a proof, the search payload dropping `ownership_status`, and the badge on test, scale, and bench cards plus search results only when `verified` is true.

### Known gaps

- Live `ldtmhafewfifdizgfrnn` has no verified shows today. The screenshots use a mocked verified show.
- The agent roster response from `GET /api/shows` does not add `verified`. Brand search does not use that branch.
- This PR does not merge.

## RELAY1a: outreach relay part 1

### What was built

Brand outreach now goes out as "<Brand> via Taylslate" on a private per-outreach relay thread. Pitch text, counter messages, decline reasons, and legacy bulk bodies are stripped of emails, phone numbers, and contact links before they are stored or sent. Reply-To stays `outreach@taylslate.com` until `RELAY_INBOUND_ENABLED` is the string `"true"`. That flag is not set.

A successful send adds the catalog show to `brand_crm_shows` when the brand's plan includes CRM. The row stores the show id and the source. It does not store an email or a phone. The show-side hook runs on the first in-app response and writes nothing, because shows have no CRM.

Show contact email is removed on the server from brand-facing payloads until both sides have signed and the deal is not cancelled. The show owner, an admin, a roster agent, and either party after unlock still receive it. Outreach recipients are resolved from the show id on a campaign the caller owns. A brand-supplied address is ignored. The composer, the outreach list, and the three legacy draft spans say "Sent through Taylslate".

Migration 094 is a file only. It is not applied. If the tables are missing, outreach still sends with today's Reply-To.

No inbound webhook, no reply forwarding, no attachment path, and no DocuSign, Stripe, payout, billing, or aircheck change. `plans.ts` was not edited. No Vercel env change. Tests mock every send.

### Where

- `supabase/migrations/094_outreach_relay.sql` and its test
- `lib/relay/` (strip, unlock, address, threads, crm, contact visibility, recipient, brand payload test)
- `app/api/outreach/route.ts` and `lib/email/templates/outreach.ts`
- `app/api/outreach/[token]/_shared.ts`
- `app/api/campaigns/outreach/send/route.ts` and `generate/route.ts`
- `lib/crm/store.ts` (`listCrmShows` also reads `brand_crm_shows`)
- `lib/shows/public-fields.ts` (`projectShowsForViewer`)
- `app/api/shows/route.ts`, `app/api/shows/[id]/route.ts`, `lib/discovery/direct-search.ts`
- campaign page, plan page, and outreach page props
- `components/outreach/ComposerModal.tsx` and `ShowListWithOutreach.tsx`
- `app/(dashboard)/campaigns/[id]/campaign-detail.tsx` (the three contact spans and the send body)
- `lib/data/queries.ts` (`getCampaignsForUser` only)
- `lib/outreach/public.ts` (`redactOutreachForViewer`)
- `app/api/campaigns/[id]/outreach/route.ts` and `app/api/deals/[id]/route.ts`
- `lib/api/v1/reads.ts` and `serializers.ts` (MCP `list_shows` and `get_show` inherit it)
- `docs/jobs/RELAY1.md`
- `docs/SENIOR_DEV_HANDOFF.md` (this section)

Two existing tests had to move with the new boundary and are not in the original Owns list: `app/api/v1/reads.route.test.ts` (a planning deal no longer returns `owned@example.com`) and `lib/security/rate-limit.test.ts` (bulk send results no longer include `to`).

### Tests

`npx tsc --noEmit` is clean.

`npx vitest run`: 485 files, 3941 passed, 41 skipped.

`npx eslint` on the changed and new TypeScript files: 0 errors. Pre-existing warnings remain on `campaign-detail.tsx` (an `<img>` and two unused indexes), `lib/email/templates/outreach.ts` (unused `emailParagraph`), `app/api/v1/reads.route.test.ts`, and `lib/security/rate-limit.test.ts`. This job did not add those lines.

`npx next build` compiled successfully and generated 149 pages.

New tests cover strip patterns and a long-string timing guard, unlock states, token shape and the env flag, thread create, conflict, and a missing table, CRM plan and no-write cases, contact visibility, server-side recipient resolution, brand payloads without the fixture address, the composer, the outreach row, bulk results without `to`, and migration 094 text. No test sends real mail. No path in Owns passes an `attachments` key to `sendEmail`.

### Known gaps

- Migration 094 is not applied. Apply it on `ldtmhafewfifdizgfrnn` only when Chris names 094. Until then, thread create and the CRM insert fail soft and outreach still sends.
- Inbound mail is not built. Forged or unknown inbound mail is RELAY1b. Do not set `RELAY_INBOUND_ENABLED` until 1b and the reply domain are live.
- Shows have no CRM. The first-response hook returns `no_show_crm`.
- The legacy bulk send has no thread and no "via Taylslate" From. Its body is stripped and its recipient is resolved on the server.
- Direct PostgREST reads of `shows.contact_email`, campaign JSON contact fields, and `outreaches.sent_to_email` are still possible with the brand's own session. IO documents before signing still include the show email. Those are RELAY1c and need a migration number from Chris. See `docs/jobs/RELAY1.md`.
- This PR does not merge.

### Review fixes

The contact stripper no longer rescans a phone run one character at a time, and the LinkedIn pattern uses a bounded host. A catalog show id is resolved only when that id is already on the campaign. `serializeShow(row, false)` hides the email. Contact visibility reads are chunked at 80, and list routes only ask about shows that receive the full object. The outreach page loads reach flags in one batch. Migration 094 adds `idx_relay_messages_thread_id`. `lib/podscan-import/exposure.test.ts` now expects the boolean `serializeShow` call to hide `contact_email`. That file was not on the original Owns list, and the new default made its old assertion false.

## RELAY1c: hide show contact from the data API

### What was built

Migration 102 is a file only. It is not applied. `authenticated` loses table SELECT on `shows`, `outreaches`, and `insertion_orders`, then receives column SELECT without `contact_email`, `sent_to_email`, or `publisher_contact_email`. `anon` keeps nothing. Policies and `service_role` stay. The same statement strips `contactEmail` and `contact_email` from saved campaign JSON. On 2026-11-23 that is 2 campaigns and 39 scored show elements.

User-scoped reads of those tables name `lib/shows/read-columns.ts`. The address is added back only after `contactVisibleShowIds` or `contactVisibleOutreachIds`, through `attachVisibleShowContacts` and `attachVisibleOutreachEmails`. Campaign writers no longer store a show contact. Recipient resolution reads the catalog with the service role. A hidden show needs an approved roster row or a deal from an accepted outreach. A planted address in campaign JSON is never used.

GET `/api/deals/[id]/io` and POST `/api/deals/[id]/io/send` require deal party membership. A locked brand gets an empty publisher email and `publisher_contact_hidden: true`. A brand save with an empty publisher email does not wipe the stored value. The send response drops `senderEmail`. The send recipient is the agency or advertiser address. Legacy create-deals and generate-ios cannot plant a discoverable show or a contact from the request or from campaign JSON.

POST and PATCH `/api/deals/[id]/io` use that same blanking, including the 409 returned when an IO already exists. A locked brand cannot write `publisher_contact_email` on PATCH or on a new POST. generate-ios runs `pitchableShowIds` on a slug match and does not reuse the show or store its address when the gate fails. A shared Podscan id prefers the discoverable row, then a tied row, ordered by id. The contact-read guard rejects `shows(*)`, `outreaches(*)`, `insertion_orders(*)`, and embeds that name a withheld column, on any non-admin select. IO route errors return a generic message and log `error.code` only.

102 does not revoke UPDATE on `campaigns.selected_show_ids`. One column would not close a path the brand can also write through the JSON arrays. RELAY1d validates selections. io/generate still returns the IO row without `publisher_contact_email` until RELAY1d.

### Where

- `supabase/migrations/102_hide_show_contact_columns.sql` and its test
- `lib/shows/read-columns.ts`
- `lib/relay/campaign-contacts.ts`, `lib/relay/contact-visibility.ts`, `lib/relay/recipient.ts`
- `lib/data/queries.ts` (the 12 reads, the invoice fallback, and the three campaign writers)
- `lib/discovery/direct-search.ts`, `lib/discovery/scored-show-adapter.ts`
- `app/api/shows/route.ts`, `app/api/shows/[id]/route.ts`, `app/api/shows/[id]/enrich/route.ts`
- `app/(dashboard)/shows/page.tsx`
- `app/api/campaigns/[id]/outreach/route.ts`, `app/(dashboard)/campaigns/[id]/outreach/page.tsx`
- `app/api/outreach/route.ts` (not-found copy only)
- `app/api/campaigns/deals/route.ts`, `app/api/campaigns/plan/generate-ios/route.ts`
- `app/api/deals/[id]/io/route.ts`, `app/api/deals/[id]/io/send/route.ts`
- `lib/relay/contact-reads.test.ts`
- `docs/jobs/RELAY1c.md`

Tests outside the original Owns list that had to move with the new boundary: `app/api/campaigns/[id]/show-search/add/route.test.ts`, `app/api/outreach/catalog-guard.test.ts`, `app/api/campaigns/outreach/send/route.test.ts`, `lib/security/rate-limit.test.ts`.

### Tests

`npx tsc --noEmit` is clean.

`npx vitest run`: 491 files, 3992 passed, 41 skipped.

`npx eslint` on the changed TypeScript files: 0 errors. Pre-existing warnings remain on `lib/discovery/scored-show-adapter.test.ts` (`w7` unused) and `lib/security/rate-limit.test.ts` (`enforceAuthMagic` unused).

`npx next build` compiled successfully and generated 149 pages.

PGlite proves the column revoke, the owner policy, the scrub, and a second run that updates 0 rows. No test sends real mail. 102 was not applied.

### Known gaps

- Migration 102 is not applied. Apply it on `ldtmhafewfifdizgfrnn` only when Chris names 102. It scrubs 2 live campaigns and 39 saved contact entries. 28 Podscan-only saved shows in one April campaign will show "No contact on file yet".
- After it is applied, run the introspection block in the migration header.
- IO document text, legacy IO screens, campaign selections validation, and the dead "Copy email" buttons are RELAY1d. RELAY1d has no migration.
- io/generate's JSON for the agent side does not include the publisher address until RELAY1d. The stored IO still has it, read with the service role at generate-ios time.
- This PR does not merge.

## RELAY1d: hide contacts both ways until signing

### What was built

Decision 8: the brand's contact is hidden from the show until the IO is signed, symmetric to decision 7. Same unlock rule, same masked text, admins exempt. Chris confirmed it on 2026-11-23 at 11:24 PM MT.

Every IO document, IO screen, and IO JSON a brand or agency sees shows the show address as "Sent through Taylslate" (PDF and screen) or an empty string (JSON) until unlock. The show owner, show agent, and a roster party on the deal see the brand and agency addresses the same way. Each side still sees its own address. An admin sees both. After both sides have signed and the deal is not cancelled, both see both. A read error or missing deal stays masked.

Wave 12 deals leave `agent_id` empty and authorize the show by `show_profile_id`. Preview and GET deal copy that owner onto the party column the shared rule already reads. The copy is not stored. Legacy deals still decide visibility from `brand_id`, `agency_id`, and `agent_id` only. On an agent-created deal the agent is `brand_id`, so they keep the advertiser address they typed. A show-side caller on a deal with a different `brand_id` cannot read or overwrite it.

DocuSign files are unchanged. `send-to-docusign` still calls the generator with no visibility flags, so both contact blocks on the document read "Sent through Taylslate". `createEnvelope` still receives the real brand and show account emails. The show still gets the DocuSign email. The signed copy stays masked because it is fixed at envelope creation.

POST `/api/deals/[id]/io/send` emails only `getAuthEmail` of `deal.agency_id` or, if that is empty, `deal.brand_id`. It does not read an IO column or the request body for the recipient. It is rate limited fail-closed at 10 an hour and 30 a day. The response includes `to` only when the caller may see the brand side. A caller who is the recipient account gets 409 "No recipient on file for this IO". That includes agent-created legacy deals.

PUT `/api/campaigns/selections` accepts only shows the brand may put on its own campaign. The two dead "Copy email" buttons are gone from the legacy campaign draft cards. The "Sent through Taylslate" spans stay.

No migration. No new env var. No Vercel change. No real email. `lib/docusign`, `lib/stripe`, `lib/payouts`, `lib/billing`, and `lib/airchecks` are untouched.

### Where

- `lib/relay/io-contact.ts` (shared reveal, blank, write filter, and mask)
- `lib/pdf/io-generator.ts` and `lib/pdf/io-pdf.ts` (contact options, default masked)
- `lib/pdf/__fixtures__/io-anchor-baseline.json` (four contact strings only; x, y, and page unchanged)
- `app/api/deals/[id]/preview/route.ts`
- `app/api/deals/[id]/io/route.ts`, `pdf/route.ts`, `generate/route.ts`, `send/route.ts`
- `app/api/deals/[id]/route.ts` (GET `insertion_order` masking only)
- `lib/security/rate-limit.ts` (`enforceIoSend` only)
- `components/io/IOPreview.tsx`, `components/io/IOGeneratorForm.tsx`
- `app/(dashboard)/deals/[id]/io/page.tsx` (flags through only)
- `app/api/campaigns/selections/route.ts`
- `app/(dashboard)/campaigns/[id]/campaign-detail.tsx` (the two Copy email buttons only)
- `docs/jobs/RELAY1.md` (decision 8) and `docs/jobs/RELAY1d.md`

The anchor snapshot was not on the original Owns list. It had to move because the default PDF text changed. The four contact values are now "Sent through Taylslate". Every other drawn call, including the anchor coordinates, is the same.

### Tests

`npx tsc --noEmit` is clean.

`npx vitest run`: 499 files, 4043 passed, 41 skipped.

`npx eslint` on the changed and new TypeScript files: 0 errors. Pre-existing warnings remain on `campaign-detail.tsx` (an `<img>` and two unused indexes), `app/api/deals/[id]/io/generate/route.ts` (`agent` unused, already unused on main), and `lib/security/rate-limit.test.ts` (`enforceAuthMagic` unused).

`npx next build` compiled successfully and generated 149 pages.

New tests: `lib/relay/io-contact.test.ts` (12), `app/api/deals/[id]/preview/route.test.ts` (4), `app/api/deals/[id]/io/generate/route.test.ts` (5), `app/api/campaigns/selections/route.test.ts` (6), `lib/pdf/io-signing-routing.test.ts` (1), `components/io/IOPreview.test.tsx` (3), `components/io/IOGeneratorForm.test.tsx` (2), `app/(dashboard)/campaigns/[id]/campaign-detail.test.tsx` (1). Existing IO, PDF, send, deal, and rate-limit tests cover the other side, the lock states, the account recipient, and `enforceIoSend`. No test sends real mail. No DocuSign file was edited. The signing test imports the unchanged route with mocks.

### Known gaps

- The signed IO permanently reads "Sent through Taylslate" in both contact blocks. The document is fixed at envelope creation. After signing, the app shows each side the other's address.
- DocuSign's Certificate of Completion and envelope history list every signer's name and email. A signer can open them from the signing session. DocuSign itself can show each side the other's signing email. That is not changed here.
- Agent-created legacy deals can no longer use "Send via Email" (409). Download PDF still works. A caller who is the recipient account gets the same 409, so a brand does not email the IO to their own login. The show agent still can.
- No migration in this job. 094 and 102 stay unapplied until Chris names them.
- This PR does not merge.

## PODSCAN-PROBE-SPLIT

### What was built

The sponsor probe was exiting about 90 seconds in with `podscan-import failed step=probe name=PodscanApiError reason=Podscan API timeout`. The same batch-probe chunk was sent again on every resume, so the catalog write never started.

After the existing retries, a batch that still times out with no HTTP status, or returns a 5xx, is split in half and each half is probed. That repeats down to one id. Each half that succeeds is saved into `checkpoint.probe` before the next call. A single id that still fails is not stored as null. Null means no recent sponsor. The id goes in `checkpoint.probeFailed`, and the probe continues.

After the batches, each id in `probeFailed` gets one `GET /podcasts/{id}/latest/sponsor`. `posted_at` inside 365 days is written into `probe` and the id leaves `probeFailed`. A 404 is no sponsor. If that GET still fails, the id stays in `probeFailed`. That show does not pass the probe on this run. The next run tries it again.

A 429 or a daily-limit `PodscanStop` still stops the run. Other 4xx responses are not split. Every extra call uses the same budget and the 100-per-minute gate. The dry run prints `Probe failed shows: N`. Split calls are included in `Podscan calls used`.

### Where

- `lib/podscan-import/run.ts` (split, fallback, checkpoint save)
- `lib/podscan-import/sponsors.ts` (recency from `posted_at`)
- `lib/podscan-import/checkpoint.ts` (`probeFailed`)
- `lib/podscan-import/rate-limit.ts` (`isSplittableProbeError`)
- `lib/podscan-import/report.ts` (the dry-run line)
- `lib/podscan-import/probe-split.test.ts` and the nearby importer tests
- `docs/jobs/PODSCAN-IMPORT1.md` (resume and sponsor probe)

`scripts/podscan-import.ts` was not changed. No migration. `lib/stripe`, `lib/payouts`, `lib/billing`, `lib/airchecks`, and `plans.ts` were not edited. No Vercel env change. The importer was not run against Podscan or the live database.

### How to run

Re-run the same import command. Do not pass `--fresh`. Shows already in `probe` are skipped. Shows in `probeFailed` are tried again.

```
npm run podscan:import -- --commit --floor 1000 --confirm=<kept count at 1000> --enrich-min-audience 5000 --enrich-min-panel-listeners 10
```

### Tests

`npx tsc --noEmit` is clean.

`npx vitest run`: 500 files, 4056 passed, 41 skipped.

`npx eslint` on the changed importer TypeScript files: 0 errors.

`npx next build` compiled successfully and generated 149 pages.

New tests cover a chunk that times out and splits, a 5xx split, a single id kept out of `probe` until `latest/sponsor` resolves it, a 404 stored as no sponsor, a fallback that still fails, a 429, a daily limit, a call-budget stop, a 400, a dropped connection, a per-half checkpoint save, and a resume that skips probed ids and retries `probeFailed`. No test calls Podscan.

### Known gaps

- A show that stays in `probeFailed` does not count as sponsored on this run. If it is under the audience floor, it is not kept. The next run tries it again.
- The fallback reads `posted_at` on the latest sponsored episode. It does not repeat the 25-episode batch window. Those two answers can differ.
- A dropped connection that is not a timeout and not a 5xx still stops the run.
- This PR does not run the importer. The checkpoint on disk is unchanged until the same command is re-run.

## ERR-LEAK1: stop raw error text on plan IO generate (2026-11-27)

### What was built

`POST /api/campaigns/plan/generate-ios` no longer returns `err.message`. Both catch blocks push `Could not create the IO for "<show name>"` and `console.error` still logs the real message. A non-Error throw is logged as `Unknown error`. The `errors` array, the 500 when nothing is created, and the 200 when at least one IO is created are the same shape. Auth and the campaign ownership check are unchanged.

No page, style, or migration. `lib/stripe`, `lib/payouts`, `lib/billing`, `lib/airchecks`, and `plans.ts` were not edited.

### Where

- `app/api/campaigns/plan/generate-ios/route.ts`
- `app/api/campaigns/plan/generate-ios/route.test.ts`
- `docs/jobs/ERR-LEAK1.md`

### Tests

`npx tsc --noEmit` is clean.

`npx vitest run`: 500 files, 4060 passed, 41 skipped.

`npx eslint` on the two changed TypeScript files: 0 errors, 0 warnings.

`npx next build` compiled successfully and generated 149 pages.

### Known gaps

- Other API routes still put `err.message`, provider text, or Supabase `error.message` in JSON. The list is in `docs/jobs/ERR-LEAK1.md`. This lane did not change them.
- `app/api/io/generate/**` does not exist. The unused `agent` binding is in `app/api/deals/[id]/io/generate/route.ts`, which is outside Owns. ESLint warns (`@typescript-eslint/no-unused-vars`) and reports 0 errors. It was left in place. Deleting it would skip `getProfileById(deal.agent_id)`. The response does not use that profile.
- This PR does not merge.

## RELAY1b: narrow public outreach profile reads (2026-11-27)

### What was built

The public accept, counter, and decline routes load four `brand_profiles` columns and four `profiles` columns. They no longer call `.select("*")` on those tables. The kept object copies only those keys. The HTTP JSON from all three routes omits the brand email and phone. The brand notification still goes to `profiles.email`.

`brand_profiles`: `user_id` (profile lookup, deal `brand_id` on accept, show CRM hook), `brand_name`, `brand_identity`, and `brand_website` (notification name, including the two fallbacks).

`profiles`: `id` (`recipientProfileId`), `email` (the `to` address, server-side only), `full_name`, and `company_name` (name fallbacks).

`OutreachTokenBrandProfile` and `OutreachTokenBrandUser` are those columns. The select list has to match the type. A missing column, an extra column, or a read of any other field fails `tsc`. A row with an empty `user_id` is "Brand profile missing". A row with an empty `id` or `email` is "Brand user missing".

No inbound forwarder exists under `lib/relay` or `app/api/webhooks` (DocuSign and Stripe only). This job does not add the Resend webhook, a route, or an env var. Outbound Reply-To is still `relayReplyTo`.

No migration. No live database write. No Vercel env change. No real email. `lib/stripe`, `lib/payouts`, `lib/billing`, `lib/airchecks`, and `plans.ts` were not edited. Email copy and templates were not edited. `accept-counter` was not edited.

### Where

- `app/api/outreach/[token]/_shared.ts`
- `app/api/outreach/[token]/actions.test.ts`
- `docs/jobs/RELAY1b.md`
- `docs/SENIOR_DEV_HANDOFF.md` (this section)

### Tests

`npx tsc --noEmit` is clean.

`npx vitest run`: 500 files, 4060 passed, 41 skipped.

`npx eslint` on `app/api/outreach/[token]/_shared.ts` and `app/api/outreach/[token]/actions.test.ts`: 0 errors.

`npx next build` compiled successfully and generated 149 pages.

The action tests assert the two select strings, assert the JSON lacks the fixture brand email, both phone strings, the Stripe customer id, the Connect account id, and the exclusion text, and assert no `email` or `phone` key. A profile row with an empty email returns 500 and does not send. No test sends real mail.

### Known gaps

- Inbound mail is still unbuilt. Forged or unknown inbound mail waits on the Resend webhook. Do not set `RELAY_INBOUND_ENABLED` until that route and `reply.taylslate.com` are live. When forwarding is added, replace `From`, `Reply-To`, `Sender`, and `Return-Path` with the relay address.
- `app/outreach/[token]/page.tsx` already uses a narrow brand summary. It is outside this job and was not changed.
- `profiles` has no phone column. These routes do not read `brand_show_contacts`.
- This PR does not merge.

## PODSCAN-OWN1 (2026-11-30)

### What was built

Podscan payload is no longer written. The only Podscan field new writes store is `podscan_id`. Audience, demographics, sponsor lists, descriptions, artwork, categories, engagement, and ranking scores stay on a live lookup.

`lib/podscan/live.ts` fetches by `podscan_id` into process memory. The cache is at most 24 hours and at most 400 ids. The fetch uses `cache: "no-store"`, so the Next data cache is not a second copy. A failure or an empty audience is null. Nothing is invented.

Audience order for scoring and the media plan: show-claimed or self-reported, then the live Podscan value, then a non-Podscan measurement (YouTube, or a row that was not filled from Podscan), else unknown. The CPM formula is unchanged. Unknown audience does not become a fake download count.

Discovery persist, direct-search create, both show enrich routes, and show-profile lookup follow that write rule. YouTube enrichment and YouTube measurements still save. A verified enrich match still stores `podscan_id`. Plan snapshots built from a Podscan podcast omit that payload.

Airchecks do not store Podscan transcript text. The enclosure lookup returns `transcript: null` and does not ask for the transcript. A line that already has our own transcript is unchanged. The TODO in `lib/airchecks/podscan-transcript.ts` is the hook for our own transcription.

No migration. No update or delete of existing rows. No column drop. `podscan_catalog`, the importer, `lib/catalog`, `lib/stripe`, `lib/payouts`, `lib/billing`, and `plans.ts` were not edited.

### Where

- `lib/podscan/live.ts`, `lib/podscan/client.ts` (`cache: "no-store"` on a live get)
- `lib/discovery/podscan-persist.ts`, conviction persist, direct search, scored-show adapter, hydrate (stops copying stored demographics and sponsors), tier pricing, plan audience
- `app/api/shows/[id]/enrich`, `app/api/shows/enrich-batch`, `app/api/show-profile/lookup`
- Tests that locked the old writes: `app/api/show-profile/route.test.ts`, `app/api/campaigns/[id]/show-search/add/route.test.ts`, `lib/airchecks/transcribe.test.ts`
- `lib/airchecks/podscan-transcript.ts` only under `lib/airchecks` production code
- `lib/scoring/index.ts` audience selection
- Media plan page and builder, so an unknown audience reads as unknown
- `docs/PODSCAN_DATA_POLICY.md`, `docs/jobs/PODSCAN-OWN1.md`

### Known gaps

- Existing rows still hold old Podscan copies. Columns: `shows.audience_size`, `shows.demographics`, `shows.description`, `shows.image_url`, `shows.categories`, `shows.audience_interests`, `shows.current_sponsors`, `shows.past_sponsors`, `shows.network`, `shows.contact_name`, `shows.contact_email`, `show_profiles.show_description`, `show_profiles.show_image_url`, `show_profiles.show_categories`, `show_profiles.episode_count`, `show_profiles.audience_size`, `campaigns.scored_shows` (audienceSize, description, categories, image, demographics, sponsors), and `airchecks.transcript_text` where `provider` is `podscan`. Clearing them waits for a step Chris names.
- `createShow` in `lib/data/queries.ts` still fills `audience_purchase_power` from categories when the caller omits it. A new Podscan podcast is inserted without categories, so that helper stores the empty-category default. That file is outside this lane.
- IO generation still reads stored audience on `lib/pdf/io-generator.ts`, `app/api/campaigns/plan/generate-ios/route.ts`, and `app/api/campaigns/deals/route.ts`. Those files are outside this lane.
- `podscan_catalog` is the other lane's store and was not changed.

## OPEN-CATALOG1 (November 30, 2026)

### What was built

A local importer builds Taylslate's own show catalog from the Podcast Index public dump, each show's RSS feed, and targeted iTunes Lookup calls. Podscan is not an input. The default run prints filter counts and does not open the database. `--commit` writes only when `--confirm` equals the kept count.

Filters, counted once in this order: flagged duplicate, dead, not English, fewer than 10 episodes, newest episode older than 90 days, no categories. Text is stripped of U+0000 and lone surrogates. Logs are counts and fixed refusal lines. A line containing `@` is dropped.

RSS (`--rss`) fetches the show's own feed with concurrency 4, a 10 second timeout, and a refusal of private and loopback hosts. It stores the `itunes:owner` email, episodes per week over the last 90 days, and the last 20 episode titles and descriptions. Apple (`--apple`) looks up ids from the dump at about 20 requests per minute and stores only the returned `feedUrl`.

`estimateAudienceRange` returns `{ low, high, confidence }` or null. It is not wired into the UI or pricing. Audience columns on the new table stay null because there is no terms-compliant review count.

Migration `104_open_catalog.sql` is in the repo and is not applied. RLS is on. `service_role` has select, insert, update, and delete. `authenticated` and `anon` have none. No policy.

Data from Podcast Index (podcastindex.org). No screen was changed.

### Where

- `lib/catalog/**`
- `scripts/open-catalog/import.ts`
- `package.json` script `open-catalog:import` only
- `supabase/migrations/104_open_catalog.sql`
- `.gitignore` line `/.open-catalog/`
- `docs/OPEN_CATALOG.md`
- `docs/jobs/OPEN-CATALOG1.md`

`lib/stripe`, `lib/payouts`, `lib/billing`, `lib/airchecks`, `plans.ts`, `lib/discovery`, and the Podscan importer were not edited. No dependency was added. `node:sqlite` is the reader, and it is built into Node 22. No Vercel env change. The migration was not applied. The importer was not pointed at the live database.

### How to run

```
npm run open-catalog:import -- --dump /path/to/podcastindex_feeds.db
npm run open-catalog:import -- --dump /path/to/podcastindex_feeds.db --commit --confirm=<Kept count>
```

Apply 104 only after Chris names it, and before a commit. `--rss` and `--apple` are optional. Checkpoint files are in `.open-catalog/` (mode 0600).

### Tests

`npx tsc --noEmit` is clean.

`npx vitest run`: 514 files, 4111 passed, 41 skipped.

`npx eslint` on `lib/catalog` and `scripts/open-catalog/import.ts`: 0 errors.

`npx next build` compiled successfully and generated 149 pages.

A dry run of the public dump (archive member dated 2026-11-28) printed:

```
Scanned: 4773746
Kept: 233210
Dropped duplicate: 4803
Dropped dead: 0
Dropped not English: 2124867
Dropped episode count under 10: 1538092
Dropped newest episode older than 90 days: 870610
Dropped no categories: 2164
```

### Known gaps

- Migration 104 is not applied. A commit without it will fail at the database, and this lane did not run one.
- `public.show_contacts` is Podscan-specific, so owner email is on `open_catalog.owner_email`.
- Apple Lookup does not return a podcast rating count. Audience columns stay null.
- The published dump had `dead = 0` on every row in this file. The dead filter is still applied.
- `node:sqlite` prints an experimental warning. No package was added.

## INVOICE-TO1: lock the invoice recipient (2026-11-27)

### What was built

`POST /api/invoices/send` accepts only `invoice_id`. A body with `invoice` is 400. The route loads the invoice and the IO's deal id with the service role, then the deal. The caller must be the publisher side: `deal.agent_id` is the authenticated profile id, or the caller's show profile id is `deal.show_profile_id`. Missing and not-owned are the same 404. The recipient is `getAuthEmail` of the deal's agency, or the brand when there is no agency. The request, the stored `bill_to_email`, and the IO contact columns are not used. `recipientProfileId` is still passed into `resolveManagedDelivery`. The response does not include the address. `enforceIoSend` limits the route, fail-closed, at the IO send caps.

The invoices list sends a generated invoice by the id `POST /api/invoices/generate` already saved. The detail page already sent by id. Both screens show the bill-to address as "Sent through Taylslate". The name stays.

No migration. No live email. `lib/stripe`, `lib/payouts`, `lib/billing`, `lib/airchecks`, and `plans.ts` were not edited.

### Where

- `app/api/invoices/send/route.ts` and its test
- `lib/data/queries.ts` (`getInvoiceForDelivery` only)
- `app/(dashboard)/invoices/page.tsx` and `app/(dashboard)/invoices/[id]/page.tsx`, plus their new tests
- `docs/jobs/INVOICE-TO1.md`

### Tests

`npx tsc --noEmit` is clean.

`npx vitest run`: 502 files, 4068 passed, 41 skipped.

`npx eslint` on the changed TypeScript files: 0 errors.

`npx next build` compiled successfully and generated 149 pages.

No test sends real mail.

### Known gaps

- Invoice send shares the IO send rate-limit buckets (10 an hour, 30 a day). A separate bucket would edit `lib/security/rate-limit.ts`, which this job does not own.
- An admin who is not the publisher gets 404. Brand and agency parties can still open an invoice. Send returns 404 for them.
- `GET /api/invoices`, `GET /api/invoices/[id]`, and `POST /api/invoices/pdf` are unchanged. The GET payloads still include the stored `bill_to_email`. The PDF download route still accepts a client invoice. The dashboard does not render that address.
- `createInvoiceFromIO` still copies the editable IO contact columns into `bill_to_email`. Send ignores that column. `docs/EMAILS.md` still describes the old recipient.
- The from address on the invoice detail screen is unchanged.

## ERR-LEAK3: billing error text and invoice contact mask (2026-12-05)

### What was built

The 18 billing and payment routes that ERR-LEAK2 left still leaked `err.message` or a provider message. Each catch now logs the real message and returns a fixed sentence. Status codes are unchanged. A throw that is not an `Error` is logged as `Unknown error`.

`bill_to_email` is always `Sent through Taylslate` on `GET /api/invoices`, `GET` and `PATCH /api/invoices/[id]`, `POST /api/invoices/generate`, and the invoice passed into `generateInvoicePdf`. `from_email` stays only for an admin, the publisher (`agent_id` or the caller's show profile), or an unlocked Wave 12 brand. The invoice detail page already prints `invoice.from_email`, so it shows the masked value with no JSX change.

No migration. No live charge, webhook, or email. `lib/stripe`, `lib/payouts`, `lib/billing`, `lib/airchecks`, `plans.ts`, `lib/relay`, `lib/pdf`, and `lib/data/queries.ts` were not edited. `POST /api/invoices/send` was already clean and was not edited.

### Where

- The 18 route files listed in `docs/jobs/ERR-LEAK3.md`, plus their tests
- `lib/invoices/contact-mask.ts` and `lib/invoices/contact-mask.test.ts`
- `app/(dashboard)/invoices/[id]/page.test.tsx` (the page already rendered the API value)
- `docs/screenshots/ERR-LEAK3/`
- `docs/jobs/ERR-LEAK3.md`

### Tests

`npx tsc --noEmit --incremental false` is clean.

`npx vitest run --maxWorkers=4`: 543 files, 4326 passed, 41 skipped.

`npx eslint --max-warnings 0` on the changed TypeScript files: 0 errors, 0 warnings.

`npx next build` compiled successfully and generated 150 pages.

No test calls Stripe, DocuSign, or Resend.

### Known gaps

- Address lines on the invoice (`bill_to_address`, `from_address`) are still returned and printed on the PDF.
- `POST /api/invoices/pdf` still accepts a client-supplied invoice.
- The party lookup is one service-role embed, `deals!deal_id`. A failed embed becomes the fixed 500, not a revealed email.
- The card setup route still logs an 8-character prefix of the Stripe secret key. That line was already there.

## OPEN-CATALOG-CUTOVER

### What was built

Podcast discovery, plan show search, and podcast enrichment read `public.open_catalog` with the service role. `PODSCAN_LIVE=off`, or a missing `PODSCAN_API_KEY`, stops both Podscan clients. `OPEN_CATALOG_READ=off` stops the new reads. Unknown audience stays 0 or null. `owner_email` and `recent_episodes` are not selected.

Migration 104 is already applied (checked Dec 5, 2026, 0 rows before the Mac import). This lane did not write or apply a migration.

### Where

- `lib/podscan/enabled.ts`, `lib/catalog/flags.ts`, `lib/catalog/read.ts`, `lib/catalog/interest-categories.ts`
- `lib/discovery/open-catalog-discovery.ts`, `lib/discovery/discover-shows.ts`, `lib/discovery/format-discovered-show.ts`, `lib/discovery/direct-search.ts`
- `app/api/shows/[id]/enrich/route.ts`, `app/api/shows/enrich-batch/route.ts`
- Plan and discovery copy in `direct-show-search.tsx`, `media-plan-builder.tsx`, `discovery-list.tsx`
- `docs/jobs/OPEN-CATALOG-CUTOVER.md`, `docs/OPEN_CATALOG.md`, `docs/PODSCAN_DATA_POLICY.md`

### Tests

`npx tsc --noEmit --incremental false` is clean.

`npx vitest run --maxWorkers=4`: 535 files, 4298 passed, 41 skipped.

`npx eslint --max-warnings 0` on the changed TypeScript files: 0 errors.

`env -u PODSCAN_API_KEY npx next build` compiled successfully (Next.js 16.1.6, exit 0).

### Known gaps

- `lib/airchecks/podscan-transcript.ts` still reads `PODSCAN_API_KEY` and ignores `PODSCAN_LIVE`.
- Privacy and onboarding still say Podscan. Other lanes own those trees.
- The Podcast Index credit string is not on a screen yet.
- Migration 106 is live in production. The file is in the repo. This lane did not apply it.
- No live database write, no Vercel env change, no deploy.

## SOCIAL1

### What was built

Creators can store a handle and an https profile link on each sellable surface, including a new Facebook post type. Brands see those two fields only after both sides have signed, using the same visibility rule as the contact email. The show owner and an admin see them earlier. On a signed IO, the show side can save an https proof link on a social line. The brand sees that link. The link does not mark the line delivered and does not charge or pay out.

Migration 105 is already applied to prod (Dec 5, 2026, Chris's OK). This PR only adds the file. Merge needs no DB step. The app selects `handle` and `profile_url`. Those columns exist.

### Where

- `lib/shows/surfaces.ts`, `lib/shows/social-links.ts`, `lib/shows/surface-visibility.ts`
- `lib/data/show-surfaces.ts` and the two proof fields on `IOLineItem`
- `components/shows/SurfaceEditor.tsx`, `components/shows/SurfaceAddons.tsx`, `components/io/DeliveryProof.tsx`
- `app/api/deals/[id]/delivery-proof/route.ts`
- `docs/jobs/SOCIAL1.md`

### Tests

`npx tsc --noEmit --incremental false` is clean.

`npx vitest run --maxWorkers=4`: 556 files, 4421 passed, 41 skipped.

`npx eslint --max-warnings 0` on the changed TypeScript files: 0 errors.

`npx next build` compiled and generated 150 pages.

### Known gaps

- Settings writes the saved rows back into the editor, so a new surface keeps its id on the next save. Onboarding still has no id for a surface added in that session until reload.
- `plan/page.test.tsx` and `media-plan-builder.test.tsx` were updated so the suite still typechecks. They were not on the Owns list.

## AIRCHECK-PODSCAN1

### What was built

Admin and manual airchecks honor `podscanLiveEnabled()`. When `PODSCAN_LIVE=off`, or the key is missing or blank, `lookupPodscanTranscript` returns an empty hit and does not fetch. `transcribeIoLine` does not store provider `podscan` for a skipped or failed lookup. Saved errors use `No episode audio URL or transcription provider configured.` instead of a sentence that names the vendor or `AIRCHECK_TRANSCRIPTION_PROVIDER`.

When the episode audio URL is known, the manual path uses `selectTranscriptProvider`: Deepgram (`deepgram-nova-3`) when `DEEPGRAM_API_KEY` is set, otherwise Whisper (`openai-whisper`) before the existing shutdown date, otherwise the generic transcription endpoint. The cron cost cap is not applied on this path. A line that is already transcribed still returns with no network. This module still does not mark the line delivered and does not charge.

No migration. No UI change.

### Where

- `lib/airchecks/podscan-transcript.ts`
- `lib/airchecks/transcribe.ts`
- `lib/airchecks/transcribe.test.ts`
- `lib/airchecks/podscan-transcript.test.ts`
- `docs/jobs/AIRCHECK-PODSCAN1.md`

### Tests

`npx tsc --noEmit --incremental false` is clean.

`npx vitest run --maxWorkers=4`: 550 files, 4380 passed, 41 skipped.

`npx eslint --max-warnings 0` on the four changed TypeScript files: 0 errors, 0 warnings.

`npx next build` compiled successfully and generated 150 pages.

`env -u PODSCAN_API_KEY npx next build` compiled successfully (Next.js 16.1.6, exit 0).

Flag-off tests fail the run if a `podscan.fm` fetch is issued.

### Known gaps

- A live lookup still runs when the key is set and `PODSCAN_LIVE` is not `off`. It still sends `exclude_transcript=true` and still returns `transcript: null`.
- Deepgram or Whisper failure text can still name that provider. A saved error that contains `podscan` or `PODSCAN_API_KEY` is replaced with `Transcription failed.`
- The manual path does not apply the cron cost cap or time budget.

## OPEN-CATALOG-RSS-MEM

### What was built

`npm run open-catalog:import -- --rss` no longer calls `runOpenCatalog` or `fetchFeed`. The RSS phase reads each feed on the socket, stops at 5 MB compressed or 5 MB decoded, and does not concatenate the body. Concurrency stays 4. The per-feed timeout stays 10 seconds. Finished feeds are appended to `rss.jsonl` as they complete. A rerun skips those ids and prints `RSS skipped: N`. `--fresh` still clears the checkpoint first.

New summary lines: `RSS recorded: N` (every 1000), `RSS skipped: N`, and `Dropped feed too large: N`, plus the existing `RSS fetched`, `RSS failed`, and `RSS owner stored` lines.

`Kept` is still the filter kept count. `--confirm` must match that number. Dry run prints the filter counts and does not read the checkpoint. `--commit` streams the checkpoint through a temporary sqlite index and deletes that file afterward.

No migration. No live database write. `lib/catalog` was not edited. No new dependency.

### Where

- `scripts/open-catalog/import.ts`
- `scripts/open-catalog/rss-phase.ts`, `apple-phase.ts`, `commit-phase.ts`, `dump-log.ts`
- `scripts/open-catalog/rss-phase.test.ts`
- `docs/jobs/OPEN-CATALOG-RSS-MEM.md`

### How to run

Do not pass `--fresh` unless the checkpoint should be ignored. The crashed Mac run left no checkpoint.

```
npm run open-catalog:import -- --rss
npm run open-catalog:import
npm run open-catalog:import -- --commit --confirm=<Kept>
```

`Kept` is the dry-run `Kept: N` line. Add `--dump` when `.open-catalog/podcastindex_feeds.db` is not already there.

### Tests

`npx tsc --noEmit --incremental false` is clean.

`npx vitest run --maxWorkers=4`: 558 files, 4448 passed, 41 skipped.

`npx eslint --max-warnings 0` on `scripts/open-catalog/*.ts`: 0 errors, 0 warnings.

Local mock under `node --max-old-space-size=512`: 2000 feeds finished, peak RSS 50.7 MB. A 3000-feed run stopped with SIGINT at 259 checkpointed feeds (peak RSS 50.6 MB). The rerun printed `RSS skipped: 259`. No heap out of memory. No test calls the public network.

### Known gaps

- `lib/catalog/rss.ts` and `lib/catalog/run.ts` still have the old reader. Direct callers of `runOpenCatalog` are unchanged.
- Description text that starts after 8000 characters of markup inside one element is cut short.
- `dump.kept()` still materializes the kept-show list once. That list already fit before the crash. The feed phase does not keep bodies on top of it.

## SURFACES-ONBOARD-IDS

### What was built

Continue on the show onboarding surfaces step writes the rows from `PUT /api/show-surfaces` back into the draft. A surface added in that session keeps the server id, so a second Continue updates the row in place. This closes the onboarding id gap SOCIAL1 recorded.

A second Continue while that PUT is in flight does not start another request. A 200 whose `surfaces` value is missing or not an array does not throw and does not clear the drafts. The shell, the step copy, and the editor are unchanged.

No migration. The show-surfaces route was not edited.

### Where

- `app/onboarding/show/surfaces/surfaces-form.tsx`
- `app/onboarding/show/surfaces/surfaces-form.test.tsx`
- `docs/jobs/SURFACES-ONBOARD-IDS.md`
- `docs/jobs/SOCIAL1.md` (the onboarding id note only)

### Tests

`npx tsc --noEmit --incremental false` is clean.

`npx vitest run --maxWorkers=4`: 558 files, 4439 passed, 41 skipped.

`npx eslint --max-warnings 0` on the surfaces form and its test: 0 errors.

`npx next build` compiled successfully and generated 150 pages.

### Known gaps

- The surfaces step copy, layout, and classes are unchanged. Before and after screenshots match.
- The settings form still does not guard a missing `surfaces` array. This lane did not edit it.

## STYLE-EMAIL1

### What was built

Every Taylslate email that uses `lib/email/layout.ts` now uses Ink and Gold hexes: ink `#141c2b`, muted `#46526a`, hairline `#ddd8ce`, navy buttons `#1b2a4a` with cream text `#fbf7ee` and an 8px radius, a navy top bar, gold links `#8c6e1f`, and a white field. Headings and the wordmark use Georgia in place of Fraunces. Body copy stays on the system sans stack.

Copy, subjects, links, from, reply-to, and variables are unchanged. `lib/email/templates/outreach.ts` was not edited, so the reply-to override is the same. Auth template safety checks still require a white field and reject the paper hex. The apply script was not run. Hosted Supabase auth templates are unchanged until Chris says to push them.

No migration. No email was sent.

### Where

- `lib/email/layout.ts`
- `lib/email/layout.test.ts`, `lib/email/preview.test.ts`
- `lib/email/templates/auth.test.ts`, `login-otp.test.ts`, `outreach.test.ts`
- `docs/screenshots/STYLE-EMAIL1/`
- `docs/jobs/STYLE-EMAIL1.md`

### Tests

`npx tsc --noEmit --incremental false` is clean.

`npx vitest run --maxWorkers=4`: 559 files, 4453 passed, 41 skipped.

`npx eslint --max-warnings 0` on the six changed TypeScript files: 0 errors.

`npx next build` compiled successfully and generated 150 pages.

### Known gaps

- Checked-in `docs/email-previews/*.html` still show the old ink button. That directory was outside this lane.
- `docs/EMAILS.md`, `README.md`, and `STATUS.md` still describe a thin ink header.
- Invoice and IO table headers stay on ink, not navy.
- Auth HTML is in the repo only. It is not on the hosted Supabase project.

## OPEN-CATALOG-RSS-304

### What was built

An HTTP 304 from one feed no longer kills `npm run open-catalog:import -- --rss`. `responseFromIncoming` does not pass 304, or any other status the Fetch `Response` constructor rejects, into `new Response` with a body. 304 is checkpointed as not ok and counted in `RSS failed`. Status 0, 101, 103, and anything outside 200-599 take that same failed path. The next feed still runs.

Throws that used to escape the per-feed try/catch (response callback, bad headers, bad redirect targets, redirect loops, stream and inflate errors, abort and socket handlers) are caught. The feed counts as `RSS failed` and the pool continues. Timeouts, 5xx, and 429 stay retries and are not checkpointed.

While the RSS phase is running, `uncaughtException` and `unhandledRejection` are a last resort. Tied to the feed in flight: log `RSS feed error`, checkpoint that feed as not ok, keep going. Otherwise: log `RSS fatal`, fsync `rss.jsonl`, exit non-zero. The log lines are fixed text.

If `appendRss` throws, the run takes that fatal path and does not exit 0. 500 retries in a row, with no recorded feed between them, do the same. A 5xx or 429 stays a retry and is not checkpointed.

No migration. No live database write. No new dependency. `--fresh` is unchanged and must not be used on the founder's rerun.

### Where

- `scripts/open-catalog/rss-phase.ts`
- `scripts/open-catalog/rss-phase.test.ts`
- `docs/jobs/OPEN-CATALOG-RSS-304.md`

### How to run

Do not pass `--fresh`. The checkpoint at 152,179 feeds is kept. The 304 feed is recorded as failed, then the import continues.

```
npm run open-catalog:import -- --rss
```

Add `--dump` only when `.open-catalog/podcastindex_feeds.db` is not already there. Dry run and `--commit --confirm=<Kept>` are unchanged. `Kept` is still the filter kept count.

### Tests

`npx tsc --noEmit --incremental false` is clean.

`npx vitest run --maxWorkers=4`: 559 files, 4468 passed, 41 skipped. This count is after merging `c6c830a`.

`npx eslint --max-warnings 0` on `scripts/open-catalog/rss-phase.ts` and `scripts/open-catalog/rss-phase.test.ts`: 0 errors, 0 warnings.

Local mock under `node --max-old-space-size=128`: 80 feeds, two real HTTP 304 responses and one status 0, exit 0. `RSS failed: 3`. The feeds after each 304 were checkpointed ok. Peak RSS (VmHWM) 113204 kB. No public network calls. No heap out of memory.

### Known gaps

- `lib/catalog/rss.ts` `fetchFeed` still uses the old reader. The npm script does not call it.
- A 304 is stored as not ok, so a later run does not fetch it again.
- A process fault that cannot be tied to one feed still exits non-zero after the checkpoint is flushed.
- A checkpoint write error and a streak of 500 retries also exit non-zero. A 5xx or 429 is still fetched again on the next run.

## STYLE-ONBOARD1

### What was built

Brand and show onboarding, including the role picker, use the signed-in Ink and Gold shell. The layout is `brand-app` on the canvas, with Fraunces and Figtree, a white header, and a Fraunces wordmark. `onboarding-flow` stays so the focus rings keep working. Each step sits on a white card. Primary actions and selected choices are navy. Unselected choices are white with a hairline. Progress marks are gold. Fields are white with a hairline and a navy focus border.

Copy is unchanged. One existing apostrophe in the geography empty state is escaped so the changed file lints. The sentence still reads the same. No migration.

### Where

- `app/onboarding/layout.tsx`, `page.tsx`, `ink-gold.test.tsx`
- `app/onboarding/brand/**` and `app/onboarding/show/**` except `app/onboarding/show/surfaces/**`
- `docs/jobs/STYLE-ONBOARD1.md`
- `docs/screenshots/STYLE-ONBOARD1/`

### Tests

`npx tsc --noEmit --incremental false` is clean.

`npx vitest run --maxWorkers=4`: 560 files, 4454 passed, 41 skipped.

`npx eslint --max-warnings 0` on the changed TypeScript files: 0 errors.

`npx next build` compiled successfully and generated 150 pages.

### Known gaps

- Existing em dashes in onboarding copy were left for the copy pass, including `app/onboarding/show/welcome/welcome-form.tsx`.
- `app/onboarding/show/surfaces/**` was not edited. That step uses the shared show shell, so it gets the card, the navy continue button, and the gold progress mark.
- No migration. Do not merge. Skeen reviews.

## RELAY-SOCIAL1

### What was built

While a thread is locked, `stripContactDetails` replaces social profile links and bare `@handle` mentions with `[contact removed]`. Plain text, HTML, and the subject already go through this function, so the same pass covers all three. An unlocked thread is unchanged.

The host list is `SOCIAL_PROFILE_HOSTS`, including `instagr.am`, `fb.me`, `threads.com`, `bsky.app`, and `onlyfans.com`. A link matches with or without a scheme, and with up to three labels in front (`www`, `m`, `mobile`, `vm`, `web`). `youtube.com` counts only for `/@handle`, `/c/`, `/channel/`, and `/user/`, including `m.youtube.com`. A `substack.com` newsletter subdomain counts, including with no extra path. `linkedin.com` counts for any path, including a country subdomain. A profile also matches after `:`, `,`, `|`, `[`, `{`, `;`, or `=`, so `see:instagram.com/xy` is removed. A bare handle is an `@` plus at least two characters from letters, digits, `_`, and `.`, and it is left alone when it is part of an email. `@ 3pm`, `@3pm`, `@10am`, `@10:30pm`, `@noon`, and `@midnight` stay. `@100k` and `@2x` stay.

No migration. No other relay file was edited.

### Where

- `lib/relay/strip-contacts.ts`
- `lib/relay/strip-contacts.test.ts`

### Tests

`npx tsc --noEmit --incremental false` is clean.

`npx vitest run --maxWorkers=4`: 560 files, 4629 passed, 41 skipped.

`npx eslint --max-warnings 0` on `lib/relay/strip-contacts.ts` and `lib/relay/strip-contacts.test.ts`: 0 errors, 0 warnings.

### Known gaps

- `youtube.com/watch` stays, including `m.youtube.com/watch`. `youtu.be/<id>` is removed.
- A fourth subdomain label stays. A host glued onto letters stays, such as `notinstagram.com`.
- `www.substack.com` stays. A dotted handle after a word, such as `is @tayl.slate`, is removed by the existing email pass as one token.
- The subject is still stripped when the thread is unlocked, because `cleanSubject` always calls this function locked. That is the same rule already used for an email in the subject.

## LG2-FILL

### What was built

Filled the locked company details on `/privacy` and `/terms`, then replaced the leftover counsel questions with finished clauses. The pages name Taylslate LLC, a California limited liability company, at 30 E Broadway, Suite 203 #1340, Salt Lake City, UT 84111. Privacy and legal contact are hello@taylslate.com, each a mailto link. Governing law is Utah. Venue is the state and federal courts located in Salt Lake County, Utah. Both pages say effective date December 3, 2026.

The counsel markers are gone. `LEGAL_DRAFT_BANNER` is gone. `CONSENT_LINE` and `DataUseCopy` are unchanged. `/privacy` and `/terms` are indexable and use `tone="ink-gold"`. Current `main` was merged into this branch with a merge commit.

### Where

- `app/privacy/page.tsx`
- `app/privacy/page.test.tsx`
- `app/terms/page.tsx`
- `app/terms/page.test.tsx`
- `lib/learning/pooled-deal-priors.test.ts` (the terms-page color guard treated suite `#1340` as a hex color)
- `docs/SENIOR_DEV_HANDOFF.md`

### Tests

`npx tsc --noEmit --incremental false` is clean.

`npx eslint --max-warnings 0` on the changed TypeScript files: 0 errors, 0 warnings.

`npx vitest run --maxWorkers=4`: 560 files, 4631 passed, 41 skipped.

`npx next build` compiled and generated 150 pages. `/privacy` and `/terms` are static.

`app/privacy/page.tsx` and `app/terms/page.tsx` no longer contain counsel markers, the word draft, or an open question.

Signed-out screenshots of both Contact sections. No cookies. Both pages returned 200 and stayed on `/privacy` and `/terms`.

### Known gaps

- The leftover counsel questions are now finished clauses. No `CONFIRM` markers, no draft wording, and no open questions remain on `/privacy` or `/terms`.
- Venue stays the state and federal courts located in Salt Lake County, Utah.
- Payments links to `/#pricing`. There is no `/pricing` route, and the pages do not print prices.
- `LEGAL_DRAFT_BANNER` is gone. `LegalDocument` is used only by `/privacy` and `/terms`, with `tone="ink-gold"`. Auth and signup are untouched.
- `/privacy` and `/terms` are indexable. Their descriptions no longer say draft.
- This PR does not merge. Skeen reviews. Chris merges. Merging is publishing.
- Run 4: live discovery can store public YouTube channel rows while `YOUTUBE_BULK_DISCOVERY` is off, so the 30-day library sweep in the refresh cron runs in that case too. Sign-in copy includes a password. Deepgram and OpenAI Whisper are named as transcription processors.

## PAY-LOCK2: migration 107 applied (2026-12-05)

Migration `107_lock_io_line_verified.sql` was applied to production on 2026-12-05. Postcheck: `authenticated` column UPDATE on `io_line_items` is 22 columns and does not include `verified`. Trigger `io_line_items_lock_verified` is present and enabled.

Do not re-apply migration 085 after 107. 085's grant list still names `verified` and would put that column UPDATE back on `authenticated`.

`deliverAndChargeLine` remains the service-role writer that sets `verified` and charges. The IO route and the legacy IO form do not write it.

## AI-HONEST1

Tay stays able to look things up and propose. It no longer presents a placeholder, a guess, or a source outage as a fact. When it lacks data, the copy says so.

No migration. No live database change. A measured audience-fit score of exactly 50 cannot be told apart from the old neutral placeholder, because `conviction_scores` does not store a degraded flag. The score tool treats 50 and null as unmeasured. A real score other than 50 still comes through. Internal ranking still uses the neutral 50 inside the composite. New discovery runs persist null for a degraded audience fit.

Left for later: fuzzy matching for transcript brand detection in `lib/airchecks/match.ts`, and live model evals.

### Where

- Audience: `lib/scoring/conviction.ts` (internal 50 stays), `lib/discovery/conviction-discovery.ts` (persist null when degraded), `lib/api/v1/serializers.ts` and `lib/shows/public-fields.ts` (audience_size, audience_low, and audience_high are always null, with audience_unmeasured true), `lib/prompts/command-agent.md`
- Discovery outage: `app/(dashboard)/campaigns/[id]/conviction-discovery-view.tsx`
- Thin pages and price: `lib/brief/page-text.ts`, `app/api/campaigns/[id]/derive-product/route.ts`, `lib/prompts/derive-product.md`
- Analogs: `lib/discovery/cited-analogs.ts`, `app/api/campaigns/[id]/interpret/route.ts`, `lib/prompts/interpret-brief.md`
- IO PDF: `lib/prompts/io-extraction.ts`, `lib/validation/io-validation.ts`, `components/io/IOPreview.tsx`, `app/api/deals/import/route.ts`
- Auth: `app/api/deals/import/route.ts` (PDF path), `app/api/campaigns/outreach/generate/route.ts` (still used by the campaign detail page; not removed)
- Pitches: `lib/prompts/outreach-pitch.ts`, `app/api/outreach/draft/route.ts`, `components/outreach/ComposerModal.tsx`
- Tay memory and truncation: `lib/command-agent/run.ts`, `lib/command-agent/tool-summary.ts`, `lib/command-agent/tools.ts`
- Untrusted catalog text: `lib/llm/untrusted.ts`, plus the prompt and builder sites listed in the PR

Review follow-up: refine and add-ring filter cited brands against the pattern library before save. Tay's replayed tool summary is wrapped as untrusted data. Import auth runs before the body is read. Outreach generation has a per-user hourly limit. Manual IO preview does not say the defaults were missing from a PDF. A later pass also leaves guaranteed downloads blank on a new deal, hides YouTube subscriber, video, and view counts, and nulls the public audience range.

## STYLE-AUTH1

### What shipped

Login, brand sign-up, show sign-up, forgot password, reset password, and `/auth/magic` use the signed-in Ink and Gold shell. `AuthShell` passes `tone="ink-gold"` and puts `brand-app` plus the Fraunces and Figtree variables on the marketing wrapper. The form is a white card on the canvas. Primary actions are navy. Secondary actions are white with a hairline. Inputs are white with a navy focus border. Copy, form actions, redirects, and Turnstile behavior are unchanged. No migration.

`/login/show` still redirects to `/login`. The field class strings are copied in `show-email-code.tsx` so the pitch page does not import `next/font` under Vitest.

### Where

- `components/auth/auth-shell.tsx`
- `components/auth/show-email-code.tsx` and its test
- `app/(auth)/login/page.tsx`, `signup/page.tsx`, `signup/show/page.tsx`, `forgot-password/page.tsx`, `reset-password/page.tsx`, `reset-password/reset-password-form.tsx`, and their tests
- `app/auth/magic/page.tsx` and `page.test.tsx`
- `docs/jobs/STYLE-AUTH1.md`
- `docs/screenshots/STYLE-AUTH1/`

### Tests

`npx tsc --noEmit --incremental false` is clean.

`npx vitest run --maxWorkers=4`: see the CI check on the STYLE-AUTH1 PR (#143).

`npx eslint --max-warnings 0` on the changed TypeScript files: 0 errors.

`npx next build` compiled and generated 150 pages.

### Known gaps

- Field classes are duplicated in `show-email-code.tsx`. A shared module would be a new file.
- `/login/show` has no UI of its own.
- The Turnstile wrapper has no palette classes and was not edited.

## REDIRECT1

### What shipped

One client-safe helper, `lib/auth/safe-redirect.ts`, accepts only a same-origin relative path. `safeRedirectPath` returns the caller's fallback when the value is unsafe. `safeRedirectPathOrNull` returns null. The fallback argument is checked too. An unsafe fallback becomes `/dashboard`.

Rules, in order: the value must be a non-empty string with no leading or trailing whitespace. Control characters, backslashes, Unicode spaces, and invisible characters are rejected. The value must start with a single slash. Percent-decoding runs up to three times, and each decoded form is checked again. The value is resolved with `URL`. The pathname, search, and hash are checked again, resolved again, and kept only when that second form is the same string on the same origin. That second pass is what rejects a dot-segment input whose parsed pathname is protocol-relative.

The three existing guards are thin wrappers. `safeNextPath` still falls back to `/onboarding` and still keeps the hash. `safeLoginNext` still falls back to `/dashboard` and still keeps the hash. `sanitizeReturnPath` still returns null on failure and still drops the hash.

### Dot-segment bypass

On main `12e54a3`, `/..//evil.example` passed all three guards. `URL` resolved it to a same-origin URL and returned a pathname of `//evil.example`. The same happened for `/%2e%2e//evil.example`, `/.%2e//evil.example`, `/x/..//evil.example`, and `/../\evil.example`. Concatenating that pathname after an origin string stayed on our host. `router.push`, `window.location.assign`, and `new URL(value, origin)` treated it as protocol-relative.

That output reached every caller of the three guards: the auth callback (magic link, email confirm, recovery, invite), `/login/show`, both login OTP routes, the onboarding return cookie (magic landing and code verify), and `/api/show-profile/complete`. It also reached the browser sinks that navigate to those results: login, show sign-up, the pitch page, and show onboarding summary.

### Call sites

Unsafe before this change:

- `app/(auth)/login/page.tsx:63` password submit. Raw `next` query. Now `safeRedirectPath`, fallback `/dashboard`, then `router.push`.
- `app/(auth)/login/page.tsx:83` code login. The verify result is checked again with fallback `/dashboard` before `router.push`.
- `components/auth/show-email-code.tsx:156` checks the verify `next` before `onVerified`. A missing `next` still becomes `/dashboard`. An unsafe `next` uses the caller's `nextPath` when that path is safe, otherwise `/dashboard`. Show sign-up and the pitch page pass `/onboarding/show`, so an unsafe response stays on show onboarding. The page sinks check again.
- `app/api/view-mode/clear/route.ts:14` replaces the `startsWith("/")` check. Fallback `/dashboard`. The cookie delete and `new URL(next, url.origin)` redirect stay.

Already behind a guard, now behind the shared helper because the guard delegates:

- `app/(auth)/callback/route.ts:24` `safeNextPath`. Used at line 33. Redirects at lines 56 and 62.
- `lib/auth/login-magic.ts:30` `safeLoginNext`.
- `lib/auth/onboarding-return.ts:31` `sanitizeReturnPath`.
- `app/(auth)/login/show/page.tsx:13`.
- `app/api/auth/login/otp/route.ts:209`.
- `app/api/auth/login/otp/verify/route.ts:91`, `103`, and `263`.
- `app/api/auth/magic/route.ts:144`.
- `app/api/show-profile/complete/route.ts:58`.

Browser sinks, checked again immediately before navigation:

- `app/(auth)/signup/show/page.tsx:53` `router.push`, fallback `/onboarding/show`.
- `app/outreach/[token]/pitch-client.tsx:327` `window.location.assign`, fallback `/onboarding/show`. Hard navigation kept.
- `app/onboarding/show/summary/summary-client.tsx:110`. If `redirect_to` is present and safe, hard navigation stays. If it is unsafe, the code falls through to `router.push("/settings/ownership")` at line 118.

### Preserved fallbacks

Login and view-mode clear: `/dashboard`. Callback: `/onboarding`. Show sign-up and pitch: `/onboarding/show`. Summary, when the return path is missing or unsafe: `/settings/ownership`. Hard versus soft navigation is unchanged. Copy, form actions, Turnstile, OTP limits, session handling, and the recovery cookie are unchanged.

### Docs

`CLAUDE.md` Design System lines 118-125 now name Ink & Gold `.brand-app` as the current lock (canvas `#f6f5f2`, white cards, ink `#141c2b`, navy `#1b2a4a` buttons, gold `#8c6e1f` marks). The `:root` paper, ink, and copper values are described as the earlier palette. No CSS change.

The hardcoded vitest counts in `docs/jobs/STYLE-AUTH1.md:47` and in the STYLE-AUTH1 section of this file (the tests line) now point at the CI check on PR #143. That tests line is the one append-only exception in this file. No earlier section was edited.

### Follow-ups

Grep after the change found navigations the inventory did not name. They were left alone because this lane's file list does not include them. Constant destinations: settings billing, shows, campaigns, dashboard, and CRM `redirect("/login")` or `redirect("/dashboard")` calls, plus `components/marketing/audience-toggle.tsx` (`/` or `/for-shows` only). `app/api/youtube/connect/route.ts` redirects to Google's authorize URL on purpose. `app/(dashboard)/campaigns/generated/page.tsx` does `router.replace` to `/campaigns/` plus an id read from localStorage. An id of dot segments could normalize to a protocol-relative path. Not changed here.

No migration. No env change. `PODSCAN_LIVE` was not touched. `scripts/apply-auth-email-templates.ts` was not run.

## NOAUD1

Brand-facing audience numbers now go through `lib/shows/audience-visibility.ts`. With `BRAND_AUDIENCE_RANGE_ENABLED` false, a brand gets null size and range fields and `audience_unmeasured: true`. A show owner, an approved roster agent, and an internal admin still see the stored numbers. A brand with a deal on the show does not.

The later switch is `brandMayViewRange`. It returns true only when the flag is on and the show is both `claimed` and `ownerEntered`. That path keeps the low and high bounds and still nulls the exact size. No caller passes those flags yet. No column exists. Turn it on later by setting the flag and passing the two booleans from the claim record. Do not send `audience_size` to a brand.

`deals/new` flat-rate summary already shows Rate per episode and Total net when the flat rate is typed and Guaranteed Downloads is empty. The page was not changed. The form still requires Guaranteed Downloads (min 100) and `lib/deals/create-input.ts` still rejects a value below 1. `deals.guaranteed_downloads` is NOT NULL. Leaving that gate is a decision for Chris.

Media plan, discovery list, and legacy campaign detail still compute spot price, line total, blended CPM, and per-episode dollars from audience props. Those screens hide the counts. The numbers remain in the client props for that math.

## PODSCAN-CLEAN

The live Podscan path is removed. The app makes no request to podscan.fm whether or not `PODSCAN_API_KEY` or `PODSCAN_LIVE` is set. Behavior matches main with the key absent. No new lookup was added. Stored columns and rows stay. No migration was written or applied. No env or Vercel change was made.

### What changed

- Discovery (`lib/discovery/discover-shows.ts`) no longer calls Podscan. Open catalog and YouTube stay. `sources.podscan` stays on `DiscoveryResult` and is always 0, because the route and tests still read that key.
- Plan show search drops the Podscan name search and the live add fetch. `podscanAvailable` is `openCatalog.ok`. A `podscan:` add key still parses and returns 404 `SHOW_NOT_FOUND`.
- Enrich routes go to the open catalog, then the existing Rephonic stub. Enrich-batch still labels a miss `no_podscan_key`.
- Show onboarding lookup returns `{ found: false }` after the same auth and body checks. Open catalog is not wired in.
- `resolveAudienceSize` returns claimed, then owned non-Podscan, else null. It does not fetch. `clearLivePodscanCache` remains an empty function so existing callers still import. The cache is gone.
- Demographics hydration pass 2 is gone. Pass 1 (slug lookup and ownership stamping) is unchanged. Unhydrated candidates stay neutral degraded.
- Airchecks no longer call the enclosure lookup. Episode audio still comes from the line and the RSS feed, then Deepgram or Whisper. Saved errors that mention podscan are still redacted.
- `lib/scoring/index.ts` had no importer. It is archived with the Podscan client modules.
- Privacy, onboarding confirm, onboarding audience, and plan search copy match the job strings. The claim-your-show paragraph is unchanged.
- `.env.example` no longer names `PODSCAN_LIVE`. `TECHNICAL_SPEC.md` no longer lists `PODSCAN_API_KEY`. `docs/PODSCAN_DATA_POLICY.md` has a dated note at the top. The history under it is unchanged. `CLAUDE.md` and `AGENTS.md` now say the catalog is `open_catalog` (Podcast Index) and the live Podscan code is archived.

### Archive

`archive/podscan/`. Entry scripts: `scripts/podscan-import.ts`, `scripts/seed-from-podscan.ts`, `scripts/backfill-show-demographics.ts`, `scripts/backfill-show-sponsors.ts`, `scripts/verify-podscan-email-fill.ts`. Each starts with `import "../guard"`. `archive/podscan/guard.ts` prints `This Podscan script is archived and does not run.` and exits 1 before later imports are evaluated. `archive/` is excluded from `tsconfig.json` and vitest. `podscan:import` is removed from `package.json`. `open-catalog:import` stays.

`lib/podscan-import/feed.ts` and `feed.test.ts` stay. `lib/podscan-import/exposure.test.ts` stays and allows `archive/podscan/`. No other `lib/podscan-import` module is imported by runtime or by the open catalog importer.

### No non-Podscan source

- Onboarding URL lookup. The route returns `{ found: false }`.
- Live audience for an unclaimed show that has no owned non-Podscan measurement. `resolveAudienceSize` returns null.
- Demographics hydration pass 2. Candidates stay unhydrated.

### Inventory

Decision per file from `rg -il podscan` on the base, outside migrations:

| Group | Decision | Files |
| --- | --- | --- |
| A switch | Edited. The live switch is gone. | `lib/podscan/enabled.ts`, `enabled.test.ts` |
| B clients | Archived. Types that make no request stay in `lib/podscan/types.ts` and `lib/podscan/index.ts`. | `lib/podscan/client.ts`, `search.ts`, `lookup.ts`, `analysis.ts`, `brand-safety.ts`, `category-leaders.ts`, `demographics.ts`, `discover.ts`, `engagement.ts`, `rankings.ts`, `lib/enrichment/podscan.ts`, `podscan-match.ts`, and their tests |
| C live callers | Edited. Podscan branches removed. | `lib/discovery/discover-shows.ts`, `direct-search.ts`, `hydrate-demographics.ts`, `format-discovered-show.ts`, `lib/podscan/live.ts`, `lib/airchecks/transcribe.ts`, show-search routes, enrich routes, `app/api/show-profile/lookup/route.ts`, and their tests |
| C dead scorer | Archived. Nothing imported it. | `lib/scoring/index.ts` |
| C aircheck lookup | Archived. | `lib/airchecks/podscan-transcript.ts` and its test |
| D open catalog | Kept. Not edited. | `lib/catalog/read.ts`, `lib/discovery/open-catalog-discovery.ts` |
| E scripts | Archived, with the guard. | `scripts/podscan-import.ts`, `seed-from-podscan.ts`, `backfill-show-demographics.ts`, `backfill-show-sponsors.ts`, `verify-podscan-email-fill.ts`, and `lib/podscan-import/*` except `feed.ts`, `feed.test.ts`, and `exposure.test.ts` |
| E feed | Kept in place. | `lib/podscan-import/feed.ts` |
| F crons | Not edited. `vercel.json` untouched. | none of the 8 crons is Podscan-specific |
| G stored ids | Kept. Not edited. | `lib/ownership/edit-rights.ts`, `lib/ownership/persist.ts`, `lib/relay/recipient.ts`, `lib/data/show-surfaces.ts`, `lib/shows/surfaces.ts`, `lib/shows/profile-podscan.ts`, and the other readers of `podscan_id` |
| H copy | Edited. | `app/privacy/page.tsx`, `page.test.tsx`, `confirm-form.tsx`, `audience-form.tsx`, `direct-show-search.tsx`, `direct-show-search.test.tsx` |
| I env and docs | Edited only where the job names. | `.env.example`, `docs/PODSCAN_DATA_POLICY.md`, `CLAUDE.md`, `AGENTS.md`, `TECHNICAL_SPEC.md`, `docs/SENIOR_DEV_HANDOFF.md`, `docs/jobs/PODSCAN-CLEAN.md` |
| I historical | Kept as written. | `STATUS.md`, `PRODUCT_BACKLOG.md`, `docs/WAVE_HISTORY.md`, `docs/architecture-logs/*`, `docs/jobs/*` other than this file, `docs/podscan-api.md`, `company-brain/*` |
| migrations | Not edited. | every `supabase/migrations` hit |

Remaining `rg -il podscan` hits under `app`, `lib`, `components`, and `scripts` (tests excluded) are stored column or id names (`podscan_id`, source `"podscan"`, `data_sources`), comments, the `podscanEstimate` prop, the `podscanAvailable` response field, `sources.podscan` always 0, type names in `lib/podscan/types.ts`, and `lib/youtube/contact.ts` importing `lib/podscan-import/feed.ts`. `rg` for `podscan.fm` and for `PODSCAN_API_KEY|PODSCAN_LIVE|podscanLiveEnabled|getPodscanClient` in those trees, tests excluded, prints nothing.

### Reference behavior

Main with the key absent: discovery uses the open catalog and YouTube, plan search uses the shows table and the open catalog, enrich uses the open catalog then Rephonic, onboarding lookup returns found false, audience pricing uses claimed then owned non-Podscan else null, airchecks transcribe from the line or RSS.

### Copy

- Privacy service providers: the Podscan line is removed.
- Privacy show-owners paragraph is the new collected-earlier text.
- Claim-your-show sentences stay verbatim, including "Discovery does not load it."
- Confirm: the number stays, without " (Podscan estimate)".
- Audience: "Estimate:" and "Use your own number if you have it. It's more accurate."
- Plan search: no "From Podscan" and no " est." suffix. No row is emitted with origin `podscan`.

### Tests

`npx tsc --noEmit --incremental false` is clean.

`npx vitest run --maxWorkers=4`: 553 files, 4562 passed, 41 skipped. Archived Podscan tests are excluded with `archive/`.

`npx eslint --max-warnings 0` on the changed, moved, and new TypeScript files, including `archive/podscan`: 0 errors.

`env -u PODSCAN_API_KEY -u PODSCAN_LIVE npx next build` compiled and generated 150 pages.

### Screenshots

`docs/screenshots/PODSCAN-CLEAN/`. Privacy before and after are `/privacy`. Onboarding and plan search before and after are the real components. Discovery before and after are the real discovery view with an empty ring fixture. That view file was not edited, so the two shots match.

### Chris's manual steps

Not done by this change:

1. After this merges and deploys, turn off `PODSCAN_LIVE` in Vercel and redeploy.
2. Delete `PODSCAN_API_KEY` in Vercel (all environments) and in local `.env.local`.
3. Cancel Podscan before Dec 23, 2026.

## ADTYPES1

Deals gained `ad_type`: `host_read` (default), `package`, and `impression`. Impression is built and switched off. Nothing in the UI or the create body can set it. `deliverAndChargeLine` returns 409 before writing `verified`, and `chargeForEpisode` throws `ChargeAdTypeNotEnabledError` before Stripe or a payments write. A null `ad_type` is treated as the column default, host read, so a row that does not carry the field still charges.

A package is N flat-rate lines. `splitPackageCents` puts `floor(P / N)` cents on each line and the leftover cents on the last line. The sum equals P. Reads are capped at 104, a chosen cap, and each line must be at least 50 cents. The package price is the IO gross. The show is paid that line rate. The unchanged charge loop adds the platform fee on top of each line, so the fee on the lines can differ from a fee on the package total by a cent. Unverified lines are not charged.

`ad_type` is not on the migration 085 INSERT list, not in `DEAL_UPDATE_KEYS`, and not in the deal PATCH allowlist. `POST /api/deals` inserts without it, then `setDealAdType` writes it with the service role. The private trigger forces authenticated and anon inserts to `host_read` and raises `check_violation` for every role, including service_role, once an IO is sent, a DocuSign envelope exists, or the deal is not `planning`.

Migration **108 is written and not applied**. Chris names and applies it. Do not re-apply 085. `brand_statement_sends` is the statement email ledger (service_role only, RLS on, no policy). `profiles.brand_statement_opt_out_at` is not client-writable. Profiles still has table UPDATE from migration 020, so a column revoke is not enough. A private trigger keeps the stored value for authenticated and anon.

The legacy package IO page (`/deals/[id]/io`, no outreach) has the Send via DocuSign button Chris chose. The second signer is the verified owner: `shows.ownership_status` is verified and a `show_ownership_proofs` row is verified. With no verified owner the button is disabled and says to send the IO by email. Send via Email is unchanged. The show signs from DocuSign's own email. Embedded show signing is not used. Host-read legacy deals do not show the button. Outreach deals stay on the existing send route.

The monthly statement email runs at 13:00 UTC on days 1, 2, and 3 (`0 13 1-3 * *`), for the previous UTC month. `brand_statement_sends` claims before send. A unique `(profile_id, period)` makes a repeat a 23505. A failed row is claimed again and retried. Zero-read brands and opted-out brands are skipped and get no row. Only payments with status `succeeded` are counted. The message links to `/statements?month=YYYY-MM`. One-click unsubscribe from the email is a follow-up. It needs its own token secret, and this job cannot add a Vercel env var. Opt-out is the signed-in button on the statement page.

Follow-ups: a package IO edit flow beyond the price lock, a PDF of the statement, and ACH or bank debit above a spend threshold.

### Files

- `supabase/migrations/108_deals_ad_type.sql` and its PGlite test
- `lib/deals/ad-type.ts`, `lib/deals/package-lines.ts`, `lib/statements/monthly.ts`
- `lib/pdf/io-terms.ts`, `lib/pdf/io-pdf.ts`, `lib/pdf/io-generator.ts`
- `app/api/deals/[id]/io/docusign/route.ts`
- `app/(dashboard)/statements/page.tsx`, `app/api/statements/route.ts`, `app/api/statements/opt-out/route.ts`
- `lib/email/templates/monthly-statement.ts`, `app/api/cron/monthly-statements/route.ts`
- `docs/jobs/ADTYPES1.md`

## ADTYPES1 review

A DocuSign failure after `persistIoForDeal` used to leave the deal-numbered IO `sent` with no envelope, and the next press returned 409. If that IO has no verified lines and no payments, the route sets it back to draft before the sent check and again when envelope creation throws, so the retry can persist and send. After the package IO is persisted, any other draft on the same deal is deleted, including one a page load recreated in between. A legacy draft whose dates or payment terms differ from the rebuilt package is not deleted. The route returns 409 and tells the brand to send by email or clear the edits. A deal read that fails for a reason other than a missing `ad_type` column still fails closed.

## ADTYPES1 post dates

Package drafts from IO generate and the package DocuSign document both use `cadenceSpacedPostDates` (start plus i times the cadence, no squeeze into the flight). The edit check compares a legacy draft to that same list. `derivePostDates` still squeezes host-read flights. A payment on the draft's own lines blocks the delete. An IO with `signed_at` set is not rolled back to draft.

## PODSCAN-PURGE (2026-12-08)

### What was built

Podscan is removed from the live app. `archive/podscan`, `lib/podscan`, and `docs/podscan-api.md` are deleted. The RSS owner-email helper moved from `lib/podscan-import/feed.ts` to `lib/owner-email/feed.ts`. Discovery, outreach, and show reads no longer select `podscan_id`. IO and deal prices use a rate and an audience the show or an operator entered, or a YouTube measurement. A discovery band is not a price. Empty audience copy on the discovery list, media plan, and conviction view is "Downloads not shared yet". Brand viewers still do not see audience numbers, so a "from the show" tag was not added. The onboarding audience step no longer prints an estimate. The privacy page says the company no longer uses Podscan.

Migration `supabase/migrations/109_podscan_purge.sql` is written and not applied. It backfills one outreach, clears derived audience and tier CPM keys on unclaimed discovery rows, drops `podscan` from `data_sources`, narrows `private.show_edit_grant` to `apple_rss`, drops `podscan_catalog` and every `podscan_id` column, and adds `show_contacts_show_source_email_key`.

### Where

- `lib/discovery/plan-audience.ts` (`showProvidedAudience`, `storedAudience`)
- `lib/pdf/io-generator.ts`, `app/api/campaigns/plan/generate-ios/route.ts`, `app/api/campaigns/deals/route.ts`
- `lib/ownership/edit-rights.ts`, `lib/ownership/persist.ts`
- `supabase/migrations/109_podscan_purge.sql`
- `docs/PODSCAN_DATA_POLICY.md`, `docs/jobs/PODSCAN-PURGE.md`

### Tests

`supabase/migrations/109_podscan_purge.test.ts` runs in PGlite. It checks the seed row, a flat rate that survives a CPM key removal, a claimed row, a second run that changes nothing, and that anon and authenticated gain no privilege. Ownership tests check a retired contact source grants nothing.

### Known gaps

Migration 109 is not applied. Apple and Spotify rating estimates are not built. Descriptions, images, categories, network, and contact fields on the cleared rows are left in place. The historical migration 102 fixture still creates the old column so that file's grant can run. Brand screens do not render a show-provided audience number today, so there is no "from the show" tag.

## Docs sweep: Podscan references (2026-12-09)

This note records a documentation sweep. No code, tests, migrations, SQL, config, or styles were changed.

Podscan was cancelled. PR #163 (`f76b4527902351ac195afa1419f69bee868d2a5a`) removed the Podscan code. Migration 109 is applied in production. It dropped `public.podscan_catalog` and every `podscan_id` column (`shows`, `show_profiles`, `outreaches`, `show_contacts`). It removed `podscan` from `shows.data_sources`, deleted `show_contacts` rows with `source = 'podscan'`, limited the `show_contacts` source check to `apple_rss` only, and narrowed `private.show_edit_grant` to `apple_rss` contacts. `PODSCAN_API_KEY` and `PODSCAN_LIVE` are deleted from Vercel.

Audience and catalog data come from Apple (`apple_rss`) plus owner-entered data and seeds. The open catalog (Podcast Index) and YouTube remain. Apple and Spotify rating estimates were not added.

Earlier sections in this file that describe Podscan imports, live calls, or migration 109 as unapplied are the record of those jobs. Do not follow them. The "turn off `PODSCAN_LIVE`" and "delete `PODSCAN_API_KEY`" steps in the PODSCAN-CLEAN section are already done.

Current-state docs updated in this sweep: `STATUS.md`, `PRODUCT_BACKLOG.md`, `README.md`, `CLAUDE.md`, `AGENTS.md`, `TAYLSLATE_CONTEXT.md`, `TECHNICAL_SPEC.md`, `WAVE_14_STRATEGY.md`, `SCORING_CALIBRATION.md`, `docs/PODSCAN_DATA_POLICY.md`, `docs/OPEN_CATALOG.md`, `docs/architecture-logs/TAYLSLATE_MASTER_ARCHITECTURE.md`, `company-brain/SOURCE_MAP.md`, and `company-brain/COMPANY_BRIEF.md`. Open backlog items that depend on Podscan are marked dropped. The item text is kept.

Historical records were not rewritten: this file's earlier sections, `docs/WAVE_HISTORY.md`, `docs/architecture-logs/TAYLSLATE_DECISION_LOG.md`, the Wave 14 phase specs, the security inventories, and `docs/jobs/*`. Each of those gained a dated note where a reader could treat Podscan as current. The comment on `public.cleanup_test_data` was left as it is.

## MONITOR1 (2026-12-11)

Vercel Web Analytics, Vercel Speed Insights, and Sentry are wired for launch. No screen, style, or animation was edited except one privacy paragraph. No migration. No Supabase change. No Stripe change. `plans.ts` was not edited. No Vercel env var was set. Nothing was deployed.

### What was built

`Analytics` and `SpeedInsights` mount in `app/layout.tsx`. They need no key.

Sentry (`@sentry/nextjs` 11) initializes on the client (`instrumentation-client.ts`), the Node server (`sentry.server.config.ts`), and the edge runtime (`sentry.edge.config.ts`). `instrumentation.ts` exports `onRequestError`. `app/global-error.tsx` reports a root render error when a DSN is set. With `NEXT_PUBLIC_SENTRY_DSN` and `SENTRY_DSN` both unset, `Sentry.init` is not called and the build still passes. Source map upload runs only when `SENTRY_AUTH_TOKEN` is set. Otherwise `sourcemaps.disable` is true and no release is created.

`sendDefaultPii` is false. SDK 11 reads `dataCollection`, and user info, cookies, headers, bodies, query strings, database parameters, and AI content are off. There is no session replay. `tracesSampleRate` is 0.1. `lib/monitoring/scrub.ts` strips emails, auth headers, cookies, Stripe ids, tokens, and query strings from events and breadcrumbs. A query or fragment is removed from a URL or path anywhere in a string, including `GET /callback?code=...`. Request bodies are dropped on sign-in routes and on the money routes named in `docs/MONITORING.md`, including DocuSign webhook and signing routes and `/api/youtube/callback`.

`/oauth/consent/:path*` still sends `X-Frame-Options: DENY` and `frame-ancestors 'none'`. The CSP adds `https://va.vercel-scripts.com`, `https://vitals.vercel-insights.com`, and the Sentry ingest hosts (`*.ingest.sentry.io`, `*.ingest.us.sentry.io`, `*.ingest.de.sentry.io`). HSTS stays the Vercel header. It is not set in this repo. Other routes still have no `script-src`.

The privacy page says Vercel Analytics is cookieless and Sentry is used for error diagnostics, with no ad tracking. The effective date is December 11, 2026. The cookies section no longer says the app installs no analytics script.

### Where

- `app/layout.tsx`, `app/global-error.tsx`, `app/privacy/page.tsx`
- `instrumentation.ts`, `instrumentation-client.ts`, `sentry.server.config.ts`, `sentry.edge.config.ts`
- `lib/monitoring/scrub.ts`, `lib/monitoring/sentry.ts`
- `lib/security/content-security-policy.ts`, `next.config.ts`
- `.env.example`, `docs/MONITORING.md`

### What Chris does

See `docs/MONITORING.md`. Create a free Sentry project for Next.js. Add `NEXT_PUBLIC_SENTRY_DSN` in Vercel Production. Optionally add `SENTRY_AUTH_TOKEN`, `SENTRY_ORG`, and `SENTRY_PROJECT`. Turn on Web Analytics and Speed Insights in the Vercel project dashboard. This change does not do those steps.

## ACH1 (2026-12-12)

### What was built

A brand can pay a deal by US bank account (ACH Direct Debit) on the same deal payment panel as the card. Stripe Financial Connections verifies instantly. Microdeposits are the fallback. The mandate is stored on the deal. Each delivered episode is charged off-session at the plan's bank fee (Free 7%, Starter 5%, Operator 3%). The host transfer waits until `charge.succeeded`. Brand and host see a processing line that says the payment clears in about 4 business days.

The card flow is unchanged: same SetupIntent defaults, same PaymentIntent params, same `pi:v3` / `transfer:v2` / `transfer-early:v2` keys. Before migration 110 is applied, the bank option is hidden and the bank route returns 409. Stripe's own ACH cost stays inside the platform fee. There is no new fee and no new env var.

### Where

- `lib/stripe/setup-intent.ts` — `createBankSetupIntentForBrand`
- `app/api/deals/[id]/setup-intent/route.ts` — optional `{ method: "us_bank_account" }`
- `lib/stripe/payment-intent.ts` — bank charge, key `pi-bank:v1`
- `lib/stripe/webhook.ts` — event dedupe, processing, failure, late return
- `lib/payouts/transfer.ts` — bank payout gate, `PayoutNotClearedError`
- `components/deals/BankSetupPanel.tsx`, `components/deals/PaymentStatusList.tsx`, `components/deals/Wave12DealClient.tsx`
- `app/(dashboard)/deals/[id]/page.tsx`
- Settings copy: the three "Pay by bank transfer" lines no longer say coming soon
- `supabase/migrations/110_ach_bank_transfers.sql` — written, not applied
- `scripts/ach-sandbox-smoke.ts` — refuses any key other than `sk_test_`
- `docs/jobs/ACH1.md`

### Open questions (locked)

1. A late return after the host was paid is not clawed back. The payment is marked returned, the payout is flagged at risk, and Sentry sees `ach_return_after_transfer`. Ops handles it by hand.
2. Stripe's ACH cost (0.8%, $5 cap) is absorbed in the platform fee.
3. A failed bank charge is not retried and does not send a new email. The brand sees it on the deal. The failed row stays in the admin failed-payments list.
4. One saved payment method per deal. The brand cannot switch card and bank on that deal.

### What Chris does

1. In Stripe (test, then live), turn on ACH Direct Debit and Financial Connections.
2. Add `payment_intent.processing`, `charge.failed`, and `setup_intent.requires_action` to the webhook endpoint's events.
3. Name migration 110 to be applied.
4. Run `npx tsx scripts/ach-sandbox-smoke.ts` with an `sk_test_` key.

This job does none of those steps.

## PLAN-NAMES (2026-12-12)

Customer-facing names for the paid plans are Pilot ($79/mo) and Scale ($299/mo). Chris locked the names on 2026-12-12. Internal ids, `profiles.plan` values, and Stripe product metadata stay `starter` and `operator`. No migration. Fees, caps, and the rest of `lib/billing/plans.ts` are unchanged. Only the `label` fields moved: Starter to Pilot, Operator to Scale. The legacy agency label stays Agency, and that plan stays `public: false`.

### Price IDs

`lib/billing/constants.ts`

Sandbox:

- starterBase `price_1Ulx9gFwAaCc9OhA7vVYw7hM`
- operatorBase `price_1Ulx9iFwAaCc9OhAS4IKS8zl`
- operatorSeat `price_1Ulx9jFwAaCc9OhAyEkbZ5mI`
- agencyBase `price_1Ulx9kFwAaCc9OhANRL1bKR4`
- agencySeat `price_1Ulx9mFwAaCc9OhAgO337nLs`

Production:

- starterBase `price_1UlxJsFwAaCc9OhAcOhuVPEM` (Pilot, $79/mo)
- operatorBase `price_1UlxKzFwAaCc9OhAS92cZ9HV` (Scale, $299/mo)
- operatorSeat, agencyBase, and agencySeat stay the existing `_unset` placeholders

Nothing validates those unset ids at import or startup. Pilot and Scale checkout read `starterBase` and `operatorBase` only. Seat prices are attached only when `additionalSeatCents` is greater than 0, and that value is 0 on every plan. Agency is not on the public upgrade path.

### Stripe environment

`getStripeEnv()` uses an explicit `STRIPE_ENV` of `production` or `sandbox` when that value matches the secret key. Otherwise it infers from the key prefix: `sk_live_` or `rk_live_` is production, and anything else is sandbox. If `STRIPE_ENV` is set and contradicts the prefix, the server logs the contradiction without the key and selects prices from the prefix. Vercel Production has a live secret and no `STRIPE_ENV`, so inference selects the production price ids. This change does not set Vercel env vars.

### Sidebar

The sidebar no longer hardcodes "Free Plan". The dashboard layout passes the display name from the profile row already loaded for the signed-in user (`profiles.plan` on the `loadProfileBundle` / `getUserProfile` read). Unknown or missing values show Free. Agency shows Agency. The row is the authenticated user's own profile through the server client. No new query and no new route.

### Setup script

`scripts/setup-stripe-products.ts` names a future run `Taylslate Pilot` and `Taylslate Scale`. It was not run. Metadata keys stay `starter` and `operator`.

### Docs left as history

Earlier sections of this file, `docs/WAVE_HISTORY.md`, `docs/jobs/*`, `AGENTS.md`, `company-brain/*`, the architecture logs, `PRODUCT_BACKLOG.md`, `WAVE_14_STRATEGY.md`, and the April pricing narrative still say Starter and Operator. Those record the names in use when they were written. Current catalogue copy is in `PRICING_DECISIONS.md`, `CLAUDE.md`, `STATUS.md`, `README.md`, and the current-pricing note in `TAYLSLATE_CONTEXT.md`. DocuSign's Developer Starter plan is a DocuSign product name and was not renamed. `TECHNICAL_SPEC.md` still says `Starter+` next to `Growth+` in an older tier table.

## STYLE-IO1 (2026-12-12)

The IO preview on the deal page no longer shows Chrome's dark PDF toolbar and thumbnail rail. Brand and show share `Wave12DealClient`, so both roles use one frame: `components/deals/IoPreviewFrame.tsx`. There is no second iframe and no show-only deal component.

The frame is a white paper card (`--ts-paper`), a hairline border, and `--ts-radius` (8px inside `.brand-app`). The header is an `h2` ("Insertion Order preview") so Fraunces comes from `.brand-app`. "Open PDF" is the existing gold text link and opens `/api/deals/{id}/preview` in a new tab. The iframe src adds `#toolbar=0&navpanes=0&view=FitH`. Chromium hides the toolbar and the side rail and fits the page to the width. Firefox and Safari ignore that fragment and keep their own viewer. A full fix there would be in-app rendering. This job does not add a PDF library.

The preview route, the PDF bytes, and DocuSign are unchanged. The fragment is not sent to the server. No new route, no auth change, no migration, no env change.

`npx tsc --noEmit --incremental false` was clean. `npx vitest run --maxWorkers=4`: 576 files, 4779 passed, 41 skipped. No existing test pinned the old iframe classes. `IoPreviewFrame.test.tsx` is new, and `Wave12DealClient.test.tsx` gained one case for both roles. `npx eslint --max-warnings 0` on those four TypeScript files: 0 errors. `npm run lint` still reports 8 errors and 39 warnings in other files. `npx next build` compiled and generated 154 pages.

Screenshots: `docs/screenshots/STYLE-IO1/`. Local only, mock deal, sample PDF. The temporary page used to shoot them was not committed.

### Where

- `components/deals/IoPreviewFrame.tsx`, `components/deals/IoPreviewFrame.test.tsx`
- `components/deals/Wave12DealClient.tsx` (preview block only), `components/deals/Wave12DealClient.test.tsx`
- `docs/jobs/STYLE-IO1.md`

## STYLE-PITCH1 (2026-12-12)

The public show pitch at `/outreach/[token]` uses Ink & Gold. The layout is `.brand-app` on the warm canvas. Fraunces and Figtree load on that same element, the same way the dashboard layout loads `lib/brand/app-fonts.ts`. The header is the marketing wordmark (the mark plus "taylslate") with no extra nav links and no new sign-in button. Headings are Fraunces. Accept, Counter terms, Set up my account, and Send counter are navy with cream text and an 8px radius. Decline and Send decline use the quiet border. The invalid-link page uses the same shell.

The accepted headline is "Nice. {brand} will reach out with next steps." No other copy changed. Accept, counter, decline, the magic link, and the email code behave as before.

`:root` token values were not changed. Comments in `lib/brand/tokens.css` and `lib/brand/tokens.ts` now say the pitch page sets `.brand-app`.

### Where

- `app/outreach/[token]/layout.tsx`
- `app/outreach/[token]/pitch-client.tsx`
- `app/outreach/[token]/ink-gold.test.tsx`
- `lib/brand/tokens.css`, `lib/brand/tokens.ts` (comments only)
- `CLAUDE.md`, `AGENTS.md` (the sentence that described this surface)
- `docs/jobs/STYLE-PITCH1.md`
- `docs/screenshots/STYLE-PITCH1/`

`page.tsx` and `not-found.tsx` were not edited. Their classes already read `--ts-*`. `components/marketing/marketing-chrome.tsx` was not edited. The pitch layout imports `MarketingWordmark` from it.

### Checks

`npx tsc --noEmit` is clean.

`npx vitest run --maxWorkers=4`: 576 files, 4782 passed, 41 skipped. Existing pitch tests did not pin the old colors, so they were not rewritten.

`npx eslint --max-warnings 0` on the pitch TypeScript files: 0 errors. `npm run lint` still reports 8 errors and 39 warnings in other files. None are in this change.

`npx next build` compiled and generated 154 pages. `/outreach/[token]` stayed dynamic.

### Contrast

Before, the brand link and "This link isn't valid." were copper on paper at 2.89:1. After, a text-node pass on pending, counter, decline, accepted, invalid, and the 390px pending view found no pair under 4.5:1. The primary button computed to `rgb(27, 42, 74)` with cream `rgb(251, 247, 238)` and radius 8px. Accent text computed to `rgb(122, 95, 23)`. The h1 computed to Fraunces at weight 640. Body text computed to Figtree.

### Left alone

Token validation, accept, counter, decline, magic-link, and email-code behavior. Copy other than the accepted headline. Legal pages and marketing pages. `:root` values. No new route. No auth change. No migration. No Vercel env change. The throwaway preview used for the screenshots was not committed.

## PDF palette (2026-12-12)

Brand style sweep, job 2 of 9. The legacy IO PDF, the signing IO PDF, and the invoice PDF now use Ink & Gold. Layout, field positions, page breaks, totals, legal text, and DocuSign anchor strings and positions are unchanged. Helvetica stays. Fraunces and Figtree are not embedded.

### Colors

`lib/pdf/palette.ts` holds the channels. jsPDF cannot read CSS variables, so the values are the `.brand-app` block in `lib/brand/tokens.css`. `lib/brand/tokens.css` was not edited.

- Header bar, table head, and totals box: navy `#1b2a4a`. Primary text on those fills is cream `#fbf7ee`. Secondary text on those fills (document number, dates, total labels) is `#c9c2b4`, which is `--ts-ink-muted` on `.brand-app`.
- Body text: ink `#141c2b`.
- Party and signature labels: gold accent text `#7a5f17`. Section headings such as LINE ITEMS stay navy.
- Muted text on the page: `#46526a`. Rules: `#ddd8ce`. Row stripes and the invoice reference band: canvas `#f6f5f2`.

Invoice status colors are not CSS tokens. They keep the old meaning and are dark enough for 8pt type on white and on the canvas stripe.

- Delivered: `#245c42`, a deep sage. A line has actual downloads and is not a make-good.
- Attention: `#8a4e2a`, a clay. Make-good, under-delivery, or a non-zero adjustment. It is not gold accent text `#7a5f17` and not the gold mark `#8c6e1f`.
- Make-good notice band: an opaque 10% mix of that clay on white. jsPDF treats a fourth `setFillColor` channel as CMYK, not alpha. The old call passed a fourth channel and painted a solid black band, so the notice sentence was black on black. The rectangle, the sentence, and the position are the same. The fill is now the wash, so the sentence can be read.

DocuSign anchors stay paper white (`#ffffff`). They are still drawn before the signature and date rules, at font size 6, on the same coordinates. `lib/docusign/anchors.ts` and `lib/docusign/envelope.ts` were not edited.

### Where

- `lib/pdf/palette.ts`, `lib/pdf/palette.test.ts`
- `lib/pdf/io-pdf.ts` (the download and the email attachment)
- `lib/pdf/io-generator.ts` (the document both parties sign). Color calls only.
- `lib/pdf/invoice-pdf.ts`
- `STATUS.md` design line. `TECHNICAL_SPEC.md` lists `palette.ts` next to the IO PDF.

The API routes that serve the PDFs were not edited. No new route. No auth change. No migration. No Supabase change. No Vercel env change. `lib/stripe`, `lib/payouts`, `lib/billing`, and `lib/airchecks` were not edited.

### Tests

No existing test pinned the old navy or blue. `lib/pdf/io-generator.anchors.test.ts` still requires the four anchor strings in white, at the same positions, and the promo-code baseline still ignores color. `lib/pdf/palette.test.ts` is new. It locks the channels and checks the rendered color operators.

## Share card and global defaults (2026-12-13)

Brand style sweep, job 4 of 9. The social card and the unwrapped defaults in `app/globals.css` now use Ink & Gold. Layout, copy, size, and alt text of the card are unchanged. No new route. No auth change. No migration. No Vercel env change. `lib/brand/tokens.css` was not edited.

### Share card

`app/opengraph-image.tsx` is still 1200×630. Background is navy `#1b2a4a`. Wordmark and headline are cream `#fbf7ee`. The eyebrow stays `LAUNCH.eyebrow` ("January 2027") and the headline stays `LAUNCH.headline`. The mark in the marketing nav is `public/mark.png`, not an SVG, so the card keeps the text wordmark.

`#8c6e1f` on navy is 2.96:1, under 3:1 for large text. The eyebrow uses `#927320`, the same hue at lightness 35%. That is 3.18:1 on navy and 4.10:1 on canvas. Cream on navy is 13.30:1. The channels are `inkGoldHex` in `lib/brand/tokens.ts`. ImageResponse cannot read CSS variables.

Fraunces and Figtree are not files in the repo. `next/font` does not ship them. The only font file in the Next package is Noto Sans, which is what ImageResponse already uses. Reading a hashed `.next` woff2 at request time is not reliable, and the card does not fetch a font. The default sans stays.

### globals.css

`--brand-*` is removed. `rg` found `var(--brand-` only in `app/globals.css` itself. Tests ban the string. They do not read the variables. Body background is canvas `#f6f5f2`, text is ink `#141c2b`, scrollbar thumb is hairline `#ddd8ce`. Body font is `var(--font-app-sans), Figtree, sans-serif`.

`:root` in `tokens.css` is still the retired paper palette, so the body cannot use `var(--ts-canvas)` and get the Ink & Gold canvas. The hexes are the `.brand-app` values. `tokens.css` values were not changed. Its comment still says globals.css defines `--brand-*`. That comment is now stale. This job did not edit that file.

The focus ring is 2px solid `#8c6e1f`, offset 2px, radius 8px. Navy on a navy button is 1:1. `#8c6e1f` is 4.41:1 on the canvas and 4.81:1 on white, which is where the offset ring is drawn, so it stays visible beside a navy button. `#8c6e1f` on the navy fill itself is 2.96:1. The ring does not sit on that fill.

`.brand-app :focus-visible` in `tokens.css` is more specific than `*:focus-visible` and was painting that navy ring on the home page, login, and the dashboard. The rule in globals.css is `:root:root *:focus-visible` so the gold ring wins without editing `tokens.css`.

`app/layout.tsx` puts the existing Figtree and Fraunces variable classes on `<html>`. Without that, `--font-app-sans` is unset on `body` and the font declaration is dropped. Wrapped screens already set the same variables on their own shells.

### Checks

`npx tsc --noEmit` is clean.

`npx vitest run --maxWorkers=4`: 579 files, 4792 passed, 41 skipped. No existing test pinned the old card colors or the globals palette, so none were rewritten. `lib/brand/ink-gold-surfaces.test.ts` is new. `components/layout/Sidebar.test.tsx` and `app/(dashboard)/campaigns/campaigns-client.test.tsx` passed in that run.

`npx eslint --max-warnings 0` on `app/layout.tsx`, `app/opengraph-image.tsx`, `lib/brand/tokens.ts`, and `lib/brand/ink-gold-surfaces.test.ts`: 0 errors. `npm run lint` still reports 8 errors and 39 warnings in other files. None are in this change.

`npx next build` compiled and generated 154 pages. `/opengraph-image` is static.

### Screenshots

Local `npx next dev`. Home and `/login` are the real pages. The dashboard shot renders `Sidebar` and `DashboardClient` with mock data. A fixed "Unwrapped focus" button was only on that throwaway page, to show the ring outside `.brand-app`. The page and the proxy bypass were deleted and are not in the diff. Nothing was written to the database.

Before, a settled keyboard focus on home, login, and the dashboard New Campaign link was navy `rgb(27, 42, 74)`, 2px, offset 2px, radius 8px. The unwrapped button was blue `rgb(46, 125, 232)`, radius 4px. Body background was `rgb(247, 248, 250)`, text `rgb(26, 31, 39)`, system sans.

After, all four rings are gold `rgb(140, 110, 31)`, 2px, offset 2px, radius 8px. Body background is `rgb(246, 245, 242)`, text `rgb(20, 28, 43)`, Figtree. Unfocused home, login, and the mock dashboard look the same apart from that ring. The share card corner pixel is `(27, 42, 74)`.

### Where

- `app/opengraph-image.tsx`
- `app/globals.css`
- `app/layout.tsx` (font variables on `<html>` only)
- `lib/brand/tokens.ts` (`inkGoldHex`, and the globals comment)
- `lib/brand/ink-gold-surfaces.test.ts`
- `AGENTS.md`, `CLAUDE.md`, `STATUS.md`, `TECHNICAL_SPEC.md` (the lines that described `--brand-*` or the share card)

## Ownership page 500 and missing IO (2026-12-14)

Two crashes. No new route, no auth change, no API change, no migration, no Supabase write, no Vercel env change. `lib/brand/tokens.css` was not edited. `error.tsx`, `not-found.tsx`, `lib/brand/ui.ts`, settings billing, `components/payments`, and `Sidebar.tsx` were not edited.

### B1: `/settings/ownership` returned 500 for a show

`app/(dashboard)/settings/ownership/page.tsx` is a server component. It called `ownershipView()`, which was exported from `ownership-client.tsx`, a client module. Next refuses that call: "Attempted to call ownershipView() from the server but ownershipView is on the client." The same call is on main `5e9c20c`. A show account that gets past sign-in and `requireShowProfile` hits it, and the route answers 500. A brand never reaches the call. The page still `redirect`s a signed-out visitor to `/login?next=/settings/ownership` and still calls `notFound()` when `requireShowProfile` fails. That is the brand path, and it is unchanged.

`ownershipView` and its input and output types now live in `lib/ownership/view.ts`. The server page and the client component both import from there. The function body is the same. The client module no longer exports it. The page still imports the default `OwnershipClient` from the client module, which is the allowed server-to-client pattern.

### B2: `/deals/[id]/io` crashed when no insertion order existed

View IO on a deal card links here. The page loads the deal, then `GET /api/deals/[id]/io`. A 404 tries `POST /api/deals/[id]/io/generate`. When that returns 400 (the deal is not in `planning`, which is the usual case for a View IO link), the page used to mount `IOGeneratorForm` with no saved IO. The form's first state read is `(existingIO?.competitor_exclusion ?? deal.competitor_exclusion).join(", ")` in `components/io/IOGeneratorForm.tsx`. A deal body that omits `competitor_exclusion` throws `TypeError: Cannot read properties of undefined (reading 'join')`. There is no `error.tsx` on this route, so production shows the default "Application error" page. Dev shows the TypeError overlay. The form file was not edited.

The page now returns before building the editor when no IO was loaded. A missing IO, a failed generate (including a 409 whose retry does not return an IO), and a thrown fetch all render the same in-app panel: "This IO isn't ready yet." and a link to `/deals/[id]`. The panel uses the existing paper, hairline, ink, and accent-text classes. When an IO is returned, the editor still mounts. Generate is still attempted on a 404. The API responses are unchanged, and the panel does not print the API error text.

### Checks

`npx tsc --noEmit --incremental false` is clean after `npx next build`, so it includes the generated route types.

`npx vitest run --maxWorkers=4`: 580 files, 4796 passed, 41 skipped. The new ownership test reads `page.tsx` and requires `ownershipView` to come from `@/lib/ownership/view`, and requires the client import to be only the default component. Existing `ownershipView` cases now import that module. No ownership test pinned old colors. There was no IO page test, so none was rewritten for old copy. `app/(dashboard)/deals/[id]/io/page.test.tsx` is new: 404 then generate 400, a rejected deal fetch, and a 200 IO that still shows the editor.

`npx eslint --max-warnings 0` on the six touched TypeScript files: 0 errors. `npm run lint` still reports 8 errors and 39 warnings in other files. None are in this change.

`npx next build` compiled and generated 154 pages. `/settings/ownership` and `/deals/[id]/io` stayed dynamic. The throwaway preview used for the screenshots is not in the diff.

### Security

Both routes keep their previous gates. Ownership is still sign-in, then a show profile, or 404. The IO page is still the dashboard client page and still calls the same deal and IO endpoints. No new column is selected. The empty state does not echo database or API error text. A failed fetch test asserts the thrown message is not rendered.

### Where

- `lib/ownership/view.ts`
- `app/(dashboard)/settings/ownership/page.tsx`, `ownership-client.tsx`, `ownership.test.tsx`
- `app/(dashboard)/deals/[id]/io/page.tsx`, `page.test.tsx`

## Error, 404, and crash pages (2026-12-14)

Brand style sweep, job 7 of 9. Unmatched URLs, render errors, and the root crash page use Ink & Gold. A missing deal and a missing campaign stay inside the dashboard chrome. No new product route. No auth change. No migration. No Vercel env change. `lib/brand/tokens.css` was not edited.

### What people see

`app/not-found.tsx` is the unmatched URL page. Canvas, the marketing wordmark, a Fraunces heading "Page not found", one muted line, and a navy button. A Supabase auth cookie name (`sb-<ref>-auth-token`, including a chunk suffix) sends that button to `/dashboard`. Any other request gets "Back home" to `/`. The page reads cookie names only.

`app/error.tsx` catches a render error outside the dashboard. `app/(dashboard)/error.tsx` catches one inside it and leaves the sidebar. Both say "Something went wrong", one muted line, "Try again" (`reset`), and a link to `/dashboard`. They log with `console.error` and do not render `error.message`, `error.stack`, or `error.digest`.

`app/global-error.tsx` still calls `Sentry.captureException` when `NEXT_PUBLIC_SENTRY_DSN` is set. It no longer renders `next/error`. It draws the same crash layout with inline styles and `inkGoldHex`, because it replaces the root layout and cannot use `.brand-app`. The muted line is `#46526a`, the `.brand-app` value of `--ts-ink-muted-on-paper`.

`notFound()` under `/campaigns` and `/deals` renders `app/(dashboard)/campaigns/not-found.tsx` and `app/(dashboard)/deals/not-found.tsx` inside the dashboard layout. Next places that boundary on the parent segment, so a missing campaign id and a missing plan, outreach, learning, or interpretation id all use the campaigns file. The link goes back to the list. A missing legacy deal does not call `notFound()`. It still returns 200. The client now shows the same not-found content instead of the bare "Deal not found" heading. "Failed to load deal" still uses the old heading.

### Status codes

Checked on local `next dev`:

- `/auth/magic/no-such-page` (public prefix, unmatched): 404 before and after.
- `/no-such-private-page` signed out: 307 to `/login?next=...` before and after. `proxy.ts` was not edited.
- The same public 404 with an auth cookie name: still 404. The button text changes.
- A temporary client throw returned 500 and rendered the new error page. That route was deleted before the build.

### Checks

`npx tsc --noEmit` is clean.

`npx vitest run --maxWorkers=4`: 580 files, 4801 passed, 41 skipped. No existing test pinned the old `NextError` markup, so none were rewritten. `app/error-pages.test.tsx` is new (9 tests).

`npx eslint --max-warnings 0` on the new TypeScript files: 0 errors. `npm run lint` still reports 8 errors and 39 warnings. The only one in a touched file is the pre-existing `setState` effect in `legacy-client.tsx` at the chrome check. This change did not edit that effect.

`npx next build` compiled and generated 154 pages. `/_not-found` is dynamic. The route list has no preview path.

### Screenshots

`docs/screenshots/STYLE-ERR1/`. Local `npx next dev`. The devtools portal was hidden in the shots.

Unknown URL before and after are the real response for `/auth/magic/no-such-page`. Signed in is that same URL with a cookie named `sb-project-auth-token`. The campaign before shot is that same Next default 404, taken while `app/not-found.tsx` was moved aside and then restored. The deal before shot is the previous heading markup inside the real `Sidebar`. The deal and campaign after shots, and the in-chrome error shot, render the real components in that shell because those routes need a session. The root crash shot renders `GlobalError`. The forced throw was a temporary client page that returned 500 and showed "Something went wrong" without the thrown message. It was deleted and is not in the diff. Nothing was written to the database.

Computed styles on the real 404: body background `rgb(246, 245, 242)`, text `rgb(20, 28, 43)`, Figtree. The heading is Fraunces at weight 640. The muted line is `rgb(70, 82, 106)`. The button is `rgb(27, 42, 74)` with cream `rgb(251, 247, 238)` and radius 8px.

### Where

- `app/not-found.tsx`, `app/error.tsx`, `app/global-error.tsx`, `app/(dashboard)/error.tsx`
- `app/(dashboard)/deals/not-found.tsx`, `app/(dashboard)/campaigns/not-found.tsx`
- `app/(dashboard)/deals/[id]/legacy-client.tsx` (the missing-deal branch only)
- `components/status/status-screen.tsx`, `components/status/error-recovery.tsx`, `components/status/session-cookie.ts`
- `app/error-pages.test.tsx`
- `docs/MONITORING.md`, `STATUS.md` (the design line)
- `docs/screenshots/STYLE-ERR1/`

## Shared Ink & Gold UI primitives (2026-12-14)

Brand style sweep, job 5 of 9. Audit finding F09. The signed-in app was copying the same button, panel, field, and text class strings into each screen. Those strings now live in `lib/brand/ui.ts`. The computed class set on each converted control is the same set it had before. No color, spacing, radius, font, or copy change. No new route. No auth change. No migration. No Vercel env change. `lib/brand/tokens.css` was not edited.

### What to import

`lib/brand/ui.ts` reads the existing `--ts-*` variables.

- `primaryButton` — navy fill, cream label, hover fade. Put padding, gap, width, and disabled rules beside it.
- `primaryFill` — the same fill without the opacity hover. The roster-link button uses a focus ring instead.
- `primaryTone` — navy fill and cream label without `font-medium`. The interpretation confirm control is the one that already omitted the weight.
- `secondaryButton` — white fill, hairline, ink label, band hover.
- `secondarySurface` — white fill and hairline without a label color or a hover. Used where the hover is ink at 4%, or the label color is inherited.
- `inkFilledButton` — ink fill, white label, the make-good Approve button. The only ink-filled control this job moved.
- `panel` — white card, hairline. Add padding beside it.
- `field` — the standard full-width input.
- `fieldSurface` — hairline, white fill, ink text, for inputs whose padding or type size already differs.
- `mutedText`, `inkText`, `radiusStyle`.

`app/(dashboard)/crm/components/chrome.tsx` and `app/(dashboard)/admin/mockups/chrome.tsx` re-export `field` as `fieldClass`. Callers of those modules were not rewritten.

### Left as they were

These files still define the old local constants. Other lanes own them: `app/(dashboard)/settings/billing/*`, `components/payments/*`, `components/deals/Wave12DealClient.tsx`, `app/(dashboard)/settings/ownership/*`, `app/(dashboard)/deals/[id]/io/*`, `app/outreach/[token]/not-found.tsx`, `components/layout/Sidebar.tsx`, `lib/email/*`.

Follow-ups, not silent restyles:

- Padding and type size still differ across filled buttons (`px-4 py-2`, `px-4 py-2.5`, `px-5`, `px-6`, `text-xs`). A later shape change is one file, but the call sites still pass their own spacing.
- Pitch Decline uses an ink border at 20% and no paper fill.
- Statements and both invoice pages hover the quiet button with ink at 4%, not the band wash.
- Brief fields use `px-4 py-2.5`. Managed-brand fields use `py-1.5`. The media-plan field is `text-xs`. The campaigns search field has no focus ring.
- `app/(dashboard)/campaigns/[id]/learning/*` and `app/(dashboard)/admin/ops-view.tsx` still copy card, field, and button strings under other names (`card`, `field`, `button`, `radius`).
- Buttons that were never a named constant, including Shows and the sidebar New Campaign link, were not moved.

### Checks

`npx tsc --noEmit` is clean.

`npx vitest run --maxWorkers=4`: 580 files, 4795 passed, 41 skipped. One test pinned the settings page source. `app/(dashboard)/settings/api-keys/api-keys.test.tsx` hashes `app/(dashboard)/settings/page.tsx` with the API keys card removed. That hash is updated. No other test pinned these class strings.

`npm run lint` still reports the existing 8 errors and 39 warnings. None are new in the files this job edited. The three that sit in edited files (an apostrophe in roster requests, and `setState` in an effect in the deals list and the legacy deal) are on lines this diff does not touch.

`npx next build` compiled and generated 154 pages. The throwaway preview route is not in the route list.

### Screenshots

Local `npx next dev`. A throwaway page under `/auth/magic/ui-primitives-preview` rendered the real clients with mock props inside the signed-in shell (sidebar, `.brand-app`, Fraunces, Figtree). The page was not committed. Nothing was written to the database. Desktop shots are 1280×900.

Before and after were compared pixel for pixel (every channel byte). All eight pairs are identical:

- Dashboard
- Campaigns list
- Campaign interpretation
- Deals board
- Outreach composer
- Shows
- Settings, including the profile fields
- Make-good Approve

### Where

- `lib/brand/ui.ts`, `lib/brand/ui.test.ts`
- `lib/brand/tokens.ts` (a pointer in the comment)
- The app and components files that imported the primitives, listed in the PR
- `CLAUDE.md`, `AGENTS.md`, `STATUS.md` (where to import the class strings)
- `app/(dashboard)/settings/api-keys/api-keys.test.tsx` (the settings-page hash)

## Payment panel and billing status (2026-12-14)

Brand style sweep, job 6 of 9. Audit findings F06 and F07. Started from `ca080a4`.

F06: The settings card field painted Stripe's card element with the retired paper colors `#1c1915` and `#5c564c`. The deal page already used Ink & Gold. Both fields now read `stripeFieldHex` in `lib/brand/tokens.ts`. Text is `#141c2b` (`inkGoldHex.ink`, `--ts-ink-on-paper`). Placeholder is `#46526a` (`--ts-ink-muted-on-paper`). Stripe Elements paint in a cross-origin iframe and cannot read CSS variables. Existing token values were not changed.

F07: The billing header printed `profiles.subscription_status` raw, so a brand with no subscription saw "none". `subscriptionStatusLabel` maps none to "No subscription", active to "Active", trialing to "Trial", past_due to "Payment past due", canceled to "Canceled", and incomplete to "Incomplete". Any other value renders nothing. The profile read and the snapshot passed to `BillingClient` are unchanged. `BillingClient` does not render the status.

`CardForm`, `ConnectOnboarding`, `Wave12DealClient` (style constants and the Stripe colors only), and the billing page, view, and client import `lib/brand/ui.ts`. Where a local string differed in padding or width, that extra sits beside `primaryButton`, `secondaryButton`, `panel`, or `field`. The deal status-pill map is unchanged. `lib/brand/ui.test.ts` no longer excludes billing, `components/payments/`, or `Wave12DealClient` from the banned-constant scan.

Payment logic, Stripe calls, PaymentIntent and SetupIntent flows, webhooks, fees, `lib/billing/plans.ts`, the deal state machine, and API routes were not edited. No new route. No auth change. No migration. No Vercel env change. `lib/brand/tokens.css` was not edited.

### Checks

`npx tsc --noEmit` is clean.

`npx vitest run --maxWorkers=4`: 584 files, 4813 passed, 41 skipped. New tests: `lib/billing/subscription-status-label.test.ts` and `lib/brand/stripe-field.test.ts`. `lib/brand/ui.test.ts` dropped the exclusion for this lane. No existing test pinned the old card hex or the raw status word, so no assertion value was rewritten.

`npm run lint` still reports the existing 8 errors and 39 warnings. None are in the files this job edited. `npx eslint` on those files is clean.

`npx next build` compiled in 17.4s and generated 154 pages. The throwaway preview route is not in the route list.

### Screenshots

Local `npx next dev`. A throwaway page under `/auth/magic/style-preview` rendered mock billing snapshots and Stripe CardElement fields. The page was not committed. Nothing was written to the database. Desktop shots are 1280 wide.

Billing after shots are `BillingSettingsView`. Before shots reconstruct the previous header, which printed the raw code, next to the same plan cards. Card and deal field shots are the Stripe card iframe. Computed color on the card-number input:

- Settings field before: text `rgb(28, 25, 21)`, placeholder `rgb(92, 86, 76)`
- Settings field after, and both deal field shots: text `rgb(20, 28, 43)`, placeholder `rgb(70, 82, 106)`

The deal page payment panel shot is the real `Wave12DealClient` with a mock signed deal. The card field there stays behind "Add card on file" until Stripe config returns a publishable key. This environment has no Taylslate Stripe key, so that button is the live panel. The field colors above are the same `stripeFieldHex` the component passes.

### Follow-ups

Search of `app/` and `components/` for `#1c1915`, `#5c564c`, `#c17a45`, and `#f2ebe1`: no screen paints them. The remaining hits are test guards that assert the hex is absent:

- `app/error-pages.test.tsx:56`
- `app/onboarding/ink-gold.test.tsx:37`
- `app/onboarding/ink-gold.test.tsx:38`
- `app/auth/magic/page.test.tsx:37`
- `app/auth/magic/page.test.tsx:38`
- `app/(auth)/forgot-password/page.test.tsx:68`
- `app/(auth)/forgot-password/page.test.tsx:69`
- `app/(auth)/login/page.test.tsx:157`
- `app/(auth)/login/page.test.tsx:158`
- `app/(auth)/login/page.test.tsx:178`
- `app/(auth)/reset-password/page.test.tsx:45`
- `app/(auth)/reset-password/page.test.tsx:46`
- `app/(auth)/reset-password/page.test.tsx:55`
- `app/(auth)/reset-password/page.test.tsx:56`
- `app/(auth)/reset-password/reset-password-form.test.tsx:53`
- `app/(auth)/reset-password/reset-password-form.test.tsx:54`
- `app/(auth)/signup/page.test.tsx:95`
- `app/(auth)/signup/page.test.tsx:96`
- `app/(auth)/signup/show/page.test.tsx:63`
- `app/(auth)/signup/show/page.test.tsx:64`
- `components/auth/show-email-code.test.tsx:39`
- `components/auth/show-email-code.test.tsx:40`

`:root` in `lib/brand/tokens.css` still holds the retired palette for email. It is outside `app/` and `components/` and was not edited.

`app/(dashboard)/settings/ownership/`, `app/(dashboard)/deals/[id]/io/`, `components/layout/Sidebar.tsx`, and `lib/email/` still define their own style constants. Those lanes were not this job.

### Where

- `components/payments/CardForm.tsx`, `components/payments/ConnectOnboarding.tsx`
- `components/deals/Wave12DealClient.tsx` (style constants and Stripe colors only)
- `app/(dashboard)/settings/billing/page.tsx`, `billing-view.tsx`, `billing-client.tsx`
- `lib/billing/subscription-status-label.ts`, `lib/billing/subscription-status-label.test.ts`
- `lib/brand/tokens.ts` (`stripeFieldHex` only; existing values unchanged), `lib/brand/stripe-field.test.ts`, `lib/brand/ui.test.ts`
- `CLAUDE.md`, `AGENTS.md`, `STATUS.md`

## Email preview drift guard (2026-12-15)

Brand style sweep, job 8 of 9. Audit finding F08. Started from `d75e163`.

What sends was already Ink & Gold. The docs and the committed previews still showed the retired ink bar. `emailColors` now reads ink, muted, hairline, navy, cream, and gold from `inkGoldHex` in `lib/brand/tokens.ts`. The field stays `#ffffff`. `inkGoldHex.canvas` is the app canvas `#f6f5f2`, and there is no white constant, so the field stays a literal. Added `inkGoldHex.muted` (`#46526a`, `.brand-app` `--ts-ink-muted-on-paper`). No existing token value changed.

Rendered HTML is byte-identical to the render from the literals this replaced. 36 previews, compared file by file before the token edit and after it. No mismatch.

`docs/email-previews/` holds 36 files, one per `renderEmailPreviews()` id. Four were missing and are now committed: `roster-admin-alert`, `roster-rep-decision`, `roster-owner-notice`, `roster-dispute-alert`. None were deleted. Sample data in `lib/email/preview.ts` was already fixed (two renders matched), so that file was not edited. The footer year comes from `renderEmailLayout` (`new Date().getFullYear()`). That is the live footer. The drift guard strips that year on both sides before comparing, so a January rollover does not fail CI.

`docs/EMAILS.md` now describes the white field, the 4px navy bar, navy buttons with cream text and an 8px radius, Georgia headings, the system sans body, gold `#8c6e1f` on white, gold `#7a5f17` on the app canvas, and the logo at `https://www.taylslate.com/mark.png`. The preview inventory is the 36 ids. The retired paper and copper hexes are gone from that doc and from the preview folder.

`lib/email/preview.test.ts` requires each committed file to equal a fresh render, and the folder to hold no extra `.html` file. A hand edit that appended a comment to `outreach-pitch.html` failed with: outreach-pitch.html does not match renderEmailPreviews(). Run `npx tsx scripts/preview-emails.ts`. The file was restored before commit. `scripts/preview-emails.ts` now deletes a committed `.html` file whose id is no longer produced.

The auth safety checks in `lib/email/templates/auth.ts` (white field, reject `#f2ebe1`) and `auth.test.ts` were not edited. `scripts/apply-auth-email-templates.ts` was not run. Copy, subjects, links, from addresses, reply-to, and send logic were not edited. No new route. No auth change. No migration. No Vercel env change. `lib/brand/tokens.css` was not edited.

### Checks

`npx tsc --noEmit --incremental false` is clean.

`npx vitest run --maxWorkers=4`: 584 files, 4814 passed, 41 skipped. The new check is the committed-preview drift guard in `lib/email/preview.test.ts`. `lib/email/layout.test.ts` still pins the same hexes and now also checks they equal `inkGoldHex`. No test pinned the old preview HTML, so none of those assertions were rewritten.

`npx eslint --max-warnings 0` on `lib/email/layout.ts`, `lib/email/layout.test.ts`, `lib/email/preview.test.ts`, `scripts/preview-emails.ts`, and `lib/brand/tokens.ts`: 0 errors. `npm run lint` still reports the existing 8 errors and 39 warnings. None are in the files this job edited.

`npx next build` compiled in 15.9s and generated 154 pages.

### Screenshots

Headless Chrome, local copies of the HTML. Nothing was sent. The comparison page was not committed.

- `auth-magic-link`: hosted magic link. Left is the previously committed file (ink bar, ink button, white label). Right is the regenerated file (navy bar, navy button, cream label).
- `io-ready`: insertion order ready to sign. Same pair.
- `outreach-pitch`: sponsorship pitch. Same pair. Copy, terms, and the link are unchanged.

### Left alone

`lib/brand/tokens.css` still says email templates assert the paper hex. That comment is stale. The CSS values were not changed. Do not retint `:root` from this note.

`stripeFieldHex.placeholder` is still the literal `#46526a`. It matches the new `inkGoldHex.muted`. The Stripe field was not this job.

The monthly statement and the held-payout notice send. They are not in `renderEmailPreviews()`, so the drift guard does not cover them. `docs/EMAILS.md` says so.

A search of `docs/EMAILS.md` and `docs/email-previews/` for `#1c1915`, `#5c564c`, `#c17a45`, and `#f2ebe1` is empty. In `lib/email/` those hexes appear only as checks that the rendered HTML must not contain them, including `assertShowOtpTemplate` rejecting `#f2ebe1`.

### Where

- `lib/email/layout.ts` (`emailColors` source only)
- `lib/email/layout.test.ts` (same hex pins, plus `inkGoldHex`)
- `lib/email/preview.test.ts` (drift guard)
- `scripts/preview-emails.ts` (delete a stale preview file)
- `lib/brand/tokens.ts` (`inkGoldHex.muted` only; existing values unchanged)
- `docs/EMAILS.md`, `docs/email-previews/` (32 updated, 4 added)
- `STATUS.md`, `README.md` (the current-truth email sentence)
- `docs/SENIOR_DEV_HANDOFF.md` (this section)

## Sidebar, scrims, and admin chrome (2026-12-15)

Brand style sweep, job 9 of 9. Audit findings F12, F13, and F14. Started from `92cf1d6`.

### F12. Show accounts do not see a plan

The sidebar footer still shows the plan name and the Upgrade link for a brand (and for agency and agent). When `role` is `show`, that slot shows `displayName` instead, in the same `text-sm font-medium` line. There is no Upgrade link. An empty name leaves the avatar and adds nothing else. The layout still passes `planLabel`. No new fetch. `lib/billing/plans.ts` was not edited.

### F13. One modal scrim

`modalScrim` in `lib/brand/ui.ts` is `bg-[var(--ts-ink-on-paper)]/40`. The add/edit show form, the import show modal, and the outreach composer use it. Click-to-close, z-index, padding, and layout on those three are unchanged. The composer still has no click-to-close. The IO, invoice, and roster-request scrims were already that class and were not edited.

### F14. Admin chrome

The impersonation bar is `bg-[var(--ts-accent)]` with `text-[var(--ts-accent-foreground)]`. Same text, same `ReturnToAdminButton`, same sticky position. Inside `.brand-app`, the old `--ts-field` / `--ts-ink` pair already computed to navy `rgb(27, 42, 74)` and cream `rgb(251, 247, 238)`. The button text is cream on that navy and stays readable. The button classes were not edited.

INTERNAL, VIEW AS, and the gold Brands/Shows kicker are `text-[11px]`. The colors are unchanged: muted ink for the two labels, `--ts-accent-text` for the kicker.

The mockup banner is a white card (`--ts-paper`), a hairline, ink text, and a 3px gold left edge (`--ts-gold`). The sentence and `data-testid="mockup-banner"` are unchanged.

### Checks

`npx tsc --noEmit` is clean.

`npx vitest run --maxWorkers=4`: 584 files, 4816 passed, 41 skipped. New tests: the show footer hides Pilot, Scale, Free, and Upgrade, and a brand footer still shows Pilot and Upgrade; the add-show form scrim is the ink scrim. Updated pins, same tests: import modal scrim, composer scrim, mockup banner classes, `modalScrim`, and the 11px admin labels. No test pinned the old impersonation classes.

`npx eslint --max-warnings 0` on the touched TypeScript files reports the pre-existing `<img>` warning in `Sidebar.test.tsx` (the Next image mock, line 51). No new error. `npm run lint` still reports 8 errors and 39 warnings.

`npx next build` compiled in 15.6s and generated 154 pages. The throwaway preview route is not in the route list.

### Screenshots

Headless Chrome, local `npx next dev`. A throwaway page at `/auth/magic/style-chrome-preview` rendered the real sidebar, shows client, composer, mockup banner, and return button. It was not committed. Nothing was written to the database. The before server was a worktree of `92cf1d6`. Desktop shots are 1280 wide.

Computed styles:

- Show add and import scrims before: `oklab(0 0 0 / 0.4)`. After, and the composer after: `oklab(0.226377 -0.00412162 -0.0314271 / 0.4)` (ink at 40%). Composer before was field at 45%.
- Impersonation bar before and after: background `rgb(27, 42, 74)`, text `rgb(251, 247, 238)`. Return to admin button text is the same cream.
- Admin labels before 10px, after 11px. Brands kicker `rgb(122, 95, 23)`. INTERNAL and VIEW AS `rgb(70, 82, 106)`.
- Mockup banner before: `rgb(244, 237, 216)`, 1px hairline. After: `rgb(255, 255, 255)`, ink text, left edge `rgb(140, 110, 31)` at 3px.

Clicking the add-show scrim closes the form.

The July 7 note in `STATUS.md` still calls the bar orange. That sentence records the bar as it shipped that day.

### Where

- `components/layout/Sidebar.tsx`, `components/layout/Sidebar.test.tsx`
- `app/(dashboard)/layout.tsx` (banner classes only)
- `app/(dashboard)/shows/shows-client.tsx`, `app/(dashboard)/shows/import-modal.test.tsx`
- `components/outreach/ComposerModal.tsx`, `components/outreach/ComposerModal.test.tsx`
- `app/(dashboard)/admin/mockups/chrome.tsx`, `app/(dashboard)/admin/mockups/mockups.test.tsx`
- `lib/brand/ui.ts` (`modalScrim` only), `lib/brand/ui.test.ts`
- `STATUS.md` (the design sentence)
- `docs/SENIOR_DEV_HANDOFF.md` (this section)

## Memberships page (2026-12-16)

Public page at `/memberships` for Taylslate Membership Services. A signed-out visit is allowed. The shared marketing header and footer each gained one link, Memberships, pointing at `/memberships`. Homepage and `/for-shows` sections, copy, layout, and animations were not edited. The new link is the only change those pages pick up, because they render `MarketingChrome`.

### Page

Seven sections, in order: hero, what we run (five cards with static HTML and CSS previews), the unnamed promo result, how it works (Setup, then Watch, Run, or Grow, then grow), the comparison table, Straight answers (`details` and `summary`), and the closing line with the same booking button. Both "Book 15 minutes" controls open `https://calendar.app.google/AQ28krLwxqMM8hbQ9` in a new tab with `rel="noopener noreferrer"`. No form, no price, no plan name.

Title is `Membership Services | Taylslate`. Canonical and Open Graph come from `publicMetadata("/memberships")`, the same helper the other marketing pages use. The root `app/opengraph-image.tsx` still supplies the image. `export const dynamic = "force-static"` prerenders the route. The build lists `○ /memberships`.

`app/sitemap.ts` was not edited. It already emits every `marketing: true` entry in `lib/marketing/site.ts`. Adding `/memberships` there puts `https://www.taylslate.com/memberships` on the sitemap.

### Security

`proxy.ts` allows `pathname === "/memberships"` only. `/memberships/extra` and `/memberships-extra` still redirect to `/login`. `/dashboard` is unchanged. No new API route. No database change.

### Copy rules

`components/marketing/memberships/memberships-home.test.tsx` renders the page and rejects `$`, `/mo`, `%`, the word percent, Blurry Creatures, Luke Rodgers, em dashes, en dashes, hobby, and install. It requires the word Setup and the sentence about more than tripling usual member signups in a 10-day promo, once. Lists in the rendered text use an Oxford comma.

### Checks

`npx tsc --noEmit` was clean. `npx next build` compiled successfully and, after `force-static`, lists `○ /memberships`. It generated 155 pages. The build's TypeScript step passed.

`npx vitest run --maxWorkers=4`: 585 files, 4820 passed, 41 skipped. New file: `components/marketing/memberships/memberships-home.test.tsx`. Updated because the new link or path is now in the assertion list: `proxy.test.ts` (allow `/memberships`, reject `/memberships/extra` and `/memberships-extra`), `lib/marketing/site.test.ts` (public page list, Open Graph, sitemap URL), `components/marketing/launch-home.test.tsx` and `components/marketing/shows-home.test.tsx` (Memberships href).

`npm run lint`: 8 errors and 39 warnings. Same totals as the 2026-12-15 sidebar note. None are in the files this job added. The warnings in `launch-home.test.tsx` and `shows-home.test.tsx` are the existing image mock warning.

Signed-out `GET /memberships` returned 200. `GET /memberships/extra` and `GET /memberships-extra` returned 307 to `/login`. `GET /dashboard` still redirects to `/login`.

### Where

- `app/memberships/page.tsx`
- `components/marketing/memberships/memberships-home.tsx`
- `components/marketing/memberships/memberships-home.test.tsx`
- `components/marketing/marketing-chrome.tsx` (one Memberships link in the header and one in the footer)
- `components/marketing/launch-home.test.tsx`, `components/marketing/shows-home.test.tsx`
- `proxy.ts`, `proxy.test.ts` (exact `/memberships` only)
- `lib/marketing/site.ts`, `lib/marketing/site.test.ts`
- `README.md`, `STATUS.md`, `TAYLSLATE_CONTEXT.md` (the current public-pages line)
- `docs/security/S-A_FINDINGS.md` (the proxy allowlist bullet)
- `docs/SENIOR_DEV_HANDOFF.md` (this section)

No migration. No env change. `PODSCAN_LIVE` was not touched. `scripts/apply-auth-email-templates.ts` was not run. `lib/billing/plans.ts` was not edited.

2026-12-17: Header nav order is now For shows (or For brands), Pricing, Memberships, then Log in. The footer list is separate (Memberships, Terms, Privacy) and was left as it was.

## xAI provider cutover (2026-12-18)

### What changed

Every runtime model call now goes through `lib/llm/client.ts`. That module posts to `https://api.x.ai/v1/chat/completions` with `Authorization: Bearer ${XAI_API_KEY}`. There is no Anthropic SDK and no OpenAI SDK. `LLM_MODEL` selects the chat model. When it is unset or blank, the model is `grok-4.7` (`FALLBACK_MODEL`).

`callLLMWithFallback` still retries once on a refusal when the configured model is not already `grok-4.7`. `timeoutMs` is `AbortSignal.timeout` on each attempt, including that refusal retry. `maxRetries` is the extra HTTP attempts on 408, 409, 429, and 5xx, plus network and timeout errors. `0` means one attempt. The interpret, refine, and add-ring routes still pass 60s and `maxRetries: 0`, so the worst case stays two sequential calls (120s) under the 180s interpretation lock.

A missing or blank `XAI_API_KEY` throws `MissingXAIKeyError` (`XAI_API_KEY is not set`) before any request. Routes that previously returned 503 `NO_API_KEY` still do, and the message names `XAI_API_KEY`. Errors do not include the key or the Authorization header. Upstream bodies on a failed status are discarded.

IO PDF import no longer sends a native document block. `lib/imports/pdf-text.ts` extracts text with `unpdf` (pdf.js, in process, no shell-out). The extracted text plus the existing IO prompts go through `callLLMWithFallback`. A PDF with no text, or a PDF pdf.js cannot read, returns 422 and tells the brand to enter the order manually. The 10MB limit, PDF MIME check, auth, and `enforceUpload` are unchanged.

Airchecks use Deepgram when `DEEPGRAM_API_KEY` is set. Otherwise `selectTranscriptProvider` returns the unconfigured `none` provider and the cron skips. `lib/airchecks/openai-whisper.ts` is deleted. `OPENAI_API_KEY` is not read.

`/privacy` now lists xAI for AI copy and scoring. The OpenAI Whisper subprocessor line is gone. Deepgram stays. Layout and the rest of the policy are unchanged. The interpretation screen's missing-key sentence now says `XAI_API_KEY`.

### What Chris sets

In Vercel Production, set `XAI_API_KEY`. `LLM_MODEL` is optional; leave it unset to use `grok-4.7`. `ANTHROPIC_API_KEY` and `OPENAI_API_KEY` are no longer read and can be removed. Airchecks still need `DEEPGRAM_API_KEY`. This change does not set any Vercel value.

### Checks

`npm test`: 584 files, 4823 passed, 41 skipped.

`npx tsc --noEmit`: clean.

`npm run build`: compiled, 155 pages.

`rg -n -i "(anthropic|ANTHROPIC_API_KEY|OPENAI_API_KEY|openai-whisper)" app lib components package.json .env.example` has one hit: `lib/api/approvals/decide.test.ts` keeps `@anthropic-ai` inside the source scan that proves approval routes do not import an LLM client, email, or xAI. That string is the guard, not a runtime call.

No migration. `lib/billing/plans.ts`, Stripe, DocuSign, and Resend were not edited.

### Follow-up after live xAI testing (same PR)

`grok-4.7` stays the default. Do not switch briefs, pitches, or customer-facing strategy to `grok-4.3`.

IO PDF import now refuses extracted text under 120 non-whitespace characters with a 422 before the model is called. The 33-character `past-campaign.pdf` stub was inventing a full order. A real extraction still needs enough text (`io-readable.pdf` in tests). Model JSON may arrive in a markdown fence; that fence is stripped before `JSON.parse`, the same way brief interpretation already does.

The IO prompt now says every field must be copied from the PDF, and it maps `:60 Pre/Mid` to `mid-roll` and `:60 + :15 Cut` to `mid-roll` when the line names no other position.

Brief interpretation and the outreach pitch ban em dashes and require the Oxford comma. Summaries and ring reasoning stay in plain English, not goal codes or notes like "No library analog". Pitches do not name a current sponsor. They ask for open dates and rates, and they do not force a cheaper-product comparison.

Follow-up checks: `npm test` 585 files, 4828 passed, 41 skipped. `npx tsc --noEmit` clean. `npm run build` compiled.

## INTERPRET TIMEOUT AND WAITING STATE (2026-12-29)

Live smoke on Dec 29, 2026: `POST /api/campaigns/[id]/interpret` failed twice with `[interpret] LLM call threw: The operation was aborted due to timeout` on production deploy `dpl_5ATnCnZvMJnG5mqF1UGfq5GrPBw1` (sfo1). The product URL read still worked, so `XAI_API_KEY` was fine. The interpret prompt is heavier. `LLM_MODEL` is unset, so the client uses `grok-4.7`. That model defaults to `reasoning_effort: high`. The client was not sending `reasoning_effort` at all.

### What changed

`lib/llm/client.ts` accepts optional per-call `reasoningEffort` (`low` | `medium` | `high` | `xhigh`) and sends it as Chat Completions `reasoning_effort`. The field is omitted when the caller does not set it, and omitted for model ids that contain `non-reasoning` (those models 400 on the parameter). Other callers are unchanged.

`POST /api/campaigns/[id]/interpret` passes `reasoningEffort: "low"`. Timeout stays 60s. Retries stay 0. Worst case is still two sequential calls (120s) under `LOCK_TTL_MS` (180s), with 60s headroom. The route now exports `maxDuration = 180`. Vercel's project default is already 300s; 180s keeps a stuck interpret from outliving the lock.

The interpretation page waiting state is an Ink & Gold card. Three steps advance every 8 seconds: Reading your product, Understanding your customer, Scoring shows. The active mark uses `animate-pulse motion-reduce:animate-none`. A failed interpret shows a card with Try again, which re-POSTs `/interpret`. Empty-pattern and persist-failed banners still ask for a refresh, because those states are not a fresh interpret.

### Measurement

This build environment had no `XAI_API_KEY`. Vercel MCP lists the production and preview keys and will not decrypt them. Live timings of grok-4.7 default vs grok-4.7 low vs `grok-4.20-0309-non-reasoning` on the SaunaBox brief were therefore not run here. The production abort at 60s is the measured failure. xAI documents grok-4.7 default effort as high, and low as the latency-sensitive setting. After merge, re-run the SaunaBox brief on production and confirm interpret returns rings inside 60s.

### What did not change

Scoring, prompt substance, other screens, `plans.ts`, migrations, env vars, and the LLM provider. Auth, ownership checks, and the existing interpret error contract stay. No secrets in code or logs.

No migration. No Vercel or Supabase dashboard change.

