# STYLE-ONBOARD1: Ink and Gold for brand and show onboarding

Paint only. No migration. Copy unchanged.

## What shipped

The role picker, every brand onboarding step, and every show onboarding step render inside `brand-app`. The page background is the warm canvas. The header is white with a hairline, and the wordmark uses `.ts-wordmark`. Fraunces and Figtree variable classes sit on the same element as `brand-app` and `onboarding-flow`.

Each brand step and each show step, including both summary screens, puts the step on a white card with a hairline and a soft shadow. Headings pick up Fraunces from `.brand-app`. Primary actions are navy with the accent foreground. Selected choice chips use that same navy fill. Unselected chips are white with a hairline. Progress bars and the role-picker marks use gold. The numbered marks on both welcome steps use the small gold text color and a gold border. Inputs, selects, textareas, and the geography file field are white with a hairline and a navy focus border. The age sliders use a gold accent.

One existing apostrophe in the geography empty state is written as `&apos;` so eslint accepts the file. The sentence still reads the same.

## Screenshots

Taken with `npx next dev` from a throwaway preview at `/auth/magic/style-onboard-preview`, so Tailwind, `lib/brand/tokens.css`, and the app fonts were loaded. The stub rendered sample profiles and was not committed. A local mock answered the role picker's session check. Nothing was written to the database. Desktop shots are 1280 wide. The mobile shot is 390 wide.

- `01-role-picker-before.png` and `01-role-picker.png`
- `02-brand-welcome-before.png` and `02-brand-welcome.png`
- `03-brand-categories.png`: selected chips are navy
- `04-brand-summary.png`: white card, hairline rows, gold edit links, navy finish button
- `05-show-platform.png`: selected platform is navy, the others are white
- `06-show-pricing.png`: white field, navy focus, navy continue
- `07-show-summary.png`: white card with hairline dividers
- `08-brand-step-mobile.png`: brand welcome at 390 wide

## Where

- `app/onboarding/layout.tsx`
- `app/onboarding/page.tsx`
- `app/onboarding/ink-gold.test.tsx`
- `app/onboarding/brand/onboarding-shell.tsx` and the brand step forms, including `summary/summary-client.tsx`
- `app/onboarding/show/onboarding-shell.tsx`, `multi-card-grid.tsx`, and the show step forms, including `summary/summary-client.tsx`
- `docs/screenshots/STYLE-ONBOARD1/`
- `docs/SENIOR_DEV_HANDOFF.md` (append only)

`app/onboarding/show/surfaces/**` was not edited. `lib/brand/tokens.css`, `lib/brand/app-fonts.ts`, `app/globals.css`, `components/marketing/marketing-chrome.tsx`, `proxy.ts`, `next.config.ts`, `lib/billing/**`, `lib/stripe/**`, `lib/payouts/**`, `lib/airchecks/**`, and `supabase/migrations/**` were not edited. No migration.

## Tests

`npx tsc --noEmit --incremental false` is clean.

`npx vitest run --maxWorkers=4`: 560 files, 4454 passed, 41 skipped.

`npx eslint --max-warnings 0` on the changed TypeScript files: 0 errors, 0 warnings.

`npx next build` compiled successfully and generated 150 pages.

## Left alone

Copy, form actions, API routes, redirects, analytics, test ids, and accessibility labels. The surfaces step files. Tokens, fonts, global CSS, marketing chrome, the auth proxy, and Next config.

## Open questions

- Onboarding copy still contains em dashes, including the one in `app/onboarding/show/welcome/welcome-form.tsx`. This lane left them for the copy pass.
- The surfaces step uses the shared show shell, so that step now has the white card, the navy continue button, and the gold progress mark even though its own file was not edited.
- The role-picker mark is a gold square with a navy digit. The screenshots read clearly. A contrast pass can change the digit color if it fails a check.
