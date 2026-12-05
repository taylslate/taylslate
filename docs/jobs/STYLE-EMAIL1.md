# STYLE-EMAIL1: Ink and Gold for every Taylslate email

Restyle only. No migration. Copy, subjects, links, from, reply-to, and variables are unchanged.

## What shipped

`lib/email/layout.ts` now uses the signed-in Ink and Gold hexes. Email clients ignore CSS variables and web fonts, so the values are literal.

- Field stays white `#ffffff`.
- Ink `#141c2b`, muted `#46526a`, hairline `#ddd8ce`.
- Links stay gold `#8c6e1f` on that white field.
- Buttons are navy `#1b2a4a` with cream text `#fbf7ee` and an 8px radius.
- The thin top bar is navy.
- Headings and the wordmark use `Georgia, 'Times New Roman', serif` in place of Fraunces. Body copy stays on `EMAIL_FONT`.

Templates already read `emailColors`, so their rendered HTML picks up the new palette without copy or markup edits. `buildFromAndReply` in `lib/email/templates/outreach.ts` was not edited. The white-field check (`#ffffff`) and the no-paper check (`#f2ebe1`) in `assertShowOtpTemplate` are unchanged. `scripts/apply-auth-email-templates.ts` was not run.

Invoice and IO data-table headers stay on ink with cream text. They are not buttons.

## Screenshots

Rendered from `lib/email/preview.ts` sample HTML in headless Chrome. Nothing was sent. The throwaway HTML was not committed.

- `01-outreach-before.png`: outreach pitch on the previous ink button, 1280 wide
- `01-outreach.png`: same pitch, navy bar and navy button, 1280 wide
- `02-io-ready.png`: IO ready to sign, 1280 wide
- `03-invoice.png`: invoice with the line-item table, 1280 wide
- `04-login-otp.png`: sign-in code, 1280 wide
- `05-magic-link.png`: login magic link (`login-magic`), 1280 wide
- `06-outreach-mobile.png`: outreach pitch, 390 wide

## Files

- `lib/email/layout.ts`
- `lib/email/layout.test.ts`
- `lib/email/preview.test.ts`
- `lib/email/templates/auth.test.ts`
- `lib/email/templates/login-otp.test.ts`
- `lib/email/templates/outreach.test.ts`
- `docs/screenshots/STYLE-EMAIL1/`
- `docs/SENIOR_DEV_HANDOFF.md` (append only)

No template source file needed an edit. `lib/email/send.ts`, `lib/email/addresses.ts`, `lib/relay/**`, `app/api/webhooks/resend/**`, `lib/brand/tokens.css`, `lib/brand/app-fonts.ts`, `app/globals.css`, and `supabase/migrations/**` were not edited.

## Tests

`npx tsc --noEmit --incremental false` is clean.

`npx vitest run --maxWorkers=4`: 559 files, 4453 passed, 41 skipped.

`npx eslint --max-warnings 0` on the six changed TypeScript files: 0 errors, 0 warnings.

`npx next build` compiled successfully and generated 150 pages.

Color assertions cover the layout plus auth (`auth-magic-link` and the OTP template), outreach (`outreach-pitch`), and IO/invoice (`io-ready`, `invoice`). Every preview rejects `#f2ebe1`, `#1c1915`, and `#c17a45`.

## Left alone

- All copy, subjects, links, from addresses, reply-to, headers, and template variables.
- The outreach reply-to override, including the relay address switch.
- Hosted Supabase auth templates. Pushing the new auth HTML live needs a separate OK from Chris.
- Checked-in `docs/email-previews/*.html`. That directory is outside this job's file list.
- `docs/EMAILS.md`, `README.md`, and `STATUS.md`, which still describe a thin ink header bar.

## Open questions

- Should the checked-in `docs/email-previews/*.html` files be regenerated in a follow-up? They still show the old ink button.
- Should `docs/EMAILS.md`, `README.md`, and `STATUS.md` drop the "thin ink header" line? They are outside this job's file list.
- Invoice and IO table headers use ink `#141c2b`, not navy. Say if those bars should match the button.
