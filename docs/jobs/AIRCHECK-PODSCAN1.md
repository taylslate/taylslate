# AIRCHECK-PODSCAN1

> **2026-12-09.** Historical job record. Podscan was cancelled and purged in #163 and migration 109. Do not run it or treat it as a current data source. Audience and catalog data come from Apple (`apple_rss`) plus owner-entered data and seeds.


Admin and manual airchecks honor `podscanLiveEnabled()`. A skipped enclosure lookup does not fetch and does not record provider `podscan`. When the episode audio URL is known, the manual path uses the same provider choice as cron: Deepgram, otherwise Whisper before the existing shutdown date, otherwise the generic `AIRCHECK_TRANSCRIPTION_PROVIDER` endpoint.

No UI change. No screenshots. No migration. No Vercel env change. No deploy.

## Before

`lookupPodscanTranscript` returned `"PODSCAN_API_KEY is not set"` when the key was missing, and it ignored `PODSCAN_LIVE`. Transport and HTTP failures returned strings that started with `"Podscan episode lookup failed"`. `transcribeIoLine` recorded provider `"podscan"` for those errors, then fell back only to `activeTranscriptionProvider()`. With that generic endpoint unset, the saved row was `status: "failed"`, `provider: "podscan"`, and `"Podscan returned no transcript and AIRCHECK_TRANSCRIPTION_PROVIDER is off"`. The admin route returns that aircheck object.

## After

A skipped lookup (`PODSCAN_LIVE=off`, or a missing, blank, or whitespace key) returns `{ transcript: null, audioUrl: null, episodeGuid: null, error: null }` and does not call `fetch`. Failed rows use `No episode audio URL or transcription provider configured.` and do not store provider `"podscan"`. A known audio URL with `DEEPGRAM_API_KEY` set transcribes as `deepgram-nova-3` with the flag off, and that run does not call `podscan.fm`. A live lookup that is still allowed keeps `exclude_transcript=true` and still returns `transcript: null`. Live transport, HTTP, and invalid-JSON failures use `Episode lookup failed.` Server logs carry a code or status, not the key, the body, or provider text.

## What shipped

- `lookupPodscanTranscript` imports `podscanLiveEnabled` from `lib/podscan/enabled.ts` and returns before `fetch` when that helper is false.
- `transcribeIoLine` sets provider `"podscan"` only when a lookup transcript was actually stored. A skipped, empty, or failed lookup does not.
- When there is still no transcript and the audio URL is known, the manual path calls `selectTranscriptProvider(new Date())`. `deepgram` and `whisper_fallback` download with `downloadEpisodeAudio`, split with `splitAudioForWhisper` when the file is over the Whisper byte limit, and store `provider.id`. This path does not apply the cron cost cap or time budget. Otherwise the existing generic endpoint still runs. Otherwise the row fails with the fixed sentence.
- A line with no audio URL uses `YouTube line has no episode audio URL.` for YouTube, `resolved.note` when that note is already set, or the same fixed sentence. `hit.error` is not written onto the row.
- Saved errors that contain `podscan` or `PODSCAN_API_KEY` are replaced with `Transcription failed.` before they are stored.

## Files

Edited:

- `lib/airchecks/podscan-transcript.ts`
- `lib/airchecks/transcribe.ts`
- `lib/airchecks/transcribe.test.ts`

New:

- `lib/airchecks/podscan-transcript.test.ts`
- `docs/jobs/AIRCHECK-PODSCAN1.md`

Append only:

- `docs/SENIOR_DEV_HANDOFF.md`

Import only, not edited: `lib/podscan/enabled.ts`, `lib/airchecks/provider-select.ts`, `lib/airchecks/audio.ts`, `lib/airchecks/transcribe-audio.ts`, `lib/airchecks/provider.ts`, `lib/airchecks/deepgram.ts`, `lib/airchecks/openai-whisper.ts`, `lib/airchecks/redact.ts`.

## Tests

`lib/airchecks/podscan-transcript.test.ts`:

