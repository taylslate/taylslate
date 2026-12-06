import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { getAuthenticatedUser, getPodscanClientSafe, lookupShowByUrl } = vi.hoisted(() => ({
  getAuthenticatedUser: vi.fn(),
  getPodscanClientSafe: vi.fn(),
  lookupShowByUrl: vi.fn(),
}));

vi.mock("@/lib/data/queries", () => ({
  getAuthenticatedUser: () => getAuthenticatedUser(),
}));

vi.mock("@/lib/podscan", () => ({
  getPodscanClientSafe: () => getPodscanClientSafe(),
}));

vi.mock("@/lib/podscan/lookup", () => ({
  lookupShowByUrl: (...args: unknown[]) => lookupShowByUrl(...args),
}));

import { POST } from "./route";

beforeEach(() => {
  vi.clearAllMocks();
  getAuthenticatedUser.mockResolvedValue({ id: "user-1" });
  getPodscanClientSafe.mockReturnValue({});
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

  it("returns the podscan id and no Podscan payload the profile would save", async () => {
    lookupShowByUrl.mockResolvedValue({
      podcast_id: "pd_night",
      podcast_name: "Night Desk",
      podcast_description: "<p>A Podscan blurb</p>",
      podcast_image_url: "https://img.example/night.jpg",
      podcast_categories: ["Society"],
      episode_count: 120,
      reach: { audience_size: 44000 },
    });

    const res = await POST(
      new NextRequest("http://x/api/show-profile/lookup", {
        method: "POST",
        body: JSON.stringify({ url: "https://feeds.example/night.xml" }),
      })
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.found).toBe(true);
    expect(body.podcast.podscan_id).toBe("pd_night");
    expect(body.podcast.show_name).toBeNull();
    expect(body.podcast.show_description).toBeNull();
    expect(body.podcast.show_image_url).toBeNull();
    expect(body.podcast.show_categories).toEqual([]);
    expect(body.podcast.episode_count).toBeNull();
    expect(body.podcast.audience_size).toBeNull();
    expect(JSON.stringify(body)).not.toContain("Podscan blurb");
    expect(JSON.stringify(body)).not.toContain("44000");
  });

  it("returns found false when the Podscan client is missing", async () => {
    getPodscanClientSafe.mockReturnValue(null);
    const res = await POST(
      new NextRequest("http://x/api/show-profile/lookup", {
        method: "POST",
        body: JSON.stringify({ url: "https://feeds.example/night.xml" }),
      })
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ found: false });
    expect(lookupShowByUrl).not.toHaveBeenCalled();
  });

  it("returns found false when Podscan fails", async () => {
    lookupShowByUrl.mockRejectedValue(new Error("down"));
    const res = await POST(
      new NextRequest("http://x/api/show-profile/lookup", {
        method: "POST",
        body: JSON.stringify({ url: "https://feeds.example/night.xml" }),
      })
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ found: false });
  });
});
