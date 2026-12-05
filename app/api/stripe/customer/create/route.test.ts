import { beforeEach, describe, expect, it, vi } from "vitest";

const { getAuthenticatedUser, stripe, supabaseAdmin } = vi.hoisted(() => ({
  getAuthenticatedUser: vi.fn(),
  stripe: { customers: { create: vi.fn() } },
  supabaseAdmin: { from: vi.fn() },
}));

vi.mock("@/lib/data/queries", () => ({
  getAuthenticatedUser: (...args: unknown[]) => getAuthenticatedUser(...args),
}));
vi.mock("@/lib/supabase/admin", () => ({ supabaseAdmin }));
vi.mock("@/lib/stripe/server", () => ({ stripe }));

import { POST } from "./route";

const LEAK = 'relation "profiles" does not exist';

beforeEach(() => {
  vi.clearAllMocks();
  getAuthenticatedUser.mockResolvedValue({ id: "user-1" });
  supabaseAdmin.from.mockReturnValue({
    select: () => ({
      eq: () => ({
        single: async () => ({
          data: {
            id: "user-1",
            role: "brand",
            email: "brand-contact",
            full_name: "Brand",
            company_name: "",
            stripe_customer_id: null,
          },
          error: null,
        }),
      }),
    }),
    update: () => ({ eq: async () => ({ error: null }) }),
  });
});

describe("POST /api/stripe/customer/create", () => {
  it("returns a fixed sentence when Stripe throws", async () => {
    stripe.customers.create.mockRejectedValueOnce(new Error(LEAK));
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const res = await POST(new Request("http://x/api/stripe/customer/create", { method: "POST" }) as never);
      expect(res.status).toBe(500);
      const body = await res.json();
      expect(body).toEqual({ error: "Could not create the billing customer." });
      expect(JSON.stringify(body)).not.toContain(LEAK);
      expect(errorSpy).toHaveBeenCalledWith("[stripe/customer/create]", LEAK);
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("returns a fixed sentence when Stripe throws a non-Error", async () => {
    stripe.customers.create.mockRejectedValueOnce({ message: LEAK, code: "42P01" });
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const res = await POST(new Request("http://x/api/stripe/customer/create", { method: "POST" }) as never);
      expect(res.status).toBe(500);
      const body = await res.json();
      expect(body).toEqual({ error: "Could not create the billing customer." });
      expect(JSON.stringify(body)).not.toContain(LEAK);
      expect(JSON.stringify(body)).not.toContain("42P01");
      expect(errorSpy).toHaveBeenCalledWith("[stripe/customer/create]", "Unknown error");
    } finally {
      errorSpy.mockRestore();
    }
  });
});
