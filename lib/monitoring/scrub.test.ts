import { describe, expect, it } from "vitest";
import {
  isMoneyOrAuthUrl,
  scrubSentryPayload,
} from "@/lib/monitoring/scrub";

describe("scrubSentryPayload", () => {
  it("strips emails, stripe ids, tokens, and query strings", () => {
    const event = {
      message:
        "Charge failed for ada@example.com on pi_3NabcDEFghiJKL token eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c",
      user: { email: "ada@example.com", id: "user-1" },
      request: {
        url: "https://www.taylslate.com/campaigns/abc?email=ada@example.com&next=/dashboard",
        query_string: "email=ada@example.com",
        headers: {
          Authorization: "Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxIn0.signature",
          cookie: "sb-access-token=secret",
          "stripe-signature": "t=1,v1=abc",
          "content-type": "application/json",
        },
        data: "promo for ada@example.com",
      },
      breadcrumbs: [
        {
          message: "lookup ada@example.com",
          data: {
            url: "/api/campaigns?token=sk_live_51abcDEF",
          },
        },
      ],
    };

    const scrubbed = scrubSentryPayload(event);

    expect(scrubbed.message).toBe(
      "Charge failed for [Filtered] on [Filtered] token [Filtered]",
    );
    expect(scrubbed.user.email).toBe("[Filtered]");
    expect(scrubbed.user.id).toBe("user-1");
    expect(scrubbed.request.url).toBe("https://www.taylslate.com/campaigns/abc");
    expect(scrubbed.request.query_string).toBeUndefined();
    expect(scrubbed.request.headers.Authorization).toBeUndefined();
    expect(scrubbed.request.headers.cookie).toBeUndefined();
    expect(scrubbed.request.headers["stripe-signature"]).toBeUndefined();
    expect(scrubbed.request.headers["content-type"]).toBe("application/json");
    expect(scrubbed.request.data).toBe("promo for [Filtered]");
    expect(scrubbed.breadcrumbs[0]?.message).toBe("lookup [Filtered]");
    expect(scrubbed.breadcrumbs[0]?.data.url).toBe("/api/campaigns");
    expect(JSON.stringify(scrubbed)).not.toContain("ada@example.com");
    expect(JSON.stringify(scrubbed)).not.toContain("sk_live_");
    expect(JSON.stringify(scrubbed)).not.toContain("pi_3NabcDEFghiJKL");
    expect(JSON.stringify(scrubbed)).not.toContain("eyJ");
  });

  it("drops request bodies on money and auth routes", () => {
    const stripe = scrubSentryPayload({
      request: {
        url: "https://www.taylslate.com/api/stripe/customer/create",
        data: { email: "ada@example.com", payment_method: "pm_1234567890abcd" },
      },
    });
    expect(stripe.request.data).toBeUndefined();

    const login = scrubSentryPayload({
      transaction: "POST /api/auth/login/otp",
      request: {
        url: "https://www.taylslate.com/api/auth/login/otp",
        data: { email: "ada@example.com", code: "123456" },
      },
    });
    expect(login.request.data).toBeUndefined();

    const charge = scrubSentryPayload({
      request: {
        url: "/api/deals/deal-1/charge-episode",
        data: { amount: 2500 },
      },
    });
    expect(charge.request.data).toBeUndefined();
  });

  it("drops breadcrumb and span bodies on auth urls", () => {
    const event = scrubSentryPayload({
      breadcrumbs: [
        {
          data: {
            url: "https://www.taylslate.com/login?next=/dashboard",
            body: { email: "ada@example.com", password: "secret" },
          },
        },
      ],
      name: "POST /api/billing/upgrade",
      attributes: {
        "http.url": "https://www.taylslate.com/api/billing/upgrade",
        "http.request.body": { plan: "operator" },
        "http.method": "POST",
      },
    });

    expect(event.breadcrumbs[0]?.data.url).toBe("https://www.taylslate.com/login");
    expect(event.breadcrumbs[0]?.data.body).toBeUndefined();
    expect(event.attributes["http.request.body"]).toBeUndefined();
    expect(event.attributes["http.method"]).toBe("POST");
  });

  it("leaves an ordinary question in an error message", () => {
    const event = scrubSentryPayload({
      message: "What happened to the draft?",
    });
    expect(event.message).toBe("What happened to the draft?");
  });
});

describe("isMoneyOrAuthUrl", () => {
  it("matches sign-in and payment paths", () => {
    expect(isMoneyOrAuthUrl("/login")).toBe(true);
    expect(isMoneyOrAuthUrl("/api/oauth/token")).toBe(true);
    expect(isMoneyOrAuthUrl("/api/webhooks/stripe")).toBe(true);
    expect(isMoneyOrAuthUrl("/api/payouts/early")).toBe(true);
    expect(isMoneyOrAuthUrl("POST /api/cron/payout-releases")).toBe(true);
    expect(isMoneyOrAuthUrl("/api/campaigns/abc/discover")).toBe(false);
    expect(isMoneyOrAuthUrl("/privacy")).toBe(false);
  });
});
