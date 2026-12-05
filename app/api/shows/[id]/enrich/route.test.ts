import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { getUser, from, canEditShow, updateShowEnrichment, backfillShowPodscanData, getPodscanClientSafe, getPodcastDetails, isVerifiedPodcastMatch, matchOpenCatalogShow, PodscanError } = vi.hoisted(() => {
  class PodscanError extends Error {
    status?: number;
    constructor(message: string, status?: number) {
      super(message);
      this.name = "PodscanError";
      this.status = status;
    }
  }
  return {
    getUser: vi.fn(),
    from: vi.fn(),
    canEditShow: vi.fn(),
    updateShowEnrichment: vi.fn(),
    backfillShowPodscanData: vi.fn(),
    getPodscanClientSafe: vi.fn(),
    getPodcastDetails: vi.fn(),
    isVerifiedPodcastMatch: vi.fn(),
    matchOpenCatalogShow: vi.fn(),
    PodscanError,
  };
});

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

vi.mock("@/lib/enrichment/podscan", () => ({
  getPodscanClientSafe: () => getPodscanClientSafe(),
  getPodcastDetails: (...args: unknown[]) => getPodcastDetails(...args),
  PodscanError,
}));

vi.mock("@/lib/enrichment/podscan-match", () => ({
  isVerifiedPodcastMatch: (...args: unknown[]) => isVerifiedPodcastMatch(...args),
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

  it("does not write Podscan audience, demographics, sponsors, or description", async () => {
    canEditShow.mockResolvedValue(true);
    getPodscanClientSafe.mockReturnValue({});
    isVerifiedPodcastMatch.mockReturnValue(true);
    getPodcastDetails.mockResolvedValue({
      podcast: {
        podcast_id: "pd_night",
        podcast_name: "Night Desk",
        podcast_description: "A Podscan blurb",
        podcast_image_url: "https://img.example/night.jpg",
        podcast_categories: ["Society"],
        publisher_name: "Night Network",
        rss_url: "https://feeds.example/night.xml",
        reach: { audience_size: 44000, email: "host@podscan.test" },
      },
      sponsors: [{ name: "LMNT" }],
      hosts: [{ name: "Ada" }],
    });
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
    expect(res.status).toBe(200);
    expect(updateShowEnrichment).toHaveBeenCalledTimes(1);
    const written = updateShowEnrichment.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(written).toEqual({ rss_url: "https://feeds.example/night.xml" });
    expect(backfillShowPodscanData).toHaveBeenCalledWith("show-1", { podscan_id: "pd_night" });
    const body = await res.json();
    expect(body.podscan_id).toBe("pd_night");
    expect(JSON.stringify(written)).not.toMatch(/audience_size|demographics|LMNT|Podscan blurb|Society/);
  });

  it("returns a generic Podscan error and hides the provider message", async () => {
    const leak = 'Podscan API error: 500 duplicate key value violates unique constraint "shows_pkey"';
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    canEditShow.mockResolvedValue(true);
    getPodscanClientSafe.mockReturnValue({});
    getPodcastDetails.mockRejectedValue(new PodscanError(leak, 500));

    try {
      const res = await POST(new NextRequest("http://x/api/shows/show-1/enrich", { method: "POST" }), {
        params: Promise.resolve({ id: "show-1" }),
      });
      expect(res.status).toBe(502);
      const body = await res.json();
      expect(body).toEqual({ error: "Could not enrich this show from Podscan." });
      expect(JSON.stringify(body)).not.toContain(leak);
      expect(JSON.stringify(body)).not.toContain("shows_pkey");
      expect(errorSpy).toHaveBeenCalled();
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("keeps a client Podscan status without returning the raw message", async () => {
    const leak = "Podscan API error: 429 Too Many Requests";
    canEditShow.mockResolvedValue(true);
    getPodscanClientSafe.mockReturnValue({});
    getPodcastDetails.mockRejectedValue(new PodscanError(leak, 429));
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    try {
      const res = await POST(new NextRequest("http://x/api/shows/show-1/enrich", { method: "POST" }), {
        params: Promise.resolve({ id: "show-1" }),
      });
      expect(res.status).toBe(429);
      const body = await res.json();
      expect(body).toEqual({ error: "Could not enrich this show from Podscan." });
      expect(JSON.stringify(body)).not.toContain("429");
      expect(JSON.stringify(body)).not.toContain(leak);
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("returns a generic error for a non-Podscan throw", async () => {
    const leak = 'permission denied for table "shows"';
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    canEditShow.mockResolvedValue(true);
    getPodscanClientSafe.mockReturnValue({});
    getPodcastDetails.mockRejectedValue(new Error(leak));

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
