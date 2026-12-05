import { beforeEach, describe, expect, it, vi } from "vitest";

const { getAuthenticatedUser, stripe, supabaseAdmin } = vi.hoisted(() => ({
  getAuthenticatedUser: vi.fn(),
  stripe: { customers: { listPaymentMethods: vi.fn() } },
  supabaseAdmin: { from: vi.fn() },
}));

vi.mock("@/lib/data/queries", () => ({
  getAuthenticatedUser: (...args: unknown[]) => getAuthenticatedUser(...args),
}));
vi.mock("@/lib/supabase/admin", () => ({ supabaseAdmin }));
vi.mock("@/lib/stripe/server", () => ({ stripe }));

import { GET } from "./route";

const LEAK = 'relation "profiles" does not exist';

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

describe("GET /api/stripe/payment-method/list", () => {
  it("returns a fixed sentence when Stripe throws", async () => {
    stripe.customers.listPaymentMethods.mockRejectedValueOnce(new Error(LEAK));
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const res = await GET(new Request("http://x/api/stripe/payment-method/list") as never);
      expect(res.status).toBe(500);
      const body = await res.json();
      expect(body).toEqual({ error: "Could not load payment methods." });
      expect(JSON.stringify(body)).not.toContain(LEAK);
      expect(errorSpy).toHaveBeenCalledWith("[stripe/payment-method/list]", LEAK);
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("returns a fixed sentence when Stripe throws a non-Error", async () => {
    stripe.customers.listPaymentMethods.mockRejectedValueOnce({ message: LEAK, code: "42P01" });
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const res = await GET(new Request("http://x/api/stripe/payment-method/list") as never);
      expect(res.status).toBe(500);
      const body = await res.json();
      expect(body).toEqual({ error: "Could not load payment methods." });
      expect(JSON.stringify(body)).not.toContain(LEAK);
      expect(JSON.stringify(body)).not.toContain("42P01");
      expect(errorSpy).toHaveBeenCalledWith("[stripe/payment-method/list]", "Unknown error");
    } finally {
      errorSpy.mockRestore();
    }
  });
});
