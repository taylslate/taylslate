# ERR-LEAK2: strip raw error text from non-billing API routes

> **2026-12-09.** Historical job record. Podscan was cancelled and purged in #163 and migration 109. Do not run it or treat it as a current data source. Audience and catalog data come from Apple (`apple_rss`) plus owner-entered data and seeds.


No page, style, auth check, or migration was edited. HTTP status codes stay the same. Billing, Stripe, invoice, payout, DocuSign send, charge, setup-intent, and webhook routes were not edited.

## What changed

Each catch below logs the real message with `console.error` and returns a fixed client string. A thrown value that is not an `Error` is logged as `Unknown error` and the client still gets the same generic line.

- `POST /api/campaigns/deals` pushes `Could not create a deal for this show.` on `errors`. The show id and `err.message` stay on the server log. The 200 body is still `created`, `failed`, `errors`, `campaign_id`, `skipped`.
- `POST /api/campaigns/outreach/generate` returns `Outreach generation failed.` at 500.
- `POST /api/deals` returns `Failed to create deal` at 500, the same string as a null insert. `GET /api/deals` already returned `Failed to fetch deals`; it now also logs the message, still not the body.
- `POST /api/deals/import` returns `Extraction failed` at 500 for a PDF or past-campaign throw that is not `PastCampaignImportError`. `PastCampaignImportError` stays, including `code` when set. Those messages are fixed product copy (file type, size, row cap, missing API key, column mapping). They do not wrap a database error.
- `POST /api/shows` returns `Show created, but the roster link failed.` at 500 and still includes the created `show`. `claimShow` throws `error.message` from the roster insert, so that text is log-only.
- `POST /api/shows/[id]/enrich` awaits the podcast and YouTube helpers, so a provider throw reaches the catch. `PodscanError` returns `Could not enrich this show from Podscan.` The status mapping is unchanged: missing status or 5xx becomes 502, and a lower status such as 429 is kept. Any other throw is still `Internal server error` at 500.
- `POST /api/shows/enrich-batch` already stored `status: "error"` and `Internal server error`. No handler change. A regression test locks that a thrown database string does not appear in `details`.
- `DELETE /api/admin/seed-deal` returns `Teardown aborted before any deletion.` for `SeedTeardownQueryError`, `Teardown failed.` for any other throw, and fixed lines for outreach delete, deal verification, show delete, and campaign delete. Supabase `error.message` is only in the log. The `blockers`, `survivingDeals`, and partial `deleted` id lists stay. They are the admin seed tool's diagnostic payload, not a library error string.
- `POST /api/admin/aircheck` returns `IO line not found` at 404. That used to include the IO line item id from `AircheckLineNotFound`. A 500 is `Aircheck failed`. A 200 still returns the stored aircheck row, including its saved `error` column.
- `crmFailure` in `app/api/crm/http.ts` returns an authored CRM validation sentence only when the message is an exact store validator string (`name is required`, the length limits, `nothing to update`, and the uuid checks). A PostgREST message that merely contains `must be` or `is required` is `CRM request failed.` at 500. The exact sign-in, role, not-found, and PGRST116 mappings are unchanged.

## Billing and payment routes left for another lane

Not edited. They still interpolate `err.message` or a provider `error.message`:

- `app/api/billing/upgrade/route.ts`, `app/api/billing/downgrade/route.ts`, `app/api/billing/seats/route.ts`
- `app/api/stripe/connect/create-account/route.ts`, `app/api/stripe/connect/onboarding-link/route.ts`, `app/api/stripe/connect/status/route.ts`, `app/api/stripe/customer/create/route.ts`, `app/api/stripe/payment-method/list/route.ts`, `app/api/stripe/payment-method/[id]/route.ts`, `app/api/stripe/payment-method/setup-intent/route.ts`
- `app/api/invoices/route.ts`, `app/api/invoices/generate/route.ts`, `app/api/invoices/[id]/route.ts`, `app/api/invoices/[id]/pdf/route.ts`, `app/api/invoices/send/route.ts`
- `app/api/deals/[id]/setup-intent/route.ts`, `app/api/deals/[id]/charge-episode/route.ts`, `app/api/deals/[id]/send-to-docusign/route.ts`
- `app/api/webhooks/stripe/route.ts`

`lib/stripe`, `lib/payouts`, `lib/billing`, `lib/airchecks`, `plans.ts`, `lib/relay`, `lib/youtube*`, and `lib/discovery` were not edited.

## Tests

`npx tsc --noEmit --incremental false` exited 0 with no output.

`npx vitest run`: 525 files, 4230 passed, 41 skipped.

`npx eslint --max-warnings 0` on every changed TypeScript file: 0 errors, 0 warnings.

`npx next build` compiled successfully and generated 149 pages.

New tests throw a database-shaped `Error` and a non-`Error` value on each changed catch. They assert the generic client string, the status, that the raw text is absent from the JSON, and that `console.error` still receives the real message.
