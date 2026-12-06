import { beforeEach, describe, expect, it, vi } from "vitest";

const { getAuthenticatedUser, upgradeByProfileId } = vi.hoisted(() => ({
  getAuthenticatedUser: vi.fn(),
  upgradeByProfileId: vi.fn(),
}));

vi.mock("@/lib/data/queries", () => ({
  getAuthenticatedUser: (...args: unknown[]) => getAuthenticatedUser(...args),
}));
vi.mock("@/lib/billing/subscription", () => ({
  upgradeByProfileId: (...args: unknown[]) => upgradeByProfileId(...args),
}));

import { POST } from "./route";

const LEAK = 'duplicate key value violates unique constraint "profiles_pkey"';

function req() {
  return new Request("http://x/api/billing/upgrade", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ targetPlan: "starter" }),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  getAuthenticatedUser.mockResolvedValue({ id: "user-1" });
});

describe("POST /api/billing/upgrade", () => {
  it("returns Upgrade failed when the plan change throws", async () => {
    upgradeByProfileId.mockRejectedValueOnce(new Error(LEAK));
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const res = await POST(req() as never);
      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body).toEqual({ error: "Upgrade failed." });
      expect(JSON.stringify(body)).not.toContain(LEAK);
      expect(errorSpy).toHaveBeenCalledWith("[billing/upgrade]", LEAK);
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("returns Upgrade failed when the throw is not an Error", async () => {
    upgradeByProfileId.mockRejectedValueOnce({ message: LEAK, code: "23505" });
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const res = await POST(req() as never);
      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body).toEqual({ error: "Upgrade failed." });
      expect(JSON.stringify(body)).not.toContain(LEAK);
      expect(JSON.stringify(body)).not.toContain("23505");
      expect(errorSpy).toHaveBeenCalledWith("[billing/upgrade]", "Unknown error");
    } finally {
      errorSpy.mockRestore();
    }
  });
});
