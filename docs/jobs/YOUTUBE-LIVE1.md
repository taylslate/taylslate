# YOUTUBE-LIVE1

Date: 2026-11-30

Bring the YouTube integration in line with the YouTube API Services Developer Policies updated 2026-11-06. Sections used: III.E.2, III.E.4.d, III.E.4.h, III.E.6, III.D.3, and III.E.4.b.

## What changed

- New writes to `youtube_channels` set `subscriber_count`, `video_count`, `total_view_count`, `avg_recent_views`, and `avg_views_method` only for a channel with an active `youtube_oauth_connections` row.
- Unconnected pulls do not call the uploads playlist, so `avg_recent_views` is not computed for them.
- New unconnected writes do not set `keywords`, `topic_categories`, or `niche_tags`. Existing values on a row are left in place.
- `saveChannelEmails` does not insert. The email cron is off unless `YOUTUBE_EMAIL_CAPTURE` is `1` or `true`, and even then it does not fill the table.
- The bulk category pull is off unless `YOUTUBE_BULK_DISCOVERY` is `1` or `true`. The queue and `runPullQueue` remain.
- `lib/youtube/live.ts` loads `channels.list` statistics on demand, in batches of 50, with a process-memory cache of at most 24 hours, and commits 1 unit per call on the existing quota ledger as job `refresh`.
- Brand library search no longer sorts or filters on stored view counts. Counts on the read model come from the live response. `averageViews` is null.
- Library rank for an unconnected channel ignores API statistics. A connected channel may still use stored views and subscribers.
- Outreach contact order is show contact on the show row, then the podcast RSS owner address, then one live YouTube description. The YouTube address is `threadOnly` and is not written to `youtube_channel_emails`. `app/api/outreach/route.ts` already copies the resolved address onto `outreaches.sent_to_email`.
- Active grants are re-checked every 30 days. Statistic columns for a channel are cleared 7 days after revocation or reauth, unless another active grant remains.

## Files

- `lib/youtube/policy.ts`, `live.ts`, `authorized.ts`, `retention.ts`, `contact.ts`, and their tests
- `lib/youtube-library/store.ts`, `pull.ts`, `refresh.ts`, `read.ts`, `brand-read.ts`, `emails-backfill.ts`
- `app/api/cron/youtube-library-pull/route.ts`, `youtube-library-refresh/route.ts`, `youtube-library-emails/route.ts`
- `lib/relay/recipient.ts` and `lib/relay/recipient.test.ts` (the contact step only)
- `docs/YOUTUBE_DATA_POLICY.md`

## Handoff section

`docs/SENIOR_DEV_HANDOFF.md` is already edited by open PRs 135 and 136. This job does not append to it. The section below is what should be appended after those PRs land.

### 2026-11-30 YOUTUBE-LIVE1

Non-Authorized YouTube statistics and the reusable channel email list are no longer written. The bulk category pull is off unless `YOUTUBE_BULK_DISCOVERY` is `1` or `true`. Brand counts come from a live `channels.list` call, cached in process memory for at most 24 hours, and are not turned into `avg_recent_views`. Unconnected library rank does not use API statistics. Outreach tries the show contact, then the RSS owner address, then one live description, and does not store that description address in `youtube_channel_emails`. Active OAuth grants are re-checked every 30 days. Statistic columns are cleared 7 days after revocation. Existing rows are not deleted here. Policy notes are in `docs/YOUTUBE_DATA_POLICY.md`.

## Not edited on purpose

- PRs 135 and 136 touch `lib/discovery/**`, `lib/scoring/index.ts`, and `docs/SENIOR_DEV_HANDOFF.md`. Live discovery in `lib/discovery/discover-shows.ts` still passes API statistics through `youtubeChannelToShow` in `lib/discovery/format-discovered-show.ts`. That path can still set `audience_size` from views and a flat rate from subscriber count. This job does not edit those files.
- `app/(dashboard)/shows/search/search-client.tsx`, `app/(dashboard)/shows/search/youtube/[channelId]/page.tsx`, and `app/api/library/creators/route.ts` are outside this job's file list. The read model now includes `viewCount` and `ownSignalDisclosure`. Those three files do not render them. `averageViews` is null, so the current screens say views are not listed instead of showing a derived average. Subscriber and video counts on those screens are the live values when the API returns them.
- No migration. No update or delete of the existing 15,706 channel rows or 5,238 email rows. No Stripe, payout, billing, aircheck, or `plans.ts` edits. No Vercel env change and no deploy.

## Review fix (2026-12-01)

Library matches are kept only after a live `channels.list` size check. `search.list` runs when fewer than 10 channels survive that check, even if the raw library query was longer. Those live counts are not written. `stats_refreshed_at` stays put while old Non-Authorized stats or tags remain on the row. The search list and the channel page render the III.E.4.h disclosure next to Taylslate tags.

## Open decisions

- Stored statistic columns and `youtube_channel_emails` rows need a cleanup Chris names. This job does not null or delete them.
- `title`, `description`, `thumbnail_url`, `country`, and `default_language` are still written for unconnected channels so search can find them. III.E.4.d allows only limited Non-Authorized Data. These identity fields are the gray area.
- `keywords`, `topic_categories`, and `niche_tags` already on a row stay. New unconnected writes do not add them. Ranking still matches the brief against tags we already stored.
- `made_for_kids` is still stored from `status.madeForKids` so the kids filter keeps working. It is not a metric. Confirm whether status counts as API Data we should stop storing.
- Live lookups share the `refresh` quota job. A dedicated job name needs a migration and a change to `youtube_quota_commit`.
- Turning `YOUTUBE_BULK_DISCOVERY` on also turns the 30-day refresh sweep back on. That sweep deletes unconnected rows whose `stats_refreshed_at` is older than 30 days. Leave the flag off until the cleanup is named.
- The III.E.4.h disclosure string is on the read model and is not yet on the search screen or the channel page.