- `returns an empty hit and does not fetch when the live flag is off`
- `returns an empty hit and does not fetch when the key is missing`
- `returns an empty hit when the key is blank`
- `parses the audio URL and guid when the flag is undefined`
- `parses the audio URL and guid when the flag is on`
- `parses the audio URL and guid when the flag is 1`
- `uses a neutral sentence when the live lookup returns HTTP failure`
- `uses a neutral sentence when the live lookup returns invalid JSON`

`lib/airchecks/transcribe.test.ts` (existing cases kept, plus):

- `does not store a Podscan transcript`
- `stores status failed and does not throw when no transcript is available` (error is now the fixed sentence)
- `does not insert a second row when the line is already transcribed`
- `records the fallback provider when Podscan has no transcript`
- `does not fetch when the live flag is off and no provider is configured`
- `does not fetch when the key is missing and no provider is configured`
- `stores a Deepgram transcript when the live flag is off and the audio URL is known`
- `stores a Whisper transcript when Deepgram is unset and the live flag is off`
- `prefers Deepgram over the generic transcription endpoint`
- `stores the selected provider when Deepgram transcription fails`
- `does not store provider podscan when a live lookup fails`
- `throws when the IO line does not exist and writes no row`

The fetch mock throws if a `podscan.fm` URL is requested while `podscanLiveEnabled()` is false. The flag-off and missing-key tests also assert the recorded URL list is empty, so a swallowed fetch still fails the test.

### Evidence

```
✓ lookupPodscanTranscript > returns an empty hit and does not fetch when the live flag is off
✓ transcribeIoLine > does not fetch when the live flag is off and no provider is configured
✓ transcribeIoLine > stores a Deepgram transcript when the live flag is off and the audio URL is known
```

Those two `transcribeIoLine` cases assert `podscanUrls(fetchMock)` is `[]`. The Deepgram case expects `status: "transcribed"`, `provider: "deepgram-nova-3"`, and the mocked transcript text. The flag-off case with no provider expects `status: "failed"`, `provider: null`, and `No episode audio URL or transcription provider configured.`

Focused run: `npx vitest run --maxWorkers=4 lib/airchecks/podscan-transcript.test.ts lib/airchecks/transcribe.test.ts`

Test Files 2 passed (2). Tests 22 passed (22).

### Verify

`npx tsc --noEmit --incremental false`

Clean, exit 0.

`npx vitest run --maxWorkers=4`

550 files passed. 4380 passed, 41 skipped (4421).

`npx eslint --max-warnings 0` on `lib/airchecks/podscan-transcript.ts`, `lib/airchecks/transcribe.ts`, `lib/airchecks/transcribe.test.ts`, `lib/airchecks/podscan-transcript.test.ts`

0 errors, 0 warnings.

`npx next build`

Next.js 16.1.6 compiled successfully and generated 150 pages.

`env -u PODSCAN_API_KEY npx next build`

Next.js 16.1.6 compiled successfully and generated 150 pages. Exit 0.

`rg -n "Podscan returned|PODSCAN_API_KEY is not set|existing Podscan transcript|AIRCHECK_TRANSCRIPTION_PROVIDER is off" lib/airchecks/podscan-transcript.ts lib/airchecks/transcribe.ts`

No matches.

## Left alone

- Cron (`lib/airchecks/run.ts`, `run.test.ts`) still uses `selectTranscriptProvider` and never calls this lookup. Pass/fail scoring, `deliverAndChargeLine`, and payouts are unchanged. The manual path does not apply the cron cost cap.
- `lib/podscan/enabled.ts` was not edited. This lane only imports `podscanLiveEnabled()`.
- `app/api/admin/aircheck/route.ts` and its test were not edited. A stored failure is still returned as the aircheck object. An unexpected throw is still `{ error: "Aircheck failed" }`.
- The generic `AIRCHECK_TRANSCRIPTION_PROVIDER` path still works when Deepgram and Whisper are not selected.
- The lookup still requests `exclude_transcript=true` and still returns `transcript: null` on success. The `hit.transcript` branch remains, so a future lookup that returned text would still store provider `podscan`. New writes do not, because the lookup still forces `transcript: null`.
- No migration file. No database write.

## Open questions

None.
