# SURFACES-ONBOARD-IDS

> **2026-12-09.** Historical job record. Podscan was cancelled and purged in #163 and migration 109. Do not run it or treat it as a current data source. Audience and catalog data come from Apple (`apple_rss`) plus owner-entered data and seeds.


Write the rows returned by `PUT /api/show-surfaces` back into the show onboarding surfaces draft, so a second Continue in the same session updates those surfaces in place.

No migration. No live database write. No new route.

## What shipped

`SurfacesForm.onContinue` still PUTs `sanitizeShowSurfaceDrafts` and still returns `false` when the response is not ok. On a 200 it reads the body with `res.json().catch(() => ({}))`. If `surfaces` is an array, those rows go through the existing `toDraft` and replace the drafts, including `id`. The shell still receives `null` and advances. If `surfaces` is missing or not an array, the handler does not throw and does not clear the drafts.

The PUT body comes from a ref of the latest drafts. The save handler writes the returned rows into that ref before `setDrafts`. An effect copies state into the ref after each commit (assigning the ref during render fails `react-hooks/refs`). A second Continue after a failed navigation sends the server ids even if React has not flushed `setDrafts` yet.

A second ref blocks `onContinue` while a PUT is in flight. That call returns `false` and does not start another request. A failed save (`!res.ok` or a thrown fetch) clears the ref so a retry is allowed. A successful save leaves the ref set through the caller's turn, then releases it on the following microtask. That release is what lets Continue run again after navigation throws, with the ids already on the drafts ref. The shell still disables Continue and shows its existing saving label. This lane does not change the shell.

`toDraft`, the title, the subtitle, the `SurfaceEditor` wiring, and the footnote are unchanged.

## Files

- `app/onboarding/show/surfaces/surfaces-form.tsx`
- `app/onboarding/show/surfaces/surfaces-form.test.tsx` (new)
- `docs/jobs/SOCIAL1.md` (the onboarding id note only)
- `docs/jobs/SURFACES-ONBOARD-IDS.md`
- `docs/SENIOR_DEV_HANDOFF.md` (appended section)
- `docs/screenshots/SURFACES-ONBOARD-IDS/`

## Tests

`npx tsc --noEmit --incremental false` is clean.

`npx vitest run --maxWorkers=4`: 558 files, 4439 passed, 41 skipped. The new file is included. Re-run after rebasing onto main, which already included AIRCHECK-PODSCAN1.

`npx eslint --max-warnings 0 app/onboarding/show/surfaces/surfaces-form.tsx app/onboarding/show/surfaces/surfaces-form.test.tsx`: 0 errors, 0 warnings.

`npx next build` compiled successfully and generated 150 pages.

New cases:

- A second Continue, after the first `router.push` throws, sends the same id the first response returned. The first body has one surface, `id` undefined, `type` `"newsletter"`.
- A second `onContinue` while the first PUT is in flight does not start another request.
- A 200 whose `surfaces` value is not an array does not throw and does not clear drafts. The next Continue still sends the original id, and the response itself does not fire a second PUT.

## Left alone

`app/api/show-surfaces/route.ts` and its test, `lib/data/show-surfaces.ts`, `lib/shows/surfaces.ts`, `components/shows/SurfaceEditor.tsx`, `app/onboarding/show/onboarding-shell.tsx`, `app/onboarding/show/surfaces/page.tsx`, and `app/(dashboard)/settings/show-surfaces/**`.

`lib/billing/plans.ts`, `lib/stripe/**`, `lib/payouts/**`, `lib/billing/**`, `lib/airchecks/**`, migrations, and Vercel env. No new dependency. No shared helper. The settings form still does not guard a missing `surfaces` array. This lane did not copy that throw.

## Open questions

None.

## Screenshots

`docs/screenshots/SURFACES-ONBOARD-IDS/`. Desktop shots are 1280 wide. The mobile shot is 390 wide. This lane does not change the UI, so the after shot looks like the before shot.

The shots are the real surfaces step: onboarding header, step 12 of 15, the surfaces title, one newsletter row, and Continue. Sample data came from a throwaway page that rendered `SurfacesForm` inside the onboarding layout. That page was not committed. The sample handle is `sampleshow` and the profile link is `https://example.com/sampleshow`.
