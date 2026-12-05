# SOCIAL1

Social handles and profile links on sellable surfaces, a Facebook surface type, and a stored proof-of-delivery link on social IO lines.

## What shipped

A creator can set a handle and an https profile link on each surface in onboarding and in settings. Facebook post is a surface type. Saving an existing surface updates that row in place, so `io_line_items.show_surface_id` stays attached. A new draft without an id is inserted. A row left off the list is deleted.

A brand does not receive `handle` or `profile_url` until the same unlock the contact email uses: both sides signed, status present, and not cancelled. The show owner and an admin see the values. `listPublishedSurfacesForShows` takes the viewer id and nulls the two fields for every other show. A missing viewer, an empty viewer, or a throw from `contactVisibleShowIds` nulls every group. The Data API still cannot select those columns as `authenticated`. App reads use `supabaseAdmin`. `fetchSurfaceAttachment` does not select them.

On a deal both sides have signed, the show side (`show_profile_id` or legacy `agent_id`) can POST an https proof link for a line that has `show_surface_id`. A resubmit overwrites the stored URL and timestamp. Before both signatures the POST is 409. The brand sees the link and the date on the IO. The link does not mark the line delivered and does not charge, pay out, aircheck, or make good.

## Files

- `supabase/migrations/105_social_surfaces_delivery_proof.sql` and its test. The SQL is the live file. It was not edited and not applied from this branch.
- `lib/shows/surfaces.ts`, `lib/shows/social-links.ts`, `lib/shows/surface-visibility.ts`
- `lib/data/show-surfaces.ts`, `lib/data/types.ts` (the two proof fields on the IO line)
- `components/shows/SurfaceEditor.tsx`, `components/shows/SurfaceAddons.tsx`
- `components/io/DeliveryProof.tsx`, mounted from `components/io/IOGeneratorForm.tsx` on surface lines only
- `app/api/show-surfaces/route.ts` is unchanged. It already returns the owner list.
- `app/api/deals/[id]/delivery-proof/route.ts`
- `app/onboarding/show/surfaces/surfaces-form.tsx` and `app/(dashboard)/settings/show-surfaces/show-surfaces-form.tsx`: `toDraft` only
- `app/(dashboard)/campaigns/[id]/page.tsx` and `plan/page.tsx`: the `listPublishedSurfacesForShows` calls now pass the viewer id

Two test files outside the Owns list had to change or the suite would not pass:

- `app/(dashboard)/campaigns/[id]/plan/page.test.tsx` expects the viewer argument. The page now loads `getAuthenticatedUser()`.
- `app/(dashboard)/campaigns/[id]/plan/media-plan-builder.test.tsx` fills `handle` and `profile_url` on a `SellableSurface` literal.

## Tests

`npx tsc --noEmit --incremental false` is clean.

`npx vitest run --maxWorkers=4`: 535 files, 4316 passed, 41 skipped.

`npx eslint --max-warnings 0` on the changed TypeScript files: 0 errors.

`npx next build` compiled and generated 150 pages.

Required cases that passed: pre-unlock brand JSON has no handle or profile URL and the route does not select those columns; migration 105 text; `surface-visibility.test.ts`; delivery-proof route tests (401, 404, 409, 400, 429, 503, overwrite, thrown DB text stays out of the JSON); `SurfaceAddons` and `DeliveryProof`.

## Locked render

A throwaway script (not committed) called `redactSurfaceSocials` with a null viewer on a surface whose handle was `zz-manual-handle` and whose profile URL was `https://zz-manual.example/secret`, then rendered `SurfaceAddons`. The HTML and the JSON props contained neither string. The add-on line still showed "Facebook post" and the price. The brand screenshot is the unlocked appearance, where the server has already sent the values.

## Left alone

`app/api/deals/[id]/route.ts`, `app/api/deals/[id]/io/**`, `lib/data/queries.ts`, `lib/relay/**`, `lib/pdf/**`, `lib/delivery/**`, `lib/make-goods/**`, `lib/billing/**`, `lib/stripe/**`, `lib/payouts/**`, `lib/airchecks/**`, and `lib/billing/plans.ts`. No new dependency. No Vercel env change. No deploy. No live database write. Proof does not change `verified`, `actual_post_date`, or `episode_url`.

## Show side can open the IO

`app/(dashboard)/deals/[id]/io/page.tsx` loads `GET /api/deals/[id]`. `callerOwnsDeal` in that route returns true when `deals.show_profile_id` matches `getShowProfileByUserId`. The existing test "GET redacts the outreach token for the owning show" expects 200. No routing change.

## Open questions

- Settings now writes the saved rows back into the editor, so a surface added in that session keeps its id on the next save. Onboarding still sends only the drafts it loaded. A surface added there has no id until reload, so a second save before reload inserts a new row and deletes the previous one.
- Migration 105 is already on prod. This branch only adds the file. Do not paste it again.

## Screenshots

`docs/screenshots/SOCIAL1/`. Desktop shots are 1280 wide. The mobile shot is 390 wide. Sample data only. The stub was not committed.
