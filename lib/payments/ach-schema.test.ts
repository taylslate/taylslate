import { describe, expect, it } from "vitest";
import { isMissingAchColumn, stripeHostedVerificationUrl } from "./ach-schema";

describe("isMissingAchColumn", () => {
  it("matches a missing ACH column or the webhook ledger table", () => {
    expect(
      isMissingAchColumn({
        code: "42703",
        message: "column deals.payment_method_type does not exist",
      })
    ).toBe(true);
    expect(
      isMissingAchColumn({
        code: "42P01",
        message: 'relation "public.stripe_webhook_events" does not exist',
      })
    ).toBe(true);
    expect(
      isMissingAchColumn({
        code: "PGRST205",
        message: "Could not find the table 'public.stripe_webhook_events' in the schema cache",
      })
    ).toBe(true);
    expect(
      isMissingAchColumn({
        code: "PGRST204",
        message: "Could not find the 'returned_at' column of 'payments' in the schema cache",
      })
    ).toBe(true);
  });

  it("does not treat an unrelated missing column as ACH", () => {
    expect(
      isMissingAchColumn({
        code: "42703",
        message: "column deals.ad_type does not exist",
      })
    ).toBe(false);
    expect(isMissingAchColumn(null)).toBe(false);
    expect(isMissingAchColumn({ code: "23505", message: "duplicate key" })).toBe(false);
  });
});

describe("stripeHostedVerificationUrl", () => {
  it("keeps https stripe.com hosts and drops everything else", () => {
    expect(stripeHostedVerificationUrl("https://verify.stripe.com/microdeposits/abc")).toBe(
      "https://verify.stripe.com/microdeposits/abc"
    );
    expect(stripeHostedVerificationUrl("https://stripe.com/docs")).toBe("https://stripe.com/docs");
    expect(stripeHostedVerificationUrl("https://stripe.com.evil.com/phish")).toBeNull();
    expect(stripeHostedVerificationUrl("https://evil.com/stripe.com")).toBeNull();
    expect(stripeHostedVerificationUrl("http://verify.stripe.com/microdeposits/abc")).toBeNull();
    expect(stripeHostedVerificationUrl("javascript:alert(1)")).toBeNull();
    expect(stripeHostedVerificationUrl("https://user:pass@verify.stripe.com/x")).toBeNull();
    expect(stripeHostedVerificationUrl(null)).toBeNull();
  });
});
