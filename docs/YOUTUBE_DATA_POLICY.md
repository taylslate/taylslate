# YouTube data policy

How Taylslate uses YouTube API Services after the 2026-11-06 Developer Policies. The sections that drive this file are III.E.2 (Data Aggregation), III.E.4.d (limited Non-Authorized Data), III.E.4.h (no derived metrics), III.E.6 (Scraping), and III.D.3 with III.E.4.b (authorization checks and deletion after revocation).

## What we store

`youtube_channels` may keep a channel id and Taylslate's own fields: `brand_flag`, `show_id`, source, and market-filter notes.

Statistics are Authorized Data. A write sets `subscriber_count`, `video_count`, `total_view_count`, `avg_recent_views`, and `avg_views_method` only when that channel has an active `youtube_oauth_connections` row. An unconnected write leaves those columns null on a new row and does not replace values already stored on an old row.

`keywords`, `topic_categories`, and `niche_tags` are derived from API text. New unconnected writes do not set them. An existing row keeps the tags it already has.

`stats_refreshed_at` does not move on an unconnected write while old statistics or API-text tags are still on the row. It moves when that row has none of those values left, or when an authorized channel's statistics were actually refreshed.

Discovery applies the video and view floor to live `channels.list` counts before it decides the library is large enough to skip `search.list`. Those counts stay in memory. They are not written for an unconnected channel. The same live call asks for `snippet` (still 1 unit per 50 channels). `snippet.country`, language, title, and description sit in that memory cache so the filters below can run. They are not written for an unconnected channel.

`youtube_channel_emails` is not written. The table stays until Chris names a cleanup.

OAuth tokens stay encrypted in `youtube_oauth_connections`. Connected channels may keep their statistics while the grant is active.

`youtube_aircheck_metrics` stays the Authorized analytics store for a connected channel. The existing housekeeping function still deletes those rows after revocation. This change also clears the five statistic columns on `youtube_channels` for that channel.

## What is live only

Brand search reads channel statistics with `channels.list` at the moment of the request. The numbers shown are the strings the API returned, parsed as integers. A missing count stays null. Nothing replaces a missing count with 0.

`avg_recent_views` is not computed for an unconnected channel. The brand read leaves `averageViews` null because the Data API does not return an average. `viewCount` is `statistics.viewCount` unchanged.

The live cache is process memory only. Its TTL is at most 24 hours (`LIVE_CACHE_MAX_MS`). It is not written to Postgres. A cache hit does not spend quota. Upload dates used for the 180-day check are not put in that cache and are not written to Postgres.

## Live discovery filters

`search.list` `regionCode=US` only biases ranking. After `channels.list`, live discovery keeps a channel whose `snippet.country` is in the brief's market. A brief that names no market uses `US`. A brief that names the United Kingdom uses `GB` (YouTube's code). An explicit code outside that list (`GB`, `AU`, `NZ`, `IN`, and the rest) is dropped even when the title is English. A missing country stays only when `defaultLanguage` or the title and description read as English.

`isLikelyBrandChannel` in `lib/youtube/brand-channel.ts` drops a product-brand or competitor storefront. It flags the searching brand's own title, one strong storefront phrase with no creator-media signal, company voice plus a commercial token with no creator-media signal, or a title that ends in Inc, LLC, Official, Store, Shop, or Co. A podcast, a review, or a creator line (`I`, `my`, `host`, `podcast`, `review`, `merch`, `favorite`) blocks the phrase and the company-voice rules. A bare link to the brand's domain does not drop a channel. The exact phrases are in that file.

Live discovery also drops a channel whose newest known upload is older than 180 days. The date is the newest `publishedAt` from the uploads playlist when that call returned one, otherwise the newest `search.list` `publishedAt` for that channel. A missing date does not invent a drop. The date is not stored.

`passesLiveSizeFloor` is still video count at least 10 and views per video at least 5,000. It does not have an upload date. The 180-day check runs on the live search, where those timestamps exist. An explicit non-US `snippet.country` on the live lookup also drops a library row before it can skip `search.list`. That country is not written back onto the row.

A YouTube description used for outreach is fetched once for that send, with `part=snippet`. It is not cached and it is not inserted into `youtube_channel_emails`. The address is returned to the outreach creator, which stores it on `outreaches.sent_to_email` for that thread.

## Quota

`channels.list` costs 1 unit per call, including a batch of up to 50 ids. Live lookups commit those units on the existing daily ledger as job `refresh`. The quota check allows `pull`, `refresh`, `email_backfill`, and `aircheck_captions`. A separate job name would need a migration, and this change does not add one.

If the ledger accepts 0 units, the remaining batches are not sent.

## OAuth retention

Every 30 days, an active connection whose `last_verified_at` is older than that is refreshed. A refresh that returns `invalid_grant` is marked `reauth_required`.

Authorized statistics are deleted within 7 days of revocation. That covers `status = revoked` using `revoked_at`, and `status = reauth_required` using `reauth_required_at`. A channel that has another active connection is left alone. The deletion nulls the five statistic columns. It does not drop the channel row and it does not drop the connection row. The SQL housekeeping function still removes revoked connection rows and aircheck metrics on its own clock.

The refresh cron runs this check while the bulk pull is off.

## Bulk discovery

`YOUTUBE_BULK_DISCOVERY` defaults off. The daily pull route returns `bulk_disabled` and does not call the Data API. The queue table and `runPullQueue` stay in the repo. Set the variable to `1` or `true` to run the old pull.

`YOUTUBE_EMAIL_CAPTURE` defaults off. The email cron returns `emails_disabled`. `saveChannelEmails` returns 0 even if the flag is on, so a reusable address list is not rebuilt.

## Ranking

Unconnected YouTube channels are not scored or ordered with API statistics. Library rank uses the brief match against tags we already store, then channel id. A connected channel may use its stored view and subscriber counts.

## Disclosure

`OWN_SIGNAL_DISCLOSURE` is the III.E.4.h sentence: Taylslate notes shown next to API counts are not from YouTube. Brand reads attach it on `ownSignalDisclosure`. The search list (`app/(dashboard)/shows/search/search-client.tsx`) and the channel page (`app/(dashboard)/shows/search/youtube/[channelId]/page.tsx`) render that sentence next to Taylslate niche tags. `app/api/library/creators/route.ts` fills the same field when the read model omits it.
