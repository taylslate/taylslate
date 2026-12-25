import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  getAuthenticatedUser,
  rejectSwitchedViewMoneyAction,
  getOrCreateStripeCustomer,
  saveCustomerBillingAddress,
  supabaseAdmin,
} = vi.hoisted(() => ({
  getAuthenticatedUser: vi.fn(),
  rejectSwitchedViewMoneyAction: vi.fn(),
  getOrCreateStripeCustomer: vi.fn(),
  saveCustomerBillingAddress: vi.fn(),
  supabaseAdmin: { from: vi.fn() },
}));

vi.mock("@/lib/data/queries", () => ({
  getAuthenticatedUser: (...args: unknown[]) => getAuthenticatedUser(...args),
}));
vi.mock("@/lib/admin/view-guard", () => ({
  rejectSwitchedViewMoneyAction: (...args: unknown[]) =>
    rejectSwitchedViewMoneyAction(...args),
}));
vi.mock("@/lib/stripe/customer", () => ({
  getOrCreateStripeCustomer: (...args: unknown[]) =>
    getOrCreateStripeCustomer(...args),
}));
vi.mock("@/lib/billing/tax-address", async () => {
  const actual = await vi.importActual<typeof import("@/lib/billing/tax-address")>(
    "@/lib/billing/tax-address"
  );
  return {
    ...actual,
    saveCustomerBillingAddress: (...args: unknown[]) =>
      saveCustomerBillingAddress(...args),
  };
});
vi.mock("@/lib/supabase/admin", () => ({ supabaseAdmin }));

import { POST } from "./route";
import { TAX_LOCATION_ERROR } from "@/lib/billing/tax-address";

function req(body: object) {
  return new Request("http://x/api/billing/address", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  rejectSwitchedViewMoneyAction.mockResolvedValue(null);
  getAuthenticatedUser.mockResolvedValue({ id: "user-1" });
  supabaseAdmin.from.mockReturnValue({
    select: () => ({
      eq: () => ({
        single: async () => ({
          data: {
            id: "user-1",
            email: "brand@example.com",
            full_name: "Brand",
            company_name: "Acme",
            stripe_customer_id: "cus_1",
            role: "brand",
          },
          error: null,
        }),
      }),
    }),
  });
  getOrCreateStripeCustomer.mockResolvedValue("cus_1");
  saveCustomerBillingAddress.mockResolvedValue(undefined);
});

describe("POST /api/billing/address", () => {
  it("rejects unauthenticated callers", async () => {
    getAuthenticatedUser.mockResolvedValueOnce(null);
    const res = await POST(req({ billingAddress: {} }) as never);
    expect(res.status).toBe(401);
  });

  it("saves a complete address on the Stripe customer", async () => {
    const billingAddress = {
      line1: "1 Main St",
      city: "Salt Lake City",
      state: "UT",
      postal_code: "84101",
      country: "US",
    };
    const res = await POST(req({ billingAddress }) as never);
    expect(res.status).toBe(200);
    expect(saveCustomerBillingAddress).toHaveBeenCalledWith("cus_1", billingAddress);
  });

  it("returns the tax location message for an incomplete address", async () => {
    const res = await POST(
      req({ billingAddress: { line1: "1 Main St", country: "US" } }) as never
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: TAX_LOCATION_ERROR });
    expect(saveCustomerBillingAddress).not.toHaveBeenCalled();
  });
});
