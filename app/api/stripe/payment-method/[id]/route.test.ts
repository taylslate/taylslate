import { beforeEach, describe, expect, it, vi } from "vitest";

const { getAuthenticatedUser, stripe, supabaseAdmin } = vi.hoisted(() => ({
  getAuthenticatedUser: vi.fn(),
  stripe: { paymentMethods: { retrieve: vi.fn(), detach: vi.fn() } },
  supabaseAdmin: { from: vi.fn() },
}));

vi.mock("@/lib/data/queries", () => ({
  getAuthenticatedUser: (...args: unknown[]) => getAuthenticatedUser(...args),
}));
vi.mock("@/lib/supabase/admin", () => ({ supabaseAdmin }));
vi.mock("@/lib/stripe/server", () => ({ stripe }));

import { DELETE } from "./route";

const LEAK = 'relation "profiles" does not exist';
const params = Promise.resolve({ id: "pm_1" });

beforeEach(() => {
  vi.clearAllMocks();
  getAuthenticatedUser.mockResolvedValue({ id: "user-1" });
  supabaseAdmin.from.mockReturnValue({
    select: () => ({
      eq: () => ({
        single: async () => ({
          data: { id: "user-1", stripe_customer_id: "cus_1" },
          error: null,
        }),
      }),
    }),
  });
});

describe("DELETE /api/stripe/payment-method/[id]", () => {
  it("returns a fixed sentence when Stripe throws", async () => {
    stripe.paymentMethods.retrieve.mockRejectedValueOnce(new Error(LEAK));
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const res = await DELETE(
        new Request("http://x/api/stripe/payment-method/pm_1", { method: "DELETE" }) as never,
        { params }
      );
      expect(res.status).toBe(500);
      const body = await res.json();
      expect(body).toEqual({ error: "Could not remove the payment method." });
      expect(JSON.stringify(body)).not.toContain(LEAK);
      expect(errorSpy).toHaveBeenCalledWith("[stripe/payment-method/detach]", LEAK);
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("returns a fixed sentence when Stripe throws a non-Error", async () => {
    stripe.paymentMethods.retrieve.mockRejectedValueOnce({ message: LEAK, code: "42P01" });
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const res = await DELETE(
        new Request("http://x/api/stripe/payment-method/pm_1", { method: "DELETE" }) as never,
        { params }
      );
      expect(res.status).toBe(500);
      const body = await res.json();
      expect(body).toEqual({ error: "Could not remove the payment method." });
      expect(JSON.stringify(body)).not.toContain(LEAK);
      expect(JSON.stringify(body)).not.toContain("42P01");
      expect(errorSpy).toHaveBeenCalledWith("[stripe/payment-method/detach]", "Unknown error");
    } finally {
      errorSpy.mockRestore();
    }
  });
});
