import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  getUser,
  canEditShow,
  getShowsNeedingEnrichment,
  updateShowEnrichment,
  backfillShowPodscanData,
  getPodscanClientSafe,
  getPodcastDetails,
  isVerifiedPodcastMatch,
  matchOpenCatalogShow,
} = vi.hoisted(() => ({
  getUser: vi.fn(),
  canEditShow: vi.fn(),
  getShowsNeedingEnrichment: vi.fn(),
  updateShowEnrichment: vi.fn(),
  backfillShowPodscanData: vi.fn(),
  getPodscanClientSafe: vi.fn(),
  getPodcastDetails: vi.fn(),
  isVerifiedPodcastMatch: vi.fn(),
  matchOpenCatalogShow: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { getUser } }),
}));

vi.mock("@/lib/data/queries", () => ({
  getShowsNeedingEnrichment,
  updateShowEnrichment,
  backfillShowPodscanData,
}));

vi.mock("@/lib/shows/can-edit-show", () => ({
  canEditShow,
}));

vi.mock("@/lib/enrichment/podscan", () => ({
  getPodscanClientSafe: () => getPodscanClientSafe(),
  getPodcastDetails: (...args: unknown[]) => getPodcastDetails(...args),
}));

vi.mock("@/lib/enrichment/podscan-match", () => ({
  isVerifiedPodcastMatch: (...args: unknown[]) => isVerifiedPodcastMatch(...args),
}));

vi.mock("@/lib/enrichment/youtube", () => ({
  getYouTubeClientSafe: () => null,
}));

vi.mock("@/lib/catalog/read", () => ({
  matchOpenCatalogShow: (...args: unknown[]) => matchOpenCatalogShow(...args),
}));

import { POST } from "./route";

beforeEach(() => {
  vi.clearAllMocks();
  getUser.mockResolvedValue({ data: { user: { id: "agent-1" } } });
  canEditShow.mockResolvedValue(true);
  getPodscanClientSafe.mockReturnValue(null);
  getPodcastDetails.mockResolvedValue({ podcast: null, sponsors: [], hosts: [] });
  isVerifiedPodcastMatch.mockReturnValue(false);
  matchOpenCatalogShow.mockResolvedValue(null);
  backfillShowPodscanData.mockResolvedValue(true);
  getShowsNeedingEnrichment.mockResolvedValue([
    { id: "show-1", name: "Night Desk", platform: "podcast" },
  ]);
});

describe("POST /api/shows/enrich-batch", () => {
  it("returns 401 when signed out", async () => {
    getUser.mockResolvedValue({ data: { user: null } });
    const res = await POST();
    expect(res.status).toBe(401);
    expect(getShowsNeedingEnrichment).not.toHaveBeenCalled();
  });

  it("skips a show that fails canEditShow and does not write it", async () => {
    canEditShow.mockResolvedValue(false);
    const res = await POST();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.enriched).toBe(0);
    expect(body.skipped).toBe(1);
    expect(body.details).toEqual([
      {
        show_id: "show-1",
        name: "Night Desk",
        status: "skipped",
        source: "not_permitted",
      },
    ]);
    expect(updateShowEnrichment).not.toHaveBeenCalled();
  });

  it("skips the show that fails canEditShow and still reports the rest", async () => {
    getShowsNeedingEnrichment.mockResolvedValue([
      { id: "show-1", name: "Night Desk", platform: "podcast" },
      { id: "show-2", name: "Day Desk", platform: "podcast" },
    ]);
    canEditShow.mockImplementation(async (_user: string, showId: string) => showId === "show-1");
    const res = await POST();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.enriched).toBe(0);
    expect(body.skipped).toBe(2);
    expect(body.details).toEqual([
      {
        show_id: "show-1",
        name: "Night Desk",
        status: "skipped",
        source: "no_podscan_key",
      },
      {
        show_id: "show-2",
        name: "Day Desk",
        status: "skipped",
        source: "not_permitted",
      },
    ]);
    expect(updateShowEnrichment).not.toHaveBeenCalled();
  });

  it("does not write Podscan audience, sponsors, or description", async () => {
    getPodscanClientSafe.mockReturnValue({});
    isVerifiedPodcastMatch.mockReturnValue(true);
    getPodcastDetails.mockResolvedValue({
      podcast: {
        podcast_id: "pd_night",
        podcast_name: "Night Desk",
        podcast_description: "A Podscan blurb",
        podcast_categories: ["Society"],
        rss_url: "https://feeds.example/night.xml",
        reach: { audience_size: 44000 },
      },
      sponsors: [{ name: "LMNT" }],
      hosts: [],
    });
    getShowsNeedingEnrichment.mockResolvedValue([
      { id: "show-1", name: "Night Desk", platform: "podcast", rss_url: null, podscan_id: null },
    ]);

    const res = await POST();
    expect(res.status).toBe(200);
    expect(updateShowEnrichment).toHaveBeenCalledTimes(1);
    expect(updateShowEnrichment.mock.calls[0]?.[1]).toEqual({
      rss_url: "https://feeds.example/night.xml",
    });
    expect(backfillShowPodscanData).toHaveBeenCalledWith("show-1", { podscan_id: "pd_night" });
    const body = await res.json();
    expect(body.enriched).toBe(1);
    expect(JSON.stringify(body)).not.toContain("LMNT");
    expect(JSON.stringify(body)).not.toContain("44000");
  }, 15000);

  it("records a generic status when enrichment throws", async () => {
    const leak = 'duplicate key value violates unique constraint "shows_podscan_id_key"';
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    getPodscanClientSafe.mockReturnValue({});
    getPodcastDetails.mockRejectedValue(new Error(leak));

    try {
      const res = await POST();
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.errors).toBe(1);
      expect(body.details).toEqual([
        { show_id: "show-1", name: "Night Desk", status: "error" },
      ]);
      const raw = JSON.stringify(body);
      expect(raw).not.toContain(leak);
      expect(raw).not.toContain("shows_podscan_id_key");
      expect(errorSpy).toHaveBeenCalled();
      expect(String(errorSpy.mock.calls[0]?.[0])).toContain("Night Desk");
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("returns a generic error when the batch itself throws", async () => {
    const leak = 'permission denied for table "shows"';
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    getShowsNeedingEnrichment.mockRejectedValue(new Error(leak));

    try {
      const res = await POST();
      expect(res.status).toBe(500);
      const body = await res.json();
      expect(body).toEqual({ error: "Internal server error" });
      expect(JSON.stringify(body)).not.toContain(leak);
      expect(JSON.stringify(body)).not.toContain("permission denied");
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("tries the open catalog before skipping for a missing Podscan key", async () => {
    matchOpenCatalogShow.mockResolvedValue({
      podcast_index_id: 42,
      apple_id: "55",
      feed_url: "https://feeds.example/night.xml",
      title: "Night Desk",
      owner_email: "owner@example.com",
    });
    getShowsNeedingEnrichment.mockResolvedValue([
      { id: "show-1", name: "Night Desk", platform: "podcast", rss_url: null, apple_id: null },
    ]);

    const res = await POST();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.enriched).toBe(1);
    expect(body.details[0]).toEqual({
      show_id: "show-1",
      name: "Night Desk",
      status: "enriched",
      source: "open_catalog",
    });
    expect(updateShowEnrichment).toHaveBeenCalledWith("show-1", {
      rss_url: "https://feeds.example/night.xml",
      apple_id: "55",
      data_sources: ["open_catalog"],
    });
    expect(JSON.stringify(body)).not.toContain("owner@example.com");
  });
});
