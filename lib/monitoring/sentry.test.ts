import { describe, expect, it } from "vitest";
import { sentryInitOptions, initSentry } from "@/lib/monitoring/sentry";

describe("sentryInitOptions", () => {
  it("keeps PII off, skips replay, and samples traces at 0.1", () => {
    const options = sentryInitOptions("https://public@example.ingest.sentry.io/1");

    expect(options.sendDefaultPii).toBe(false);
    expect(options.tracesSampleRate).toBe(0.1);
    expect(options.dataCollection.userInfo).toBe(false);
    expect(options.dataCollection.cookies).toBe(false);
    expect(options.dataCollection.httpHeaders).toBe(false);
    expect(options.dataCollection.httpBodies).toEqual([]);
    expect(options.dataCollection.urlQueryParams).toBe(false);
    expect(options.dataCollection.databaseQueryData).toBe(false);
    expect(options.dataCollection.genAI).toEqual({ inputs: false, outputs: false });
    expect(options).not.toHaveProperty("replaysSessionSampleRate");
    expect(options).not.toHaveProperty("replaysOnErrorSampleRate");
    expect(options).not.toHaveProperty("integrations");
  });

  it("scrubs an event passed through beforeSend", () => {
    const options = sentryInitOptions("https://public@example.ingest.sentry.io/1");
    const event = {
      message: "hello ada@example.com",
      exception: { values: [{ type: "Error", value: "hello ada@example.com" }] },
    };
    const sent = options.beforeSend(event as never);
    expect(sent).not.toBeNull();
    expect(JSON.stringify(sent)).not.toContain("ada@example.com");
    expect(JSON.stringify(sent)).toContain("[Filtered]");
  });
});

describe("initSentry", () => {
  it("does nothing when the dsn is missing", () => {
    expect(() => initSentry(undefined)).not.toThrow();
    expect(() => initSentry("   ")).not.toThrow();
  });
});
