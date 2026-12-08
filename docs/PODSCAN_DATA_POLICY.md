# Podscan data policy

December 8, 2026. PODSCAN-CLEAN removed the live Podscan path in code. The app makes no Podscan request. Stored columns and rows stay. Turning off PODSCAN_LIVE and deleting PODSCAN_API_KEY in Vercel are Chris's steps.



Podscan's API terms ban server-side storage and derivative databases. A short cache and temporary analysis during a request are allowed. Taylslate stores one Podscan field: `podscan_id`.

## What may be stored

- `shows.podscan_id` and the same id when it is only a reference on another row.
- Fields we own: our scores, our reasoning text, our rate card when a show or an operator entered it, YouTube measurements, and labels such as `data_sources`.
- Fields that come from RSS, Apple, or the show itself (feed URL, Apple id, a number the show typed).

## What is live only

Audience and listener estimates, demographics, Podscan sponsor lists, engagement and ranking scores, descriptions, artwork, categories, and any other Podscan payload.

`lib/podscan/live.ts` loads those by `podscan_id` when a request needs them. The cache is process memory, at most 24 hours, and capped at 400 ids. It is not written to Postgres, disk, or the Next data cache (`cache: "no-store"`).

If Podscan is down or returns nothing, the field is unknown. Callers do not substitute 0 or any other invented number. Pricing math is unchanged: an unknown audience does not produce a fake download count.

Audience order when a number is required:

1. Show-claimed or self-reported (`ownership_status` claimed or verified, `is_claimed`, `min_buy`, or a source of onboarding, agent import, show, manual, seed, or roster).
2. A live Podscan audience, if this request can fetch one.
3. A non-Podscan measurement we store (YouTube, or a row that was never filled from Podscan).
4. Unknown.

## What must not be persisted

Do not write Podscan payload onto `shows`, `show_profiles`, `campaigns.scored_shows`, or `airchecks.transcript_text`. Conviction scoring may read Podscan fields in memory for that request. The row it stores is our score and our reasoning, not the Podscan payload.

Aircheck transcription does not store Podscan transcript text. `lib/airchecks/podscan-transcript.ts` leaves `transcript` null. Our own transcription is the path that fills `airchecks.transcript_text`.

Rows saved before this policy still hold old Podscan copies. Clearing them is a separate step. This policy does not delete or update existing rows and does not drop columns.

## Cutover

After `PODSCAN_LIVE=off`, or after `PODSCAN_API_KEY` is removed, the app makes no Podscan call through `getPodscanClient` or `getPodscanClientSafe`. The policy still applies while the key exists. `open_catalog` data is ours to store and display, subject to `docs/OPEN_CATALOG.md`. `lib/airchecks/podscan-transcript.ts` reads the key on its own and does not use the flag.
