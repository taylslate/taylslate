# STYLE-PITCH1: Ink and Gold for the public show pitch

Paint only. No migration. Pitch actions, token checks, and API calls are unchanged. One headline string lost its em dash.

## What shipped

`/outreach/[token]` renders inside `.brand-app`. The page background is the warm canvas. Cards stay white with the hairline and the 8px radius token. Fraunces and Figtree variable classes sit on the same element as `brand-app` and `pitch-page`, the same way the dashboard and marketing layouts load `lib/brand/app-fonts.ts`.

The header is the marketing nav wordmark: `/mark.png` plus the Fraunces "taylslate" mark, white bar, hairline. No nav links and no sign-in button were added.

Headings use the marketing hero treatment (Fraunces, semibold, tight leading). Primary actions (Accept offer, Counter terms, Set up my account, Send counter) use the navy accent and cream foreground, the same classes as "Start free". Decline and Send decline use the quiet border and band hover, the same classes as "See pricing". The invalid-link page uses the same shell.

The accepted headline is now "Nice. {brand} will reach out with next steps." Other em dashes in the file were left as they were.

## Screenshots

Taken with `npx next dev` from a throwaway preview at `/outreach/pitch-style-preview`, so Tailwind, `lib/brand/tokens.css`, and the app fonts were loaded. The stub rendered sample pitch props and was not committed. The invalid state is the real `notFound()` page at `/outreach/not-a-real-token`. Nothing was written to the database. Desktop shots are 1280 wide. The mobile shot is 390 wide.

Computed styles after the change: canvas `rgb(246, 245, 242)`, cards `rgb(255, 255, 255)`, primary button `rgb(27, 42, 74)` with cream `rgb(251, 247, 238)` and radius 8px, accent link `rgb(122, 95, 23)`, h1 Fraunces at weight 640, body Figtree. A text-node contrast pass found no pair under 4.5:1. Before, the brand link and the invalid-link sentence were copper on paper at 2.89:1.

- `01-pending-before.png` and `01-pending.png`
- `02-counter-before.png` and `02-counter.png`
- `03-decline-before.png` and `03-decline.png`
- `04-accepted-before.png` and `04-accepted.png`
- `05-invalid-before.png` and `05-invalid.png`
- `06-pending-mobile-before.png` and `06-pending-mobile.png`

## Where

- `app/outreach/[token]/layout.tsx`
- `app/outreach/[token]/pitch-client.tsx`
- `app/outreach/[token]/ink-gold.test.tsx`
- `lib/brand/tokens.css` and `lib/brand/tokens.ts` (comments only; token values unchanged)
- `CLAUDE.md`, `AGENTS.md` (the sentence that described this surface)
- `docs/screenshots/STYLE-PITCH1/`
- `docs/SENIOR_DEV_HANDOFF.md` (append only)

`app/outreach/[token]/page.tsx` and `not-found.tsx` were not edited. Their classes already read `--ts-*`, so `.brand-app` retints them. `components/marketing/marketing-chrome.tsx`, `lib/brand/app-fonts.ts`, `proxy.ts`, `next.config.ts`, `lib/billing/**`, `lib/stripe/**`, `lib/payouts/**`, `lib/airchecks/**`, and `supabase/migrations/**` were not edited. No migration.

## Tests

Existing pitch tests did not pin the old colors, so they were not rewritten. `ink-gold.test.tsx` is new. It checks the shell, the wordmark, the navy and quiet buttons, the accepted headline, and that the pitch sources do not contain the retired hex.

`npx tsc --noEmit` is clean.

`npx vitest run --maxWorkers=4`: 576 files, 4782 passed, 41 skipped.

`npx eslint --max-warnings 0` on the pitch TypeScript files: 0 errors, 0 warnings. `npm run lint` still reports 8 errors and 39 warnings in other files. None are in this change.

`npx next build` compiled successfully and generated 154 pages. `/outreach/[token]` stayed dynamic.

## Left alone

Accept, counter, decline, magic link, and email-code behavior. Token validation. Copy other than the accepted headline. Legal pages and marketing pages. `:root` token values.
