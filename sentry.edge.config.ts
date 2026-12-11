import { initSentry } from "@/lib/monitoring/sentry";

initSentry(process.env.NEXT_PUBLIC_SENTRY_DSN || process.env.SENTRY_DSN);
