// The only CSP in the app. It stays on /oauth/consent/:path* in next.config.
// frame-ancestors 'none' is unchanged. script-src and connect-src name the
// hosts the root layout now loads, plus 'self' and 'unsafe-inline' so the
// consent page's own Next.js scripts still run. Other routes have no
// script-src, so Stripe, Turnstile, YouTube, and Supabase stay unrestricted.
export const OAUTH_CONSENT_CSP = [
  "frame-ancestors 'none'",
  "script-src 'self' 'unsafe-inline' https://va.vercel-scripts.com",
  "connect-src 'self' https://va.vercel-scripts.com https://vitals.vercel-insights.com https://*.ingest.sentry.io https://*.ingest.us.sentry.io https://*.ingest.de.sentry.io",
].join("; ");
