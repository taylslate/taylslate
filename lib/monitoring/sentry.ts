import * as Sentry from "@sentry/nextjs";
import type {
  Breadcrumb,
  ErrorEvent,
  ExhaustiveDataCollection,
  StreamedSpanJSON,
} from "@sentry/core";
import { scrubSentryPayload } from "@/lib/monitoring/scrub";

const dataCollection = {
  userInfo: false,
  cookies: false,
  httpHeaders: false,
  httpBodies: [],
  urlQueryParams: false,
  graphQL: { document: false, variables: false },
  genAI: { inputs: false, outputs: false },
  mcp: { inputs: false, outputs: false },
  databaseQueryData: false,
  queues: false,
  stackFrameVariables: false,
  frameContextLines: 5,
} satisfies ExhaustiveDataCollection;

function readDsn(value: string | undefined): string | undefined {
  if (typeof value !== "string") return undefined;
  const dsn = value.trim();
  return dsn.length > 0 ? dsn : undefined;
}

export function sentryInitOptions(dsn: string) {
  return {
    dsn,
    // SDK 11 reads dataCollection. This flag stays so the old switch is
    // explicit: the client does not send default PII.
    sendDefaultPii: false,
    tracesSampleRate: 0.1,
    dataCollection,
    beforeSend(event: ErrorEvent) {
      try {
        return scrubSentryPayload(event);
      } catch {
        return null;
      }
    },
    beforeBreadcrumb(breadcrumb: Breadcrumb) {
      try {
        return scrubSentryPayload(breadcrumb);
      } catch {
        return null;
      }
    },
    beforeSendSpan(span: StreamedSpanJSON): StreamedSpanJSON {
      try {
        return scrubSentryPayload(span);
      } catch {
        return { ...span, name: "[Filtered]", attributes: {} };
      }
    },
  };
}

export function initSentry(dsn: string | undefined): void {
  const value = readDsn(dsn);
  if (!value) return;
  Sentry.init(sentryInitOptions(value));
}
