import { describe, it, expect } from "vitest";
import { buildConversionAlertPayload } from "./conversion";

describe("buildConversionAlertPayload", () => {
  const profile = {
    id: "u-1",
    email: "founder@brand.com",
    full_name: "Jamie Founder",
    company_name: "Aurora Sleep",
  };

  it("at $12,500/mo compares Free with Starter and Operator", () => {
    // Free: 0.07 × 12.5K = $875/mo → $10,500/yr.
    // Starter: $79 + 0.05 × 12.5K = $704/mo → $8,448/yr. Save $2,052/yr.
    // Operator: $299 + 0.04 × 12.5K = $799/mo → $9,588/yr. Save $912/yr.
    const payload = buildConversionAlertPayload({
      profile,
      monthlyAvgCents: 1_250_000,
    });
    expect(payload.subject).toContain("Aurora Sleep");
    expect(payload.operatorSavingsAnnualCents).toBe(91_200);
    expect(payload.starterSavingsAnnualCents).toBe(205_200);
    expect(payload.text).toContain("$12,500");
    expect(payload.text).toContain("Pilot");
    expect(payload.text).toContain("Scale");
    expect(payload.text).toContain("$79/mo + 5%");
    expect(payload.text).toContain("$299/mo + 4%");
    expect(payload.html).not.toContain("$499");
    expect(payload.text).not.toContain("Agency");
  });

  it("at $25,000/mo Operator saves $8,412/yr against Free", () => {
    // Free: $1,750/mo → $21,000/yr.
    // Starter: $79 + $1,250 = $1,329/mo → $15,948/yr. Save $5,052/yr.
    // Operator: $299 + $1,000 = $1,299/mo → $15,588/yr. Save $5,412/yr.
    const payload = buildConversionAlertPayload({
      profile,
      monthlyAvgCents: 2_500_000,
    });
    expect(payload.operatorSavingsAnnualCents).toBe(541_200);
    expect(payload.starterSavingsAnnualCents).toBe(505_200);
    expect(payload.html).toContain("$25,000");
  });

  it("at $50,000/mo Operator saves $20,412/yr against Free", () => {
    // Free: $3,500/mo. Operator: $299 + $2,000 = $2,299/mo.
    // Monthly delta $1,201 → annual $14,412.
    const payload = buildConversionAlertPayload({
      profile,
      monthlyAvgCents: 5_000_000,
    });
    expect(payload.operatorSavingsAnnualCents).toBe(1_441_200);
    expect(payload.starterSavingsAnnualCents).toBe(1_105_200);
  });

  it("falls back to email/id labels when company_name is missing", () => {
    const payload = buildConversionAlertPayload({
      profile: { id: "u-2", email: "a@b.com", company_name: null },
      monthlyAvgCents: 2_000_000,
    });
    expect(payload.subject).toMatch(/a@b\.com|u-2/);
  });

  it("includes Free, Starter, and Operator annual costs in the email body", () => {
    const payload = buildConversionAlertPayload({
      profile,
      monthlyAvgCents: 2_500_000,
    });
    expect(payload.text).toContain("$21,000");
    expect(payload.text).toContain("$15,948");
    expect(payload.text).toContain("$15,588");
    expect(payload.html).toContain("Free");
    expect(payload.html).toContain("Pilot");
  });
});
