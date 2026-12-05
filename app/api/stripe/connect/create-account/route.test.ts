import { beforeEach, describe, expect, it, vi } from "vitest";

const { getAuthenticatedUser, stripe, supabaseAdmin } = vi.hoisted(() => ({
  getAuthenticatedUser: vi.fn(),
  stripe: { accounts: { create: vi.fn() } },
  supabaseAdmin: { from: vi.fn() },
}));

vi.mock("@/lib/data/queries", () => ({
  getAuthenticatedUser: (...args: unknown[]) => getAuthenticatedUser(...args),
}));
vi.mock("@/lib/supabase/admin", () => ({ supabaseAdmin }));
vi.mock("@/lib/stripe/server", () => ({ stripe }));

import { POST } from "./route";

const LEAK = 'relation "profiles" does not exist';

function mockProfile() {
  supabaseAdmin.from.mockReturnValue({
    select: () => ({
      eq: () => ({
        single: async () => ({
          data: { id: "user-1", role: "agent", email: "publisher-contact" },
          error: null,
        }),
      }),
    }),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  getAuthenticatedUser.mockResolvedValue({ id: "user-1" });
  mockProfile();
});

describe("POST /api/stripe/connect/create-account", () => {
  it("returns a fixed sentence when Stripe throws", async () => {
    stripe.accounts.create.mockRejectedValueOnce(new Error(LEAK));
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const res = await POST(new Request("http://x/api/stripe/connect/create-account", { method: "POST" }) as never);
      expect(res.status).toBe(500);
      const body = await res.json();
      expect(body).toEqual({ error: "Could not create the payout account." });
      expect(JSON.stringify(body)).not.toContain(LEAK);
      expect(errorSpy).toHaveBeenCalledWith("[stripe/connect/create-account]", LEAK);
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("returns a fixed sentence when Stripe throws a non-Error", async () => {
    stripe.accounts.create.mockRejectedValueOnce({ message: LEAK, code: "42P01" });
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const res = await POST(new Request("http://x/api/stripe/connect/create-account", { method: "POST" }) as never);
      expect(res.status).toBe(500);
      const body = await res.json();
      expect(body).toEqual({ error: "Could not create the payout account." });
      expect(JSON.stringify(body)).not.toContain(LEAK);
      expect(JSON.stringify(body)).not.toContain("42P01");
      expect(errorSpy).toHaveBeenCalledWith("[stripe/connect/create-account]", "Unknown error");
    } finally {
      errorSpy.mockRestore();
    }
  });
});
