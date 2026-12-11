import * as Sentry from "@sentry/nextjs";
import { initSentry } from "@/lib/monitoring/sentry";

initSentry(process.env.NEXT_PUBLIC_SENTRY_DSN);

export function onRouterTransitionStart(
  href: string,
  navigationType: string,
): void {
  const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN?.trim();
  if (!dsn) return;
  Sentry.captureRouterTransitionStart(href, navigationType);
}
