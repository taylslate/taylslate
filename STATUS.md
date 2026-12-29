# Taylslate — STATUS

## INTERPRET TIMEOUT: brief interpretation finishes, with a branded wait (Dec 29, 2026)

`POST /api/campaigns/[id]/interpret` was aborting at the 60s LLM bound on grok-4.7. The model defaults to `reasoning_effort: high`, and the live SaunaBox brief overran that bound twice on deploy `dpl_5ATnCnZvMJnG5mqF1UGfq5GrPBw1`. Interpret now passes per-call `reasoningEffort: "low"` through `lib/llm/client.ts`. Other model calls are unchanged. `LLM_TIMEOUT_MS` stays 60s and `LLM_MAX_RETRIES` stays 0, so primary + refusal fallback is still 120s under the 180s lock. The route exports `maxDuration = 180`.

The interpretation page waiting state is an Ink & Gold card with three steps that advance on a timer: Reading your product, Understanding your customer, Scoring shows. The pulse respects `prefers-reduced-motion`. A failed interpret shows a card with Try again, which re-POSTs instead of asking for a refresh.

This agent environment had no `XAI_API_KEY`, and Vercel would not decrypt the production key, so live latency runs of the three model variants were not executed here. Production evidence is the two 60s aborts. xAI documents grok-4.7 default effort as high, and low as the latency-sensitive setting.

No scoring change, no prompt change, no migration, no env var, no `plans.ts` edit.

## MARKETING POLISH: public site cleanup (Dec 29, 2026)

Public marketing pages no longer send signed-out visitors to login for `/pricing` or unknown URLs. `/pricing` permanently redirects to `/#pricing`. Unknown paths render the branded 404. `/dashboard`, `/campaigns`, `/admin`, `/settings`, `/shows`, and the other signed-in app routes still redirect to `/login`. `/api/*` still reaches the route handlers, which return 401 when signed out.

`/privacy` no longer overflows at 375px: the Google permissions URL is labeled "Google Account permissions", and legal links wrap. Legal body text is 16px. The Google deletion paragraph states each rule once. Legal meaning and the Limited Use disclosure are unchanged.

The homepage sample dashboard stacks cleanly on mobile, shows sample audience-fit scores, and uses a short sample-data caption. Marketing nav is shared across home, `/for-shows`, `/memberships`, and the legal pages. Auth pages keep a wordmark-only header. The footer adds For shows and Pricing. Nav and footer links have 44px hit areas. Login and signup inputs use the muted ink border and 16px text on mobile.

`/for-shows` headline is "Get the brief, the insertion order, and payment when the episode runs." Memberships cards sit 3+2 on desktop with preview boxes aligned to the bottom. A web app manifest is public at `/manifest.webmanifest`. The share card is the approved Ink & Gold PNG: canvas background, navy headline, gold accents. Metadata points at `/opengraph-image.png?v=3`.

## PODSCAN-PURGE: Podscan removed (Dec 8, 2026; docs corrected Dec 9, 2026)

Podscan was cancelled and purged. PR #163 removed the client and every live call. Migration **109 is applied**. It dropped `public.podscan_catalog` and every `podscan_id` column (`shows`, `show_profiles`, `outreaches`, `show_contacts`), removed `podscan` from `shows.data_sources`, deleted `show_contacts` rows with `source = 'podscan'`, limited the `show_contacts` source check to `apple_rss`, and narrowed `private.show_edit_grant` to `apple_rss` contacts. `PODSCAN_API_KEY` and `PODSCAN_LIVE` are deleted from Vercel.

Audience and catalog data come from Apple (`apple_rss`) plus owner-entered data and seeds. The open catalog (Podcast Index) and YouTube stay. Empty audiences render "Downloads not shared yet". Apple and Spotify rating estimates are a separate later job and were not added. Dated sections below that describe Podscan fetches, `podscan_id` fill, or a Podscan transcript are historical.

## ADTYPES1: package buys and a monthly brand statement (Dec 8, 2026)

Deals can be `host_read` (the default) or `package`. A package is N flat-rate IO lines, leftover cents on the last line, each charged only when that line is verified. Impression exists in the type and is refused everywhere a caller could set it. Brands get a read-only monthly statement at `/statements` and a cron email for the previous UTC month. Migration **108 is written and not applied**. Chris names and applies it. No email was sent and no DocuSign envelope was created outside tests.

## PODSCAN-RL-HOTFIX1: discovery does not wait out a Podscan 429 (Nov 19, 2026)

> **2026-12-09.** Historical. This Podscan wait no longer runs. Podscan cancelled; removed in #163/109.

`POST /api/campaigns/[id]/discover` finishes when Podscan is rate limited or slow. A 429 waits at most 10 seconds total, and only when `Retry-After` is 10 seconds or less (a missing header still waits 7 seconds). A longer `Retry-After` throws immediately. Each Podscan fetch aborts after 15 seconds. Demographics hydration stops taking new podcasts after 45 seconds. YouTube results still score. Podcasts may have no demographics, or there may be fewer of them. No screen was edited. No migration, no env var, no `maxDuration` change. `lib/stripe`, `lib/payouts`, `lib/billing`, and `lib/airchecks` were not edited.

## AC3: a person confirms one aircheck, then the existing charge runs (Nov 11, 2026)

`/admin/airchecks` lists up to 50 lines with `ready_for_review` and no decision, newest `matched_at` first, plus lines whose `charge_error` is set and whose decision is still empty. The page is reachable by URL only. It is not linked from the admin dashboard. Each row links to the existing `/admin/airchecks/[ioLineItemId]` screen. That screen was not edited.

Confirm is allowed only when `status` is `transcribed` and `match_result` is `matched` or `not_matched`, and the deal is booked (`show_signed`, `delivering`, `completed`, `signed`, or `live`) with `cancelled_at` empty. A `not_matched` confirm is allowed with no typed reason and is stored as `override: true` on `aircheck.confirmed`. Confirm and reject both claim the row (`confirm_claimed_at`, held for 5 minutes). The winner calls the existing `deliverAndChargeLine`. The loser gets 409 and does not charge. Reject stores `rejected`, runs the make-good hook once, and does not charge. A rejected line cannot be confirmed. `lineAlreadyCharged` in `lib/airchecks/review.ts` now matches payments on `deal_id` and `io_line_item_id`. A payment for the same line on another deal does not count.

Migration **080 is not applied**. It is in this PR. Apply it on `ldtmhafewfifdizgfrnn` only after merge, only when Chris names 080, in the same release as the deploy, and only after 079 and 040, which are already live. Until then confirm and reject return 503 and do not charge. `lib/stripe`, `lib/payouts`, `lib/billing`, and `lib/delivery` were not edited.

## Automated airchecks, parts 1 and 2 (Nov 2, 2026)

`GET /api/cron/airchecks` at 20:00 UTC pulls one episode for each booked IO spot whose air window is open, transcribes it, and stores a match that is ready for review. Booked means `show_signed`, `delivering`, `signed`, `live`, or `completed`, with `cancelled_at` empty. The window is the line's `post_date` through the next 6 days, plus 7 days of catch-up. A podcast spot uses that show's RSS enclosure. A YouTube spot uses the existing YouTube client on that channel, or the one video id already on the line. The library pull is not called. The audio file is deleted after transcription. Transcription uses Deepgram when `DEEPGRAM_API_KEY` is set. With that key unset the cron returns 200 and skips. `AIRCHECK_RUN_COST_CAP_USD` defaults to $1, which is Deepgram Nova-3 with keyterms at $0.0056 per minute (about 178 minutes, about three 45-minute episodes). Each episode logs minutes and estimated cost. A match stores confidence, timestamps, and reasons, and sets `ready_for_review`. It does not mark the line delivered and does not charge. The review screen was not changed.

Migration **079 is applied** on `ldtmhafewfifdizgfrnn` (Nov 2, 2026 UTC). `airchecks` stays service_role only, so transcripts, audio URLs, and errors are not on the Data API. RSS and enclosure fetches pin the resolved address, stream up to a byte cap, and time out. The run stops new spots at 200 seconds and re-checks the provider cost cap between chunks. `lib/stripe`, `lib/payouts`, and `lib/billing` were not edited.

## Q12: roster dispute block and rep owner heads-up (Nov 9, 2026)

An open owner dispute blocks approve. The block is in `approveRosterLink` and in a BEFORE UPDATE trigger in migration **081**, which is applied on `ldtmhafewfifdizgfrnn` (Nov 10, 2026 UTC). Resolve is an admin note. It does not approve, reject, publish, or email. A rep whose link points at a verified owner gets one heads-up, at import commit or from the daily cron `GET /api/cron/roster-owner-notices` (21:00 UTC). 075 is live and was not edited. `lib/stripe`, `lib/payouts`, and `lib/billing` were not edited. Walkthrough and open questions are in `docs/jobs/Q12.md`.

## SEC1: profiles.email is not an access check (Nov 2, 2026)

Authorization that used `profiles.email` now uses the auth login (`getUser().email`, `getUserById`, or `auth_user_ids_for_email`). `isShowsAdmin` no longer treats `profiles.role = admin` as a grant. Migration 077 is applied. It forces `profiles.email` to follow `auth.users.email`. Migration 078 is applied on `ldtmhafewfifdizgfrnn` (Nov 2, 2026 UTC). It stops a null auth email from rolling back that auth update. `lib/stripe`, `lib/payouts`, `lib/billing`, and `lib/airchecks` were not edited. The audit list is in `docs/SENIOR_DEV_HANDOFF.md` under SEC1.

## ADM1: internal operations dashboard (Nov 2, 2026)

`/admin` is a read-only founder page. It is not in the sidebar and not public. Access is `INTERNAL_ADMIN_EMAILS` on the session email (this is where `chris@taylslate.com` belongs). `profiles.email` and `profiles.role` do not grant it. It lists accounts, active campaigns and deals, platform fee totals from `payments` rows, YouTube library counts when those tables exist, and recent error events and pull-queue errors. No Stripe call, no writes, no migration, no new env var. The Oct 21 current-truth block below still wins for pricing, sign-in, and migrations.

_Volatile snapshot. Top block updated Oct 21, 2026; older notes below dated Sep 16, 2026. **Since Sep 8, a discovery-data workstream shipped on top of the completed Pile A: conviction floor removed (`07e30cc`), Podscan demographics hydration + brand-level target audience (`8143155`, migration 035), show descriptions (`1898f17`) then sponsor history (`d9c239e`) fed to Layer 4, and both catalog backfills APPLIED — 91/115 discoverable shows then carried a podscan_id (dropped by applied migration 109), 90 carried demographics, 90 carried current_sponsors (see the Sep 8–10 "Most recent" block).** Prior frontier: Pile A (A1–A4) code + tests DONE (1070 tests) AND G6 LIVE PROOF DONE (2026-09-03) — the full DocuSign Connect → brand signature → Stripe SetupIntent → card-on-file chain ran end to end against production DocuSign (`na4`) + live Stripe (`acct_1Kejm5Fw`); A1–A6 are all live-proven — **Pile A is COMPLETE**: the Sep 3 G6 run closed A1–A4, and A5 (email deliverability — SPF/DKIM/DMARC all passing to an external Gmail inbox) + A6 (outreach From:-name verified live) closed the same day (see `PILE_A_PROOF.md` → "Live run — 2026-09-03"). Migration 033 (`deals.card_on_file_at`) now applied + introspected. DocuSign production cutover DONE + live-verified against `na4`. Next unproven seam — a live Stripe *charge* / settlement (card-on-file is proven end to end; a live charge has never run).** Production key promoted, all five `DOCUSIGN_*` env vars cut to Production scope, auth + createEnvelope proven against `na4.docusign.net` (envelope `6bd19309`, voided). Region-host bug (`www` hardcode → `base_uri` discovery via `getUserInfo`) fixed + Codex-reviewed, commits `0774bba` + `738b152`, deployed green. NOW live-verified vs prod (2026-09-03 first live G6 run): Connect webhook (real `recipient-completed`, retry 0), embedded brand signing through the real route, and completion→SetupIntent→card-on-file — all against production `na4` + live Stripe `acct_1Kejm5Fw`. Correction (standing): July "end-to-end" runs never fired envelope creation — signature loop first ran Aug 4 (sandbox), Aug 7 (prod). Prior, still true: accept-flow cluster + date/cadence fixes SHIPPED + LIVE-VERIFIED July 16/23 (migrations 031/032); brand auth L1-3, impersonation, seeding, Wave 14 Phase 2D all COMPLETE._

