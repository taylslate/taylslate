# Taylslate emails

Every message Taylslate sends uses `lib/email/layout.ts`. Email clients ignore CSS variables and web fonts, so the layout reads hex from `inkGoldHex` in `lib/brand/tokens.ts` and uses a serif stack. The message also has a plain-text part.

- Field `#ffffff`. `inkGoldHex.canvas` is the app canvas `#f6f5f2` and is not this field. There is no white constant on `inkGoldHex`, so the field stays a literal.
- Ink `#141c2b`, muted `#46526a`, hairline `#ddd8ce`.
- A 4px navy bar `#1b2a4a` sits above the logo.
- Buttons are navy `#1b2a4a` with cream text `#fbf7ee` and an 8px radius.
- Links are gold `#8c6e1f` on the white field. Gold on the app canvas is `#7a5f17`.
- Headings and the wordmark use `Georgia, 'Times New Roman', serif` in place of Fraunces. Body copy uses `-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif`.
- Logo: `https://www.taylslate.com/mark.png`. Wordmark: `taylslate`. Footer link: `https://www.taylslate.com`.

Invoice and IO table headers use ink `#141c2b` with cream `#fbf7ee`. They are not buttons.

Regenerate the committed HTML with:

```
npx tsx scripts/preview-emails.ts
```

That writes one `docs/email-previews/<id>.html` per id from `renderEmailPreviews()` and deletes any `.html` file in that folder whose id is no longer produced. `lib/email/preview.test.ts` fails when a committed file differs from a fresh render, or when the folder has an extra `.html` file. The failure says to run the same command.

## Committed previews

36 files. The names are the ids from `renderEmailPreviews()` in `lib/email/preview.ts`.

App mail (22): `login-magic`, `login-otp`, `show-setup-magic`, `outreach-pitch`, `legacy-campaign-outreach`, `brand-accepted`, `brand-counter`, `brand-declined`, `io-ready`, `brand-reminder`, `show-countersign`, `deal-cancelled-brand`, `deal-cancelled-timeout`, `invoice`, `io-pdf`, `conversion-alert`, `roster-admin-alert`, `roster-rep-decision`, `roster-owner-notice`, `roster-dispute-alert`, `roster-rep-owner-heads-up-import`, `roster-rep-owner-heads-up-verified`.

Supabase Auth mail (14, not sent through Resend): `auth-confirm-signup`, `auth-magic-link`, `auth-otp`, `auth-recovery`, `auth-invite`, `auth-email-change`, `auth-reauthentication`, `auth-password-changed`, `auth-email-changed`, `auth-phone-changed`, `auth-mfa-enrolled`, `auth-mfa-unenrolled`, `auth-identity-linked`, `auth-identity-unlinked`.

The monthly statement (`lib/email/templates/monthly-statement.ts`) and the held-payout notice (`lib/email/templates/payout-held.ts`) also send. They are not in `renderEmailPreviews()`.

## Sign-in code

Everyone signs in with a 6-digit code. `/login` sends it through Resend with `lib/email/templates/login-otp.ts` from `EMAIL_FROM_AUTH`. The hosted Supabase Auth templates in `lib/email/templates/auth.ts` are pushed with `SUPABASE_ACCESS_TOKEN=... npx tsx scripts/apply-auth-email-templates.ts`. The code email says it expires in 10 minutes. Email OTP Expiration is set to 600 seconds.

## Senders

| Constant | From |
| --- | --- |
| `EMAIL_FROM_AUTH` | Taylslate \<auth@taylslate.com\> |
| `EMAIL_FROM_NOTIFICATIONS` | Taylslate \<notifications@taylslate.com\> |
| `EMAIL_FROM_OUTREACH` | Taylslate \<outreach@taylslate.com\> |
| `viaTaylslateFrom(name, invoices@)` | {Name} via Taylslate \<invoices@taylslate.com\> |
| `viaTaylslateFrom(name, io@)` | {Name} via Taylslate \<io@taylslate.com\> |
| Outreach pitch | {Brand} \<outreach@taylslate.com\>, reply-to outreach@taylslate.com |

