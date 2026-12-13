# STYLE-IO1: Ink and Gold frame for the IO preview

Paint only. The preview PDF route is unchanged. No migration.

## What shipped

The deal page embeds the insertion order in a paper card instead of leaving Chrome's PDF viewer as a dark block. Brand and show use the same deal client (`Wave12DealClient`), so both roles render one shared frame, `components/deals/IoPreviewFrame.tsx`. There is no second iframe.

The frame is a white paper card, a hairline border, and the radius token (8px inside `.brand-app`). The header is an `h2`, so Fraunces comes from `.brand-app`. The title stays "Insertion Order preview". The link is "Open PDF", the same gold text link as "View IO" on the deals list (`text-xs font-medium text-[var(--ts-accent-text)] hover:underline`). It opens `/api/deals/{id}/preview` in a new tab.

The iframe src is that same path plus `#toolbar=0&navpanes=0&view=FitH`. Chromium hides the toolbar and the thumbnail rail and fits the page to the width. The fragment is not sent to the server. The height stays `h-[700px]`. The iframe background uses `--ts-paper` instead of `bg-white`.

Firefox and Safari ignore the fragment and keep their own viewer inside the frame. Open PDF is the way out. A full fix for those browsers would be in-app rendering. This job does not add a PDF library.

## Screenshots

Taken with `npx next dev` and headed Chrome. The page rendered `Wave12DealClient` with a mock deal. The preview request was fulfilled with a local sample PDF. Nothing was written to the database. The temporary page and the proxy bypass used to reach it were deleted and are not in the diff. Desktop shots are 1280 wide.

- `01-brand-before.png`, `01-brand-after.png`: brand deal, awaiting countersignature
- `02-show-before.png`, `02-show-after.png`: show deal, Sign IO

## Where

- `components/deals/IoPreviewFrame.tsx` and `IoPreviewFrame.test.tsx`
- `components/deals/Wave12DealClient.tsx` (the preview block only) and `Wave12DealClient.test.tsx` (one new case)
- `docs/screenshots/STYLE-IO1/`
- `docs/SENIOR_DEV_HANDOFF.md`

## Left alone

`app/api/deals/[id]/preview/route.ts`, DocuSign send and signing, the PDF generators, the legacy deal edit, the IO generator page, `lib/brand/tokens.css`, and the rest of the deal page. No new route, no auth change, no migration.

## Tests

No existing test pinned the old iframe classes. `IoPreviewFrame.test.tsx` is new. `Wave12DealClient.test.tsx` gained one case that both roles render the fragment and the Open PDF link. No old assertion was rewritten.

`npx tsc --noEmit --incremental false` clean.

`npx vitest run --maxWorkers=4`: 576 files, 4779 passed, 41 skipped.

`npx eslint --max-warnings 0` on the four touched TypeScript files: 0 errors.

`npm run lint` still reports 8 errors and 39 warnings in other files. None are in the files this job touched.

`npx next build` compiled and generated 154 pages.

## Open questions

- Chromium still draws its own scrollbar when the fitted page is taller than 700px. When the frame is wider than the fitted page is tall, the viewer backdrop can show under the page. Styling that canvas needs in-app rendering.
- The Open PDF link omits the fragment so the new tab keeps the browser download controls.
