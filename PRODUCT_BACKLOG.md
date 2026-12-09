# Taylslate Product Backlog

*Last updated: December 9, 2026*

Podscan was cancelled and purged in #163 and migration 109 (applied). It is not a data source. Audience and catalog data come from Apple (`apple_rss`) plus owner-entered data and seeds. The open catalog (Podcast Index) and YouTube remain. Open items below that depend on Podscan are marked dropped. The item text is kept. See `docs/PODSCAN_DATA_POLICY.md`. Apple and Spotify rating estimates were not added.

This document captures everything that's been identified as worth building. Three parts:

1. **Shipped** — items that were on the backlog and are now live in production.

2. **Pre-launch backlog** — things that must finish before GTM. Operational unblock, polish, foundational architecture, and Wave 14 Phase 2 (discovery agent UX). These are the "must do before we can credibly take real money" items.

3. **Post-launch queue** — things that respond to real customer signal once the product is live. Customer-driven and future/aspirational.

Wave model continues as the execution unit. Items get pulled from the backlog into numbered waves. Within the backlog, customer signal sets priority — but pre-launch items have a hard deadline (GTM) and can't wait for signal.

---

# SHIPPED

Items that were on the backlog and are now live in production.

## Accept-flow launch-blocker cluster — SHIPPED + Codex-clean + LIVE-VERIFIED (July 16, 2026)

