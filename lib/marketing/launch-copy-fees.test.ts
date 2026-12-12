import { describe, expect, it } from "vitest";
import { getPlan, type PlanId } from "@/lib/billing/plans";
import { LAUNCH } from "./launch-copy";

const PLAN_IDS: Record<(typeof LAUNCH.pricing.plans)[number]["id"], PlanId> = {
  free: "pay_as_you_go",
  starter: "starter",
  operator: "operator",
};

describe("launch copy fees", () => {
  it("matches each public plan's card and bank percentages", () => {
    expect(LAUNCH.pricing.plans.map((plan) => plan.id)).toEqual(["free", "starter", "operator"]);
    for (const copy of LAUNCH.pricing.plans) {
      const plan = getPlan(PLAN_IDS[copy.id]);
      expect(copy.bankFee).toBe(`${Math.round(plan.bankFeePercentage * 100)}% bank`);
      expect(copy.cardFee).toBe(`${Math.round(plan.feePercentage * 100)}% card`);
    }
  });
});