## Current truth (Oct 21, 2026)

This block wins over anything older in this file or in other docs.

- **Sign-in:** everyone, brands and shows, signs in with a 6-digit code sent by email (`/login` → `POST /api/auth/login/otp/*`, mail from `lib/email/templates/login-otp.ts` via Resend). Passwords and magic links are not the sign-in path. Rate limits live in `public.login_otp_limits` (migration 051).
- **Teams:** No team roles or permissions to start (the brand/show view switch still exists). Seats are not sold and not limited (unlimited seats). `seatsIncluded` on the plan record is data only and not enforced.
- **Pricing (locked, see `PRICING_DECISIONS.md`):** brand pays. Free $0 (1 active campaign), Pilot $79/mo (5 active campaigns + CRM), Scale $299/mo (unlimited campaigns, full CRM). Fees, card / bank transfer: Free 7% / 5%, Pilot 5% / 3%, Scale 4% / 2%. Rates are all-in (Stripe processing included). Display names as of 2026-12-12; internal ids stay `starter` and `operator`. Shows are free and pay no fee. No public Agency tier.
- **Design:** Ink & Gold. Hexes: navy #1B2A4A, ink #141C2B, canvas #F6F5F2, gold #8C6E1F (marks only), text gold #7A5F17 via `--ts-accent-text`. Fraunces headings. HubSpot-style crisp white cards. All emails: white #ffffff field, a thin navy bar, navy buttons with cream text, gold links, and Georgia headings. Committed previews are `docs/email-previews/`. IO and invoice PDFs use `lib/pdf/palette.ts` (navy bars, cream type on those bars, gold section labels) and stay on Helvetica. The share card is the static 1200×630 Ink & Gold PNG at `app/opengraph-image.png` (canvas background, navy headline, gold accents; "Host-read podcast ads, without the middleman."). Metadata uses `/opengraph-image.png?v=3`. `globals.css` defaults (body, scrollbar, focus ring) are the same palette, and `--brand-*` is not defined. Missing pages and crashes use the same canvas, a Fraunces heading, and a navy button. No em dashes in email copy. This is not the old beige theme. Tokens: `lib/brand/tokens.ts` (including `stripeFieldHex` for the Stripe card field, which cannot read CSS variables), `lib/brand/tokens.css`, `lib/brand/ui.ts` (button, panel, field, and text class strings), `lib/email/layout.ts`, `lib/pdf/palette.ts`. Billing shows a plain-English subscription label from `lib/billing/subscription-status-label.ts`. Show accounts do not see a plan name or an Upgrade link in the sidebar. Full-screen modal backdrops use ink at 40%. The impersonation bar uses the navy button and cream text. Admin sidebar labels are 11px. The mockup banner is a white card with a gold left edge.
- **Public pages:** homepage, `/for-shows`, `/memberships`, `/terms`, and `/privacy` are live. `/pricing` redirects to `/#pricing`. Unknown public URLs show the branded 404. Signed-in app routes still require login.
- **Launch:** January 2027.
- **Migrations on `ldtmhafewfifdizgfrnn`:** 001–051 applied. 045 (benchmarks + media-kit geography), 046 (show profile guard trigger; migration 109 later dropped `show_profiles_guard_podscan_id`), 047 (campaign learning tables), 048 (make_goods), 049 (show_surfaces anon revoke), 050 (`user_owns_show`) were applied Oct 21, 2026. 051 (`login_otp_limits`) was applied earlier the same day. Never re-run a file. Migration 060 is applied (PR 40). The 060 file no longer grants anon SELECT on shows back. Migrations 065 and 066 are applied. 061 (`show_ownership`) is applied. 062–064 are not in the repo. 041, 042, and 053 to 058 were applied by hand and are not in the tracked migration list. 082 is applied (Nov 10, 2026 UTC). 083 (CA1 command agent) is applied (Nov 11, 2026 UTC). 080 (AC3 confirm claim) is in the repo and is not applied. Migration **109 is applied**. It dropped `public.podscan_catalog` and every `podscan_id` column, removed `podscan` from `shows.data_sources`, deleted `show_contacts` rows with `source = 'podscan'`, limited that source check to `apple_rss`, and narrowed `private.show_edit_grant` to `apple_rss` contacts. Audience and catalog data come from Apple (`apple_rss`) plus owner-entered data and seeds.

- **Open manual settings:** Supabase Auth email templates need `scripts/apply-auth-email-templates.ts` run with a `SUPABASE_ACCESS_TOKEN`. Email OTP expiry is a dashboard setting (Authentication → Sign In / Providers → Email → Email OTP Expiration) and is set to 600 seconds. `SUPABASE_SERVICE_ROLE_KEY` is set for Production only, not Preview.
- **Migration 076** (YouTube contact emails, Pacific daily quota ledger, pull-queue page token) is applied on `ldtmhafewfifdizgfrnn` (Nov 2, 2026 UTC). The library pull and refresh write the new tables.

## Most recent: YT2 YouTube library emails, daily quota, queue refill (Nov 2, 2026)

Contact emails are parsed from channel descriptions, About URLs in that text, and recent upload descriptions. Each address is stored with `source` and `found_at` on `youtube_channel_emails`. The description pass uses the text already on `youtube_channels` and spends no API units. The video pass spends 2 units per channel and stops at the daily cap. About 3,102 existing channels are the backfill. Nothing is scraped from YouTube HTML, and no captcha path was added.

YouTube Data API units are committed on `youtube_quota_days` for the Pacific calendar day (`America/Los_Angeles`). `YOUTUBE_DAILY_QUOTA_CAP` defaults to 8,000 (80% of the 10,000 unit day). The pull leaves 1,000 units for refresh, and 2,000 more while video-description scans are still pending. The email cron is `GET /api/cron/youtube-library-emails` at 19:00 UTC. Usage is one `youtube_quota_log` row per commit, plus a `[youtube-library] quota` log line. The API key and the email addresses are not logged.

When `youtube_pull_queue` has no pending rows, the pull adds the next searches: the saved next page, `order:date` and `order:viewCount` for a finished first page, and phrases from channels that passed the market filter, have no brand flag, and have a positive recent-view average. Rows are unique on kind, value, and page token.

Migration **076 is applied** on `ldtmhafewfifdizgfrnn` (Nov 2, 2026 UTC). It drops `youtube_pull_queue_kind_value_uidx`. The pre-076 pull upserted on `(kind, value)` and would fail without that index, so 076 shipped together with the deploy. No Vercel env var was changed. Optional env: `YOUTUBE_DAILY_QUOTA_CAP`. No screen, style, or animation was edited. `lib/stripe`, `lib/payouts`, `lib/billing`, and `lib/airchecks` were not edited.

## Most recent — outbound email on white, with managed reroute on invoice and legacy outreach (Oct 20, 2026)

Shared mail in `lib/email/layout.ts` uses a white field, a thin ink header bar, and the mark. Brand and show copy was read for one voice. Em dashes and "Please find attached" are out of those messages. `POST /api/invoices/send` and `POST /api/campaigns/outreach/send` call `resolveManagedDelivery` before Resend. A managed recipient goes to `MANAGED_ACCOUNT_INBOX`. If that variable is unset, invoice send returns 409 and does not send. Legacy outreach records the same failure on that draft and does not send it. No migration. No live send.

## Most recent — hand a managed brand to its owner (Oct 14, 2026)

`POST /api/admin/managed-brands/[id]/handoff` (admin only: 401, then 403) changes the email on the existing auth user, writes the same email on `profiles`, and sets `profiles.is_managed` to false. Deals, campaigns, IOs, and the other rows stay on that user id. If the new email already belongs to another account, the route returns 409 and writes nothing. A second call on an account that is already unmanaged returns 409 and writes nothing. The audit row is `domain_events` `account.handoff` (actor email, brand user id, old email, new email, timestamp). One sign-in magic link goes to the new address, with managed-inbox reroute bypassed. `/admin/brands` has a Hand off action on managed rows. No migration. Stripe is not read or written; a Stripe customer keeps the email it was created with. Live check: throwaway brand `8290f5ea-69bf-462f-850a-02656b963e1e` handed to `chris+handoff-test@taylslate.com`; its deal still shows on `/dashboard` and `/deals` for that login; the audit row exists. That profile's `stripe_customer_id` is null. One other profile in the project has a Stripe customer id, and this change did not update it.

## Most recent — negotiated IO terms per deal (Oct 13, 2026)

Migration **042 is applied and introspected** on `ldtmhafewfifdizgfrnn`. `insertion_orders` gained `payment_off_platform` (boolean, not null, default false), `rofr_enabled`, `make_good_enabled`, and `download_tracking_enabled` (boolean, not null, default true), and `payer` (text, not null, default `'brand'`) with check `insertion_orders_payer_check` (`brand` or `agency`). `io_line_items.spot_format` is nullable text. No backfill, no new index, no grant block. The columns inherit the grandfathered table grants. Migration **040 is applied**.

The IO editor saves those fields, plus the existing `payment_terms`, day counts, `make_good_threshold`, agency columns, and per-line `price_type` / `placement`, through `POST` and `PATCH /api/deals/[id]/io`. Both PDF generators read them from `lib/pdf/io-terms.ts`. Off-platform payment prints the free-text terms and drops Taylslate and platform-fee wording. A flat-rate line prints "Flat, $X per spot" and leaves CPM and guaranteed downloads blank. A line's own format and placement replace the deal default when set. An agency name adds an Agency of Record party line and who pays; Advertiser and Publisher stay the only signature lines. ROFR, make-good, and download tracking are omitted when their flags are off. Cancellation reads calendar days. A new IO for a managed brand (`profiles.is_managed`) defaults off-platform on. DocuSign preview and send load the saved IO. Charge math was not changed.

## Most recent — managed (concierge) brand accounts (Oct 13, 2026)

Migration **041 is applied and introspected** on `ldtmhafewfifdizgfrnn`. `profiles.is_managed` is boolean, not null, default false. Trigger `profiles_protect_is_managed` rejects an insert or update of that column unless the session role is `service_role`, `postgres`, or `supabase_admin`. An authenticated update of a brand's own row raises `42501`. Existing rows stayed false.

`/admin/brands` lists brand profiles. `GET` and `PATCH /api/admin/managed-brands` require `INTERNAL_ADMIN_EMAILS` (401 signed out, 403 otherwise) and write through the service role. Managed recipients are rerouted in `sendEmail` to `MANAGED_ACCOUNT_INBOX`, with the original address noted in the subject. If that variable is unset, the send is skipped and logged. Login and magic-link mail is not rerouted. `POST /api/deals/[id]/send-to-docusign` returns 409 before any envelope work. The legacy IO email route uses the same reroute. Deal-timeout and conversion-alert crons skip managed brands.

Set `MANAGED_ACCOUNT_INBOX` in Vercel to `chris@taylslate.com`. Migration **040 is applied**.

## Most recent — aircheck step 3: review one line before charging (Oct 1, 2026)

