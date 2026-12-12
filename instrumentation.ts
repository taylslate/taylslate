import * as Sentry from "@sentry/nextjs";

export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    await import("./sentry.server.config");
  }
  if (process.env.NEXT_RUNTIME === "edge") {
    await import("./sentry.edge.config");
  }
}

function dsnConfigured(): boolean {
  const pub = process.env.NEXT_PUBLIC_SENTRY_DSN?.trim();
  const server = process.env.SENTRY_DSN?.trim();
  return Boolean(pub || server);
}

export const onRequestError: typeof Sentry.captureRequestError = (
  error,
  request,
  errorContext,
) => {
  if (!dsnConfigured()) return;
  Sentry.captureRequestError(error, request, errorContext);
};
