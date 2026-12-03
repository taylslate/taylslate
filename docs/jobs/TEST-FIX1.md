# TEST-FIX1: Hermetic YouTube unit tests

No production code changed. `lib/stripe`, `lib/payouts`, `lib/billing`, `lib/airchecks`, `plans.ts`, and migrations were not edited.

## What changed

`readYoutubeLibraryMatches` calls the live channel lookup when `YOUTUBE_API_KEY` is set and the caller did not pass `liveStats`. A rejected YouTube response still comes back as available, with an empty stats map, so the live floor drops library rows. Four tests assumed the key was unset:

- `lib/youtube-library/read.test.ts` — returns every category match and does not call live when at least 10 match
- `lib/youtube-library/read.test.ts` — runs the live search when fewer than 10 match and keeps library shows first
- `lib/youtube-library/read.test.ts` — runs the live top-up only when the combined total is under 10
- `lib/discovery/discover-shows.test.ts` — gives primary and adjacent matches the same topical input

Both files now stub `YOUTUBE_API_KEY` to `""` before each test and call `vi.unstubAllEnvs()` after each test. A shell or CI value cannot turn the live floor on, and a test that sets the key puts the process environment back when it finishes.

## Verify

Ship commands are recorded in the PR.
