# Monitoring

Taylslate records crashes in Sentry and traffic in Vercel Web Analytics and Speed Insights. The packages are `@sentry/nextjs`, `@vercel/analytics`, and `@vercel/speed-insights`. Analytics and Speed Insights need no key.

## Runtime

`Analytics` and `SpeedInsights` are mounted in the root layout.

Sentry is initialized for the browser, the Node server, and the edge runtime. `initSentry` runs only when a DSN is present. The browser reads `NEXT_PUBLIC_SENTRY_DSN`. The server and edge read `NEXT_PUBLIC_SENTRY_DSN`, then `SENTRY_DSN`. With neither set, Sentry does not call `Sentry.init`, `onRequestError` returns, and the build still passes.

Source map upload runs only when `SENTRY_AUTH_TOKEN` is set. Without that token, `withSentryConfig` sets `sourcemaps.disable` and does not create a release. A Sentry build error is swallowed so the Next build still finishes.

## Error pages

`app/not-found.tsx` is the page for an unmatched URL. It stays a 404. A Supabase auth cookie name sends the button to `/dashboard`. Without that cookie the button goes home. The page does not read the cookie value and does not load a profile.

`app/error.tsx` catches a render error outside the dashboard. `app/(dashboard)/error.tsx` catches one inside the dashboard and leaves the sidebar in place. `app/global-error.tsx` replaces the root layout when that layout throws. It still calls `Sentry.captureException` when `NEXT_PUBLIC_SENTRY_DSN` is set. These pages log with `console.error` (the root crash page keeps the Sentry call) and do not render `error.message` or a stack.

`notFound()` under `/deals` and `/campaigns` renders `app/(dashboard)/deals/not-found.tsx` and `app/(dashboard)/campaigns/not-found.tsx` inside the dashboard layout. Those responses stay 404. A missing legacy deal still returns 200. The deal page shows the same not-found content after the client read.

## Privacy

- `sendDefaultPii` is false. SDK 11 reads `dataCollection` instead, and every category is set off: user info, cookies, headers, HTTP bodies, query strings, database parameters, queue payloads, stack-frame variables, and AI or MCP content.
- Session replay is not installed. There is no replay sample rate and no feedback widget.
- `tracesSampleRate` is `0.1`.
- `beforeSend` and `beforeBreadcrumb` strip emails (including `%40`), auth headers, cookies, Stripe ids, tokens (`sb_secret_` and `re_` included), and query strings. A query or fragment is removed from any http(s) URL or path inside a string, including `GET /callback?code=...`. A scrub failure drops the event.
- Request bodies are removed for sign-in routes and for money routes (`/api/stripe`, `/api/billing`, `/api/payouts`, `/api/invoices`, `/api/statements`, `/api/webhooks/stripe`, `/api/webhooks/docusign`, deal charge, setup-intent, DocuSign send and return, `/api/youtube/callback`, payout and statement crons).

## Content Security Policy

Production already sends `strict-transport-security: max-age=63072000` from Vercel. This repo does not set HSTS.

`/oauth/consent/:path*` still sends `X-Frame-Options: DENY` and `frame-ancestors 'none'`. That policy now also allows:

- `script-src`: `'self'`, `'unsafe-inline'`, `https://va.vercel-scripts.com`
- `connect-src`: `'self'`, `https://va.vercel-scripts.com`, `https://vitals.vercel-insights.com`, `https://*.ingest.sentry.io`, `https://*.ingest.us.sentry.io`, `https://*.ingest.de.sentry.io`

`'self'` and `'unsafe-inline'` keep the consent page's own Next.js scripts. Production analytics and speed insights load from `/_vercel/insights/script.js` and `/_vercel/speed-insights/script.js` on this origin. `https://va.vercel-scripts.com` is the development script host. The Sentry hosts cover US, EU, and the default ingest region.

Other routes do not send `script-src` or `connect-src`. A site-wide allowlist would block Stripe, Turnstile, YouTube, and Supabase.

## What Chris does

This change does not set Vercel env vars and does not deploy.

1. Create a free Sentry project for Next.js.
2. In the Vercel project, Production environment, add `NEXT_PUBLIC_SENTRY_DSN`. Optionally add `SENTRY_DSN` (server fallback), and `SENTRY_AUTH_TOKEN`, `SENTRY_ORG`, and `SENTRY_PROJECT` so source maps upload.
3. In the Vercel project dashboard, turn on Web Analytics and Speed Insights.

Do not commit the DSN or the auth token. The names are in `.env.example`.
