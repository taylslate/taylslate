# REDIRECT1: one same-origin redirect helper

Base: origin/main `12e54a3c6d0937cf2b8914b79036bce426ae9ec0`. No migration. No env change.

## What shipped

`lib/auth/safe-redirect.ts` is client-safe (no server-only imports, no Node APIs).

- `safeRedirectPath(raw, fallback, origin?)` returns a same-origin path, or the fallback.
- `safeRedirectPathOrNull(raw, origin?)` returns a same-origin path, or null.

Rules, in order. Any failure returns the fallback, or null:

1. `raw` must be a non-empty string. Leading or trailing whitespace is rejected. The value is not trimmed into acceptance.
2. Reject control characters (U+0000 to U+001F, U+007F to U+009F), any backslash, and Unicode spaces or invisible characters (U+00A0, U+2000 to U+200F, U+2028 to U+202E, U+202F, U+205F, U+2060 to U+206F, U+FEFF, and the other spaces named in the helper).
3. Must start with exactly one `/`. Reject `//`, a slash followed by a backslash, and anything that does not start with `/`.
4. Percent-decode up to 3 times. Stop when a decode throws or changes nothing. After each decode, repeat rules 2 and 3.
5. Resolve with `new URL(raw, base)`. `base` is `origin` when that origin is http or https. Otherwise the base is `https://safe-redirect.invalid`. Reject when parsing throws or the resolved origin differs.
6. Output is pathname + search + hash. Run rules 1 to 4 on that output, resolve it again, and require the same origin and the same pathname + search + hash.
7. The fallback must itself pass. An unsafe fallback returns `/dashboard`.

Wrappers, signatures and fallbacks unchanged:

- `safeNextPath` in `app/(auth)/callback/route.ts:24`. Fallback `/onboarding`. Hash kept.
- `safeLoginNext` in `lib/auth/login-magic.ts:30`. Fallback `/dashboard`. Hash kept.
- `sanitizeReturnPath` in `lib/auth/onboarding-return.ts:31`. Null on failure. Hash dropped.

## Inventory

| Site | File:line | Before | After |
| --- | --- | --- | --- |
| Password login | `app/(auth)/login/page.tsx:63` | Raw `next` query into `router.push` | `safeRedirectPath`, fallback `/dashboard` |
| Code login sink | `app/(auth)/login/page.tsx:83` | `router.push` of the verify `next` | Checked again, fallback `/dashboard` |
| Email code component | `components/auth/show-email-code.tsx:156` | `onVerified(data.next or /dashboard)` | Safe path before `onVerified`. Missing `next` stays `/dashboard`. Unsafe `next` uses a safe `nextPath`, else `/dashboard` |
| View-mode clear | `app/api/view-mode/clear/route.ts:14` | `startsWith("/")` then `new URL` | Helper, fallback `/dashboard`. Cookie delete and `new URL` redirect kept |
| Auth callback | `app/(auth)/callback/route.ts:24`, used at 33, redirects at 56 and 62 | Local guard, dot-segment bypass | Delegates to the helper. Fallback `/onboarding` |
| Show login redirect | `app/(auth)/login/show/page.tsx:13` | `safeLoginNext` | Same call. Guard now delegates |
| Login OTP request | `app/api/auth/login/otp/route.ts:209` | `safeLoginNext` | Same call. Guard now delegates |
| Login OTP verify JSON | `app/api/auth/login/otp/verify/route.ts:103` | `safeLoginNext` | Same call. Guard now delegates |
| Login OTP verify link | `app/api/auth/login/otp/verify/route.ts:263` | `safeLoginNext` | Same call. Guard now delegates |
| Login OTP return cookie | `app/api/auth/login/otp/verify/route.ts:91` | `sanitizeReturnPath` | Same call. Guard now delegates |
| Magic return cookie | `app/api/auth/magic/route.ts:144` | `sanitizeReturnPath` | Same call. Guard now delegates |
| Show profile complete | `app/api/show-profile/complete/route.ts:58` | `sanitizeReturnPath` | Same call. Guard now delegates |
| Show sign-up | `app/(auth)/signup/show/page.tsx:53` | `router.push(nextPath)` | Checked again, fallback `/onboarding/show` |
| Pitch code login | `app/outreach/[token]/pitch-client.tsx:327` | `window.location.assign(nextPath)` | Checked again, fallback `/onboarding/show`. Still a hard navigation |
| Show summary | `app/onboarding/show/summary/summary-client.tsx:110` | `window.location.assign(redirect_to)` | Assign only when the path is safe. Otherwise `router.push("/settings/ownership")` at line 118 |

