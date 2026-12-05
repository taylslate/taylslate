# ERR-LEAK3: strip raw error text from billing and payment routes, and mask invoice emails

No migration. No live Stripe, DocuSign, Resend, or database write. Status codes stay the same. `POST /api/invoices/send` was already clean after INVOICE-TO1 and was not edited.

## What changed

### ERR-LEAK3

Each catch below logs the real message with `console.error` and returns a fixed client string. A thrown value that is not an `Error` is logged as `Unknown error`. The client still gets the same generic line. Auth checks, ownership checks, Stripe and DocuSign calls, request parsing, and success bodies are unchanged.

- `POST /api/billing/upgrade` returns `Upgrade failed.` at 400.
- `POST /api/billing/downgrade` returns `Downgrade failed.` at 400.
- `POST` and `DELETE /api/billing/seats` return `Seat change failed.` at 400.
- `POST /api/stripe/connect/create-account` returns `Could not create the payout account.` at 500.
- `POST /api/stripe/connect/onboarding-link` returns `Could not create the onboarding link.` at 500.
- `GET /api/stripe/connect/status` returns `Could not load payout account status.` at 500.
- `POST /api/stripe/customer/create` returns `Could not create the billing customer.` at 500.
- `GET /api/stripe/payment-method/list` returns `Could not load payment methods.` at 500.
- `DELETE /api/stripe/payment-method/[id]` returns `Could not remove the payment method.` at 500.
- `POST /api/stripe/payment-method/setup-intent` returns `Could not start card setup.` The Stripe status (`statusCode`, or 500) is unchanged. The `secret_key_required` branch still logs the key-mismatch hint. The JSON no longer includes `code`, `type`, or the provider message. On this commit the `message` field at the old line 82 was already inside `console.error`, not the response body. The leaks were the `Stripe error:` body and the generic catch.
- `GET /api/invoices` returns `Failed to fetch invoices.` at 500.
- `POST /api/invoices/generate` returns `Failed to generate invoice.` at 500.
- `GET /api/invoices/[id]` returns `Failed to fetch invoice.` at 500. `PATCH` still returns 400 for a `Cannot transition` failure, now with `This status change is not allowed.` Other PATCH failures return `Failed to update invoice.` at 500.
- `GET /api/invoices/[id]/pdf` returns `Failed to generate PDF.` at 500.
- `POST /api/deals/[id]/setup-intent` returns `Could not save card setup.` at 500 when the deal update fails, and `Could not start card setup.` at 502 when creation throws. The retrieve failure stays log-only and still falls through to a fresh SetupIntent.
- `POST /api/deals/[id]/charge-episode` returns `Charge failed.` at 502. The `ChargeOwnershipError` 404 body is unchanged.
- `POST /api/deals/[id]/send-to-docusign` returns `Could not generate the signing link.` (show and brand signing URL catches, 502), `Could not record the insertion order.` (500), and `Could not reach DocuSign.` (502).
- `POST /api/webhooks/stripe` returns `{ error: "Webhook rejected" }` at 400. The 200 body (`ok`, `eventId`, `eventType`, `handled`) is unchanged.

`lib/stripe`, `lib/payouts`, `lib/billing`, `lib/docusign`, `lib/airchecks`, `plans.ts`, `lib/relay`, `lib/pdf`, and `lib/data/queries.ts` were not edited.

Three handlers had an unused request argument (`connect/create-account`, `connect/status`, `payment-method/list`). It was removed so `eslint --max-warnings 0` is clean. The handlers still do not read the request.

### INVOICE-MASK1

`maskInvoiceForViewer` copies an invoice and sets `bill_to_email` to `Sent through Taylslate` always. `from_email` stays only when `revealPublisher` is true. That flag is true for `isShowsAdmin`, `deal.agent_id`, a caller whose show profile id is `deal.show_profile_id`, or `revealPublisherContact(deal, userId, false)` (an unlocked Wave 12 deal). A missing deal stays masked.

The deal is loaded once per request with the service role: `insertion_orders` selected as `id, deals!deal_id(<party columns>)`. The columns are `id, agent_id, brand_id, agency_id, outreach_id, show_profile_id, show_signed_at, brand_signed_at, status`. No contact column is selected.

The mask runs on `GET /api/invoices` (every row), `GET` and `PATCH /api/invoices/[id]`, `POST /api/invoices/generate`, and before `generateInvoicePdf` on `GET /api/invoices/[id]/pdf`.

`app/(dashboard)/invoices/[id]/page.tsx` already renders `invoice.from_email` from that API. No JSX change. When the value is `Sent through Taylslate`, the page shows that text. The invoices list already used `MASKED_CONTACT` and was not edited. `POST /api/invoices/send` and `POST /api/invoices/pdf` were not edited.

## Tests

`npx tsc --noEmit --incremental false` exited 0 with no output.

`npx vitest run --maxWorkers=4`: 543 files, 4326 passed, 41 skipped.

`npx eslint --max-warnings 0` on every changed TypeScript file: 0 errors, 0 warnings.

`npx next build` compiled successfully and generated 150 pages.

New tests throw a database-shaped `Error` and a non-`Error` value on each changed catch. They assert the fixed client string, the status, that the raw text is absent from the JSON, and that `console.error` still receives the real message (or `Unknown error` when the throw is not an `Error`).

Invoice tests: a brand on a locked deal sees masked `bill_to_email` and masked `from_email`. The publisher (`agent_id`) and a show-profile caller see `from_email`. An unlocked Wave 12 brand sees `from_email`. `bill_to_email` is never the stored value in the JSON or in the object passed to `generateInvoicePdf`. A missing invoice is still 404.

## Left alone

- `app/api/invoices/send`, `app/api/invoices/pdf`, `lib/pdf/invoice-pdf.ts`, `lib/relay/**`, `lib/data/queries.ts`.
- Charge ownership 404, Stripe webhook verification, payout logic, idempotency, and success bodies.
- The invoices list page. It already prints `Sent through Taylslate` and does not render a raw invoice email.
- The deal SetupIntent retrieve catch. It logs and creates a fresh intent. It does not return the error.

## Open questions

- `bill_to_address` and `from_address` still travel on the invoice JSON and into the PDF. This job only masks the two email fields.
- `POST /api/invoices/pdf` still accepts a client invoice. INVOICE-TO1 left that route alone, and this job does too.
- The party read uses the PostgREST embed `deals!deal_id`. If that hint fails in production, these invoice routes return the fixed 500 and do not reveal either email.
- `POST /api/stripe/payment-method/setup-intent` still logs an 8-character prefix of `STRIPE_SECRET_KEY` before the try. That log was already there. This job did not change it.
- Screenshots are a throwaway HTML stub of the invoice detail From / Bill To block, using the signed-in dashboard colors. The stub was not committed. `01` and `03` look the same because both states render a revealed from address. `02` shows `Sent through Taylslate` in both columns. The sample publisher contact is the fixture already used by the invoice detail test.
