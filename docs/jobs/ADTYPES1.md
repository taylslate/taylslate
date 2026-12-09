# ADTYPES1

> **2026-12-09.** Historical job record. Podscan was cancelled and purged in #163 and migration 109. Do not run it or treat it as a current data source. Audience and catalog data come from Apple (`apple_rss`) plus owner-entered data and seeds.


Package buys, a read-only monthly brand statement, and DocuSign for a legacy package. Branched from origin/main `12e54a3` (migration 108 was free on main and on every remote branch).

## What shipped

- `deals.ad_type`: `host_read` (default), `package`, `impression`. Impression is named and refused by `setDealAdType`, `POST /api/deals`, delivery, and charge. No screen offers it.
- A package is N flat-rate IO lines. `splitPackageCents` uses `floor(total / N)` and puts leftover cents on the last line. The cap is 104 reads. Each line's gross is the IO rate. The existing charge adds the platform fee on top of that line, so a per-line fee can differ from a fee on the package total by a cent.
- Creating a package still inserts through `createDeal` with no `ad_type`. The route then sets the type with the service role. If that write fails, the new deal is deleted.
- IO generate, the editor POST, email send, the PDF, and `generateIoPdfFromDeal` share `packagePaymentClause`. Off-platform payment text still wins. The editor POST overwrites client money. PATCH returns 400 on a money change or on adding or removing lines.
- A legacy package (no outreach) gets **Send via DocuSign** on its IO page. The show signer is the verified owner (`shows.ownership_status` verified and a verified `show_ownership_proofs` row). With no owner the button is disabled and email send stays available. The show signs from DocuSign's own email (routing order 2, no embedded client id). Outreach deals stay on the existing send route.
- `/statements` lists the signed-in buyer's verified, charged reads for a UTC month. It is not an invoice. A cron at 13:00 UTC on days 1-3 emails the previous month at most once per brand, skips zero-read and opted-out brands, and links to the statement page.

## Where

- Migration: `supabase/migrations/108_deals_ad_type.sql` (not applied)
- Ad type and split: `lib/deals/ad-type.ts`, `lib/deals/package-lines.ts`
- IO wording: `lib/pdf/io-terms.ts`, `lib/pdf/io-pdf.ts`, `lib/pdf/io-generator.ts`
- Legacy DocuSign: `app/api/deals/[id]/io/docusign/route.ts`
- Statement: `lib/statements/monthly.ts`, `app/(dashboard)/statements/page.tsx`, `app/api/statements/route.ts`, `app/api/statements/opt-out/route.ts`
- Email: `lib/email/templates/monthly-statement.ts`, `app/api/cron/monthly-statements/route.ts`
- One-click unsubscribe from the email needs its own signing secret, which would be a Vercel env change. There is no public unsubscribe route. Opt-out is the signed-in button.

## Tests

`npx tsc --noEmit --incremental false` is clean.

`npx vitest run --maxWorkers=4`: 581 files, 4750 passed, 41 skipped.

`npx eslint --max-warnings 0` on the changed and new TypeScript files: 0 errors.

`env -u PODSCAN_API_KEY npx next build` compiled. `/statements` is in the route list.

Covered: leftover cents and the 50 cent floor, both impression guards, the freeze trigger and `setDealAdType`, client `ad_type` writes, a three-line package charge, package IO create and PATCH, the DocuSign package document and anchors, a legacy package webhook completing to `show_signed`, the DocuSign button, the legacy route's 401/404/409/429 paths, the statement ledger (23505, failed retry, opt-out, zero reads), and statement isolation.

Host-read DocuSign text for the shared fixture matches main (`pdftotext` diff empty). The PDF bytes differ only in the document id and timestamp.

## Migration

108 is written and not applied. Do not re-apply 085. `ad_type` is not on the 085 INSERT list and is not client-writable. `brand_statement_sends` is service_role only. `profiles.brand_statement_opt_out_at` is restored for authenticated and anon because profiles still has table UPDATE from migration 020.

## Open

- Package IO edit flow beyond the price lock
- A PDF of the statement
- ACH or bank debit above a spend threshold
- One-click unsubscribe from the email itself (no public route until it has its own secret)