Preserved fallbacks: login `/dashboard`, callback `/onboarding`, show sign-up and pitch `/onboarding/show`, view-mode `/dashboard`, summary `/settings/ownership`.

## Rejected inputs

Every rejected input returns the fallback. `new URL(output, "https://www.taylslate.com")` has host `www.taylslate.com`.

Rejected: `//evil.example`, slash-backslash forms, `https://evil.example`, `http:evil.example`, `javascript:alert(1)`, `data:text/html,x`, `evil.example`, `/..//evil.example`, `/..///evil.example`, `/%2e%2e//evil.example`, `/.%2e//evil.example`, `/x/..//evil.example`, `/../` plus a backslash host, `/%2F%2Fevil.example`, `/%2f%2fevil.example`, `/%5Cevil.example`, `/%252F%252Fevil.example`, `/%2e%2e/%2e%2e//evil.example`, tab, newline, carriage return, and NUL before a protocol-relative tail, `/%09//evil.example`, a leading or trailing space around `/dashboard`, empty string, null, undefined, `42`, and a host-looking value with no leading slash (the test writes it with a unicode escape).

Accepted unchanged: `/dashboard`, `/deals/new?x=1`, `/onboarding/show`, `/outreach/abc.def?x=1`, `/settings/youtube?connected=1`, `/dashboard#section`, `/campaigns/abc`.

An unsafe fallback argument returns `/dashboard`.

## Tests

`lib/auth/safe-redirect.test.ts` is the table above.

Dot-segment cases were added to `app/(auth)/callback/route.test.ts` (fallback `/onboarding`), `lib/auth/login-magic.test.ts` (fallback `/dashboard`), and `lib/auth/onboarding-return.test.ts` (null).

One test per call site feeds `//evil.example` and `/..//evil.example` and expects the fallback. Each call site also keeps `/deals/1`.

- Login password and code paths: `app/(auth)/login/page.test.tsx`. `useSearchParams` reads a configurable query string.
- `/login/show`: `app/(auth)/login/show/page.test.tsx`.
- Callback token_hash and code branches: `app/(auth)/callback/route.test.ts`. Location is the origin plus `/onboarding`.
- View-mode clear: `app/api/view-mode/clear/route.test.ts`. Location host is ours. `/dashboard` still works. The view-as cookie is still deleted.
- `POST /api/auth/login/otp`: `app/api/auth/login/otp/route.test.ts`. `redirectTo` carries an encoded `/dashboard`.
- `POST /api/auth/login/otp/verify`: `app/api/auth/login/otp/verify/route.test.ts`. JSON `next` is `/dashboard`. `generateLink` `redirectTo` is safe.
- `ShowEmailCode`: `components/auth/show-email-code.test.tsx`.
- Show sign-up and pitch: navigation goes to `/onboarding/show`.
- `/api/show-profile/complete`: `redirect_to` is null for a dot-segment cookie. `summary-client` then pushes `/settings/ownership`.
- `/api/auth/magic`: a dot-segment return url sets no onboarding return cookie. A normal pitch path with a query is stored unchanged.

## Open items

- `app/(dashboard)/campaigns/generated/page.tsx` builds `/campaigns/` plus an id from localStorage. A dot-segment id could normalize to a protocol-relative path. Outside this lane's file list, so not changed.
- Constant `redirect("/login")` and `redirect("/dashboard")` calls (settings billing, shows, campaigns, dashboard, CRM) and the marketing audience toggle (`/` or `/for-shows`) were not in the inventory. Not changed.
- `app/api/youtube/connect/route.ts` redirects to Google's authorize URL on purpose. Not changed.
- The comment above `safeNextPath` was left in place. This lane was allowed to change the function body only.
