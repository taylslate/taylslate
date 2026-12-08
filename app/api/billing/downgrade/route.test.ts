import { beforeEach, describe, expect, it, vi } from "vitest";

const { getAuthenticatedUser, downgradeByProfileId } = vi.hoisted(() => ({
  getAuthenticatedUser: vi.fn(),
  downgradeByProfileId: vi.fn(),
}));

vi.mock("@/lib/data/queries", () => ({
  getAuthenticatedUser: (...args: unknown[]) => getAuthenticatedUser(...args),
}));
vi.mock("@/lib/billing/subscription", () => ({
  downgradeByProfileId: (...args: unknown[]) => downgradeByProfileId(...args),
}));

import { POST } from "./route";

const LEAK = 'relation "profiles" does not exist';

beforeEach(() => {
  vi.clearAllMocks();
  getAuthenticatedUser.mockResolvedValue({ id: "user-1" });
});

describe("POST /api/billing/downgrade", () => {
  it("returns Downgrade failed when the plan change throws", async () => {
    downgradeByProfileId.mockRejectedValueOnce(new Error(LEAK));
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const res = await POST();
      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body).toEqual({ error: "Downgrade failed." });
      expect(JSON.stringify(body)).not.toContain(LEAK);
      expect(errorSpy).toHaveBeenCalledWith("[billing/downgrade]", LEAK);
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("returns Downgrade failed when the throw is not an Error", async () => {
    downgradeByProfileId.mockRejectedValueOnce({ message: LEAK, code: "42P01" });
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const res = await POST();
      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body).toEqual({ error: "Downgrade failed." });
      expect(JSON.stringify(body)).not.toContain(LEAK);
      expect(JSON.stringify(body)).not.toContain("42P01");
      expect(errorSpy).toHaveBeenCalledWith("[billing/downgrade]", "Unknown error");
    } finally {
      errorSpy.mockRestore();
    }
  });
});