An admin opens `/admin/airchecks/[ioLineItemId]`, sees the show, advertiser, brand, promo code, URL, placement, match result, and evidence excerpt, then confirms or rejects. Confirm calls `deliverAndChargeLine` in `lib/delivery/mark-delivered.ts` — the same delivery write and `chargeForEpisode` call as `POST /api/admin/mark-delivered`. The aircheck is `review_decision = confirmed` only after that charge succeeds. A failed charge stores `charge_error` and leaves the decision unset; the delivery write rolls back. A second confirm on a line that is already `confirmed`, or that already has a non-failed PaymentIntent, does not call the charge. Reject stores `rejected`, the optional reason, and who decided, and does not charge. A match is still data until a person confirms.

Migration **040 is applied** on `ldtmhafewfifdizgfrnn`. The five columns (`review_decision`, `review_reason`, `decided_by`, `decided_at`, `charge_error`) and `airchecks_review_decision_check` are on the live table. No rows were backfilled. Fee math was not changed.

## Most recent — aircheck step 2: match a transcript to the IO (Sep 29, 2026)

`POST /api/admin/aircheck` transcribes one IO line when that line has no stored transcript, then writes a match judgment on the same `airchecks` row. A second call updates the row. Matched means the transcript contains the advertiser or brand name and either `deals.promo_code` or `brand_profiles.brand_website`. Evidence is a short excerpt plus found or missing for brand, code or URL, position (`io_line_items.placement`), and length. A row with no transcript, or a status other than transcribed, is skipped and the reason is stored on the row. A match does not mark the line delivered and does not charge. Read length and talking points are not columns on the IO, so length is missing and talking points are not searched. Migration **039 is applied and introspected** on `ldtmhafewfifdizgfrnn`: `match_result` text, `match_evidence` jsonb, `matched_at` timestamptz, all nullable, plus `airchecks_match_result_check`. No rows were backfilled.

## Most recent — aircheck step 1: store an episode transcript (Sep 29, 2026)

> **2026-12-09.** Historical. The Podscan transcript provider described here was removed in #163. Podscan cancelled; removed in #163/109.

`POST /api/admin/aircheck` (internal admin) resolves one IO line from `io_line_items.episode_url` and the show's `rss_url`, then stores a transcript on `airchecks`. It does not mark the line delivered and does not charge. Podscan's enclosure lookup supplies an existing transcript when it has one (`provider = podscan`). `AIRCHECK_TRANSCRIPTION_PROVIDER` defaults to off; set it plus `AIRCHECK_TRANSCRIPTION_URL` to POST the audio to an existing transcription API. Migration **038 is applied and introspected** (`airchecks` columns, status check, unique `io_line_item_id`, RLS, service_role-only grants, `updated_at` trigger). No rows were backfilled. No matching and no review screen.

## Podscan data audit (read-only, July 23, 2026) — what we consume vs. what's null in prod

> **2026-12-09.** Historical audit. Podscan was cancelled and purged in #163 and migration 109. The fields and clients below are not current.

**SUPERSEDED IN PART (Sep 8–10, 2026):** the two headline gaps below are closed — `shows.demographics` is no longer always `{}` (hydration + backfill live; 90/115 discoverable shows covered) and `current_sponsors` is no longer empty-from-discovery (backfill applied to 90 shows; hydration carries it into Layer 4). See the Sep 8–10 "Most recent" block. The rss_url / past_sponsors / two-clients facts still hold.

Inventory of the four Podscan-derived fields; **no code changed** (audit only). Verification script committed `378698a` (`scripts/verify-podscan-email-fill.ts`). Actionable follow-ups in PRODUCT_BACKLOG.md → Foundational Architecture; the two-client fact is now a CLAUDE.md invariant.

- **contact email — NOT a gap.** Live-verified **97.7% fill** across 86 discovered shows (95.8% on the 5k–25k tier, 100% at 25k+; 3 mainstream-vertical briefs, zero Podscan errors). `contact.email` is `reach.email ?? ""`; the outreach "to" address at send time is `outreach.sent_to_email`, seeded from this. Whether an address is a real booking contact vs. a generic RSS/owner address is answered by real bounce/reply rates, not more sampling.
- **`shows.demographics` — always `{}` in prod (biggest real gap).** The live conviction path (`runConvictionDiscovery`) never fetches demographics; every discovered show is hardcoded `demographics: {}` (`lib/discovery/format-discovered-show.ts`). The Podscan demographics fetch (`getPodcastDemographics`) + the audience-fit scorer that would consume it live only in the **Wave 5 scorer (`lib/scoring/index.ts` + `scoring/dimensions/audience-fit.ts`), which is dead code** — nothing imports it — so its neutral-fallback path is orphaned and never executes.
- **`shows.rss_url` — store-only string.** Written from Podscan at discovery/enrich; the feed is **never fetched or parsed** anywhere.
- **`shows.past_sponsors` — dead schema.** Never written by any prod code (test seed only), never read.
- **`shows.current_sponsors` — written only by the admin enrich route** (`/api/shows/[id]/enrich`, `enrich-batch`), empty from the automated discovery path; surfaced in the outreach-email prompt + campaign UI, **never scored**.
- **Two separate Podscan clients:** `lib/enrichment/podscan.ts` (live: discovery + enrich) and `lib/podscan/` (Wave 5 scorer only, dead).

## Fixture — Stripe Connect payout test account (recorded Sep 11, 2026)

