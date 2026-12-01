import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { getUser, from, canEditShow, updateShowEnrichment, backfillShowPodscanData, getPodscanClientSafe, getPodcastDetails, isVerifiedPodcastMatch } = vi.hoisted(() => ({
  getUser: vi.fn(),
  from: vi.fn(),
  canEditShow: vi.fn(),
  updateShowEnrichment: vi.fn(),
  backfillShowPodscanData: vi.fn(),
  getPodscanClientSafe: vi.fn(),
  getPodcastDetails: vi.fn(),
  isVerifiedPodcastMatch: vi.fn(),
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

vi.mock("@/lib/enrichment/podscan", () => ({
  getPodscanClientSafe: () => getPodscanClientSafe(),
  getPodcastDetails: (...args: unknown[]) => getPodcastDetails(...args),
  PodscanError: class PodscanError extends Error {},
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
});