`sendEmail` defaults to `notifications@` when a caller does not pass `from`.

## Managed-account reroute

`resolveManagedDelivery` in `lib/email/send.ts` sends mail for a managed profile to `MANAGED_ACCOUNT_INBOX` and prefixes the subject with the original address. Lookup is by `recipientProfileId`, then by the `to` address.

Login codes, handoff magic links, and show-setup magic links set `bypassManagedReroute`. They go to the real address so a managed account can still sign in.

Invoice send, legacy campaign outreach, and IO PDF send call `resolveManagedDelivery` before Resend. A managed recipient goes to `MANAGED_ACCOUNT_INBOX`. If that variable is unset, invoice send and IO PDF send return 409 and do not send. Legacy campaign outreach records that failure on the draft and does not send that draft.

## App mail (Resend)

| Id | Trigger | Recipient | Template | From | Reroute |
| --- | --- | --- | --- | --- | --- |
| login-otp | `POST /api/auth/login/otp` | The address typed on `/login`, or the show contact on a pitch. The response is `{ok:true}` either way and does not say whether an account exists. A code is sent only when one does, or when the address is that pitch's contact (the show account is created when the code is verified). | `lib/email/templates/login-otp.ts` | auth@ | Bypassed. Body is the 6-digit code. No link. `/login/show` redirects to `/login` |
| handoff-magic | `POST /api/admin/managed-brands/[id]/handoff` via `lib/accounts/handoff.ts` | The new brand email | `login-magic.ts` | auth@ | Bypassed |
| show-setup-magic | `POST /api/auth/magic/start` | Show email | `lib/email/templates/magic-link.ts` | auth@ | Bypassed. Link is `{origin}/api/auth/magic?token=` |
| outreach-pitch | `POST /api/outreach` | Show contact | `lib/email/templates/outreach.ts` | {Brand} \<outreach@\> reply-to outreach@ | Yes, `sendEmail` lookup by `to` |
| legacy-campaign-outreach | `POST /api/campaigns/outreach/send` | Show `contact_email` | `lib/email/templates/campaign-outreach.ts` | Taylslate \<outreach@\> | Yes, via `resolveManagedDelivery` (lookup by `to`). Subject is whatever the caller sends |
| brand-accepted / counter / declined | Show accept, counter, or decline in `app/api/outreach/[token]/_shared.ts` | Brand | `lib/email/templates/outreach-response-brand.ts` | notifications@ | Yes, `recipientProfileId` |
| io-ready | Same accept path when a deal is created, and `POST /api/outreach/[token]/accept-counter` | Brand | `lib/email/templates/io-ready-for-signature.ts` | notifications@ | Yes, `recipientProfileId` |
| brand-reminder | `GET /api/cron/deal-timeouts` on day 3 | Brand | `lib/email/templates/brand-signature-reminder.ts` | notifications@ | Yes, `recipientProfileId` |
| show-countersign | DocuSign webhook after the brand signs | Show | `lib/email/templates/show-countersignature-request.ts` | notifications@ | Lookup by `to` if that profile is managed |
| deal-cancelled | Brand cancel (`POST /api/deals/[id]/cancel`), DocuSign void, and the day-14 cron | Show | `lib/email/templates/deal-cancelled-show.ts` | notifications@ | Lookup by `to`. Timeout cron does not pass a profile id |
| invoice | `POST /api/invoices/send` | `invoice.bill_to_email` | `lib/email/templates/invoice-notice.ts` | {Name} via Taylslate \<invoices@\> | Yes, via `resolveManagedDelivery`. Profile id is the agency when the bill-to address is the agency, otherwise the brand |
| io-pdf | `POST /api/deals/[id]/io/send` | Agency email, otherwise the advertiser | `lib/email/templates/io-attachment.ts` | {Name} via Taylslate \<io@\> | Yes, via `resolveManagedDelivery` |
| conversion-alert | `GET /api/cron/conversion-alerts` | `INTERNAL_ALERT_EMAIL`, or chris@taylslate.com | `lib/alerts/conversion.ts` | notifications@ | Not applied. The cron skips managed customers before send |
| roster-admin-alert | `POST /api/reps/roster/import?mode=commit` when at least one row is newly committed | `INTERNAL_ALERT_EMAIL`, or chris@taylslate.com | `lib/email/templates/roster-links.ts` | notifications@ (default sender, not auth@) | Not applied. No `recipientProfileId`. One email per commit. Preview and a retry send nothing |
| roster-rep-decision | Admin approve or reject in `POST /api/admin/roster-links/[id]`, only the call that flips `pending` | The rep | `lib/email/templates/roster-links.ts` | notifications@ | Yes, `recipientProfileId` is the rep. A decline includes the stored note. An approval has no note |
| roster-owner-notice | Same commit, for each verified owner of a show that already existed | That owner | `lib/email/templates/roster-links.ts` | notifications@ | Yes, `recipientProfileId` is the owner. One email per owner per commit |
| roster-dispute-alert | First `POST /api/roster-links/[id]/dispute` insert | `INTERNAL_ALERT_EMAIL`, or chris@taylslate.com | `lib/email/templates/roster-links.ts` | notifications@ | Not applied. A repeat flag sends nothing |
| roster-rep-owner-heads-up-import | `POST /api/reps/roster/import?mode=commit` when a committed `link_existing` or `exclusive_conflict` row points at a verified owner | The rep | `lib/email/templates/roster-links.ts` | notifications@ | Yes, `recipientProfileId` is the rep. One row in `roster_owner_verified_notices` per link and proof. A preview, a retry, a `new_show` row, and the legacy `/api/shows/import` path send nothing |
| roster-rep-owner-heads-up-verified | Daily `GET /api/cron/roster-owner-notices`, `POST /api/admin/roster-links/owner-notices`, or a later call from O2/O4 after a proof is verified | The rep | `lib/email/templates/roster-links.ts` | notifications@ | Yes, `recipientProfileId` is the rep. The same link and proof are not mailed twice |

