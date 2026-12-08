import { beforeEach, describe, expect, it, vi } from "vitest";

const update = vi.fn();
const { getAuthenticatedUser, enforceStatementOptOut } = vi.hoisted(() => ({
  getAuthenticatedUser: vi.fn(),
  enforceStatementOptOut: vi.fn(),
}));

vi.mock("@/lib/data/queries", () => ({
  getAuthenticatedUser: (...args: unknown[]) => getAuthenticatedUser(...args),
}));
vi.mock("@/lib/security/rate-limit", () => ({
  enforceStatementOptOut: (...args: unknown[]) => enforceStatementOptOut(...args),
}));
vi.mock("@/lib/supabase/admin", () => ({
  supabaseAdmin: {
    from: () => ({
      update: (payload: unknown) => {
        update(payload);
        return { eq: async () => ({ error: null }) };
      },
    }),
  },
}));

import { POST } from "./route";

function post(body: unknown) {
  return new Request("http://x/api/statements/opt-out", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("POST /api/statements/opt-out", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getAuthenticatedUser.mockResolvedValue({ id: "brand-a" });
    enforceStatementOptOut.mockResolvedValue(null);
  });

  it("returns 401 when signed out", async () => {
    getAuthenticatedUser.mockResolvedValueOnce(null);
    const res = await POST(post({ stop: true }) as never);
    expect(res.status).toBe(401);
  });

  it("is idempotent when stopping twice", async () => {
    const first = await POST(post({ stop: true }) as never);
    const second = await POST(post({ stop: true }) as never);
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(await second.json()).toEqual({ emailsStopped: true });
    expect(update).toHaveBeenCalledTimes(2);
    expect(update.mock.calls[0][0].brand_statement_opt_out_at).toEqual(expect.any(String));
    expect(update.mock.calls[1][0].brand_statement_opt_out_at).toEqual(expect.any(String));
  });
});
