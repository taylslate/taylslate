import { describe, expect, it } from "vitest";
import { OAUTH_CONSENT_CSP } from "@/lib/security/content-security-policy";

describe("OAuth consent content security policy", () => {
  it("keeps frame-ancestors none and names only the Vercel and Sentry hosts", () => {
    const directives = Object.fromEntries(
      OAUTH_CONSENT_CSP.split(";").map((part) => {
        const trimmed = part.trim();
        const space = trimmed.indexOf(" ");
        return [trimmed.slice(0, space), trimmed.slice(space + 1)];
      }),
    );

    expect(directives["frame-ancestors"]).toBe("'none'");
    expect(directives["script-src"]).toBe(
      "'self' 'unsafe-inline' https://va.vercel-scripts.com",
    );
    expect(directives["connect-src"]).toContain("https://va.vercel-scripts.com");
    expect(directives["connect-src"]).toContain("https://vitals.vercel-insights.com");
    expect(directives["connect-src"]).toContain("https://*.ingest.sentry.io");
    expect(directives["connect-src"]).toContain("https://*.ingest.us.sentry.io");
    expect(directives["connect-src"]).toContain("https://*.ingest.de.sentry.io");
    expect(OAUTH_CONSENT_CSP).not.toContain("googletagmanager");
    expect(OAUTH_CONSENT_CSP).not.toContain("google-analytics");
    expect(OAUTH_CONSENT_CSP).not.toContain("browser.sentry-cdn.com");
    expect(Object.keys(directives).sort()).toEqual([
      "connect-src",
      "frame-ancestors",
      "script-src",
    ]);
  });
});