The PRE-LAUNCH accept-flow cluster (#1 NOT-NULL, #2 show-side visibility, #3 flight-date) is **built, Codex-clean across three review passes, merged to `main`, pushed + Vercel-green, and LIVE-VERIFIED end-to-end in prod July 16**. A real outreach→accept→onboard→deal-visible→backfill loop ran clean for both variants — **launch-done**.

**Resolved product decision (unblocks #1):** accepting a non-catalog outreach **materializes a `shows` row flagged `is_discoverable=false`** (migration 031) — excluded from all shared discovery/catalog reads. Promotion into discovery is a deliberate post-launch flag flip (not built). Seeds carry the same flag.

- **Migration 031** (`shows.is_discoverable BOOLEAN NOT NULL DEFAULT TRUE`) — applied + introspected in prod (52 existing shows all TRUE) before any dependent code.
- **#1 (accept NOT-NULL):** both accept paths (`_shared.ts` applyAndNotify + `accept-counter`) set `brand_id` (=`brand_profiles.user_id`) and `show_id` (catalog `outreach.show_id` else a materialized non-discoverable row via `resolveOrMaterializeShowIdForOutreach`, which uses a private `otr-<id8>-` slug namespace so it can't hijack or be reused by a catalog show). Deal is created **at accept time even before the show onboards** (`show_profile_id` nullable); `completeShowProfile` → `backfillShowProfileOnAcceptedDeals` links it on onboarding (role=show + single-account-per-email ambiguity guard + audit events). Accept is **atomic** — deal created before the outreach flips to accepted; accept-counter reconciles a stuck `countered` on retry.
- **#2 (show-side visibility):** `getDealsFiltered` now honors Wave-12 ownership (`brand_profile_id`/`show_profile_id`) plus legacy columns; deals kanban + dashboard status maps/counts extended to the full Wave-12 lifecycle set.
- **#3 (flight-date):** date-only values render in UTC across Agreed Terms, IO document, and legacy view; IO line-item generation advances via `setUTCDate`.
- **Security byproduct (Codex, pre-existing):** `deals/[id]` GET/PATCH/DELETE were unauthenticated-owner (any authed user could read/mutate any deal by UUID) — now gated by `callerOwnsDeal` (legacy + Wave-12 ownership, 404 to non-owners); public `shows/[id]` GET 404s non-discoverable rows; `getDealsFiltered` has an explicit app-side ownership predicate as defense-in-depth over RLS.
- **Verification:** 989 tests (89 files, +5 authz-gate), tsc + eslint clean, `next build` green. **Codex clean across three passes** (e3c09e7 review → 7642808 fixes → bdca1a9 re-review → e971656 final; verdict LAUNCH-READY, no new findings). Commits `e3c09e7` + `7642808` + `bdca1a9` + `e971656`.
- **LIVE-VERIFIED July 16:** real accept loop exercised in prod for both variants — §1 catalog (deal created at accept; brand + show both see the deal; flight dates correct on deal view + IO), §2 non-catalog (materialize + backfill confirmed via real onboarding). Teardown cascade clean incl. the materialized `shows` row. Operational note: the teardown `DELETE` must be run from an `isInternalAdmin` session — it correctly 403s if the caller's live session is the accept-side account (the `chris+seedotr` alias / impersonated show); the gate is right, not a bug.

## Accept-flow live-verify follow-up fixes — SHIPPED + Codex-clean + LIVE-VERIFIED (July 23, 2026)

Four issues surfaced during the July 16 accept-flow live-verify, out of the cluster's scope, now **fixed, Codex-reviewed, pushed + Vercel-green, and LIVE-VERIFIED end-to-end July 23** — launch-done. Migration **032** (widen `episode_cadence` CHECK on `show_profiles` + `shows` for the new cadence) applied + introspected before the dependent code. 1021 tests (94 files), tsc/eslint/`next build` clean. Commits `1e2d97a` (#1-3) + `9430bd8` (#4) + `875c936` (Codex-resolution).

- **#1 pitch-page flight-date off-by-one** — the public pitch page rendered date-only flight values a day early via its own timezone-naive formatter. Extracted `lib/format/date-only.ts` → `formatDateOnly` (UTC) as the single source of truth and routed every date-only render through it: pitch page, Wave12 deal view (flight only), legacy deal view, IOPreview, and the outreach email (same off-by-one on the same `proposed_flight_*` fields).
- **#2 onboarding→pitch return** — (a) the pitch return URL was dropped (the `/onboarding/show` index redirect strips the query string; it also collided with the `?return=summary` edit-flow sentinel), and (b) even back on the pitch, `isOnboarded` was a stale cached RSC on soft-nav. Fix: carry the pitch path in a short-lived HttpOnly cookie (`lib/auth/onboarding-return.ts`, open-redirect-guarded) set at the magic-link landing, read + cleared by `/api/show-profile/complete`, then a **hard** `window.location.assign` back to the pitch so the server component re-runs and **Accept is immediately actionable** (no manual nav, no refresh).
- **#3 cadence gap** — added `multiple_weekly` ("A few times a week", 2–4 episodes/week) between daily and weekly. Migration 032 widened the CHECK on both tables; code updated across the `ShowEpisodeCadence` enum, cadence form, API allow-list, summary label, and the (now centralized) cadence→days spacing.
- **#4 IO PDF flight + post date off-by-one** — the signed IO is the document of record; both PDF generators (`lib/pdf/io-generator.ts` + legacy `lib/pdf/io-pdf.ts`) now render date-only flight + post dates via `formatDateOnly` (UTC), keeping `created_at`/`signed_at` on the local formatter. Post-date derivation switched to UTC arithmetic (`setUTCDate`); cadence→days spacing centralized in `lib/io/cadence-days.ts`.
- **Codex:** no High; 3 Medium + 2 Low. Resolved 3 Medium (UTC post-date arithmetic; legacy `io-pdf.ts` split; shared cadence map) + 1 Low (exact post-date test). 1 Low accepted (migration 032's introspection-based CHECK drop — already applied, and safer than guessing the unnamed original constraint's name).
- **LIVE-VERIFIED July 23:** pitch flight dates correct (**Aug 6 – Sep 3**); "A few times a week" present and driving IO post-date spacing (**Aug 6 / 9 / 12**); onboarding returns to the pitch with **Accept actionable immediately**; IO PDF flight + post dates match the pitch/deal/email. Teardown cascade clean incl. the materialized show. Two small deferred copy items logged in Polish (see below).

## Wave 14 Phase 1 — Discovery Agent Foundation (shipped April 30, 2026)

- **Pattern library schema** (migration 019) — `campaign_patterns`, `ring_hypotheses`, `conviction_scores`, `analog_matches`, `founder_annotations` tables, plus `show_profiles.brand_history` and `shows.audience_purchase_power` columns. Idempotent.
- **Reasoning persistence wrapper** (`lib/data/reasoning-log.ts`) — 5 record helpers + 1 reader. Fail-soft contract: never throws, never blocks main flow. Mirrors `event-log.ts` pattern.
- **Scoring weight tunability** — `lib/scoring/weights.ts` exports `getEffectiveWeights()` with per-request overrides. New optional `topicalRelevance` and `purchasePower` dimensions. AOV-aware tilt: when `aovBucket='high'`, purchase-power weight raises and reach drops. Backwards-compatible: when new dims are 0, returns existing 4-dim shape unchanged.
- **TypeScript types** — `CampaignPatternRow`, `RingHypothesisRow`, `ConvictionScoreRow`, `AnalogMatchRow`, `FounderAnnotationRow`, `ShowBrandHistoryEntry`, plus `AovBucket`, `RingHypothesisKind`, `ConvictionBand`, `ConvictionTier` enums.

All Phase 1 helpers ship dormant. Phase 2 wires them into the discovery UI at each AI decision point.

---

## Internal admin tooling — "log in as test user" (Layers 1-3 COMPLETE — L1+2 June 28, 2026; L3 July 7, 2026)

Founder impersonation tool, **all three layers shipped.** **Layer 1 endpoint** (`POST /api/admin/test-login`, commit `ccbc6e5`) + **Layer 2 sidebar UI** ("Log in as …" buttons mapping over `TEST_ACCOUNTS` + "Impersonating &lt;label&gt;" banner, commit `8740670`). Admin-gated by `isInternalAdmin`; impersonable set fixed by `TEST_ACCOUNTS`. Live on prod, verified end-to-end both ways (sidebar click-through, and a real magic-link email to chris+show1 clicked from the inbox). Schema-free — no migration.

**Layer 3 (return-to-admin) SHIPPED + verified live July 7, 2026 (commit `a4e3805`, Codex clean).** `POST /api/admin/return-to-admin` + a "Return to admin" button on the impersonation banner swaps a test-account session back to the founder's admin session without signing out. Meets the locked security requirement exactly (opaque token, no HMAC-over-plaintext): a 256-bit **capability token** is minted on impersonation start and only its **sha256 hash** is stored at rest in the `admin.impersonate` audit event; the raw token lives only in an httpOnly `tslate_return_token` cookie. Admin identity resolves server-side from the audit record's `actor_id` (re-checked against the current `isInternalAdmin` allowlist), never from the unsigned `tslate_impersonation_origin` cookie. **Atomic single-use** (Codex High — check-then-write race — fixed): the `admin.impersonation_ended` sentinel inserts with a deterministic PK derived from the impersonate event id, so a repeat redeem collides on `23505` → 403, confirmed before any session is minted (fail-closed). 8h TTL. Schema-free — no migration. **The impersonation tool is now COMPLETE and the seed→impersonate→verify→return→teardown loop is fully self-serve.**

**Byproduct (Layers 1+2):** building it surfaced and fixed **four production auth bugs** on the show magic-link path (none previously testable — Wave 13 gotcha #5): callback path `/auth/callback`→`/callback` + implicit-flow→`verifyOtp(token_hash)` (`8740670`), `/callback` added to the `proxy.ts` allowlist (`8c32570`), magic email pointed at the consuming `/api/auth/magic` route (`0187863`); plus a Codex `next` open-redirect fix (`c355c5e`). This is the first time the show magic-link flow works end-to-end. Durable invariants recorded in CLAUDE.md → "Auth & Admin Access".

---

## Test-deal seeding tool (Layers 1-2 COMPLETE — shipped + verified live July 7, 2026)

Admin tool to create a `planning`-status deal between test accounts (brand1 → show1) on demand — the option-(b) admin deal-create bypass from "Test mode for full transaction loop" — without grinding the full campaign→discovery→outreach→accept chain. Enabled by the impersonation tool. Unblocked all three deferred 2D browser verifies (promo code, UTM tracking link, show-notes blurb) against seeded deal `e0bf050b`.

- **Layer 1 (create) SHIPPED July 7, 2026 (commit `d488430`)** — admin endpoint (`POST /api/admin/seed-deal`, `isInternalAdmin`-gated, service-role ops) inserting the `planning`-status deal with ownership columns written directly.
- **Layer 2 (teardown) SHIPPED + verified live July 7, 2026 (commits `a1c09bf` create + `c214539` verify)** — `DELETE /api/admin/seed-deal` removes ALL seeded test data (union of `deal.seeded` event ids + `[SEED] ` name-prefix scan; outreach-scoped cascade) so seeds never linger. Cascade order respects the `deals.show_id` RESTRICT FK; a **financial-records guard** aborts (500 + `blockers` report) if any `payments`/`invoices` reference the seeded subtree — never deletes money/invoice rows. Fires `admin.seed_teardown`. Verified live: seed `e0bf050b` fully torn down (deal URL 404s), empty-state re-run returns `{ deleted: {} }`. Schema-free — no migration.

**The seed→verify→teardown loop is complete and repeatable**, and (with impersonation Layer 3) the full seed→impersonate→verify→return→teardown loop is self-serve. Byproduct: the July 7 verification surfaced the accept-flow launch-blocker cluster (see PRE-LAUNCH).

---

## ADM1: Internal operations dashboard (Nov 2, 2026)

Read-only founder page at `/admin`. There was no earlier ADM1 spec in the backlog or `docs/jobs`; this is the page those notes did not have. It is not in the sidebar. `lib/nav/items.ts` was left alone. Signed-out requests never reach it (`proxy.ts` already sends them to `/login`). A signed-in session that is not on `INTERNAL_ADMIN_EMAILS` gets a 404. The check uses the session email only. `profiles.email` is writable by the account and does not grant this page. `chris@taylslate.com` is allowed only when that address is on `INTERNAL_ADMIN_EMAILS`. No new env var.

The page reads accounts (brand, show, agency, and sales agent), campaigns, and deals, with a status filter and a search on each list. Active campaigns are status `active`. Active deals are every status except `completed` and `cancelled`. Platform fee totals are the sum of `payments.application_fee_amount_cents` for `succeeded` and `completed`. Pending and processing are shown apart from collected. The page does not call Stripe.

YouTube stats are `youtube_channels` total, `passed_market_filter`, rows created in the last 24 hours and 7 days, and `youtube_pull_queue` counts by status. Email totals are included only when a column whose name contains "email" exists. Recent errors are domain events whose type contains fail, error, rolled_back, or unverified, plus `payment.disputed`, failed payment rows, and YouTube pull rows with status `error`. Event payloads are not selected. Job text is shortened and secret-shaped values are stripped.

No writes. No migration. `lib/stripe`, `lib/payouts`, `lib/billing`, `lib/airchecks`, and `lib/youtube-library` were not edited. A missing YouTube table shows a note and the rest of the page still loads.

---

## Categorization

- **Operational unblock** — small fixes blocking GTM credibility or daily founder workflow. Pre-launch.
- **Polish** — visible bugs and UX rough edges customers will hit. Pre-launch.
- **Foundational architecture** — small refactors that unlock multiple future features. Pre-launch where high-leverage.
- **Wave 14 Phase 2 — Discovery Agent UX** — pre-launch must-do. Wires Phase 1 dormant infrastructure into the brand-facing experience.
- **Customer-driven** — features that should only be built once a real customer asks. Post-launch.
- **Future / aspirational** — directional items, build only when transaction volume justifies. Post-launch.

---

# PRE-LAUNCH BACKLOG

Things that must finish before GTM. The launch bar.

## Operational Unblock

### AC3: confirm one aircheck, then charge (Nov 11, 2026)
- Shipped in code. An admin opens `/admin/airchecks` (URL only, no dashboard link) and confirms or rejects one line on the existing review screen. That screen was not edited.
- Confirm requires a transcribed match of `matched` or `not_matched`, and a booked deal that is not cancelled. It claims the row, then calls `deliverAndChargeLine` once. A second click gets 409. Reject does not charge and runs the make-good hook once. Rejected is final.
- `lineAlreadyCharged` keys the payment lookup on `deal_id` and `io_line_item_id` inside `lib/airchecks/review.ts`. `lib/stripe`, `lib/payouts`, `lib/billing`, and `lib/delivery` were not edited.
- Migration 080 is in the repo and is not applied. Apply it on `ldtmhafewfifdizgfrnn` only after merge, only when Chris names 080, in the same release as the deploy, and only after 079 and 040, which are already live. Until then confirm and reject return 503 and do not charge.

### Automated airchecks, parts 1 and 2 (Nov 2, 2026)
- Shipped in code. A daily cron pulls the episode for each booked IO spot in its air window, transcribes it with OpenAI Whisper, stores the text and timestamped segments, deletes the audio, and writes a match with confidence, timestamps, and reasons. `ready_for_review` is set. The line is not marked delivered and nothing is charged.
- Migration 079 is applied on `ldtmhafewfifdizgfrnn` (Nov 2, 2026 UTC). authenticated has no select on `airchecks`.
- `OPENAI_API_KEY` is confirmed not set in Vercel as of November 10, 2026 (Chris). The cron skips and cannot transcribe until it is. Optional `AIRCHECK_RUN_COST_CAP_USD` defaults to $1 per run. whisper-1 is $0.006 per minute, so a 45-minute episode is about $0.27.
- The review screen that confirms a line and charges was not part of this change. A YouTube spot with no media file is stored as failed and is not sent to Whisper, because the Data API does not return the audio.

### Q12: roster dispute block and rep owner heads-up (Nov 9, 2026)
- Shipped in code. An open dispute blocks approve until an internal admin resolves it with a note. The link stays pending. Migration 081 is applied on `ldtmhafewfifdizgfrnn` (Nov 10, 2026 UTC).
- A rep gets one heads-up when a roster link points at a verified owner: at import commit, and later from the daily cron or an O2/O4 call. The legacy `/shows` CSV upload still creates a duplicate show. That screen is out of scope (see `docs/jobs/Q12.md`).

### SEC1: profiles.email must not grant access (Nov 2, 2026)
- Shipped in code. A signed-in user can update `profiles.email`. Admin, show edit, roster import discoverability, show-owner ties, deal backfill, login and magic account lookup, outreach show resolution, and the DocuSign show signer now use the auth login.
- Migration 077 is applied. Migration 078 is applied on `ldtmhafewfifdizgfrnn` (Nov 2, 2026 UTC). A null auth email must not roll back the auth update.
- Stripe customer email still reads `profiles.email` (`lib/stripe` and the setup-intent callers). That is a billing contact, not an access check, and was left unchanged. After 077 the stored value matches the login.

### Domain & email cutover
- ~~Verify `taylslate.com` in Resend~~ — done April 29
- ~~Add `taylslate.com` as custom domain in Vercel, point DNS~~ — done April 29
- ~~Swap `from:` addresses to taylslate.com domains~~ — done April 29
- Update DocuSign Connect webhook URL → `taylslate.com/api/webhooks/docusign`
- Update Stripe webhook endpoint URL → `taylslate.com/api/webhooks/stripe`
- Update Supabase project Site URL + auth Redirect URLs from `taylslate.vercel.app` to `taylslate.com`
- Set Vercel env var `NEXT_PUBLIC_SITE_URL=https://taylslate.com`
- **Effort:** 1-2 hours
- **Why:** External service URL cutovers still pending. Required for production correctness.

### ~~Outreach email "from name" bug~~ — SHIPPED Sep 3, 2026 (Pile A6)
- **RESOLVED.** Added a durable `brand_name` field on the brand profile (migration 034, commit `2e7809d`) and routed all six sender sites — outreach From: name, IO advertiser name, and pitch/notification sender — through a shared helper, replacing the `brand_identity` paragraph `buildFromAndReply()` had been receiving as `brandName`. **Verified live Sep 3, 2026** (A6, Pile A) rendering a real brand name. One follow-up surfaced during verify — the public pitch page headline still shows the paragraph — logged in Polish below.

### ~~Internal admin tooling — log in as test user → Layer 3 (return-to-admin)~~ — SHIPPED July 7, 2026
- **All three layers COMPLETE.** Layer 3 (return-to-admin) shipped + verified live July 7, 2026 (commit `a4e3805`, Codex clean) — see SHIPPED section for detail. The locked opaque-token / sha256-at-rest / atomic-single-use security requirement was met exactly (no HMAC-over-plaintext). The cookie-trust gap is closed and the impersonation loop is complete; the tool is now safe for routine use (onboarding brand/agent friends).

### Direct show search
- Catalog search at `/shows/search` shipped earlier (U1). A result links to that show's CRM page (`/crm/[showId]`). The YouTube library group on that page shipped in U1b. Neither one adds a show to a media plan.
- **Shipped by DISC-SEARCH1.** On `/campaigns/[id]/plan`, a brand or agency searches the Taylslate catalog by name and adds the show to that media plan in one click. The new line is priced by the existing media plan builder.
- **Dropped (2026-12-09).** The Podscan name-search leg. Podscan cancelled; removed in #163/109. Historical wording: a brand or agency searches the Taylslate catalog and Podscan by name.
- The discovery list was not given a second search bar. Discovery stays AI-generative. This search lives on the plan page.
- Known gaps: the copy is the DISC-SEARCH1 default, and Chris can change it. There is no plan gate. Every brand and agency account gets the search, the same as `/shows/search`. `lib/billing/plans.ts` was not read or changed. `getShowsFiltered` still swallows a catalog database error as an empty list.
- **Dropped (2026-12-09).** Podscan cost bounded by the rate limits, and the fallback that queries `GET /podcasts/:id` when that call is not on the plan. Podscan cancelled; removed in #163/109.
- **Why:** Real brands sometimes know what they want. Forcing them through AI discovery when they want to search for "Acquired" specifically is unnecessary friction.

### Test mode for full transaction loop
- Currently no clean way to test full brand-side discovery → outreach → deal → IO → payment flow with two accounts you control
- **Dropped (2026-12-09).** "Discovery returns real Podscan shows whose email you don't control." Podscan cancelled; removed in #163/109.
- Add either: (a) ability to fabricate a "test show" entity and inject it into discovery results, OR (b) admin tool to manually create deal between two existing user accounts bypassing discovery
- **Partial unblock (June 28, 2026):** the "log in as test user" tool (SHIPPED) now lets you switch between two controlled accounts on demand, and the show magic-link path works end-to-end — so brand↔show flows are testable. Still open as a test-loop gap: discovery can return catalog shows whose email you don't control, so injecting a test show into discovery results (option a) or an admin deal-create bypass (option b) remains the gap. The Podscan-specific wording of that gap is dropped (see above).
- **Effort:** 1-2 days
- **Why:** Real-user testing is preferred but not always available. Internal testing currently requires manual SQL or workarounds.

### ~~Test-deal seeding tool~~ — SHIPPED July 7, 2026 (Layers 1-2 COMPLETE)
- **Both layers shipped + verified live July 7, 2026** (Layer 1 create `d488430`; Layer 2 teardown `a1c09bf`, verified `c214539`) — see SHIPPED section for detail. The seed→verify→teardown loop is complete and repeatable; no seeded rows linger in prod. This was option (b) of "Test mode for full transaction loop" above (admin deal-create bypass).

### ~~Auth hardening — brand email/password path~~ — COMPLETE (Layers 1-3), LAUNCH BLOCKER CLEARED July 9, 2026
The brand login path is email/password and fully live; it was NOT part of the June 28 magic-link fixes and real strangers hit it at launch. Layered build — **all three layers shipped, Codex clean, live-verified:**
- ~~**Layer 1 — signup path correctness**~~ — **SHIPPED + verified live July 8, 2026** (`28cce8a`+`5fe246f`): `emailRedirectTo` → `/callback`, honest signup UI with enumeration-safe copy, 8-char min, token_hash Confirm-signup template. See SHIPPED / STATUS.
- ~~**Layer 2 — password reset + role-picker fix**~~ — **SHIPPED + verified live July 8, 2026** (`0c25adf`→`e39dba0`, Codex clean). `/forgot-password` + `/reset-password` (server-component recovery gate), hides Show/Creator from the role picker, Reset Password token_hash template pasted. Decision: keep passwords for launch, unify post-launch.
- ~~**Layer 3 — bot-signup protection**~~ — **SHIPPED July 8 (`6dfdab4`, Codex clean); live-verified July 9, 2026 with the CAPTCHA toggle ON** — login, full signup loop, and forgot-password all passed under enforcement, no captcha errors. Cloudflare Turnstile inside Supabase Attack Protection. **Manual dashboard state:** Supabase CAPTCHA enabled July 9 (provider Turnstile, secret entered); Cloudflare Turnstile widget "Taylslate Auth" active for `taylslate.com` + `www.taylslate.com` + `localhost`; `NEXT_PUBLIC_TURNSTILE_SITE_KEY` set in Vercel Production. **Rollback:** toggle CAPTCHA off in Supabase (code degrades gracefully).

### Auth unification (deferred, post-launch acceptable)
Brands email/password, shows magic-link+OTP. Target: magic-link+OTP for all. Not launch-blocking; the hardening item above is. (Supersedes the "Auth unification" polish item below.)

**Layer 2 (password reset) — DECIDED + BUILT + verified live July 8, 2026.** Pre-flight found no reset path existed (greenfield, not a mis-wired rebuild of the June bug family). Build-vs-unify call: **keep passwords for launch, build reset, unify post-launch.** Shipped `0c25adf`→`e39dba0` (Codex clean), verified live. See the Auth hardening item above.

### ~~Onboarding role picker offers Show/Creator to a password signup~~ — RESOLVED July 8, 2026 (Layer 2)
`ONBOARDING_ROLES` (`app/onboarding/roles.tsx`) no longer offers Show/Creator; shows onboard only via the magic-link+OTP outreach path. Was: a password-signup user picking Show got `profiles.role=show` + a password-based show account (not a crash — email-collision with a later outreach magic link was already handled by `/api/auth/magic`'s find-by-email reuse — but a model-integrity/GTM gap). Closed by hiding the card as part of the keep-passwords decision.

### ~~Accept-flow deal creation — launch-blocker cluster~~ — SHIPPED + Codex-clean + LIVE-VERIFIED (July 16, 2026)
Surfaced July 7, 2026 during 2D browser verification (seeded deal `e0bf050b`). **Fix shipped to `main` July 16** (migration 031 + commits `e3c09e7`/`7642808`/`bdca1a9`/`e971656`, Codex-clean across three passes) — full detail in the SHIPPED section above. The parked product decision was resolved: a non-catalog accept materializes a **non-discoverable** `shows` row. **Live-verified end-to-end in prod July 16** (both variants + clean teardown) — launch gate cleared. Original problem statements retained below for reference.

**#1 — Accept-flow NOT-NULL bug.** `createWave12Deal` never set `deals.brand_id` / `deals.show_id` (both NOT NULL); the first real outreach-accept would fail. → Both set at accept (`brand_id`=`brand_profiles.user_id`; `show_id` via `resolveOrMaterializeShowIdForOutreach`). Deal now created at accept time even pre-onboarding (`show_profile_id` nullable + onboarding backfill).

**#2 — Show-side deal visibility.** `getDealsFiltered` filtered legacy columns only — a show account never saw Wave-12 deals. → Now honors `show_profile_id`/`brand_profile_id`; deals kanban + dashboard status maps extended to the full Wave-12 lifecycle set (no throw on Wave-12-only statuses).

---

## Polish

### ~~j. Terms page and footer (logged Oct 26, 2026)~~. RESOLVED in LG1. Signed-out `/terms` and `/privacy` are public, and the footer links to them. The copy is a draft.

### Orphaned promote-to-test path (logged Sep 7, 2026)
- Promote-to-test path orphaned by the Scale-selectable change — the `scale-watchlist` route's `promote` action and the `scale_show.promoted_to_test` event still exist, but the UI never calls them (Scale cards are now directly cart-selectable). Remove or repurpose in a later cleanup.

### Brand onboarding fixes
- Hybrid AI-prefill from URL (currently full manual entry)
  - When this ships, `brand_name` should be part of the prefill set — populated and editable, no separate confirm step
- Remove duplicate age question (currently asked twice)
- Remove artificial 1-5 category cap and 1-3 goals cap
- Add "Back to Summary" CTA when editing from summary view
- **Effort:** 2-3 days

### Campaign brief formatting
- Replace single jumbled paragraph with structured fields: Brand, Product, Audience, Target segments, Categories, Goals, Exclusions
- Render structured brief in outreach templates and pitch pages
- **Effort:** 1-2 days
- **Note:** This is the *display* fix. The Wave 14 Phase 2 brief interpretation agent will reshape *intake* — but this polish item should ship first to unblock GTM if Phase 2 timing slips.

### Media plan editable CPM indicator
- CPM is currently editable downstream but not visibly editable on media plan screen
- Add edit indicator + inline edit
- **Effort:** Half day

### Transactional email copy + branding pass  [pre-launch polish]
- The confirm-signup email (token_hash flow, shipped July 8, 2026) is **functionally correct but bare** — a plain link, no branding, no copy warmth. It is the first impression for real strangers signing up at launch.
- Do a pass over all transactional emails (confirm-signup, magic-link/OTP, and password-reset if that path gets built) for consistent Taylslate branding, sender name, and copy tone.
- Keep the token_hash link pattern intact (`{{ .SiteURL }}/callback?token_hash=...&type=...&next=...`) — it's a load-bearing auth invariant, not just styling (see CLAUDE.md → Auth & admin).
- **Effort:** Half day–1 day. **Why:** First impression for non-friends traffic; bare system emails read as unfinished.

### Outreach UX polish
- Rename "Reach out" → "Compose outreach"
- Tighten pitch system prompt for direct tone (less Claude fluff)
- Replace "Claude is writing your pitch..." with "Taylslate is drafting..." or agent persona ("Tay")
- **Effort:** Half day

### Pitch page deal value display
- Proposed Terms section should show total deal value calculation: CPM × episodes × audience/1000
- **Effort:** 2-3 hours

### ~~Pitch page headline shows the `brand_identity` paragraph where `brand_name` belongs~~ — SHIPPED
- Was: the public pitch page headline rendered the full `brand_identity` paragraph in the brand-*name* slot.
- **Fixed:** `loadBrandSummary` now selects `brand_name` and routes through `brandNameFromProfile` (same A6 helper as the outreach From: name), with the existing profiles/company fallback. Settings → Brand profile can edit `brand_name` after onboarding so the headline picks up the durable value.

### ~~Flight-date off-by-one across surfaces~~ — SHIPPED July 16, 2026 (accept-flow cluster #3)
- Was: the Agreed Terms panel showed Jul 20–Aug 17 where the IO document showed Jul 21–Aug 18 (same deal, both roles) — date-only string parsed as UTC then rendered in local TZ on one surface but not the other.
- **Fixed** (commit `e3c09e7`): date-only values render in UTC across the Agreed Terms panel, IO document, and legacy deal view; IO line-item generation advances via `setUTCDate`. Shipped as part of the accept-flow cluster (see SHIPPED). **Live-verified July 16** — flight dates confirmed correct on the deal view + IO during the real accept loop.
- **Follow-up (July 23):** the same off-by-one on the remaining surfaces — the public **pitch page**, the downloadable IO **PDF** (both generators), and the **outreach email** — was fixed via the shared `formatDateOnly` (UTC) helper + UTC post-date arithmetic (commits `1e2d97a`/`9430bd8`/`875c936`) and **live-verified July 23**. The date-only bug class is now closed on every surface. See SHIPPED → "Accept-flow live-verify follow-up fixes."

### Onboarding→pitch return copy + post-accept dead-end (deferred, logged July 23, 2026)
Two small copy/UX items surfaced during the July 23 follow-up live-verify. Functionality is correct — these are polish only:
- **Onboarding summary button label.** `app/onboarding/show/summary/summary-client.tsx` still reads "Looks good — take me to my dashboard", but a show that onboarded from a pitch now returns to the **pitch** (hard-nav via the return cookie), not the dashboard. The button can't read the HttpOnly return cookie client-side, so have the summary **server** component pass a `hasReturn` flag and switch the label (e.g. "Looks good — back to the offer") when a pitch return is pending; fall back to the dashboard copy otherwise.
- **Post-accept confirmation is a dead end for a just-onboarded show.** After accepting, the pitch "done" panel (`DonePanel` in `app/outreach/[token]/pitch-client.tsx`) says "you can close this tab" — but a show that just created an account has a dashboard to go to. Add a **"Go to my dashboard"** link on the confirmation for authenticated/onboarded shows (the public/forwarded-link case keeps the close-tab copy).
- **Effort:** ~1-2 hours each.

### Auth unification
- **Moved to Operational Unblock** (see "Auth hardening — brand email/password path" [LAUNCH-BLOCKER] and "Auth unification (deferred, post-launch acceptable)"). The launch bar is the hardening item; full magic-link+OTP unification is post-launch acceptable.

### Restyle and design polish pass (approved Nov 1, 2026, last on the build list)
- Ink & Gold palette (navy #1B2A4A, ink #141C2B, canvas #F6F5F2, gold #8C6E1F), HubSpot-style layout (crisp white cards, strong contrast, Fraunces headings), via theme tokens.
- Runs after all feature lanes finish; one surface per job; no new features in a restyle job.

---

## Wave 14 Phase 2 — Discovery Agent UX (pre-launch)

Wires Phase 1 dormant infrastructure into the brand-facing UI. Current flat fit-score discovery isn't strong enough to launch on — Sauna Box walkthrough confirmed. Phase 2 is the discovery experience that makes Taylslate's wedge actually competitive at launch. Build before broader GTM.

**Competitive pressure added June 1, 2026:** SpotsNow has launched an AI podcast campaign planner on top of its remnant/open inventory marketplace. Generic "enter URL and budget, get shows" is no longer differentiated. Phase 2 must make Taylslate feel like a media-buying strategist and transaction OS, not a show-search tool.

**Sub-phases (each is its own Claude Code session):**

### 2A — Brief intake redesign + interpretation loop (~3 days)
- Reshape current 9-step form into free-text-led intake (product / customer / campaign sections)
- AI proposes 1 primary read + 2-4 lateral candidate ring hypotheses with confidence
- Brand confirms or refines interpretation (not show list — interpretation of customer)
- Refinement loop visible in chat or sidebar; final ring shape collapses from confirmed reads
- Lateral examples that should fall out: "you mentioned mobile use → outdoor/parenting audiences worth exploring?"
- Acceptance criterion: before any show list appears, the brand sees a clear interpretation of "why this customer would buy" and can correct it. This is the anti-SpotsNow wedge.
- Wires `recordCampaignPattern()` and `recordRingHypothesis()` from Phase 1's reasoning-log

### 2B — Three-dimensional conviction scoring + reasoning surface (~4 days)
- Replace flat fit score with three sub-scores (audience fit, topical relevance, purchase power) plus composite
- Conviction band (high / medium / low / speculative) surfaced in UI
- Reasoning text per show: "Conviction: high. Host personally uses cold plunge. Audience over-indexes 2.4x on biohacker purchases. Strong analog to Plunge campaign."
- AOV-aware weight tilt active when product attributes indicate high AOV
- Acceptance criterion: never show a naked match percentage as the primary artifact. Any score must be paired with the conversion hypothesis and the dimension(s) driving it.
- Wires `recordConvictionScore()` from Phase 1's reasoning-log

**2B follow-ups (deferred from the Layer 5 build, June 2026):**
- **Clear conviction scores on (re-)confirm.** A brand who discovers, then goes back and *refines* a ring and re-confirms, lands on the discovery view with stale `conviction_scores` still present, so `getConvictionUniverse` reports `hasScores=true` and the view does not auto-fire — the refined ring renders empty until the brand clicks "Re-run discovery." Fix: call `clearConvictionScores(pattern.id)` in the 2A confirm route (`app/api/campaigns/[id]/interpret/confirm`) so a re-confirm always re-fires fresh discovery. Small (~3 lines), correctness-only, non-corrupting today (stale rows are dropped, not shown). Codex-flagged during Layer 5 review.
- **Media-plan handoff adapter (belongs in 2C).** The Layer 5 discovery view shows a *disabled* "Media plan — next" affordance because the legacy plan page reads `scored_shows` / `selected_show_ids`, which the v2 conviction path doesn't write. 2C must add an adapter that converts the picked conviction shows into the plan page's input (or replace the plan entry) and re-enable the CTA.

### 2C — Test portfolio + scale tier dual output (~3 days) — SHIPPED
- ~~Two distinct lists from one analysis (test / scale / bench)~~ — done
- ~~3-spot floor as default budget filter; scale tier "deferred" framing; per-show 3-spot cost~~ — done
- ~~Brand picks from test list; scale saved as watchlist; CTA → Wave 7 plan handoff~~ — done
- ~~Rejected-ring filter (3.5): confirmed-ring filter before rollup, both persist + read paths~~ — done
- Layers 1/1b/2/3/3.5/4 shipped; migration 028 applied. Layer 5 (overrides) remaining — optional.

#### 2C — closed (4 fixes shipped; flat_fee re-homed to YouTube onboarding; 2 standing invariants)
- ~~**scale-watchlist tier validation** — save/dismiss endpoint doesn't validate the show is actually in the scale tier; zero-row writes undetected.~~ — **shipped June 26 2026 (commit `78185f6`).** Gates all five actions on `getTieredUniverse().scale` membership (fails closed); `updateScaleShowCuration` detects 0-row writes via `.select()` → 500.
- ~~**plan-handoff non-atomic double-write** — writes `scored_shows` + `selected_show_ids` separately.~~ — **shipped June 26 2026 (commit `bd2847a`).** Collapsed into one atomic `campaigns` UPDATE (`updateCampaignPlanHandoff`).
- **Q5 stale-tier invariant note** — confirmed-ring stale-tier safety holds only because every persisted row has composite ≥ MEDIUM_FLOOR (the sole ring-dependent input to `classifyTier`). If a future change ever persists below-floor rows, reopen Codex Q5 (add the defensive confirmed-only recompute). **Trigger to watch, not a task.**
- **Layer 5 request-scope footgun** — `tierCampaignPortfolio`'s default `loadShowsByIds` uses the cookie server client (request-scope only). Layer 5 override re-runs must run in a request scope or inject admin deps, or the show load returns empty. **Build note for Layer 5.**

### 2D — Founder annotations + show brand history + promo code capture (~2 days) — SHIPPED (COMPLETE July 6, 2026)
- ~~Founder annotation UI: capture "why this show is right" reasoning that metadata can't infer (Wires `recordFounderAnnotation()`)~~ — **shipped June 26, 2026 (Layer 1, commit `137d6ae`, `components/discovery/FounderAnnotations.tsx` + admin annotation routes).**
- ~~Show onboarding addition: "brand history" field (3-5 top advertisers + annual deals flag) → `show_profiles.brand_history`~~ — **shipped June 26, 2026 (Layer 2, onboarding brand-history step, commits `34b5f0a`/`d3c0d5b`).**
- ~~Promo code field at IO generation time~~ — **shipped July 6, 2026 (Layer A, `deals.promo_code`).**
- ~~Auto-generated UTM-tagged tracking link per deal~~ — **shipped July 6, 2026 (Layer B, `buildTrackingLink`, generated on read).**
- ~~Show notes blurb generation helper (copy-paste output for the show)~~ — **shipped July 6, 2026 (Layer C, `buildShowNotesBlurb`, deterministic template, generated on read).**
- Acceptance criterion: capture the learning loop explicitly. Every creator selection, founder override, promo code, and UTM link should become future recommendation signal.

**2D follow-ups (deferred during the Layer 2 build, June 2026):**
- **Render `promo_code` on the signed IO PDF.** A real transaction-terms gap, not cosmetic — the promo code is part of what the brand and show agree to, so it belongs on the signed document, not just on the deal record. Deferred from 2D Layer 3 v1 (which captures the code at IO generation time). IO PDF generator: `lib/pdf/io-generator.ts`.
- **Promo code cleared-state display ambiguity (Layer A, July 6 2026 — accepted tradeoff).** With a single nullable `deals.promo_code` column, "explicitly cleared" and "never touched" are indistinguishable on reload: a brand who clears a code sees the derived show-name default re-seed the input on the next mount (the DB correctly stays `null` — no phantom code is ever persisted, and `Sign IO` never writes the column, so this is display-only, not a persistence bug). Codex-flagged MEDIUM during Layer A review; accepted because the ~99% convention is that the code matches the show name anyway. Fix if it ever bites: add a `promo_code_confirmed_at` marker column and only derive the default when no decision (set or clear) was ever saved. Files: `components/deals/Wave12DealClient.tsx` (prefill init) + `app/api/deals/[id]/promo-code/route.ts`.

**Effort:** ~2 weeks total split across 4 Claude Code sessions
**Pre-req:** Pattern library seeded with ~20-50 analog campaigns from Chris's media-buying memory (can happen async during Phase 2 build)

---

## Foundational Architecture

### YT2 YouTube library contact emails, daily quota, queue refill (written Nov 2, 2026, applied Nov 2, 2026 UTC)

Built in the repo. Migration **076 is applied** on `ldtmhafewfifdizgfrnn` (Nov 2, 2026 UTC).

- Contact emails from the channel description, About URLs in that text (`mailto:` and YouTube `/redirect` targets, no page fetch), and recent upload descriptions. Stored on `youtube_channel_emails` with `source` and `found_at`.
- Description scan spends 0 units and covers the stored library (about 3,102 channels) on the first email cron after 076 was applied. Video descriptions spend 2 units per channel and resume the next Pacific day when the cap is hit.
- Daily cap `YOUTUBE_DAILY_QUOTA_CAP`, default 8,000. Pacific reset. Pull, refresh, and the email cron share the ledger. The pull leaves room for refresh and, while video scans remain, for the email job.
- When the pull queue has no pending rows, new searches are generated from saved page tokens, order variants, and phrases on high-view channels that passed the market filter. Dedupe is `(kind, value, page_token)`.
- Cron `GET /api/cron/youtube-library-emails` at 19:00 UTC. No screen changes. Optional env var only. Not set in Vercel by this change.
- 076 was applied together with the deploy. The migration drops `youtube_pull_queue_kind_value_uidx`. The previous pull upserts on `(kind, value)` and fails once that index is gone.

### Podscan data-layer audit follow-ups (surfaced July 23, 2026)

**Dropped (2026-12-09) for the two Podscan items below.** Podscan cancelled; removed in #163/109. Those notes are kept. The Wave 5 scorer item and the `past_sponsors` item are not Podscan integrations and stay as written. The scorer item's sequence with Podscan demographics is dropped with that item.

From the read-only Podscan consumption audit (see STATUS.md → "Podscan data audit"; verification script `378698a`). Four items, in rough priority:

- **Dropped (2026-12-09).** Podscan cancelled; removed in #163/109. **Wire Podscan demographics into the live conviction path.** `shows.demographics` is always `{}` in prod — the live discovery path never fetches it, and the only code that does (`lib/podscan/demographics.ts` → `getPodcastDemographics`) feeds the dead Wave 5 scorer. The client + types already exist and **we already pay Podscan for this data**, so this is *wiring, not integration*: fetch per candidate, persist to `shows.demographics`, have the conviction audience-fit dimension consume it. **Effort:** ~1 day. **Design question (the real cost, not the wiring):** demographics is a per-podcast endpoint call, so fetching for every discovery candidate has an API-cost / rate-limit budget — decide fetch-on-discovery vs. fetch-on-select vs. cache-and-backfill. **Why:** audience fit is scored blind today; this is the single biggest discovery-quality unlock from the audit.
- **Dropped (2026-12-09).** Podscan cancelled; removed in #163/109. **Consolidate the two Podscan clients.** `lib/enrichment/podscan.ts` (live) and `lib/podscan/` (Wave 5 scorer only) are parallel clients with duplicate types. Debt, **not demo-blocking**. **Effort:** ~1-2 days. **Why:** two clients invite wiring a new fetch into the wrong (dead) one.
- **Delete or quarantine the dead Wave 5 scorer** (`lib/scoring/index.ts` + `lib/scoring/dimensions/audience-fit.ts` — orphaned; nothing imports them, live discovery is `runConvictionDiscovery`). Either delete, or add a header comment marking them dead. **Effort:** ~half day. **Sequence with the demographics item** — that audience-fit logic is the natural home for a revived scorer, so decide keep-vs-rewrite together (don't delete then rebuild).
- **Remove `past_sponsors` dead schema, or document why it stays.** `shows.past_sponsors` is never written (test seed only) and never read. Drop the column (idempotent migration), or add an explicit "reserved for X" note so the next audit doesn't re-flag it. **Effort:** ~half day.

### Discovery returned 1 topically-irrelevant show at a $10k budget (scoring gap)
- A real discovery run — high-AOV product, $10k budget — returned a **single show with no topical relevance**, not a usable test portfolio.
- **`transformShow` null hypothesis ruled out** — the conviction join-site transform (commit `ea12e61`) was not dropping candidates, so this is a **genuine scoring issue**, not a data-plumbing / materialization bug.
- **Likely the demographics gap:** `shows.demographics` is always `{}` in prod, so the audience-fit dimension scores blind (see "Wire Podscan demographics into the live conviction path" above). With no demographics signal and thin topical relevance, the composite collapses toward empty at this budget/AOV.
- **Dropped (2026-12-09).** The Podscan demographics wiring named above. Podscan cancelled; removed in #163/109.
- **Effort:** the July note was to investigate alongside the Podscan demographics-wiring item. **Dropped (2026-12-09):** that wiring. Podscan cancelled; removed in #163/109. This item does not open a replacement data source. **Why:** One irrelevant show at $10k is a discovery-quality failure a real brand would immediately distrust — discovery is the wedge.

### English language filter
- Non-English shows currently surface in results without filtering
- Add language filter to discovery query
- **Effort:** Few hours

### Domain events expansion
- Already have `domain_events` table (Wave 12)
- Audit current coverage — every state transition should fire an event
- Document event schema versioning conventions
- **Effort:** 1 day audit + ongoing as new endpoints ship

### Duplicate `payment.charged` writers (surfaced Sep 15, 2026 live rehearsal)
- Two writers log `payment.charged` per charge: `chargeForEpisode` (rich payload — amounts, fee snapshot) and the `payment_intent.succeeded` webhook handler (`lib/stripe/webhook.ts:267`, thin status-flip payload)
- No financial behavior reads domain events; harm is analytics-level double-counting per charge
- Fix is an event-semantics decision: rename the webhook's write (e.g. `payment.confirmed`) or drop it — deliberately, not as a rider on a payout commit
- Until fixed: any event-derived analytics must dedupe by `(event_type, entity_id)`
- **Effort:** ~1 hour

### Durable retry for stranded payouts (surfaced Sep 15, 2026 live rehearsal)
- Failure class: `transferPayoutForPayment` throws (Stripe error, outage), the `charge.succeeded` webhook acks 200 by design (fail-soft: a transfer failure must never break the webhook ack), and the payout strands silently. The webhook is the only caller that creates a transfer. A throw before a row exists is not retried.
- Sep 15 instance (balance_insufficient) fixed at the root by `source_transaction`; the class survives for any other transfer error
- PAYGATE1 shipped the sweep half. `GET /api/cron/payout-releases` (daily `0 22 * * *`) retries the oldest 100 `payouts` rows with `stripe_transfer_id` null, through `transferPayoutForPayment`. The owner gate still applies. An unverified owner stays held with no write. O2 verify and O4 approve call the same release helper.
- Still open: an admin retry route (`POST /api/admin/retry-payout`), and settled payments that never inserted a payout row (for example, no Stripe Connect account). The sweep only retries rows.
- Transfer idempotency (`transfer:v2:{paymentId}` + UNIQUE(payment_id)) makes any retry path safe
- **Effort:** the sweep is done. The admin route is still about half a day.

### Multi-channel creator profiles (approved Nov 1, 2026, launch foundation)
- "Show" generalizes to "creator". One creator profile holds any number of channels: podcast, YouTube, newsletter, Rumble, Twitch, Kick, Instagram, TikTok, own site.
- Each channel carries its own audience numbers and its own ad formats.
- Content labels on the creator and channel, so each brand sets its own brand-safety line (Taylslate labels, the brand decides).
- Launch scope is the foundation only: data model, profile, display, discovery reading channels. Platform connectors follow after launch, one at a time, newsletters first.
- Supersedes and absorbs "Multi-medium creator inventory abstraction" and "Creator-attached sellable surfaces". Both are marked folded below. Their text is kept for reference.

### ~~Multi-medium creator inventory abstraction~~. Folded into Multi-channel creator profiles (Nov 1, 2026)
- `shows.platform` already has `'podcast' | 'youtube'` enum ✓
- Add `surfaces` JSONB to capture simulcast (one show, podcast + YouTube)
- Add `medium_priors` JSONB for medium-specific scoring (CPM range, engagement weight, frequency norms)
- Update discovery orchestrator (`lib/discovery/discover-shows.ts`) to merge simulcast records
- Update conviction reasoning to be medium-aware
  - flat_fee meter-vs-plan mismatch — budget meter excludes flat_fee but media plan prices it; blocker on shipping YouTube discovery, moot until then.
- **Effort:** 2-3 days
- **Why:** Long-form YouTube is launch-day medium, not future expansion. Simulcasts are common (most podcasts upload to YouTube). Modeling now avoids re-migration later.

### ~~Creator-attached sellable surfaces~~. Folded into Multi-channel creator profiles (Nov 1, 2026)
- Expand show onboarding so creators can list optional surfaces they are willing to sell alongside the host read:
  - Podcast read
  - Long-form YouTube integration
  - Newsletter mention
  - Instagram/TikTok/Reels/Shorts clip
  - X/LinkedIn host post
  - Patreon/Discord/community mention
  - Live event or bonus episode package
- Capture audience size, format, minimum buy, creative constraints, lead time, and whether the creator/host or brand owns posting
- Discovery should treat these as creator-attached sponsorship surfaces, not generic paid media inventory
- **Effort:** 1-2 weeks for data model + onboarding + display; deeper pricing later
- **Why:** Differentiates Taylslate from podcast-only planners and creates the path from "podcast ads" to creator-led marketing OS without prematurely becoming a generic Meta/Google ad buyer

### Show dashboard role-awareness
- A single-show account currently sees agency/network-shaped UI (a "Shows" list implying a portfolio of many shows). A single show should see a show-specific dashboard (its own profile, deals, brand history), not a roster view.
- The "Shows" list belongs to agency/network/rep accounts that manage many shows — this is the beginning of the agent/rep portfolio model.
- **Dependency:** intersects "Agent / rep account UX" (Wave 14/15). Resolve the account-type model (single show vs network/agency/rep) before building the role-aware dashboard, or risk rework.
- **Dependency:** ~~can't be cleanly tested until the "log in as test user" admin tool exists~~ — RESOLVED June 28, 2026 (impersonation tool shipped; switch between account types on demand).

---

# POST-LAUNCH QUEUE

Things that respond to real customer signal once the product is live.

## Post-Launch Hardening

- Cleanup cron for `interpretation_locks` rows older than ~10 minutes — handles orphaned locks from crashed Node processes (the interpret endpoint releases on failure paths, but a hard crash mid-run leaves the sentinel until the brief is resubmitted).
- **Dropped (2026-12-09).** Measured purchase power from Podscan demographics. Podscan cancelled; removed in #163/109. Historical item (deferred Sep 8, 2026, audience-fit-live build): the demographics payload includes `purchasing_power` (`low|medium|high`) — a measured signal that beats the category proxy currently feeding `shows.audience_purchase_power` (anchors 25/50/80). Deliberately NOT shipped alongside the demographics work so only one scoring dimension changed at a time (attribution). When taken up: map via `tierToPurchasePowerScore`, overwrite proxy values, and report the per-show before/after diff. The field is already typed on `PodscanDemographics` (`lib/enrichment/podscan.ts`) but unread.

## Customer-Driven

These are real product capabilities, but building them before customers ask is speculative. Listed here so they don't get forgotten, not as a promise to build them.

### Agent / rep account UX
- Multi-show portfolio management for sales agents (Veritone, Ad Results, indie reps)
- Data model exists (`agent_show_relationships`), UX doesn't
- High-leverage GTM (one agent → 10-30 shows)
- **Effort:** 2-3 weeks
- **Trigger:** First sales agent customer asks for it

### Make-good negotiation agent
- Auto-detects when downloads underdeliver >10% against IO guarantee
- Proposes make-good terms, drafts amendment, routes for DocuSign signature
- Updates deal record on completion
- **Effort:** 2 weeks
- **Trigger:** First make-good situation in a real campaign

### Invoice reconciliation agent
- Watches Stripe events, matches inbound payments to invoices
- Flags disputes, handles overdue chasing
- **Effort:** 2-3 weeks
- **Trigger:** When invoice volume makes manual reconciliation painful

### Show onboarding via email/SMS
- Alternative entry path for shows who prefer not to use the web onboarding
- Conversational agent guides them through rate card, demographics, ad copy email, billing email via SMS or email thread
- **Effort:** 2-3 weeks
- **Trigger:** When show-side conversion via web flow plateaus

### Content-aware discovery (ASR-derived)
- Layer ASR-derived content intelligence on top of metadata-based discovery
- Find shows where hosts have organically mentioned a brand category recently
- Detect tonality from transcripts to match brand voice
- Track sponsor frequency and recency
- **Effort:** 1-2 months (depends heavily on ASR provider integration)
- **Trigger:** When discovery quality limit is metadata, not algorithm
- **Note:** Architectural prerequisite — ASR provider abstraction must be pluggable. Self-hosted (Microsoft VibeVoice-ASR) is a long-term option. Launch with Podscribe for credibility/IAB cert.

### Sponsor competition tracking
- Detect newly-mentioned brands across episodes before metadata sources update
- Flag in real-time during discovery so brands can avoid running adjacent to direct competitors
- **Effort:** 2-3 weeks (after ASR foundation)
- **Trigger:** When brands ask "who else has run on this show recently"

### "Expand my horizons" slider

**Dropped (2026-12-09).** Podscan cancelled; removed in #163/109. The historical slider is kept below.

- Discovery slider: Tight fit ← → Broad exploration
- **Dropped (2026-12-09).** The Podscan vector-category pull. Podscan cancelled; removed in #163/109. Historical mechanism: drops audience weight, raises engagement, pulls from adjacent Podscan vector categories.
- **Effort:** 1 week
- **Prerequisite:** ~~Scoring weight tunability refactor~~ (shipped Wave 14 Phase 1)
- **Trigger:** When customers consistently ask for "more options"

### "Find shows like this one" primitive

**Dropped (2026-12-09).** Podscan cancelled; removed in #163/109. The historical plan is kept below.

- First-class UI button on every show card in discovery results
- Calls Podscan Discover endpoint (vector similarity) — already wrapped in `lib/podscan/discover.ts`
- Captures preference signal to `BrandProfile` (which shows the brand finds appealing)
- **Effort:** 2-3 days
- **Trigger:** When customers express preference signals through behavior (e.g., consistently selecting same kind of show across campaigns)
- **Why:** Magic moment for customers, preference signal for data flywheel, competitive differentiator vs Rolodex model

### Saved show lists / favorites
- Brands who run repeat campaigns want to save show lists they've worked with before ("my known performers")
- Build alongside or after Direct show search
- **Effort:** 3-5 days
- **Trigger:** When a customer asks for it, OR when a single brand is on their 3rd+ campaign with overlap in show selection

### Scale mode UX (Wave 15+)
- Distinct from test mode (Phase 2). For brands who've completed a test and converted to ongoing operations.
- Monthly cadence, annual commitments, recurring spend allocation, weekly portfolio rebalancing
- Treats podcast spending like Meta/Google paid social — ad operations, not single-campaign discovery
- Aligns with Operator pricing tier conversion moment
- **Effort:** 3-4 weeks
- **Trigger:** First customer post-test wants to commit to ongoing monthly spend

### Show-notes value bundle (pinned for month 3-6 revisit)
- Auto-generated UTM links per deal (foundation in Phase 2D)
- Copy-paste blurb for shows ("As mentioned in this episode, get $X off at saunabox.com/code")
- Click-through tracking where brands enable analytics sharing
- "Shows that consistently include the link in notes" as conviction signal (read engagement proxy)
- **Tracking redirect + short link (concrete spec, added July 7, 2026):** replace the raw UTM URL in the tracking-link card and blurb with a Taylslate-owned short link (`taylslate.com/r/<code>`) that 301s to the full UTM URL and logs a click event. This IS the click-through-tracking piece above: first-party click data per deal, a conversion signal nothing else captures. **Never use a third-party shortener** — the click data is the point. Small: code storage + one route + `buildTrackingLink`/blurb update.
- **Effort:** 1-2 weeks
- **Trigger:** First 10-20 customers; product feature pinned for month 3-6 revisit

### Sponsorship-to-paid amplification brief
- After a host read runs, generate a paid-media amplification packet:
  - Winning audience ring and why it worked
  - Suggested Meta/YouTube/TikTok audiences
  - Recommended clip/read asset
  - Copy variants using the host-read angle
  - UTM links and promo code
  - Suggested budget and flight
  - Success metric and expected read on results
- V1 is export/share only: brand or their paid-media agent executes
- V2 can pass the packet to external agents via API/MCP
- V3 can optionally execute creator-post boosting where the creator owns the social handle
- **Effort:** 1 week for V1 after promo/UTM foundation; API handoff later
- **Trigger:** First campaign with a clear winning show/read and brand interest in scaling the learning outside podcast

### Operator pricing revisit (pinned for month 3-6)
- Possibly underpriced at $499 if scale customers run $50-200K/mo
- Possible Operator/Operator Pro split or raise to $999-1499
- Grandfather early converts at $499
- **Trigger:** Decide with first 10-20 customer signal

### Dashboard role-awareness UX polish
- ~~Currently `/dashboard` is brand-only~~ — partial fix shipped April 29 (sidebar + dashboard widget now role-aware)
- Further role-specific deepening as customer signal demands (agent dashboard with portfolio, show dashboard with deal pipeline, etc.)
- **Effort:** 1-2 weeks per role
- **Trigger:** Per-role customer feedback

---

## Future / Aspirational

Build when transaction volume justifies.

### Sponsorship agent harness — future direction (recorded September 15, 2026)
- **Founder-requested direction:** Taylslate becomes the domain-specific environment in which an AI media buyer can execute sponsorship work, combining the system of record with tools, durable workflow state, permissions, and outcome verification.
- **Status:** Held for future build. No change to current priorities or launch requirements; no runtime/vendor selected.
- **Scope to evaluate:** resumable campaign execution, bounded domain tools, approval checkpoints, exception recovery, and evidence-backed completion. Assess existing runtimes for generic infrastructure while retaining control over sponsorship rules and data.
- **Suggested revisit trigger:** Core transaction workflow proven and repeated customer work identifies a bounded job worth delegating. Scope and evaluate that job before expanding autonomy.
- **Reference:** [Sponsorship harness direction](docs/SPONSORSHIP_HARNESS_DIRECTION.md). Complements future MCP work; distinct from the internal Company Brain.

### MCP server for agent-mediated commerce
- Public MCP server so Claude Code, Cowork, OpenClaw, etc. can run campaigns programmatically
- Per-call + per-deal pricing structure already designed (see `PRICING_DECISIONS.md`)
- Each step of internal discovery agent reasoning loop already designed as MCP-ready primitive (Wave 14 architecture decision)
- **Effort:** 1-2 months
- **Trigger:** Month 9-12+ once API surface is mature

### Webhooks for everything
- Every deal state change, delivery verification, payment event, make-good trigger → webhook-able
- Built on `domain_events` foundation
- **Effort:** 2-3 weeks
- **Trigger:** When first integration partner asks for events

### Public skills library
- Packaged skills so agents can interact with Taylslate's data and logic
- **Effort:** 2-3 weeks (after MCP server)
- **Trigger:** Once 5+ external developers ask

### Digital marketing OS command layer
- Long-term north star: Taylslate becomes the operating layer that coordinates creator sponsorships, creator-attached amplification, paid social, search, YouTube, retargeting, and reporting
- Do not build generic paid ad buying first; paid-media agents will commoditize Meta/Google/TikTok execution
- Taylslate's role is to provide proprietary sponsorship-derived audience truth, conversion hypotheses, creator creative, and budget recommendations
- Initial product shape:
  - Marketing budget planner that recommends sponsorship vs paid amplification vs search/social/retargeting allocation
  - Export/API handoff to paid-media agents
  - Performance result ingestion back into Taylslate's learning loop
  - Cross-channel audience playbook per brand
- **Effort:** multi-quarter product line
- **Trigger:** Sponsorship transaction volume is high enough to make cross-channel recommendations better than generic paid-media agent advice

### Data licensing API / benchmark reports
- Aggregated CPM benchmarks, advertiser retention data, market trends
- Sold to non-customers (research firms, financial analysts, agencies, ad-tech tools)
- **Effort:** 1-2 months
- **Trigger:** Year 3-4 when transaction volume supports credible aggregation

### Podscribe integration for automated verification
- Replace internal admin "mark delivered" stub with Podscribe webhook integration
- Connect Podscribe's "what happened" to Taylslate's "what was agreed to" and "what was paid"
- **Effort:** 2-3 weeks
- **Trigger:** When manual verification becomes a bottleneck (probably ~10-20 active campaigns)

### DocuSign embedded signing
- Currently hosted signing (show redirects to DocuSign domain)
- Embedded keeps shows on `taylslate.com` for premium brand feel
- Requires Intermediate API tier (~$300/mo)
- **Effort:** 1 week
- **Trigger:** Post-funding, premium brand experience priority

### DocuSign Level 1 branding
- Custom Taylslate-branded signing pages
- Requires Business Pro tier
- **Effort:** 2-3 days configuration
- **Trigger:** Post-funding, premium brand experience priority

### Self-hosted verification (long-term ASR)
- Microsoft VibeVoice-ASR (60-min single-pass, hotwords, speaker diarization, MIT license)
- Self-hosted is post-launch project; launch with Podscribe for credibility/IAB cert
- **Effort:** Multi-month research + integration
- **Trigger:** When Podscribe pricing or limits become a constraint

### International expansion
- UK, Canada, Australia podcast advertising
- Requires localized payment infrastructure, market education in new geographies
- **Effort:** 2-3 months minimum
- **Trigger:** Year 4-5 when US market expansion plateaus

### Cross-channel ad planning
- Meta, TikTok, Google ad planning integrated with podcast strategy
- Cross-channel budget allocation
- **Effort:** Multiple months
- **Trigger:** Year 4+, when podcast platform is dominant and customers want adjacent channels

### DAI and RSS hosting platform integrations
- Megaphone, Libsyn, Art19, Spotify/Anchor, Acast integration for dynamic insertion campaigns
- Currently launch is baked-in host-read only
- **Effort:** Multiple months per integration
- **Trigger:** Year 2 when hosting platform partnerships are real

### Lift studies for $200K+ campaigns
- Spotify, Magellan, Podscribe Incrementality integration
- Household-level visit lift on exposed-vs-unexposed audiences
- **Trigger:** When $200K+ campaigns are routine

---

## Killed (rejected, do not build)

- **Listing fees / featured placement for shows** — compromises discovery integrity, contradicts mission
- **Pay-to-play discovery** — same reason
- **Curtis (external agent wrapper)** — wrong Layer (was a Layer 2 play, not Layer 3)
- **Premium analytics dashboard as separate paid product** — folded into Operator tier instead
- **Onboarding fees / setup fees** — friction at the moment that matters most
- **Per-campaign / per-discovery / per-outreach metering** — billing complexity, doesn't fit customer mental model
- **Pure 8% transaction (previous pricing)** — replaced with three-tier model (see `PRICING_DECISIONS.md`)
- **$1,500/mo Operator tier (initial proposal)** — wrong reference class, anchored at $499 instead
- **YouTube Shorts as launch medium** — different read mechanics, no proven conversion playbook, wait-and-see
- **Bespoke integrations to every platform (LiveRead approach)** — replaced with clean API + agent-bridge philosophy

---

## How to use this document

1. **Pre-launch backlog must finish before GTM.** Pull items from pre-launch into numbered waves. Wave 14 Phase 2 is the next major wave covering discovery agent UX. Other pre-launch items can be wave-bundled or run as polish in parallel.

2. **When a real customer asks for something post-launch:** find it in the post-launch queue. If it's there, move it up the priority queue. If it's not there, add it with the customer name attached.

3. **When tempted to build something speculatively post-launch:** check if it's in "Customer-Driven" or "Future." If so, ask whether a real customer has asked. If not, don't build.

4. **Update regularly:** as items ship, move them out. As new ideas emerge, add them. As customers reveal what they actually want, reprioritize ruthlessly.

Waves remain the execution unit. Backlog is the queue. Customer signal sets priority within the post-launch queue. Pre-launch has a hard deadline (GTM) that overrides signal.
