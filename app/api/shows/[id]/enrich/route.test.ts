import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { getUser, from, canEditShow, updateShowEnrichment, backfillShowPodscanData, getPodscanClientSafe, getPodcastDetails, isVerifiedPodcastMatch, matchOpenCatalogShow } = vi.hoisted(() => ({
  getUser: vi.fn(),
  from: vi.fn(),
  canEditShow: vi.fn(),
  updateShowEnrichment: vi.fn(),
  backfillShowPodscanData: vi.fn(),
  getPodscanClientSafe: vi.fn(),
  getPodcastDetails: vi.fn(),
  isVerifiedPodcastMatch: vi.fn(),
  matchOpenCatalogShow: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser },
    from: (...args: unknown[]) => from(...args),
  }),
}));

vi.mock("@/lib/data/queries", () => ({
  updateShowEnrichment,
  backfillShowPodscanData,
}));

vi.mock("@/lib/shows/can-edit-show", () => ({
  canEditShow,
}));

vi.mock("@/lib/enrichment/youtube", () => ({
  getYouTubeClientSafe: () => null,
}));

vi.mock("@/lib/enrichment/rephonic", () => ({
  getRephonicClientSafe: () => null,
}));

vi.mock("@/lib/catalog/read", () => ({
  matchOpenCatalogShow: (...args: unknown[]) => matchOpenCatalogShow(...args),
}));

import { SHOW_READ_COLUMNS } from "@/lib/shows/read-columns";
import { POST } from "./route";

let selected = "";

function showQuery(row: Record<string, unknown> | null) {
  const builder = {
    select: (cols?: string) => {
      selected = cols ?? "";
      return builder;
    },
    eq: () => builder,
    single: async () => ({ data: row, error: row ? null : { message: "missing" } }),
  };
  from.mockReturnValue(builder);
}

beforeEach(() => {
  vi.clearAllMocks();
  getUser.mockResolvedValue({ data: { user: { id: "user-1" } } });
  canEditShow.mockResolvedValue(false);
  getPodscanClientSafe.mockReturnValue(null);
  getPodcastDetails.mockResolvedValue({ podcast: null, sponsors: [], hosts: [] });
  isVerifiedPodcastMatch.mockReturnValue(false);
  matchOpenCatalogShow.mockResolvedValue(null);
  backfillShowPodscanData.mockResolvedValue(true);
  showQuery({ id: "show-1", name: "Night Desk", platform: "podcast" });
});