## Roster link mail

These messages use the default sender, `notifications@taylslate.com`. `auth@taylslate.com` is sign-in mail only. Callers do not pass `from`.

The admin alert goes out once after a commit that created at least one pending link. It names the rep's company, or full name, the count, how many rows are new shows, and how many link to shows already in the catalog. It names at most five shows. The button goes to `https://www.taylslate.com/admin/roster-requests`. A preview and a retry send nothing, because those rows are not committed.

The rep decision mail goes out only after approve or reject changes a pending link. A second call is 409 and sends nothing. The decline includes the stored review note, HTML escaped, at most 500 characters. The approval has no note.

The owner notice goes out on creation, while the link is pending, not again on approval. The recipient is a verified owner: `shows.ownership_status` is `verified` and a `show_ownership_proofs` row for that show has status `verified`. The address is `profiles.email` for that proof's `user_id`. Deal ties and show contact-email ties are not mailed. An unclaimed show gets no email and no proof lookup. A new show the rep just created is not mailed. The rep is not mailed when `user_id` is the rep. One owner with several shows gets one email listing those shows. The cap is 50 owner emails per commit. The mail says the rep (company, else full name, else "A Taylslate sales agent") listed the show, Taylslate is reviewing it, and nothing is live yet. The button "This is not right" goes to `https://www.taylslate.com/shows/roster-links/<link id>`. It does not include another rep, a rep email, commission, exclusivity, any other show, or an admin note.

The dispute alert goes to the same admin address after the first flag. It includes the show name, the rep's company or name, the owner's email, the note, and the review link. The dispute does not change the link. The rep cannot read the dispute row.

