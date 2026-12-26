import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/supabase/admin", () => ({ supabaseAdmin: { from: () => ({}) } }));
vi.mock("@/lib/stripe/server", () => ({ stripe: {} }));
vi.mock("@/lib/data/events", () => ({ logEvent: async () => null }));

import {
  PLANS,
  getPlan,
  getPlanForFeePercentage,
  listPublicPlans,
  monthlySavingsAtSpend,
  breakevenSpendCents,
} from "./plans";
import { computeApplicationFeeCents } from "@/lib/stripe/payment-intent";

describe("PLANS catalogue", () => {
  it("locks the plan ids", () => {
    expect(Object.keys(PLANS).sort()).toEqual([
      "agency",
      "operator",
      "pay_as_you_go",
      "starter",
    ]);
  });

  it("matches the locked all-in 2026-12-25 numbers", () => {
    expect(PLANS.pay_as_you_go.label).toBe("Free");
    expect(PLANS.pay_as_you_go.feePercentage).toBe(0.07);
    expect(PLANS.pay_as_you_go.bankFeePercentage).toBe(0.05);
    expect(PLANS.pay_as_you_go.monthlyBaseCents).toBe(0);
    expect(PLANS.pay_as_you_go.additionalSeatCents).toBe(0);
    expect(PLANS.pay_as_you_go.seatsIncluded).toBe(1);
    expect(PLANS.pay_as_you_go.concurrentCampaignCap).toBe(1);
    expect(PLANS.pay_as_you_go.public).toBe(true);

    expect(PLANS.starter.label).toBe("Pilot");
    expect(PLANS.starter.feePercentage).toBe(0.05);
    expect(PLANS.starter.bankFeePercentage).toBe(0.03);
    expect(PLANS.starter.monthlyBaseCents).toBe(7900);
    expect(PLANS.starter.additionalSeatCents).toBe(0);
    expect(PLANS.starter.seatsIncluded).toBe(3);
    expect(PLANS.starter.concurrentCampaignCap).toBe(5);
    expect(PLANS.starter.public).toBe(true);

    expect(PLANS.operator.label).toBe("Scale");
    expect(PLANS.operator.feePercentage).toBe(0.04);
    expect(PLANS.operator.bankFeePercentage).toBe(0.02);
    expect(PLANS.operator.monthlyBaseCents).toBe(29900);
    expect(PLANS.operator.additionalSeatCents).toBe(0);
    expect(PLANS.operator.seatsIncluded).toBe(10);
    expect(PLANS.operator.concurrentCampaignCap).toBeNull();
    expect(PLANS.operator.public).toBe(true);

    expect(PLANS.agency.public).toBe(false);
    expect(PLANS.agency.additionalSeatCents).toBe(0);
    expect(PLANS.agency.feePercentage).toBe(0.04);
    expect(PLANS.agency.monthlyBaseCents).toBe(500000);
    expect(PLANS.agency.seatsIncluded).toBe(5);
  });

  it("keeps Starter's active-campaign cap at 5", () => {
    expect(PLANS.starter.concurrentCampaignCap).toBe(5);
  });

  it("lists Free, Starter, and Operator and hides Agency", () => {
    expect(listPublicPlans().map((plan) => plan.id)).toEqual([
      "pay_as_you_go",
      "starter",
      "operator",
    ]);
    expect(listPublicPlans().map((plan) => plan.label)).toEqual([
      "Free",
      "Pilot",
      "Scale",
    ]);
  });

  it("keeps API access on Operator and the legacy agency record", () => {
    expect(PLANS.pay_as_you_go.features.apiAccess).toBe(false);
    expect(PLANS.pay_as_you_go.features.unlimitedCampaigns).toBe(false);
    expect(PLANS.starter.features.apiAccess).toBe(false);
    expect(PLANS.starter.features.unlimitedCampaigns).toBe(false);
    expect(PLANS.operator.features.apiAccess).toBe(true);
    expect(PLANS.operator.features.unlimitedCampaigns).toBe(true);
    expect(PLANS.agency.features.whiteLabel).toBe(true);
    expect(PLANS.agency.features.multiClient).toBe(true);
  });
});

describe("getPlan", () => {
  it("returns the matching record", () => {
    expect(getPlan("operator").label).toBe("Scale");
    expect(getPlan("pay_as_you_go").label).toBe("Free");
    expect(getPlan("starter").label).toBe("Pilot");
  });
});