describe("POST /api/shows/[id]/enrich", () => {
  it("returns 401 when signed out", async () => {
    getUser.mockResolvedValue({ data: { user: null } });
    const res = await POST(new NextRequest("http://x/api/shows/show-1/enrich", { method: "POST" }), {
      params: Promise.resolve({ id: "show-1" }),
    });
    expect(res.status).toBe(401);
    expect(canEditShow).not.toHaveBeenCalled();
  });

  it("returns 403 for a caller who cannot edit the show", async () => {
    const res = await POST(new NextRequest("http://x/api/shows/show-1/enrich", { method: "POST" }), {
      params: Promise.resolve({ id: "show-1" }),
    });
    expect(res.status).toBe(403);
    expect(updateShowEnrichment).not.toHaveBeenCalled();
    expect(canEditShow).toHaveBeenCalledWith("user-1", "show-1");
    expect(selected).toBe(SHOW_READ_COLUMNS);
    expect(selected).not.toContain("contact_email");
  });

  it("continues for the owner", async () => {
    canEditShow.mockResolvedValue(true);
    const res = await POST(new NextRequest("http://x/api/shows/show-1/enrich", { method: "POST" }), {
      params: Promise.resolve({ id: "show-1" }),
    });
    expect(res.status).not.toBe(403);
    expect(canEditShow).toHaveBeenCalledWith("user-1", "show-1");
  });

  it("does not write audience, demographics, sponsors, or description, and does not request podscan.fm", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      throw new Error(`unexpected ${String(input)}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv("PODSCAN_API_KEY", "test-key");
    delete process.env.PODSCAN_LIVE;
    canEditShow.mockResolvedValue(true);
    showQuery({
      id: "show-1",
      name: "Night Desk",
      platform: "podcast",
      rss_url: null,
      podscan_id: null,
    });

    const res = await POST(new NextRequest("http://x/api/shows/show-1/enrich", { method: "POST" }), {
      params: Promise.resolve({ id: "show-1" }),
    });
    expect(res.status).toBe(404);
    expect(updateShowEnrichment).not.toHaveBeenCalled();
    expect(backfillShowPodscanData).not.toHaveBeenCalled();
    const body = await res.json();
    expect(JSON.stringify(body)).not.toMatch(/44000|LMNT|podscan\.fm/);
    expect(fetchMock).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("returns a generic error for a non-Podscan throw", async () => {
    const leak = 'permission denied for table "shows"';
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    canEditShow.mockResolvedValue(true);
    matchOpenCatalogShow.mockRejectedValue(new Error(leak));

    try {
      const res = await POST(new NextRequest("http://x/api/shows/show-1/enrich", { method: "POST" }), {
        params: Promise.resolve({ id: "show-1" }),
      });
      expect(res.status).toBe(500);
      const body = await res.json();
      expect(body).toEqual({ error: "Internal server error" });
      expect(JSON.stringify(body)).not.toContain(leak);
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("fills an empty rss url and apple id from the open catalog", async () => {
    canEditShow.mockResolvedValue(true);
    getPodscanClientSafe.mockReturnValue(null);
    matchOpenCatalogShow.mockResolvedValue({
      podcast_index_id: 42,
      apple_id: "55",
      feed_url: "https://feeds.example/night.xml",
      title: "Night Desk",
      author: "Night",
      categories: ["Society"],
      owner_email: "owner@example.com",
      recent_episodes: [{ title: "secret" }],
    });
    showQuery({
      id: "show-1",
      name: "Night Desk",
      platform: "podcast",
      rss_url: null,
      apple_id: null,
    });
    updateShowEnrichment.mockResolvedValue({ id: "show-1" });

    const res = await POST(new NextRequest("http://x/api/shows/show-1/enrich", { method: "POST" }), {
      params: Promise.resolve({ id: "show-1" }),
    });
    expect(res.status).toBe(200);
    expect(updateShowEnrichment).toHaveBeenCalledWith("show-1", {
      rss_url: "https://feeds.example/night.xml",
      apple_id: "55",
      data_sources: ["open_catalog"],
    });
    const body = await res.json();
    expect(body.source).toBe("open_catalog");
    expect(JSON.stringify(body)).not.toContain("owner@example.com");
    expect(JSON.stringify(body)).not.toContain("recent_episodes");
  });

  it("does not overwrite an rss url or apple id that is already set", async () => {
    canEditShow.mockResolvedValue(true);
    getPodscanClientSafe.mockReturnValue({});
    getPodcastDetails.mockResolvedValue({ podcast: null, sponsors: [], hosts: [] });
    matchOpenCatalogShow.mockResolvedValue({
      podcast_index_id: 42,
      apple_id: "55",
      feed_url: "https://feeds.example/other.xml",
      title: "Night Desk",
    });
    showQuery({
      id: "show-1",
      name: "Night Desk",
      platform: "podcast",
      rss_url: "https://feeds.example/kept.xml",
      apple_id: "9",
    });

    const res = await POST(new NextRequest("http://x/api/shows/show-1/enrich", { method: "POST" }), {
      params: Promise.resolve({ id: "show-1" }),
    });
    expect(res.status).toBe(200);
    expect(updateShowEnrichment).not.toHaveBeenCalled();
    expect((await res.json()).source).toBe("open_catalog");
  });
});