**`acct_1UENUbCNreR40F4c` is the fixture Stripe Connect account for payout testing** — created manually via the Stripe dashboard (NOT through the product's Connect onboarding route), verified, CHASE bank account attached, contact email `chris+test1@taylslate.com`. Attached to `profiles.stripe_connect_account_id` for `chris+show1@taylslate.com` (`befd31bb-b5ac-4bb7-b2b5-b01f345c4363`). **First payout destination in the system — all other show profiles have NULL.** Note: the Connect contact email and the Taylslate login email intentionally differ — nothing keys off the match, and in production they routinely won't. Supports the settlement frontier (live Stripe charge / payout — see Next).

## Most recent — show countersign CTA on brand_signed deals (Sep 16, 2026)

Show users on a `brand_signed` deal now get a **Sign IO** button in the Signature status card. Clicking it reuses `POST /api/deals/[id]/send-to-docusign`, which mints a publisher recipient-view URL via `getShowSigningUrl` (routing-order 2, `clientUserId: "show"`). Brand viewers on the same deal do not see that CTA; the button is gone once status is `show_signed`. Envelope already exists — no stored sign URL, no deal writes from this path. Connect webhook remains the only writer for `show_signed_at` / PDFs. Closes the gap on deal `4bea8769` where the show had no in-app way to countersign.

## Most recent — SETTLEMENT FRONTIER: first live charge PROVEN; payout transfer fix on main as `ecff822` (Sep 15, 2026)

**The first live Stripe charge in the system's history ran end to end and settled** — but the payout transfer behind it failed. The root fix is on main as `ecff822`. The day in three acts:

- **Act 1 — separate-charges fee bug, SHIPPED (`ef35da0`, Vercel green).** The first live charge attempt failed 502: `chargeForEpisode` passed `application_fee_amount` on a platform-account PI — illegal outside direct/destination charges; Taylslate is separate charges & transfers. Fix: fee removed from the PI (still computed + snapshotted to `payments.application_fee_amount_cents`, the transfer's source of truth; carried on PI metadata for dashboard reconciliation only — verified nothing reads it back from Stripe); PI idempotency key versioned `pi:v2:{dealId}:{ioLineItemId}` (v1 poisoned at Stripe ~24h); `chargeForEpisode` made DB-idempotent on (deal, line item) via payments pre-check + 23505 tolerance; mark-delivered now rolls back the verify write to the exact pre-request snapshot on charge failure and returns `ok:false` (new domain events `io_line_item.delivered`/`.delivery_rolled_back`, entity `io_line_item`). No migration.
- **Act 2 — LIVE CHARGE PROVEN (22:08 UTC).** After the line-item reset (`9701e646…` → unverified), mark-delivered ran the real verify-then-charge path: HTTP 200, payment `6de1a669-f3fa-49bd-bbcb-f2816dde058b`, PI `pi_3UG4WcFwAaCc9OhA1gIKSo74`, $1.00 charged on a live Amex, fee snapshot 10¢ @ 10%, `settled_at` stamped by the `charge.succeeded` webhook ~1s later. Charge + settle rails are now live-proven.
- **Act 3 — payout transfer failed `balance_insufficient`; root fix is on main as `ecff822`.** The webhook DID call `transferPayoutForPayment` (fail-soft caught it; Vercel log 22:08:28): `stripe.transfers.create` omitted `source_transaction`, so the transfer drew on the platform's *available* balance ($0.00 — card charges pend ~2 business days) instead of the funding charge. No Transfer object created, no payouts row, payout stranded (the webhook is the only caller and it acked 200, so Stripe won't redeliver). Fix on main (`ecff822`, `lib/payouts/transfer.ts`): **`source_transaction`** resolved at transfer time via `stripe.paymentIntents.retrieve(payments.stripe_payment_intent_id).latest_charge` — no migration, no backfill problem, works for the stranded payment; the settle gate guarantees the charge exists, and missing PI-id / `latest_charge` fail loud — on BOTH transfer paths (auto + early). Keys versioned **`transfer:v2:` / `transfer-early:v2:`** (param shape changed; `transfer:6de1a669…` has the insufficient-funds error cached until ~22:08 Sep 16). Zero-float is now structural: the show's money always rides the brand's charge and settles with it.
- **Recovery for the stranded 90¢ payout: DONE (Chris confirmed Oct 21, 2026).** The $0.90 transfer (Sep 15) is in Stripe, to fixture `acct_1UENUbCNreR40F4c`. The $1 test charge (`pi_3UG4WcFwAaCc9OhA1gIKSo74`) was not refunded; Chris is fine with that.
- **Backlogged (PRODUCT_BACKLOG.md → Foundational Architecture):** duplicate `payment.charged` writers (chargeForEpisode + the `payment_intent.succeeded` handler — analytics-only noise); durable retry for the stranded-payout failure class (transfer throws → webhook acks 200 → nothing retries).
- **Local env fact (recorded):** `STRIPE_SECRET_KEY` / `STRIPE_WEBHOOK_SECRET` are EMPTY in `.env.local` — live Stripe keys exist only in Vercel env; local scripts cannot fire or query live Stripe.

## Most recent — discovery data layer: floor removal → demographics → descriptions → sponsors, backfills APPLIED (Sep 8–10, 2026)

> **2026-12-09.** Historical. The Podscan hydration and sponsor backfill in this section were later purged. Podscan cancelled; removed in #163/109.

Four builds in sequence closed the two July-audit data gaps and reshaped discovery output. All Vercel-green; latest deploy `dpl_HQhv3iUjT5dHDzE5m1RXrVXeNxh5` (`d9c239e`). **1155 tests (106 files)**, tsc clean.

- **Conviction floor REMOVED (`07e30cc`, Sep 8).** Every scored candidate persists and renders — "return more results, not fewer"; curation is sort order, not a cutoff. Warnings instead of exclusion, estimated values marked as estimates, and brand selection captured as a signal (`selection.recorded`). `interpret/confirm` now calls `clearConvictionScores` on every (re-)confirm, closing the stale-scores-on-re-confirm defect; the Q5 stale-tier invariant below is formally relaxed. Calibration history in SCORING_CALIBRATION.md (incl. the measured-and-rejected ring-reasoning exclusion, `82173a7`).
- **Demographics hydration + brand-level target audience (`8143155`, Sep 9; migration 035).** Pre-scoring hydration (`lib/discovery/hydrate-demographics.ts`): DB-first batched slug lookup, then Podscan `GET /podcasts/{id}/demographics` (Premium) for id-resolved candidates — audience fit now scores MEASURED wherever data exists (the July "always `{}`" gap). Brand-level target audience wired: `interpret` reads the brand profile's age range + gender and emits `product_attributes.target_audience` on the pattern for the audience-fit scorer. Backfill (`scripts/backfill-show-demographics.ts` + `b53962c` RSS-verified matching, Sep 10) APPLIED: **91/115 discoverable shows have a podscan_id, 90/115 have demographics.** Resolution policy: id written only from a certain source (existing column, exact outreach join, or RSS-feed-URL equality) — name-only matches stay report-only after the first review queue caught two first-result mismatches.
- **Layer 4 reasoning inputs: descriptions (`1898f17`, Sep 9) then sponsors (`d9c239e`, Sep 10).** `formatShowForPrompt` now carries a cleaned description (HTML-stripped, 500-char cap) and a `sponsors detected` line (cap 10) per show; `conviction-reasoning.md` instructs the model: sponsors are revealed-preference evidence, may include house ads, weigh external brands. Both lines omitted when empty.
- **Sponsor backfill APPLIED (`d9c239e`, Sep 10).** Two Podscan calls per show — `GET /podcasts/{id}/analysis` (all-time list, up to 50, no dates) + `GET /podcasts/{id}/latest/sponsor` (the only recency signal). Stored order: still-running head (latest sponsored episode; median snapshot Sep 8) then all-time frequency, **capped at 10** (the tail is where extraction junk sat — placeholders, email addresses; 2,528 of 3,388 names dropped by cap). **90 of 91 reachable shows written (860 names); 1 zero-sponsor (Ottoman History); 24 unreachable (no podscan_id)**; `data_sources` gained `podscan` on written rows. Report-only flags in the dry run: token-overlap self-promo (24 shows) + Podscan's `sponsor_is_commercial=false`. Sponsors ride the demographics hydration Pass 1 into candidates (DB-only; **never a scoring input**).
- **Tags poison writes REMOVED (`d9c239e`).** The enrich route wrote `["N+ episodes"]` / `["Country: X"]` display badges into `shows.tags`; nothing renders or reads `shows.tags` anywhere — both writes deleted, column stays clean (`[]` across the catalog).

## Most recent — Pile A COMPLETE: A5 email deliverability + A6 outreach From:-name verified live (Sep 3, 2026)

**Pile A is COMPLETE (A1–A6).** The two seams left open after the Sep 3 G6 rail proof — A5 (email deliverability rehearsal) and A6 (outreach From:-name credibility) — were both verified live the same day. All six Pile A items are now live-proven. Recording-only pass (no code changed).

- **A5 — email deliverability VERIFIED.** A real outreach email delivered to an **external Gmail inbox with SPF, DKIM, and DMARC all passing** (authentication confirmed in the Gmail "show original" headers — not just soft inbox placement). Closes the standing "outreach has never been sent to a real external inbox; DMARC unconfirmed" gap; the rehearsal now produces valid deliverability signal.
- **A6 — outreach From:-name VERIFIED LIVE.** The durable `brand_name` field (migration 034, commit `2e7809d`) drives the outreach From: name, IO advertiser name, and pitch/notification sender through the shared helper — verified live rendering a real brand name, not the `brand_identity` paragraph. A6 was pulled into Pile A because a deliverability rehearsal with a broken From: line produces invalid signal; with the fix live, A5's signal is trustworthy.
- **Follow-up found during A6 verify (logged, not blocking):** the **public pitch page headline** still renders the `brand_identity` paragraph where the brand *name* belongs — same root cause as A6, one site missed in the reroute. Logged in PRODUCT_BACKLOG.md → Polish (prospect-facing credibility fix). The email path A6 covers is correct; this is a separate surface.
- **Next frontier — a live Stripe *charge* / settlement.** Card-on-file is proven end to end (A1–A4); a live charge / payout settlement has still never run. That is the settlement proof, distinct from (and after) Pile A.

## Most recent — Pile A G6 LIVE PROOF DONE: DocuSign Connect → signature → Stripe SetupIntent → card-on-file, end to end against production (Sep 3, 2026)

**First live G6 proof.** The full A1–A4 chain ran end to end against **production DocuSign (`na4`) + live Stripe (`acct_1Kejm5Fw`)** — real envelope, real Connect delivery, real Amex. This closed the DocuSign→Stripe rail: **A1–A4 are now LIVE-PROVEN** (A5/A6 closed separately the same day — see the Pile A COMPLETE block above). Recording-only pass (no code changed); full ids + timeline in `PILE_A_PROOF.md` → "Live run — 2026-09-03".

- **Mode: LIVE** — production DocuSign `na4`, live Stripe `acct_1Kejm5Fw`. No test keys, no sandbox, no mocks. First time the Connect webhook, embedded brand signing through the real route, and completion→SetupIntent have all executed against production.
- **Timeline (UTC, 2026-09-03):** deal `4bea8769-bff9-41c9-b915-7fb04420fecd` seeded → `planning` → envelope `5768f9d8-04c6-8720-8213-d9c4618533ac` → Connect `recipient-completed` **delivered Success, retry 0, 16:40:57Z** → `deals.brand_signed_at` **16:40:33Z written by the webhook** (not the return URL) → SetupIntent `seti_1UBdh6FwAaCc9OhAsElCYhYX` **created 16:40:56Z server-side** → card confirmed (Amex …1005) → Stripe `setup_intent.succeeded` **16:53:18Z** → `deals.payment_method_id pm_1UBdt3FwAaCc9OhABohd4KoQ` + `card_on_file_at` **16:53:19Z**.
- **A1 LIVE-PROVEN** — real Connect `recipient-completed`, Success first try (retry 0), webhook-authoritative `brand_signed_at` (not the return URL).
- **A2 LIVE-PROVEN** — embedded brand signing through the real `/deals/[id]` route (the recipient-view the product serves, not the sandbox two-email-signer harness).
- **A3 LIVE-PROVEN** — `card_on_file_at` (16:53:19Z) stamped alongside `payment_method_id` on `setup_intent.succeeded`; real Amex ending 1005, `usage: off_session`, metadata carried `deal_id` + `profile_id`.
- **A4 LIVE-PROVEN** — SetupIntent provisioned server-side off the `brand_signed` transition (no admin script); `setup_intent.succeeded` drove the write. **No charge, no invoice, no subscription created** (alpha fee = 0; SetupIntent charges nothing).
- **Both webhook HMAC secrets verified by successful delivery** — DocuSign Connect + Stripe each validated a real signed payload end to end.
- **Migration 033 (`deals.card_on_file_at`) applied + introspected** — clears the "written but NOT yet applied" caveat from the Sep 2 Track 1 note; the A3-spec column is now live in prod.
- **A5/A6:** not exercised by *this* run — verified separately the same day (see the Pile A COMPLETE block above). No live charge was run in this pile (it proves card-on-file / ready-to-charge, not settlement). Accepted deviations unchanged: G1 (state-guard idempotency) + G5 (column-based card-on-file).

## Most recent — Pile A Track 1 CLOSED: auto-revalidation shipped + additive test/enrichment pass (Sep 2, 2026)

Closed the remaining Pile A (A1–A4) code/test gaps with **strictly-additive** changes — no core `route.ts`/component logic touched. The DocuSign→Stripe rail was already implemented + tested; this pass hardens coverage, adds the `card_on_file_at` marker the A3 spec calls for, and records the earlier auto-revalidation hook. **1070 tests (100 files)**, `tsc --noEmit` clean, eslint 0 errors (1 pre-existing `_eventType` warning at `webhook.ts:460`, untouched). The one thing still open across A1–A4 is **G6 live proof** — human-gated on Chris; see `PILE_A_PROOF.md`.

- **A2 auto-revalidation SHIPPED (commit `516e918`).** Returning from DocuSign (`?signing=signing_complete`) now polls `router.refresh()` every 2s (capped 15s) until the Connect webhook writes `brand_signed_at`, then strips the transient param via `history.replaceState` — no manual refresh, and the SetupIntent card form unlocks on its own. Reinforces the "return URL is UX-only; webhook is authoritative" invariant. `useSearchParams`-driven; the now-redundant `signingHint` server prop was dropped. 4 tests in `Wave12DealClient.test.tsx`.
- **A3 `card_on_file_at` ADDED (migration 033).** `deals.card_on_file_at TIMESTAMPTZ` (idempotent; grandfathered grants, no grant block). The Stripe rail webhook now stamps it alongside `payment_method_id` on `setup_intent.succeeded` (`lib/stripe/webhook.ts`) — server-authoritative, closes the A3 spec's explicit `card_on_file_at` requirement. **Migration 033 applied + introspected Sep 3, 2026 during the first live G6 proof** — the column is live in prod (this Sep 2 "not yet applied" caveat is superseded by the Sep 3 section above).
- **Additive test coverage (+13 tests).** New `app/api/deals/[id]/send-to-docusign/route.test.ts` (401 unauth / 403 wrong-brand / 409 non-planning / create-vs-resume envelope), new `app/api/deals/[id]/docusign-return/route.test.ts` (UX-only redirect, asserts zero DB writes), new `lib/stripe/setup-intent.test.ts` (`usage:"off_session"`, `payment_method_types:["card"]`, deal metadata, and no subscription/invoice created at capture).
- **STILL OPEN — G6 live proof (unchanged, human-only):** production DocuSign Connect config + HMAC secret, Stripe live/test keys, Stripe webhook endpoint. Nothing in the Connect→SetupIntent chain has run against real webhooks. Exact steps in `PILE_A_PROOF.md §G6`.
- **Accepted deviations (unchanged):** G1 (state-guard idempotency, no raw-event table) and G5 (card-on-file is column-based — `payment_method_id` + now `card_on_file_at` — not a named deal status).

## Most recent — DocuSign PRODUCTION CUTOVER complete + live-verified against na4 (Aug 7, 2026)

Production DocuSign is live and proven. Go-Live is approved and the integration key promoted (correcting the Aug 4 "form submitted, ~48hr review pending" framing below); the env is fully cut over; JWT auth + createEnvelope executed against the real production `na4.docusign.net`; and a region-host bug that would have broken production envelope creation was found, fixed, Codex-reviewed, and deployed green.

- **DocuSign PRODUCTION CUTOVER complete + live-verified against na4.** Go-Live approved, key promoted. Production account `18e5e14c-...` on `na4.docusign.net`, user `09dbd051-...`, new production RSA keypair generated on the na4 app, production consent granted, all five `DOCUSIGN_*` Vercel env vars swapped to production (**Production scope only, NOT preview**).
- **Auth + createEnvelope PROVEN against production.** Real envelope `6bd19309-...` authenticated via `account.docusign.com`, created against `na4.docusign.net` (logged live from the SDK), voided clean.
- **Region bug FOUND + FIXED.** `getRestBasePath()` hardcoded `www.docusign.net`, which fails for na4 accounts. Replaced with `base_uri` discovery via `getUserInfo` (resolves the account's region host from the JWT userinfo, caches with the token). Codex-reviewed (2 Medium resolved: strict account-id resolution, bounded 10s `getUserInfo` timeout). Commits `0774bba` + `738b152`, deployed `dpl_8nV15WPvEJeFzecDj3uPDoKkzYCD`, Vercel green.
- **STILL UNVERIFIED against production (deferred, next DocuSign work, couples with the Stripe money loop):** Connect webhook end-to-end (needs production Connect config + secret); embedded brand signing via `getBrandSigningUrl` through the real `send-to-docusign` route (this test used the harness with email signers, not the embedded recipient-view); completion → deal transition → Stripe SetupIntent chain.

## Most recent — DocuSign signature path LIVE-VERIFIED in sandbox (first time) + anchor-tab bug FOUND & FIXED + runtime tripwire SHIPPED + production Go-Live form SUBMITTED (Aug 4, 2026)

The DocuSign signature path executed against the live sandbox for the first time — the code the test suite only mocks (JWT auth + createEnvelope) genuinely ran against `demo.docusign.net`. A silent anchor-tab bug that would have shipped real envelopes with **no signature fields** was found and fixed, a runtime tripwire shipped, and the production Go-Live form was submitted. **1029 tests (94 files)**, tsc/eslint/`next build` clean. Commit `6b2ca19`, Vercel green (`dpl_58J1isy1MdFRUnZFm7uSK7jp5c58`).

- **DocuSign signature path LIVE-VERIFIED in sandbox for the first time.** Auth (`lib/docusign/client.ts` JWT grant) and createEnvelope (`lib/docusign/envelope.ts`) genuinely executed against `demo.docusign.net` — the code the test suite only mocks. First real envelope `1b112e58-5d14-8b08-813a-db99bf741e89`; **~102 successful sandbox API calls, 0 failed**, on integration key `6ce438c5-53a1-454b-a24a-ca9988a3fdf3`.
- **Anchor-tab bug FOUND + FIXED.** The IO generator rendered signature blocks as "ADVERTISER"/"PUBLISHER" but createEnvelope anchors `SignHere` tabs to "Advertiser Signature Tab"/"Publisher Signature Tab" — strings absent from the document. DocuSign **silently drops unmatched-anchor tabs** (201, no error), so real envelopes would have shipped with **NO signature fields**. Fix: shared **`lib/docusign/anchors.ts`** as single source of truth (imported by both `envelope.ts` and `io-generator.ts` so they can't drift); white anchor text rendered in `drawSignatureBlock`; regression test asserting anchors appear in the generated PDF. **PROVEN** via `scripts/verify-docusign-tabs.ts`: real IOs → createEnvelope → listTabs, tabs confirmed placed on page 2 for a multi-page IO (survives the page break), envelopes voided after.
- **Runtime tripwire SHIPPED.** `send-to-docusign` calls `verifyEnvelopeTabsPlaced` (listTabs) after createEnvelope on both the create and reuse paths; if a tab is missing it emits an `io.tabs_unverified` `domain_events` row + `console.error` but **never blocks the signer** (failure-isolated, runs in `after()`, `maxDuration=30`).
- **Go-Live form SUBMITTED Aug 4.** Production account `18e5e14c-8d65-41ae-9d19-9090478b5e26` (`na4.docusign.net`), Developer Starter plan ($75/mo month-to-month), private custom integration (Option 1). **~48hr DocuSign review pending; production DocuSign NOT usable until approved.** Env cutover (`DOCUSIGN_ENV`, production account id/user id, Connect config) **NOT yet done** — waiting on approval.
- **STILL UNVERIFIED (deferred, do not mark done):** the Connect webhook end-to-end; embedded brand signing via `getBrandSigningUrl` through the real `send-to-docusign` route (the harness used two email signers, not the embedded recipient-view the product serves); the completion → deal transition → Stripe SetupIntent chain.
- **KNOWN GAP:** no external alert is wired on `domain_events`. The `io.tabs_unverified` tripwire is only as good as a query someone runs — add a saved query or alert before relying on it in production.

## Most recent — accept-flow live-verify FOLLOW-UP FIXES (pitch date, onboarding return, cadence gap, IO PDF date) SHIPPED + Codex-clean + LIVE-VERIFIED July 23, 2026

Four issues surfaced during the July 16 live-verify, out of the accept cluster's scope, now fixed. Migration **032** required (cadence CHECK widen) — applied + introspected before the dependent code. **1021 tests (94 files)**, tsc/eslint/`next build` clean. Commits `1e2d97a` (#1-3) + `9430bd8` (#4) + `875c936` (Codex-resolution). **Codex-reviewed** (all four fixes): no High; 3 Medium + 2 Low — resolved 3 Medium + 1 Low, 1 Low accepted (see below).

- **LIVE-VERIFIED July 23** (all four, launch-done): pitch-page flight dates correct (**Aug 6 – Sep 3**); the **"A few times a week"** cadence option is present and flows into IO post-date spacing (**Aug 6 / 9 / 12** = 3-day spacing); onboarding now returns **straight to the pitch with Accept immediately actionable** — no manual nav, no refresh; the **IO PDF** flight + post dates match the pitch/deal/email. Teardown cascade clean incl. the materialized show. Two small deferred copy items logged in PRODUCT_BACKLOG.md → Polish (onboarding summary button label; post-accept dead-end "Go to my dashboard" link).

- **#4 IO PDF flight + post date off-by-one (was flagged, now fixed).** The signed IO is the document of record and must match the pitch/deal/email. `lib/pdf/io-generator.ts` got the targeted date-only split: flight + line-item post dates use `formatDateOnly` (UTC); `created_at`/`signed_at` keep the local-zone `fmtDate`. Codex review then surfaced the same bug class in the **legacy** IO path — fixed too: `lib/pdf/io-pdf.ts` (post_date → `formatDateOnly`), and `derivePostDates` + the legacy `generate` route both switched to **UTC date arithmetic** (`setUTCDate`, not `setDate`, which could drift a day). Cadence-days map **centralized** into `lib/io/cadence-days.ts` (was duplicated in io-generator + the legacy route, which omitted `multiple_weekly` → silent weekly fallback). Tests: PDF buffer-text assertions + a TZ-independent source-scan pinning the split + exact `derivePostDates` UTC date strings (incl. `multiple_weekly` 3-day spacing).
- **Codex Low accepted (not changed):** migration 032 drops "any CHECK referencing `episode_cadence`" via introspection — Codex noted this could over-drop a hypothetical future cross-field constraint mentioning that column. Kept as-is: the migration is already applied in prod (editing the file would diverge it from what ran), no such constraint exists, and introspection-drop is the *safer* choice here vs. guessing the unnamed original constraint's name (the naming trap). Revisit only if a multi-column `episode_cadence` constraint is ever added.

- **#1 pitch-page flight-date off-by-one (code-only).** The Layer-3 fix left the public pitch page (`app/outreach/[token]/pitch-client.tsx`) with its own timezone-naive `fmtDate`, so it rendered date-only flight values a day early (Jul 29 vs Jul 30). Extracted a single source of truth — **`lib/format/date-only.ts` → `formatDateOnly`** (UTC, matching the Layer-3 options) — and routed every date-only render site through it: pitch page, `Wave12DealClient` (flight only; its `*_signed_at`/`cancelled_at` timestamp formatter left alone), legacy deal view, `IOPreview` post date, and the **outreach EMAIL** (`lib/email/templates/outreach.ts` had the identical off-by-one on the same `proposed_flight_*` fields — same customer-facing flow, so a day-early email → day-correct pitch mismatch is now gone). Test `lib/format/date-only.test.ts` pins the exact UTC output + a source-scan guard that the pitch page never reintroduces a local formatter. (The downloadable IO **PDF** had the same off-by-one — now fixed under #4 below.)
- **#2 onboarding→pitch return didn't complete (code-only, two causes).** (a) The pitch return URL was passed as `/onboarding/show?return=<url>`, but the `/onboarding/show` index `redirect()` strips the query string (and the param collided with the edit-flow `?return=summary` sentinel), so it never reached the summary step. (b) Even landing back on the pitch, `isOnboarded` is server-rendered and the App Router served the cached RSC on soft-nav → Accept stayed hidden until a manual refresh. Fix: carry the pitch path in a short-lived HttpOnly cookie (**`lib/auth/onboarding-return.ts`**, `sanitizeReturnPath` open-redirect guard) set at the magic-link landing (`/api/auth/magic`); `/api/show-profile/complete` reads + clears it and returns `redirect_to`; `summary-client` does a **hard** `window.location.assign` so the pitch server component re-runs with `isOnboarded=true` and Accept is immediately actionable. Tests: `sanitizeReturnPath` unit + `complete/route.test.ts` (cookie present/absent/tampered + clear). The old `?return=` query param is gone; `?return=summary` (edit-flow) is now unambiguous.
- **#3 cadence gap — needed migration 032.** Added **`multiple_weekly`** ("A few times a week", 2–4 episodes/week) between `daily` and `weekly`. `episode_cadence` is CHECK-constrained on `show_profiles` (009) + `shows` (001); **migration 032** widens both (drops any check referencing the column by introspection, re-adds a named widened one — the inline checks were unnamed). Applied + introspected July 16 (exactly two rows, both include `multiple_weekly`, no lingering constraints) BEFORE shipping the code: `ShowEpisodeCadence` union, cadence-form option, API `ALLOWED_CADENCES`, summary `CADENCE_LABELS`, and `io-generator` `CADENCE_DAYS` (→3).

## Most recent — accept-path seeding tool (drive the real accept loop live) SHIPPED (July 16, 2026)

Extends the founder seeding tools so the **accept-flow cluster's fixes can be executed live** — the existing `seed-deal` fabricates a finished planning deal *directly*, bypassing the accept path, so the cluster's code had never run under real conditions. Schema-free — **NO migration** (confirmed). **Live-verify ran clean July 16** (both variants + teardown — see the accept-flow SHIPPED section below).

- **`POST /api/admin/seed-outreach`** (same `isInternalAdmin` gate + service-role pattern as `seed-deal`) seeds a `[SEED]` campaign + a **`pending`** outreach carrying a **real HMAC token** (`signOutreachToken` → `/outreach/<token>` verifies exactly like a production send), brand hardwired to `brand1`. `variant` is the only client input:
  - **`catalog`** → seeds a `[SEED]` non-discoverable show; `outreach.show_id` points at it; `sent_to_email` = the onboarded `show1`, so accept sets `show_profile_id` at accept time and the deal is show-visible immediately.
  - **`non_catalog`** → `show_id` null; `show_name` `[SEED]`-prefixed + a fresh `chris+seedotr-<nonce>@taylslate.com` alias (routes to the real inbox, un-onboarded each run), so accept **materializes** a non-discoverable `shows` row (`otr-<id8>` slug, null `show_profile_id`), then onboarding **backfills** the deal.
  - Returns `{ variant, outreachId, acceptUrl, sentToEmail, seededEntityIds }`. Fires an `outreach.seeded` marker event (new `DomainEventType`). No email side effects (never calls the send path).
- **Teardown extended** (`DELETE /api/admin/seed-deal`) to cascade accept-path artifacts: (1) scans **both** `deal.seeded` + `outreach.seeded` markers; (2) a **materialized show** from a non-catalog accept is discovered belt-and-suspenders — `[SEED]` name prefix **OR** its private `otr-<outreachId8>-` slug (scoped to seeded-outreach linkage) — and unioned into the shows delete, so it can never survive teardown. Existing financial-records RESTRICT guard + surviving-deal backstop intact.
- **Verification:** +22 route tests (gating; both variants; accept-URL token verifies via the real secret; teardown cascades outreach→deal→materialized show; markers-only safety; catalog + non-catalog paths). Suite **1003 passing** (91 files), tsc + eslint clean, `next build` green, new route registered. **Live-verify RAN CLEAN July 16** — both variants driven end-to-end in prod, teardown cascade removed the materialized `shows` row (Shows count returned to baseline). One operational gotcha surfaced + resolved: the teardown `DELETE` 403s if the caller's live session is the accept-side account (the `chris+seedotr` alias / impersonated show) rather than an `isInternalAdmin` session — the gate is correct, the fix is to run teardown from the admin session (not a code change).

## Most recent — accept-flow launch-blocker cluster SHIPPED + Codex-clean (3 passes) + LIVE-VERIFIED (July 16, 2026)

The July 7 accept-flow cluster is **fixed, merged to `main`, Codex-clean across three review passes, and LIVE-VERIFIED end-to-end in prod July 16**. A real outreach→accept→onboard→deal-visible→backfill loop ran clean for both variants: §1 catalog (deal created at accept; brand + show both see the deal; flight dates correct on deal view + IO), §2 non-catalog (materialize + backfill confirmed via real onboarding). Teardown cascade clean including the materialized `shows` row. **Launch-done.**

**Resolved product decision:** accepting a NON-catalog outreach **materializes a `shows` row flagged `is_discoverable=false`** (migration 031) — excluded from all shared discovery/catalog reads. Promotion into discovery is a deliberate post-launch flag flip (NOT built). Seeds carry the same flag.

- **Migration 031** — `shows.is_discoverable BOOLEAN NOT NULL DEFAULT TRUE`, idempotent, backfills `[SEED]` shows → FALSE. **Applied + introspected in prod** (column boolean/NOT NULL/default true; all 52 existing shows TRUE) BEFORE any dependent code. No grant block (grandfathered table).
- **#1 (accept NOT-NULL, `e3c09e7`):** both accept paths (`_shared.ts` applyAndNotify + `accept-counter`) set `brand_id`=`brand_profiles.user_id` and `show_id` — catalog `outreach.show_id`, else `resolveOrMaterializeShowIdForOutreach` materializes a non-discoverable row under a **private `otr-<id8>-` slug namespace** (can't hijack or be reused by a catalog show). Deal is created **at accept time even before the show onboards** (`show_profile_id` nullable, `string | null`); `completeShowProfile` → `backfillShowProfileOnAcceptedDeals` links it on onboarding (role=show + single-account-per-email ambiguity guard + `deal.show_profile_backfilled`/`deal.backfill_ambiguous` audit events). Accept is **atomic** — deal created before the outreach flips to `accepted`; accept-counter reconciles a stuck `countered` on retry (`.eq(response_status, countered)` no-op-safe).
- **#2 (show-side visibility, `e3c09e7`):** `getDealsFiltered` honors Wave-12 ownership (`brand_profile_id`/`show_profile_id`) + legacy columns (explicit predicate as defense-in-depth over RLS); deals kanban + dashboard status maps/active-counts extended to the full Wave-12 lifecycle (no throw / no silent-hide on Wave-12-only statuses).
- **#3 (flight-date, `e3c09e7`):** date-only values render in UTC across Agreed Terms, IO document, legacy view; IO line-item generation advances via `setUTCDate`.
- **Security byproduct (Codex, pre-existing — `7642808`):** `deals/[id]` GET/PATCH/DELETE were admin-client reads/mutations with NO ownership check — any authed user could read/mutate any deal by UUID. Now gated by `callerOwnsDeal` (legacy + Wave-12 ownership; 404 to non-owners so UUIDs aren't probeable; new `route.test.ts`). Public `shows/[id]` GET 404s non-discoverable rows.
- **Codex loop:** `e3c09e7` (build) → review found the authz bypass + accept non-atomicity + backfill-email + null-`show_profile_id` + slug-collision → `7642808` (fixes) → re-review PARTIAL on accept-counter reconcile + null guards → `bdca1a9` → final pass RESOLVED, one residual null lookup → `e971656`. **Final verdict: LAUNCH-READY, no new findings.**
- **Verification:** **989 tests** (89 files, +5 authz-gate), tsc + eslint clean (pre-existing warnings only), **`next build` green**. **LIVE-VERIFIED July 16** — real accept loop exercised in prod for both variants (deal-at-accept, brand + show visibility, flight dates on deal view + IO, materialize + backfill via real onboarding, clean teardown). Pushed + Vercel-green. The last launch gate is cleared.
- **Correction (Aug 4, 2026) — the "end-to-end" / "accept loop" live-verify did NOT include DocuSign.** The July 16 (and the July 23 follow-up) runs exercised IO PDF generation + deal state transitions but **never fired envelope creation** — the DocuSign API showed **0 calls** on the integration key across all of July. The accept→**signature** loop was first genuinely executed Aug 4 (see the top "Most recent" block). Read the "end-to-end" framing here as accept → onboard → deal-visible → IO, **not** accept → signature.

## Most recent — brand auth hardening Layer 3 (Turnstile bot protection) COMPLETE — live-verified with CAPTCHA ON (July 9, 2026)

Third layer of the brand email/password hardening: **Cloudflare Turnstile as the provider inside Supabase's built-in Auth CAPTCHA** — widget on the client, `captchaToken` threaded into the Supabase auth calls, Turnstile SECRET entered in the Supabase dashboard (NOT our env). No custom verification route. Schema-free — NO migration. Commit `6dfdab4` (Codex clean, no findings).

- **`components/auth/turnstile-widget.tsx`** — client `TurnstileWidget` (forwardRef, imperative `reset()`): explicit-render, `theme:"light"`, `appearance:"interaction-only"` (managed, minimal friction, does NOT gate submit). Loads the Turnstile script via `next/script`; double-render guard, StrictMode-safe cleanup (`remove` on unmount), seeds `scriptReady` true if the script is already present (client-side nav). **Renders `null` when `NEXT_PUBLIC_TURNSTILE_SITE_KEY` is unset** → no widget, no token, no hard dependency for local dev.
- **`lib/auth/turnstile.ts`** — pure, React-free helpers: `turnstileEnabled()`, `withCaptchaToken(options, token)` (adds `captchaToken` ONLY when a token is present — returns options byte-identical otherwise, the graceful-degradation core), `isCaptchaError()` + `CAPTCHA_RETRY_MESSAGE` (friendly retry copy, never the raw Supabase captcha error).
- **`/signup`, `/login`, `/forgot-password`** — render the widget; thread `captchaToken` into `signUp` / `signInWithPassword` / `resetPasswordForEmail` via `withCaptchaToken`. On any failed submit: reset the widget + clear the token (single-use) and, on a captcha rejection, show `CAPTCHA_RETRY_MESSAGE`. `/reset-password`'s session-based `updateUser`, the show magic-link path, `test-login`, and `return-to-admin` are **untouched** (admin flows pinned captcha-free by source-scan tests).
- **SEQUENCING (now resolved):** the widget code shipped first with the Supabase Attack-Protection CAPTCHA toggle OFF (Supabase ignores `captchaToken` while disabled), so the code was live and safe before enforcement. The toggle was flipped ON July 9 only after the deployed code was confirmed working, so no brand signup/login/reset window ever broke.
- **Env:** `NEXT_PUBLIC_TURNSTILE_SITE_KEY` (public site key) → `.env.local` placeholder (blank locally) + Vercel for prod. Turnstile SECRET → Supabase dashboard only, never in our env/code.
- **Manual dashboard state (July 9, 2026 — invisible in the repo, recorded here):**
  - **Supabase Attack Protection → CAPTCHA: ENABLED** July 9; provider **Turnstile**; Turnstile **secret entered** in the dashboard (not in our env/code).
  - **Cloudflare Turnstile widget "Taylslate Auth" ACTIVE** for hostnames `taylslate.com` + `www.taylslate.com` + `localhost`.
  - **`NEXT_PUBLIC_TURNSTILE_SITE_KEY` set in Vercel Production** (public site key).
  - **Rollback (unchanged):** toggle CAPTCHA OFF in Supabase Attack Protection — the client code degrades gracefully (no widget/token dependency once Supabase stops requiring it).
- **Verification:** 20 tests (turnstile helpers; captchaToken-threaded + graceful-degradation-omitted + reset-on-captcha-rejection for all three forms; new `/login` test; admin no-captcha source-scan pins). Suite **983 passing** (89 files), tsc + eslint clean, **Codex clean** (no High/Medium/Low; all 6 invariants pass). **Deployed green** (`dpl_vuSdpFZQ…`, aliased www.taylslate.com). **LIVE-VERIFIED July 9 with the CAPTCHA toggle ON:** login, the full signup loop (`chris+authtest3` — confirmation email delivered, link landed authenticated), and forgot-password all passed under enforcement, with **no captcha errors on any flow**. Brand auth hardening (Layers 1-3) is COMPLETE and this launch blocker is CLEARED.

## Most recent — brand auth hardening Layer 2 (password reset) shipped + verified live (July 8, 2026)

Second layer of the brand email/password hardening. Build-vs-unify decision (July 8): **keep passwords for launch, build reset** (unification stays post-launch). Schema-free — NO migration. Reuses the token_hash pattern + the existing `/callback` `recovery` branch. Commits `0c25adf` (build) → `9bb482a` (Codex Medium) → `e39dba0` (Codex Lows).

- **`/forgot-password`** — email → `resetPasswordForEmail(redirectTo /callback?next=/reset-password)`; neutral enumeration-safe confirmation ("if that address has an account…") shown on success regardless of existence; error state on failure.
- **`/reset-password`** — **server-component recovery gate** (Codex-hardened): `/callback` sets a short-lived HttpOnly marker cookie `tslate_pw_recovery` (10-min TTL, path-scoped to `/reset-password`, `lib/auth/recovery-cookie.ts`) ONLY after `verifyOtp({type:"recovery"})` succeeds; the page renders the set-password form ONLY when that marker is present, else the invalid-link state. This closes the gap where any authenticated user — notably a passwordless magic-link show — could reach the form. Form (`reset-password-form.tsx`, client): new password + confirm via pure `validateNewPassword` (min 8, match) → `updateUser` → clears the marker via a server action → `/dashboard`.
- **Role picker** — `ONBOARDING_ROLES` (`app/onboarding/roles.tsx`) no longer offers **Show / Creator**; shows onboard via magic-link+OTP, not password self-signup (closes the model-integrity gap traced July 8). Dead show-routing branch + unused `totalSteps` removed.
- **`/login`** "Forgot password?" link; **`proxy.ts`** allowlists `/forgot-password` + `/reset-password`; **`/callback`** unchanged beyond setting the recovery marker (already accepted `type=recovery`).
- **Supabase dashboard config change (manual, July 8 — invisible in the repo, recorded here):** the **Reset Password** email template was switched to the token_hash pattern: `{{ .SiteURL }}/callback?token_hash={{ .TokenHash }}&type=recovery&next=/reset-password` (was `{{ .ConfirmationURL }}`). Same browser-independent rationale as the Confirm-signup template. Durable form in CLAUDE.md → Auth & admin.
- **Verification:** 27 tests across the auth surface (forgot neutral+redirect+error; reset validator; recovery gate shows form only with marker; form success/mismatch/short/error + marker-clear; `/callback` sets cookie on recovery + not on signup; proxy allowlist; roles excludes show). Suite **963 passing** (87 files), tsc + eslint clean, **Codex clean** (one Medium — recovery-session scoping — fixed; two Lows — cookie path + clear-on-success — fixed; re-review confirmed). **Verified live July 8:** reset email delivered via the token_hash flow, link landed on `/reset-password` with the form, new password set → `/dashboard`, logged in with the new password; enumeration + recovery-gate checks confirmed.

## Most recent — brand auth hardening Layer 1 (signup path correctness) shipped + verified live (July 8, 2026)

First layer of the **brand email/password auth hardening** launch-blocker (real strangers hit this path at launch; it was NOT part of the June 28 magic-link fixes). Schema-free — NO migration. Commits `28cce8a` (build) + `5fe246f` (Codex fixes).

- **`emailRedirectTo` on signup** → `${NEXT_PUBLIC_SITE_URL ?? window.location.origin}/callback?next=/onboarding` (client `resolveSiteOrigin()` mirroring the server helper in `api/auth/magic`). Confirmation link now returns to the one real callback route.
- **Honest signup UI** — branches on the `signUp` response via a pure, tested `classifySignupOutcome()` (`app/(auth)/signup/signup-outcome.ts`): `session` present → `/onboarding` (confirm-off / already-confirmed edge, no check-email screen); new user → check-email screen; **existing-email decoy** (Supabase returns a user with `identities:[]`) → the *same* neutral screen; no user/session/error → error. The decoy and genuine-new-signup screens are byte-identical (a component test pins this) so account existence never leaks — this deliberately replaced the old personalized "we sent a link to X" copy, which would have defeated Supabase's enumeration obfuscation.
- **Password `minLength` 6 → 8** on signup only (matches the dashboard min). Login left at 6 so existing 6-char passwords still authenticate.
- **`safeNextPath` hardened** (Codex Medium) — now rejects any `next` that isn't a clean single-leading-slash path (`//`, `/\`, or missing leading slash → fallback) *before* URL parsing; the `new URL` origin re-check stays as defense in depth. Affects both `/callback` branches (token_hash + PKCE); no legit `next` regresses.
- **Supabase dashboard config change (manual, July 8 — invisible in the repo, recorded here):** the **Confirm signup** email template was switched to the **token_hash pattern** — `{{ .SiteURL }}/callback?token_hash={{ .TokenHash }}&type=signup&next=/onboarding` (was `{{ .ConfirmationURL }}`). This makes email confirmation server-verifiable and browser-independent, killing the PKCE cross-device fragility (a link opened on a different device/browser than signup now works). `/callback` already accepts `type=signup` in `OTP_TYPES`. Durable form recorded in CLAUDE.md → Auth & admin.
- **Verification:** 22 new tests across 4 files (classifier branches; `/callback` token_hash-`signup` + PKCE-code branches + `safeNextPath` open-redirect rejection; `SignupPage` no-leak/redirect/error render tests; `proxy.ts` allowlist pins `/signup`/`/login`/`/callback`). Suite **944 passing** (82 files), tsc + eslint clean, **Codex clean** (no High; one Medium + one Low, both resolved). **Verified live July 8:** confirm-signup email delivered via the token_hash flow, link landed on `/onboarding` with a session; 8-char minimum enforced (7 rejected); existing-email re-signup rendered the neutral decoy screen byte-identical to fresh signup (enumeration defense confirmed in incognito); logged-in signup short-circuited to `/onboarding`.
- **Next (Layer 2):** password-reset path. Pre-flight (July 8, read-only) found **no reset path exists at all** — no "Forgot password?" link, no request/update-password pages, no `resetPasswordForEmail`/`updateUser` calls (only `/callback` already lists `recovery` in `OTP_TYPES`). This is greenfield, not a broken rebuild — and it directly raises the standing build-vs-unify strategy question (building password reset deepens the password model the auth-unification backlog wants to retire). Awaiting founder direction before planning.

## Most recent — impersonation Layer 3 (return-to-admin) shipped + verified live (July 7, 2026)

**Return-to-admin shipped** — `POST /api/admin/return-to-admin` + a "Return to admin" button on the orange impersonation banner. Swaps a test-account session back to the founder's admin session WITHOUT signing out. Schema-free — NO migration.
- **Opaque capability token, hash-at-rest:** on impersonation start (`test-login`), a 256-bit random token is minted; only its **sha256 hash** is stored in the `admin.impersonate` `domain_events` payload (`lib/admin/return-token.ts`), and the raw token is set in an httpOnly/Secure/SameSite=Lax `tslate_return_token` cookie. The audit log at rest never holds a usable bearer token.
- **Zero-trust on the plaintext cookie:** the return path resolves the admin identity from the impersonate event's `actor_id` (via `getUserById`), then re-checks `isInternalAdmin` against the CURRENT allowlist (a demoted admin's token → 403). The unsigned `tslate_impersonation_origin` cookie is never read for identity — banner label only.
- **Atomic single-use (Codex High, resolved):** enforced by inserting the `admin.impersonation_ended` sentinel into `domain_events` with a **deterministic primary key** derived (domain-separated sha256 → uuid shape) from the impersonate event id. A concurrent/repeat redeem collides on the PK (`23505`) → 403; the insert is confirmed BEFORE any session is minted, so a failed write → 500 (fail-closed), never a reusable token. Append-only preserved (insert, not payload mutation). The first non-atomic fail-soft version was caught by the Codex loop.
- **8h TTL** enforced server-side on the event `created_at`. Session swap reuses the proven `generateLink` → `/callback?token_hash` flow (no `/auth/callback`, no implicit-flow fragment). `/api/*` already in the `proxy.ts` allowlist — no proxy change.
- **Verification:** 11 colocated route tests (mint+hash+cookie; valid return; consume-before-mint ordering; forged/absent/expired/reuse-23505/fail-closed-500/demoted → 403/500; plaintext-origin-cookie-ignored). Suite **917 passing** (78 files), tsc + eslint clean, **Codex clean** (one High — check-then-write single-use race — fixed with the deterministic-PK insert, fail-closed; re-review confirmed resolved, no new High/Medium). **Verified live July 7** (impersonate → return → confirm admin session → token re-use rejected, all confirmed). With Layer 3, the **impersonation tool is COMPLETE (Layers 1-3)** and the seed→impersonate→verify→return→teardown loop is fully self-serve.

## Most recent — seeding tool Layer 2 (teardown) shipped (July 7, 2026)

Test-deal seeding tool **Layer 2 shipped** — `DELETE /api/admin/seed-deal` (same `isInternalAdmin` gate + service-role ops as POST) removes ALL seeded test data so seeds never linger (avoids the day-3/day-14 planning-timeout cron acting on stale seeds; keeps prod clean).
- **Belt-and-suspenders discovery:** union of `deal.seeded` event-payload ids AND an independent `[SEED] ` name-prefix scan of shows + campaigns; outreach discovery **widened** to any outreach linked to a seeded campaign/show (marker-scoped), so an eventless partial seed's deal still cascades away.
- **Deletion order (per Layer 1 cascade findings):** outreaches (cascades deals + IOs via `outreaches`→`deals` ON DELETE CASCADE 013 + `insertion_orders`→`deals` CASCADE 001) → **verify deals gone** (`deals.show_id` is NOT NULL / RESTRICT; a survivor → 500 + `survivingDeals`, report not swallow) → shows → campaigns.
- **RESTRICT-descendant guard (Codex, 3 rounds):** the cascade removes the whole `deal → insertion_orders → io_line_items` subtree; four non-cascade FKs point into it and would FK-fail the delete — `payments.deal_id`, `invoices.io_id`, `payments.io_line_item_id`, `invoice_line_items.io_line_item_id`. A declarative check enumerates all four, and any hit aborts 500 with a `blockers` report (table + actual blocking rows + their parent ids) before any destructive delete (never deletes financial/invoice records). payouts/setup-intents hang below payments, so the payment blocker covers them.
- **Fail-loud discovery (Codex):** any discovery/pre-count query error → 500 before any delete (never mistaken for empty state). Reported deal count sourced from DB, not stale event ids.
- **Safety:** every delete scoped by `.in("id", <discovered ids>)`; a row lacking the `[SEED]` prefix or a `deal.seeded` reference is never touched. Zero seeded entities → `200 { deleted: {} }`. Fires `admin.seed_teardown` domain event (new `DomainEventType`) with the union of everything deleted (incl. `io_line_items`).
- **Verification:** 12 colocated DELETE tests (gating, full cascade + order, markers-only safety, empty-state, partial-seed with/without deal, surviving-deal backstop, payment/invoice/line-item RESTRICT guards, discovery-error). Suite **906 passing** (76 files), tsc + eslint clean, Codex reviewed across 3 rounds (2+1+1 Medium + Lows — all resolved).

**Test-deal seeding tool Layer 1 shipped** (admin endpoint creating a `planning`-status deal between test accounts brand1 → show1, commit `d488430`) — no code beyond the seeding path. With it, the three deferred 2D browser verifies are **DONE**: all three deal-view surfaces (promo-code save, UTM tracking link, show-notes blurb) verified **live under impersonation, both roles**, against seeded deal `e0bf050b`.

**Layer 2 (teardown) verified live July 7** (commit `a1c09bf`): full teardown of seed `e0bf050b` confirmed — 1 outreach, 1 deal cascaded, 1 show, 1 campaign deleted; the deal URL now 404s; an empty-state re-run returns `{ deleted: {} }`. The **seed→verify→teardown loop is now complete and repeatable**. The Codex loop added a **financial-records guard**: teardown refuses (500 + `blockers` report) if any `payments`/`invoices` reference the seeded subtree — relevant for future money-loop seeds.

The July 7 verification also surfaced a launch-blocker cluster (accept-flow NOT-NULL, show-side deal visibility, flight-date off-by-one) now logged in PRODUCT_BACKLOG.md → PRE-LAUNCH.

## Most recent — Wave 14 Phase 2D COMPLETE (shipped July 6, 2026)

All five 2D items live: founder annotations + brand_history (L1-2), promo code (deals.promo_code, migration 030, Layer A), UTM tracking link (generate-on-read, Layer B), show-notes blurb (template, Layer C). 884 tests, tsc/eslint clean, Codex clean. Deploys: 3eacc8e (A) / c020e547 (B) / 75491f7 (C).

VERIFICATION DEBT — **RESOLVED July 7, 2026.** All three 2D deal-view surfaces (promo field, tracking link, show-notes blurb) verified live in-browser under impersonation, both roles, against seeded deal `e0bf050b` — unblocked by the test-deal seeding tool Layer 1 (`d488430`).

Also shipped June 28, 2026: founder impersonation tool (Layers 1-2) + four production auth bugs fixed on the show magic-link path. Show magic-link onboarding now works end-to-end for the first time.

## Wave 14 Phase 2D Layer C: copy-paste show-notes blurb (shipped July 6, 2026)

**Copy-paste show-notes blurb — GENERATED ON READ, no migration, no column, no persistence, no domain event.** Item 5 (final) of 2D — **2D is now complete**. Stitches Layer A (saved `deals.promo_code`) + Layer B (`buildTrackingLink`) into one ready-to-paste sponsor line the show drops into its episode description. **Deterministic template, not an LLM call.**
- **Pure helper** `lib/io/show-notes.ts` — `buildShowNotesBlurb({ brandName, promoCode, trackingLink })` → blurb string or `null`. Reuses Layer A+B *outputs* (never recomputes `buildTrackingLink`/`normalizePromoCode`). Trims inputs, treats blank as absent. Degradation: link+code → `Check out {brand} at {link} — use code {CODE}.`; link-only / code-only drop the missing clause; **neither → `null`** (card omitted). Never emits `code null` / `undefined` / double spaces / dangling punctuation. Blank brand → neutral `our sponsor` lead.
- **Uses the SAVED promo code** (`deal.promo_code`), not the brand's unsaved draft input — consistent with the read-only promo display; re-derives on `router.refresh()` after a promo save.
- **Deal view** `components/deals/Wave12DealClient.tsx` — read-only "Show notes" sidebar card (blurb block + Copy button, "Copied ✓" inline confirm) after the Tracking-link card. Renders for **both roles** (the show pastes it). Omitted cleanly when blurb is null. Blurb computed server-side in `app/(dashboard)/deals/[id]/page.tsx`, passed as `showNotesBlurb` prop (alongside a now-extracted `brandName` const).
- **No domain event** — rendering a derived string is not a user decision (same rationale as Layer B).
- **Verification:** 8 colocated unit tests (degradation matrix + blank/whitespace handling + neutral-lead fallback + a "never emits null/undefined/double-space" invariant across the matrix), full suite **884 passing**, tsc clean, eslint clean on changed files, fresh Codex review (no High/Medium; one Low — over-specific caption — fixed). **Browser verify pending friends-test** — no deal/campaign data exists yet; wiring left correct and testable for a later seeded session.
- **Not built (out of scope, per brief):** LLM generation, click-through tracking, blurb persistence, promo code on the IO PDF, show-onboarding `preferred_promo_code`.

## Wave 14 Phase 2D Layer B: per-deal UTM tracking link (shipped July 6, 2026)

**Auto-generated UTM tracking link per deal — GENERATED ON READ, no migration, no column, no persistence.** Item 4 of 2D. Derived deterministically from `brand_profiles.brand_website` (migration 007) + the show name + `deals.id`, recomputed every render, surfaced read-only on the deal view for both brand and show viewers.
- **Pure helper** `lib/io/tracking-link.ts` — `buildTrackingLink({ brandWebsite, dealId, showName })` → UTM URL or `null`. Taxonomy: `utm_source="podcast"` + `utm_medium="podcast"` (stable channel so podcast traffic buckets together in the brand's analytics) + `utm_campaign="<show-slug>-<dealId>"` (per-show + per-deal granularity, deal id for uniqueness). Uses `URL`/`URLSearchParams`: blank/missing → null; no scheme → prepend `https://`; existing query params preserved and merged (`.set()`), not clobbered; non-http(s) scheme rejected → null (Codex finding); encoding via the URL API.
- **Deal view** `components/deals/Wave12DealClient.tsx` — read-only "Tracking link" sidebar card (mono URL block + Copy button via `navigator.clipboard`, "Copied ✓" inline confirm matching the promo "Saved ✓" pattern). Card omitted cleanly when the link is null. Link computed server-side in `app/(dashboard)/deals/[id]/page.tsx` and passed as a `trackingLink` prop.
- **No domain event** — rendering a derived link is not a user decision (unlike the promo code, which the brand sets/saves). Confirmed with Codex; no event by design.
- **Deferred (one-line comment in helper):** persisting the exact link or a per-deal landing-URL override is a backlog item, not built now.
- **Verification:** 12 colocated unit tests (edge cases: missing/blank → null, scheme prepend, existing-params merge, encoding, non-http rejection, unparseable → null), full suite 876 passing, tsc clean, eslint clean on changed files, fresh Codex review (one Medium finding — non-http scheme — applied). **Browser verify pending friends-test** — no deal/campaign data exists yet; wiring left correct and testable for a later seeded session.
- **Not built (out of scope):** show-notes blurb (Layer C), link persistence, per-deal landing-URL override, promo code on IO PDF.

## Founder impersonation tool + four show-auth fixes (shipped June 28, 2026)

**Founder "log in as test user" tool — Layers 1 + 2 shipped, live on prod, verified end-to-end both ways.** Schema-free — NO migration added. Admin-gated by `isInternalAdmin` (`INTERNAL_ADMIN_EMAILS`); impersonable set fixed by `TEST_ACCOUNTS`.
- Sidebar click-through as `chris@`: lands as the test user, orange "Impersonating &lt;label&gt;" banner shows.
- Real magic-link email to `chris+show1@taylslate.com`: clicked from the inbox → authenticated show session with correct role/RLS.

**Four production auth bugs fixed** — all on the show magic-link path, none previously testable (this tool is what exposed them; Wave 13 gotcha #5):
1. **Callback path** — the only callback route is `app/(auth)/callback/route.ts`, served at `/callback` (the `(auth)` group is stripped from the URL; there is NO `/auth/callback`). `test-login` and the show magic route both pointed at `/auth/callback` (404). → `/callback`. (`8740670`)
2. **Implicit vs PKCE flow** — `admin.generateLink()` returns an implicit-flow link (session in the `#access_token=…` fragment), unreadable by a server route; no `?code=` for `exchangeCodeForSession`. → read `properties.hashed_token`, build `/callback?token_hash=…&type=magiclink&next=…`, verify with `verifyOtp({ type, token_hash })`. The callback route now has a `token_hash` branch beside the `code` branch. (`8740670`)
3. **Proxy allowlist** — the auth gate `proxy.ts` (Next 16's renamed middleware) omitted `/callback`, so unauthenticated magic-link users bounced to `/login` before `verifyOtp` ran. → added `/callback`. (`8c32570`)
4. **Start link target** — `app/api/auth/magic/start/route.ts` emailed `/auth/magic` (static "One sec…" page that ignores the token) instead of `/api/auth/magic` (the consuming route). → fixed. (`0187863`)
Plus a Codex finding: open redirect on `next` validated to a same-origin path on both callback branches. (`c355c5e`)

**The show magic-link flow now works end-to-end for the first time** (Wave 13 gotcha #5 resolved). Layer 1 endpoint was `ccbc6e5` (prior session); this session added `8740670`, `8c32570`, `c355c5e`, `0187863`.

## Current wave
**Wave 14 Phase 2D COMPLETE (July 6, 2026).** No active build wave. Test-deal
seeding tool Layer 1 (`d488430`) + Layer 2 teardown (`a1c09bf`) both shipped and
verified live July 7 — seed→verify→teardown loop complete. Impersonation Layer 3
(return-to-admin) shipped AND verified live July 7 (Codex clean) — the
impersonation tool is now COMPLETE (Layers 1-3). 2C
Layer 5 (overrides + recompute) remains optional polish, not GTM-blocking —
carried in PRODUCT_BACKLOG.md with its request-scope footgun note.

**Current frontier — Pile A G6 live proof DONE (Sep 3, 2026):** the full DocuSign
Connect → brand signature → Stripe SetupIntent → card-on-file chain ran end to end
against production `na4` + live Stripe `acct_1Kejm5Fw` (A1–A6 all live-proven —
**Pile A COMPLETE**). DocuSign go-live + production cutover are complete and now
exercised through a real Connect webhook. See the top "Most recent" block for ids +
timeline. **A5 (email deliverability — SPF/DKIM/DMARC to an external Gmail inbox)
and A6 (outreach From:-name) were verified live Sep 3, completing Pile A. The next
frontier is a live Stripe charge / settlement (card-on-file is proven; a charge has
never run).**

## Tests
1155 passing (106 files). tsc clean. eslint: all changed files clean (pre-existing
unused-var warnings only). `next build` green.

## Migration state
001–051 applied (045–050 applied Oct 21, 2026; see "Current truth" at the top). Notes below cover 001–035. **2026-12-09:** migration 109 dropped `shows.podscan_id` and the other `podscan_id` columns. The 035 note records the column as it was added in Sep 2026. **035** (`shows_podscan_id` —
`shows.podscan_id TEXT` + partial index, the key for Podscan podcast-level
endpoints: demographics hydration/backfill and the sponsor backfill. Deliberately
NOT unique — accept-materialized `otr-` rows may duplicate a catalog podcast.
Set at discovery ingest and by the backfill; NULL for YouTube-only/unmatched.
Applied + introspected Sep 2026; 91/115 discoverable shows populated. Idempotent,
grandfathered grants — no grant block.) **034** (`brand_profiles_brand_name` —
`brand_profiles.brand_name TEXT`, the durable A6 brand-name field preferred over
the legacy `brand_identity` paragraph split for the outreach From: name, IO
advertiser name, and pitch/notification sender) applied + introspected Sep 3,
2026: column confirmed present; the campaign-product-name backfill populated 2 of
3 existing brand profiles (the third left NULL by design — runtime helper falls
back). Idempotent, grandfathered grants (no grant block). **033**
(`deal_card_on_file_at` —
`deals.card_on_file_at TIMESTAMPTZ`, stamped server-side alongside
`payment_method_id` on `setup_intent.succeeded`) applied + introspected Sep 3,
2026 during the first live G6 proof; column confirmed present — clears the Sep 2
"written but NOT yet applied" caveat. Idempotent, grandfathered grants (no grant
block). **032** (`cadence_multiple_weekly` — widens the
`episode_cadence` CHECK on `show_profiles` + `shows` to allow `multiple_weekly`)
applied + introspected July 16, 2026: exactly two check constraints, both include
`multiple_weekly`, no lingering constraints. No grant block (grandfathered tables).
**031** (`shows.is_discoverable BOOLEAN NOT NULL
DEFAULT TRUE`, accept-flow cluster — non-catalog materialized shows + seeds flagged
FALSE, excluded from discovery reads) applied + introspected July 16, 2026: column
confirmed boolean / NOT NULL / default true, all 52 existing shows TRUE. No grant
block (grandfathered table). Through 028 confirmed previously — 028
(per-show cost + tier curation columns on `conviction_scores`) verified (8
columns + cost_basis check + `(campaign_pattern_id, tier)` index). 029 (Phase 2C
Layer 5 portfolio-override inputs: `campaigns.test_spot_count` / `test_placement`,
`conviction_scores.cpm_override_cents` / `placement_override` — applied ahead of
the Layer 5 UI, which is still unshipped; see Next) and 030 (Wave 14 Phase 2D
Layer A: `deals.promo_code`) were confirmed by an introspection query July 6,
2026 — all five columns present. The files in `supabase/migrations/` document
what is live; never re-run.
**Of the July 6 2D layers, only Layer A (030, `deals.promo_code`) added schema.
Layers B (UTM tracking link) and C (show-notes blurb) are schema-free — generated
on read, no migration/column added. The June 28, 2026 impersonation tool + auth
fixes are likewise schema-free.**

## What works end to end
`/campaigns/[id]` renders the dual output: test portfolio (selectable, budget
meter), scale tier (watchlist, "deferred" framing), bench (collapsed). CTA
writes selected test-tier IDs to the Wave 7 plan path and navigates. Verified
live in-browser against real campaigns. Rejected-ring leakage closed (3.5) —
filter to confirmed rings before rollup in both persist and read paths.

Founder impersonation: `chris@` (an `INTERNAL_ADMIN_EMAILS` member) sees
"Log in as …" buttons in the sidebar → one click swaps into the test
account's session and shows the "Impersonating …" banner. The show
magic-link flow (outreach → `/api/auth/magic/start` email → `/api/auth/magic`
→ `/callback` `verifyOtp`) now completes end-to-end, verified from a real
inbox.

## 2C deferred (logged in PRODUCT_BACKLOG.md)
- flat_fee meter-vs-plan mismatch — moot at launch (podcast-only discovery);
  Wave 7/2D.
- scale-watchlist not tier-validated; plan-handoff non-atomic double-write —
  both degrade safely.
- Q5 invariant: ~~stale-tier safety relies on "only composite ≥ MEDIUM_FLOOR rows
  persist."~~ **RELAXED (committed `07e30cc` Sep 8, 2026, deployed green).** The
  medium conviction floor was removed (see
  SCORING_CALIBRATION.md): every scored candidate now persists, so below-floor
  rows DO persist by design. This is safe because (a) tier is now a pure function
  of cost + affordability, not the floor — a stale tier at worst mis-sorts a weak
  show, never a money/handoff bug; and (b) the `interpret/confirm` route now calls
  `clearConvictionScores(pattern.id)` on every (re-)confirm, so a ring refine can't
  render stale rows (closes the pre-existing "stale scores on re-confirm" defect).
  The old "only ≥ floor persists" guarantee no longer holds and is no longer needed.

## Next
**Pile A COMPLETE (Sep 3, 2026) — A1–A4 live-proven end to end** against
production DocuSign `na4` + live Stripe `acct_1Kejm5Fw` (Connect webhook, embedded
brand signing through the real route, completion→SetupIntent→card-on-file all
exercised live; ids + timeline in the top "Most recent" block and
`PILE_A_PROOF.md`), and **A5 (email deliverability — SPF/DKIM/DMARC passing to an
external Gmail inbox) + A6 (outreach From:-name) verified live the same day**.
DocuSign go-live + production cutover are complete. **Next frontier: a live Stripe
*charge* / settlement (not just card-on-file — a charge has never run).** The
accept-flow/auth work below is prior-frontier context, all shipped.

Brand auth hardening **COMPLETE (Layers 1-3), launch blocker CLEARED** — L1+L2
shipped + verified live July 8, L3 (Turnstile) live-verified July 9 with the
CAPTCHA toggle ON (Codex clean throughout). Build-vs-unify decision: keep
passwords for launch, unify post-launch. Role-picker Show/Creator gap closed in L2.

**Accept-flow cluster SHIPPED + Codex-clean (three passes) + LIVE-VERIFIED July 16 —
launch gate CLEARED** (see "Most recent" above + PRODUCT_BACKLOG.md → SHIPPED). All
three bugs (#1 NOT-NULL, #2 show-side visibility, #3 flight-date) + the pre-existing
`deals/[id]` authz byproduct are fixed, merged to `main`, and confirmed against a
real accept loop in prod; the parked product decision is resolved (non-catalog accept
→ non-discoverable `shows` row, migration 031). Live verify covered both variants
(deal-at-accept, brand + show visibility, flight dates on deal view + IO, materialize
+ backfill via real onboarding) and a clean teardown cascade. Pushed + Vercel-green.

Optional polish carried in the backlog: **sidebar buttons for seed/teardown**
(the loop is endpoint-only today). 2C Layer 5 (overrides + recompute) remains
optional polish, not GTM-blocking.
