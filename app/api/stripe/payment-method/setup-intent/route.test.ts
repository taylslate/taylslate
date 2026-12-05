import { beforeEach, describe, expect, it, vi } from "vitest";

const { getAuthenticatedUser, stripe, supabaseAdmin } = vi.hoisted(() => ({
  getAuthenticatedUser: vi.fn(),
  stripe: {
    customers: { retrieve: vi.fn(), create: vi.fn() },
    setupIntents: { create: vi.fn() },
  },
  supabaseAdmin: { from: vi.fn() },
}));

vi.mock("@/lib/data/queries", () => ({
  getAuthenticatedUser: (...args: unknown[]) => getAuthenticatedUser(...args),
}));
vi.mock("@/lib/supabase/admin", () => ({ supabaseAdmin }));
vi.mock("@/lib/stripe/server", () => ({ stripe }));

import { POST } from "./route";

const LEAK = 'relation "profiles" does not exist';

function profile() {
  supabaseAdmin.from.mockReturnValue({
    select: () => ({
      eq: () => ({
        single: async () => ({
          data: {
            id: "user-1",
            email: "brand-contact",
            full_name: "Brand",
            company_name: "",
            stripe_customer_id: "cus_1",
          },
          error: null,
        }),
      }),
    }),
    update: () => ({ eq: async () => ({ error: null }) }),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  getAuthenticatedUser.mockResolvedValue({ id: "user-1" });
  profile();
  stripe.customers.retrieve.mockResolvedValue({ id: "cus_1" });
});

describe("POST /api/stripe/payment-method/setup-intent", () => {
  it("returns a fixed sentence when Stripe throws", async () => {
    stripe.setupIntents.create.mockRejectedValueOnce(new Error(LEAK));
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const res = await POST(new Request("http://x/api/stripe/payment-method/setup-intent", { method: "POST" }) as never);
      expect(res.status).toBe(500);
      const body = await res.json();
      expect(body).toEqual({ error: "Could not start card setup." });
      expect(body).not.toHaveProperty("code");
      expect(JSON.stringify(body)).not.toContain(LEAK);
      expect(errorSpy).toHaveBeenCalledWith("[setup-intent]", LEAK, undefined, undefined);
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("returns a fixed sentence when Stripe throws a non-Error", async () => {
    stripe.setupIntents.create.mockRejectedValueOnce({ message: LEAK, code: "42P01" });
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const res = await POST(new Request("http://x/api/stripe/payment-method/setup-intent", { method: "POST" }) as never);
      expect(res.status).toBe(500);
      const body = await res.json();
      expect(body).toEqual({ error: "Could not start card setup." });
      expect(JSON.stringify(body)).not.toContain(LEAK);
      expect(JSON.stringify(body)).not.toContain("42P01");
      expect(errorSpy).toHaveBeenCalledWith("[setup-intent]", "Unknown error", undefined, undefined);
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("keeps the secret_key_required status and still returns a fixed sentence", async () => {
    const message = "The API key is for test mode while the request used live mode";
    const stripeErr = Object.assign(new Error(message), {
      type: "invalid_request_error",
      code: "secret_key_required",
      statusCode: 401,
    });
    stripe.setupIntents.create.mockRejectedValueOnce(stripeErr);
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const res = await POST(new Request("http://x/api/stripe/payment-method/setup-intent", { method: "POST" }) as never);
      expect(res.status).toBe(401);
      const body = await res.json();
      expect(body).toEqual({ error: "Could not start card setup." });
      expect(JSON.stringify(body)).not.toContain(message);
      expect(JSON.stringify(body)).not.toContain("secret_key_required");
      expect(errorSpy).toHaveBeenCalledWith(
        "[setup-intent]",
        message,
        "secret_key_required",
        "invalid_request_error"
      );
      expect(errorSpy.mock.calls.some((call) => String(call[0]).includes("key mismatch"))).toBe(true);
    } finally {
      errorSpy.mockRestore();
    }
  });
});
