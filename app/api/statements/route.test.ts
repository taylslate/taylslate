import { beforeEach, describe, expect, it, vi } from "vitest";

const { getAuthenticatedUser, enforceStatementRead, buildMonthlyStatement } = vi.hoisted(() => ({
  getAuthenticatedUser: vi.fn(),
  enforceStatementRead: vi.fn(),
  buildMonthlyStatement: vi.fn(),
}));

vi.mock("@/lib/data/queries", () => ({
  getAuthenticatedUser: (...args: unknown[]) => getAuthenticatedUser(...args),
}));
vi.mock("@/lib/security/rate-limit", () => ({
  enforceStatementRead: (...args: unknown[]) => enforceStatementRead(...args),
}));
vi.mock("@/lib/statements/monthly", () => ({
  buildMonthlyStatement: (...args: unknown[]) => buildMonthlyStatement(...args),
  isStatementMonth: (value: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(value),
}));

import { GET } from "./route";

describe("GET /api/statements", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    enforceStatementRead.mockResolvedValue(null);
    getAuthenticatedUser.mockResolvedValue({ id: "brand-a" });
    buildMonthlyStatement.mockResolvedValue({ reads: [], footer: "not an invoice" });
  });

  it("returns 401 when signed out", async () => {
    getAuthenticatedUser.mockResolvedValueOnce(null);
    const res = await GET(new Request("http://x/api/statements?month=2026-03") as never);
    expect(res.status).toBe(401);
  });

  it("returns 400 for a bad month and does not read deals", async () => {
    const res = await GET(new Request("http://x/api/statements?month=March") as never);
    expect(res.status).toBe(400);
    expect(buildMonthlyStatement).not.toHaveBeenCalled();
  });

  it("returns 429 from the limiter", async () => {
    enforceStatementRead.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: "Too many requests. Try again later." }), { status: 429 })
    );
    const res = await GET(new Request("http://x/api/statements?month=2026-03") as never);
    expect(res.status).toBe(429);
    expect(buildMonthlyStatement).not.toHaveBeenCalled();
  });

  it("loads only the signed-in user", async () => {
    const res = await GET(new Request("http://x/api/statements?month=2026-03&deal_id=other") as never);
    expect(res.status).toBe(200);
    expect(buildMonthlyStatement).toHaveBeenCalledWith({ userId: "brand-a", month: "2026-03" });
  });
});