The rep heads-up is `renderRosterRepOwnerHeadsUp`. The import variant says the show already has a verified owner and the link stays pending. It says Taylslate told that owner only when that owner notice was sent. The verified-later variant says the owner verified, and that the link is pending review or approved. Neither message includes the owner's name, email, or id, a dispute, another rep, commission, or exclusivity. One notice row per link and proof. `send_failed` deletes the claim so the sweep can retry. `no_api_key` and `managed_inbox_unset` keep the row and are not retried.

A held payout for an unverified show owner sends `lib/email/templates/payout-held.ts`. The monthly statement cron sends `lib/email/templates/monthly-statement.ts`. Neither is in the preview set above. Stripe may send its own receipt if that is turned on in Stripe. DocuSign sends the countersign envelope from dse@docusign.net. The show-countersign message tells the host to expect that.

Deal links in the app use `NEXT_PUBLIC_SITE_URL`, falling back to `https://www.taylslate.com`.

## Supabase Auth mail

Hosted on project `ldtmhafewfifdizgfrnn`. Source of the HTML is `lib/email/templates/auth.ts`. These are not sent through Resend. The SMTP sender name should be Taylslate. Apply with:

```
SUPABASE_ACCESS_TOKEN=... npx tsx scripts/apply-auth-email-templates.ts
```

The script patches subject and HTML only. It does not flip `mailer_notifications_*_enabled` and it does not change SMTP host, port, or password. It sets `smtp_sender_name` to Taylslate only when that field is something else.

`/login` sends a 6-digit code through Resend (`login-otp`) for brands and shows. It does not use a hosted Supabase template. There is no `POST /api/auth/login/magic`. `/login/show` redirects to `/login`. Handoff still sends the Resend magic-link email (`login-magic`). The hosted magic-link template stays a link so a dashboard send does not become a code. Supabase has no separate OTP config field, so `scripts/apply-auth-email-templates.ts` checks the code template in `lib/email/templates/auth.ts` (`id: otp`) and does not write it. Running that script is not required for the `/login` code change.

| Template | Subject | Link |
| --- | --- | --- |
| Confirm signup | Confirm your Taylslate account | `{{ .SiteURL }}/callback?token_hash={{ .TokenHash }}&type=signup&next=/onboarding` |
| Magic link | Log in to Taylslate | `…&type=magiclink&next=/dashboard` |
| OTP | Your Taylslate sign-in code | `{{ .Token }}` in the body. No link. Same copy as Resend `login-otp`, which is what `/login` sends to brands and shows. Not written by the apply script |
| Reset password | Reset your Taylslate password | `…&type=recovery&next=/reset-password` |
| Invite | You are invited to Taylslate | `…&type=invite&next=/onboarding` |
| Email change | Confirm your new Taylslate email | `{{ .ConfirmationURL }}` and `{{ .NewEmail }}`. Secure email change uses different verify types for the old and new address, so this one stays on ConfirmationURL |
| Reauthentication | Your Taylslate verification code | `{{ .Token }}` in the body. No link |
| Password changed | Your Taylslate password was changed | Notice only |
| Email changed | Your Taylslate email was changed | `{{ .OldEmail }}` to `{{ .Email }}` |
| Phone changed | Your Taylslate phone number was changed | `{{ .OldPhone }}` to `{{ .Phone }}` |
| MFA enrolled | A verification method was added to your Taylslate account | `{{ .FactorType }}` |
| MFA unenrolled | A verification method was removed from your Taylslate account | `{{ .FactorType }}` |
| Identity linked | A sign-in method was linked to your Taylslate account | `{{ .Provider }}`, `{{ .Email }}` |
| Identity unlinked | A sign-in method was removed from your Taylslate account | `{{ .Provider }}`, `{{ .Email }}` |

Confirm, magic link, recovery, and invite must not use `{{ .ConfirmationURL }}`. That URL puts the session in a fragment `/callback` cannot read.
