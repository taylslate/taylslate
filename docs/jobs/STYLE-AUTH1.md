# STYLE-AUTH1: Ink and Gold for login, sign-up, and password pages

Paint only. Copy unchanged. No migration.

## What shipped

Login, brand sign-up, show sign-up, forgot password, reset password, and the magic-link landing page render inside `brand-app`. `AuthShell` passes `tone="ink-gold"` to `MarketingChrome` and puts `brand-app` plus the Fraunces and Figtree variable classes on that wrapper. The page sits on the warm canvas. The form sits on a white card with a hairline border, the radius token, and `shadow-sm`. Headings use Fraunces through `.brand-app` (`font-semibold` is off those headings). Primary buttons and the header "Get started" link are navy with cream text. Secondary buttons are white with a hairline border. Inputs are white with a hairline border and a navy focus border. Errors and notices stay ink or muted. Small links use `--ts-accent-text`, which is the small gold inside `.brand-app`.

`/login/show` still redirects to `/login`. It has no markup of its own.

The field class strings are also declared in `show-email-code.tsx`. That module is imported by the pitch page. A top-level import of `next/font` from the shared shell throws under Vitest, so the pitch tests stay off that import. The strings match `auth-shell.tsx`.

## Screenshots

Taken with `npx next dev` from the real routes, so Tailwind, `lib/brand/tokens.css`, and the app fonts were loaded. No database write. No email. The before shots include the local Next.js dev indicator in the lower left. The after shots hide that overlay. Desktop shots are 1280 wide. The mobile shot is 390 wide.

- `01-login-before.png`, `01-login.png`: brand login
- `02-signup-before.png`, `02-signup.png`: brand sign-up
- `03-signup-show-before.png`, `03-signup-show.png`: show sign-up
- `04-login-show-before.png`, `04-login-show.png`: `/login/show` after it redirects to `/login`
- `05-forgot-password-before.png`, `05-forgot-password.png`: forgot password
- `06-reset-password-before.png`, `06-reset-password.png`: set a new password, with the recovery cookie present
- `07-magic-before.png`, `07-magic.png`: `/auth/magic?sent=1`
- `08-login-mobile-before.png`, `08-login-mobile.png`: login at 390 wide

## Where

- `components/auth/auth-shell.tsx`
- `components/auth/show-email-code.tsx` (classes only)
- `app/(auth)/login/page.tsx` and `page.test.tsx`
- `app/(auth)/signup/page.tsx` and `page.test.tsx`
- `app/(auth)/signup/show/page.tsx` and `page.test.tsx`
- `app/(auth)/forgot-password/page.tsx` and `page.test.tsx`
- `app/(auth)/reset-password/page.tsx`, `page.test.tsx`, `reset-password-form.tsx`, `reset-password-form.test.tsx`
- `app/auth/magic/page.tsx` and `page.test.tsx`
- `docs/screenshots/STYLE-AUTH1/`
- `docs/SENIOR_DEV_HANDOFF.md`

## Left alone

`app/(auth)/callback/route.ts`, the auth layouts (they return children and have no classes), `app/(auth)/login/show/page.tsx` (redirect only), `components/auth/turnstile-widget.tsx` (the wrapper has no palette classes), `lib/brand/tokens.css`, `lib/brand/app-fonts.ts`, `app/globals.css`, `components/marketing/marketing-chrome.tsx`, `proxy.ts`, `next.config.ts`, `lib/email/**`, `lib/billing/**`, `lib/stripe/**`, `lib/payouts/**`, `lib/airchecks/**`, and `supabase/migrations/**`. No new page, no new dependency, no copy change, no form action change, no redirect change. No migration.

## Tests

`npx tsc --noEmit --incremental false` clean.

`npx vitest run --maxWorkers=4`: see the CI check on the STYLE-AUTH1 PR (#143).

`npx eslint --max-warnings 0` on the changed TypeScript files: 0 errors, 0 warnings.

`npx next build` compiled and generated 150 pages.

Each rendered auth surface asserts `brand-app` and that the rendered markup has no `#c17a45` or `#f2ebe1`. `/login/show` does not render a shell.

## Open questions

- The field classes are copied in `show-email-code.tsx` so the pitch page does not load `next/font` under Vitest. A shared module would be a new file, which this job does not add.
- The reset page without the recovery cookie still shows "Reset link invalid" in the same shell. The screenshot is the form.
- The Turnstile widget was left as-is. It has no palette classes on its wrapper.