describe("getPlanForFeePercentage", () => {
  it("resolves the locked card rates to the right plans", () => {
    expect(getPlanForFeePercentage(0.07)?.id).toBe("pay_as_you_go");
    expect(getPlanForFeePercentage(0.05)?.id).toBe("starter");
    expect(getPlanForFeePercentage(0.04)?.id).toBe("operator");
  });

  it("tolerates the NUMERIC(5,4) round-trip from Postgres", () => {
    expect(getPlanForFeePercentage(0.0699999999)?.id).toBe("pay_as_you_go");
    expect(getPlanForFeePercentage(0.0500000001)?.id).toBe("starter");
  });

  it("returns null for legacy custom rates", () => {
    expect(getPlanForFeePercentage(0.075)).toBeNull();
    expect(getPlanForFeePercentage(0.10)).toBeNull();
  });
});

describe("computeApplicationFeeCents at plan rates", () => {
  it("charges $17.50 / $12.50 / $10.00 on a $250.00 line", () => {
    expect(
      computeApplicationFeeCents(25000, PLANS.pay_as_you_go.feePercentage)
    ).toBe(1750);
    expect(computeApplicationFeeCents(25000, PLANS.starter.feePercentage)).toBe(
      1250
    );
    expect(
      computeApplicationFeeCents(25000, PLANS.operator.feePercentage)
    ).toBe(1000);
  });

  it("charges the ACH rates $12.50 / $7.50 / $5.00 on a $250.00 line", () => {
    expect(
      computeApplicationFeeCents(25000, PLANS.pay_as_you_go.bankFeePercentage)
    ).toBe(1250);
    expect(
      computeApplicationFeeCents(25000, PLANS.starter.bankFeePercentage)
    ).toBe(750);
    expect(
      computeApplicationFeeCents(25000, PLANS.operator.bankFeePercentage)
    ).toBe(500);
  });
});

describe("monthlySavingsAtSpend", () => {
  it("at $5K/mo Free costs less than Operator", () => {
    const { monthlyCents } = monthlySavingsAtSpend(500_000, "pay_as_you_go", "operator");
    // Free: 500_000 × 0.07 = 35_000
    // Operator: 29_900 + 500_000 × 0.04 = 49_900
    // Saving by switching to Operator: 35_000 - 49_900 = -14_900
    expect(monthlyCents).toBe(-14_900);
  });

  it("at the $9,966.67 breakeven Free and Operator cost the same", () => {
    const { monthlyCents } = monthlySavingsAtSpend(996_667, "pay_as_you_go", "operator");
    expect(monthlyCents).toBe(0);
  });

  it("at $12.5K/mo Operator saves against Free", () => {
    const { monthlyCents } = monthlySavingsAtSpend(1_250_000, "pay_as_you_go", "operator");
    // Free: 87_500
    // Operator: 29_900 + 50_000 = 79_900
    expect(monthlyCents).toBe(7_600);
  });

  it("at $20K/mo Operator clearly wins over Free", () => {
    const { monthlyCents, annualCents } = monthlySavingsAtSpend(
      2_000_000,
      "pay_as_you_go",
      "operator"
    );
    // Free: 140_000; Operator: 29_900 + 80_000 = 109_900; saving 30_100
    expect(monthlyCents).toBe(30_100);
    expect(annualCents).toBe(30_100 * 12);
  });

  it("at $50K/mo savings are large", () => {
    const { monthlyCents } = monthlySavingsAtSpend(5_000_000, "pay_as_you_go", "operator");
    // Free: 350_000; Operator: 29_900 + 200_000 = 229_900; saving 120_100
    expect(monthlyCents).toBe(120_100);
  });

  it("compares Free with Starter at the Starter breakeven", () => {
    const { monthlyCents } = monthlySavingsAtSpend(395_000, "pay_as_you_go", "starter");
    // Free: 27_650; Starter: 7_900 + 19_750 = 27_650
    expect(monthlyCents).toBe(0);
  });

  it("rejects negative spend", () => {
    expect(() =>
      monthlySavingsAtSpend(-1, "pay_as_you_go", "operator")
    ).toThrow();
  });
});

describe("breakevenSpendCents", () => {
  it("Free vs Operator breakeven is $9,966.67", () => {
    // 29_900 / 0.03 = 996_666.6… → 996_667 cents
    const breakeven = breakevenSpendCents("pay_as_you_go", "operator");
    expect(breakeven).toBe(996_667);
  });

  it("Free vs Starter breakeven is $3,950", () => {
    // 7_900 / 0.02 = 395_000 cents
    expect(breakevenSpendCents("pay_as_you_go", "starter")).toBe(395_000);
  });

  it("Free vs Agency breakeven stays on the legacy agency base", () => {
    // 500_000 / 0.03 = 16_666_666.6… → 16_666_667 cents
    const breakeven = breakevenSpendCents("pay_as_you_go", "agency");
    expect(breakeven).toBe(16_666_667);
  });

  it("returns null when feePercentage delta is zero", () => {
    expect(breakevenSpendCents("operator", "operator")).toBeNull();
    expect(breakevenSpendCents("operator", "agency")).toBeNull();
  });
});
