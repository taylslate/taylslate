import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { getAuthenticatedUser } = vi.hoisted(() => ({
  getAuthenticatedUser: vi.fn(),
}));

vi.mock("@/lib/data/queries", () => ({
  getAuthenticatedUser: () => getAuthenticatedUser(),
}));

import { POST } from "./route";

beforeEach(() => {
  vi.clearAllMocks();
  getAuthenticatedUser.mockResolvedValue({ id: "user-1" });
});

describe("POST /api/show-profile/lookup", () => {
  it("returns 401 when signed out", async () => {
    getAuthenticatedUser.mockResolvedValue(null);
    const res = await POST(
      new NextRequest("http://x/api/show-profile/lookup", {
        method: "POST",
        body: JSON.stringify({ url: "https://feeds.example/night.xml" }),
      })
    );
    expect(res.status).toBe(401);
  });

  it("returns found false and does not request podscan.fm", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      throw new Error(`unexpected ${String(input)}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    for (const setup of ["key", "off", "missing"] as const) {
      if (setup === "missing") delete process.env.PODSCAN_API_KEY;
      else vi.stubEnv("PODSCAN_API_KEY", "test-key");
      if (setup === "off") vi.stubEnv("PODSCAN_LIVE", "off");
      else delete process.env.PODSCAN_LIVE;
      const res = await POST(
        new NextRequest("http://x/api/show-profile/lookup", {
          method: "POST",
          body: JSON.stringify({ url: "https://feeds.example/night.xml" }),
        })
      );
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ found: false });
    }
    expect(fetchMock).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});
