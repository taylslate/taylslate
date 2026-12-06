import { describe, it, expect, vi, beforeEach } from "vitest";

const getAuthenticatedUser = vi.fn();
const ensureProfile = vi.fn();
const getShowProfileByUserId = vi.fn();
const upsertShowProfile = vi.fn();
const completeShowProfile = vi.fn();
const lookupShowByUrl = vi.fn();
const getPodscanClientSafe = vi.fn();
const applyAudienceGeographyToShow = vi.fn();

vi.mock("@/lib/data/queries", () => ({
  getAuthenticatedUser: (...args: unknown[]) => getAuthenticatedUser(...args),
  ensureProfile: (...args: unknown[]) => ensureProfile(...args),
  getShowProfileByUserId: (...args: unknown[]) => getShowProfileByUserId(...args),
  upsertShowProfile: (...args: unknown[]) => upsertShowProfile(...args),
  completeShowProfile: (...args: unknown[]) => completeShowProfile(...args),
  generateSlug: (name: string) =>
    name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""),
}));

vi.mock("@/lib/shows/apply-geography", () => ({
  applyAudienceGeographyToShow: (...args: unknown[]) => applyAudienceGeographyToShow(...args),
}));

vi.mock("@/lib/podscan", () => ({
  getPodscanClientSafe: (...args: unknown[]) => getPodscanClientSafe(...args),
}));
vi.mock("@/lib/podscan/lookup", () => ({
  lookupShowByUrl: (...args: unknown[]) => lookupShowByUrl(...args),
}));

import { GET, PUT, sanitizeShowProfilePatch } from "./route";
import { SHOW_PROFILE_PODSCAN_ID_LABEL } from "@/lib/shows/profile-podscan";
import { POST as LOOKUP_POST } from "./lookup/route";

function jsonRequest(body: unknown): Request {
  return new Request("http://x/api/show-profile", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("sanitizeShowProfilePatch", () => {
  it("accepts known string fields and trims them", () => {
    const patch = sanitizeShowProfilePatch({
      feed_url: "  https://example.com/rss  ",
      show_name: " My Show ",
      show_description: "desc",
      podscan_id: "pd_smartless",
    });
    expect(patch.feed_url).toBe("https://example.com/rss");
    expect(patch.show_name).toBe("My Show");
    expect(patch.podscan_id).toBeUndefined();
  });

  it("collapses empty strings to null", () => {
    const patch = sanitizeShowProfilePatch({ feed_url: "  ", show_name: "" });
    expect(patch.feed_url).toBeNull();
    expect(patch.show_name).toBeNull();
  });

  it("clamps audience + episode count to non-negative integers", () => {
    const patch = sanitizeShowProfilePatch({
      audience_size: 12345.7,
      episode_count: 50,
    });
    expect(patch.audience_size).toBe(12346);
    expect(patch.episode_count).toBe(50);
  });

  it("keeps expected_cpm as a non-negative number rounded to cents", () => {
    expect(sanitizeShowProfilePatch({ expected_cpm: 28.5 }).expected_cpm).toBe(28.5);
    expect(sanitizeShowProfilePatch({ expected_cpm: 28.567 }).expected_cpm).toBe(28.57);
    expect(sanitizeShowProfilePatch({ expected_cpm: 25 }).expected_cpm).toBe(25);
    expect(sanitizeShowProfilePatch({ expected_cpm: -10 }).expected_cpm).toBe(0);
  });

  it("rejects unknown platform values", () => {
    expect(sanitizeShowProfilePatch({ platform: "television" }).platform).toBeUndefined();
    expect(sanitizeShowProfilePatch({ platform: "podcast" }).platform).toBe("podcast");
  });

  it("rejects unknown cadence values", () => {
    expect(sanitizeShowProfilePatch({ episode_cadence: "hourly" }).episode_cadence).toBeUndefined();
    expect(sanitizeShowProfilePatch({ episode_cadence: "weekly" }).episode_cadence).toBe("weekly");
  });

  it("filters, dedupes, and caps multi-selects", () => {
    const patch = sanitizeShowProfilePatch({
      ad_formats: ["host_read_baked", "junk", "host_read_baked", "dynamic_insertion"],
      placements: ["pre_roll", "mid_roll", "post_roll", "nonsense"],
      category_exclusions: ["gambling", "alcohol", "none"],
    });
    expect(patch.ad_formats).toEqual(["host_read_baked", "dynamic_insertion"]);
    expect(patch.placements).toEqual(["pre_roll", "mid_roll", "post_roll"]);
    expect(patch.category_exclusions).toEqual(["gambling", "alcohol", "none"]);
  });

  it("accepts ad_copy_email and billing_email and trims them", () => {
    const patch = sanitizeShowProfilePatch({
      ad_copy_email: "  ads@show.com  ",
      billing_email: "billing@show.com",
    });
    expect(patch.ad_copy_email).toBe("ads@show.com");
    expect(patch.billing_email).toBe("billing@show.com");
  });

  it("collapses empty contact emails to null (use signing email fallback)", () => {
    const patch = sanitizeShowProfilePatch({
      ad_copy_email: "   ",
      billing_email: "",
    });
    expect(patch.ad_copy_email).toBeNull();
    expect(patch.billing_email).toBeNull();
  });

  it("ignores unknown keys entirely", () => {
    const patch = sanitizeShowProfilePatch({
      drop_database: true,
      user_id: "attacker",
      id: "malicious",
      onboarded_at: "2026-01-01",
    } as Record<string, unknown>);
    expect(patch).toEqual({});
  });

  describe("brand_history", () => {
    it("accepts well-formed entries and trims string fields", () => {
      const patch = sanitizeShowProfilePatch({
        brand_history: [
          { brand_name: "  Athletic Greens  ", category: " Supplements ", deal_type: "annual", notes: " ran twice " },
          { brand_name: "Eight Sleep", deal_type: "one-off" },
        ],
      } as Record<string, unknown>);
      expect(patch.brand_history).toEqual([
        { brand_name: "Athletic Greens", category: "Supplements", notes: "ran twice", deal_type: "annual" },
        { brand_name: "Eight Sleep", deal_type: "one-off" },
      ]);
    });

    it("drops entries with missing or blank brand_name", () => {
      const patch = sanitizeShowProfilePatch({
        brand_history: [
          { brand_name: "   " },
          { category: "Supplements" },
          { brand_name: "Keeps" },
        ],
      } as Record<string, unknown>);
      expect(patch.brand_history).toEqual([{ brand_name: "Keeps" }]);
    });

    it("omits deal_type unless it is exactly one-off or annual", () => {
      const patch = sanitizeShowProfilePatch({
        brand_history: [
          { brand_name: "A", deal_type: "ANNUAL" },
          { brand_name: "B", deal_type: "annual " },
          { brand_name: "C", deal_type: 1 },
          { brand_name: "D", deal_type: "one-off" },
        ],
      } as Record<string, unknown>);
      expect(patch.brand_history).toEqual([
        { brand_name: "A" },
        { brand_name: "B" },
        { brand_name: "C" },
        { brand_name: "D", deal_type: "one-off" },
      ]);
    });

    it("strips unknown per-entry keys (never reach JSONB)", () => {
      const patch = sanitizeShowProfilePatch({
        brand_history: [
          { brand_name: "Ramp", is_admin: true, user_id: "x", nested: { a: 1 } },
        ],
      } as Record<string, unknown>);
      expect(patch.brand_history).toEqual([{ brand_name: "Ramp" }]);
    });

    it("caps the array at 10 entries", () => {
      const patch = sanitizeShowProfilePatch({
        brand_history: Array.from({ length: 50 }, (_, i) => ({ brand_name: `Brand ${i}` })),
      } as Record<string, unknown>);
      expect(patch.brand_history).toHaveLength(10);
      expect(patch.brand_history?.[0]).toEqual({ brand_name: "Brand 0" });
    });

    it("length-guards brand_name, category, and notes", () => {
      const patch = sanitizeShowProfilePatch({
        brand_history: [
          { brand_name: "x".repeat(200), category: "y".repeat(200), notes: "z".repeat(1000) },
        ],
      } as Record<string, unknown>);
      expect(patch.brand_history?.[0].brand_name).toHaveLength(100);
      expect(patch.brand_history?.[0].category).toHaveLength(80);
      expect(patch.brand_history?.[0].notes).toHaveLength(500);
    });

    it("does not throw on malformed elements and skips them", () => {
      const patch = sanitizeShowProfilePatch({
        brand_history: [null, "Acme", 42, ["nested"], { brand_name: "Survivor" }],
      } as Record<string, unknown>);
      expect(patch.brand_history).toEqual([{ brand_name: "Survivor" }]);
    });

    it("leaves brand_history unset when the value is not an array", () => {
      expect(sanitizeShowProfilePatch({ brand_history: "nope" }).brand_history).toBeUndefined();
      expect(sanitizeShowProfilePatch({ brand_history: { brand_name: "x" } }).brand_history).toBeUndefined();
      expect(sanitizeShowProfilePatch({}).brand_history).toBeUndefined();
    });

    it("parses media-kit geography and ignores a client-supplied share", () => {
      const patch = sanitizeShowProfilePatch({
        media_kit_text: "United States: 62%\nCanada 8%",
        audience_geography: { us: 99, uk: 99 },
      } as Record<string, unknown>);
      expect(patch.audience_geography).toEqual({ us: 62, canada: 8 });
    });

    it("clears geography when the kit text is blank", () => {
      const patch = sanitizeShowProfilePatch({ media_kit_text: "   " });
      expect(patch.media_kit_text).toBeNull();
      expect(patch.audience_geography).toBeNull();
    });

    it("writes an empty array when all entries are junk (skip semantics)", () => {
      const patch = sanitizeShowProfilePatch({
        brand_history: [{ category: "no name" }, null],
      } as Record<string, unknown>);
      expect(patch.brand_history).toEqual([]);
    });
  });
});

describe("GET /api/show-profile", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 when unauthenticated", async () => {
    getAuthenticatedUser.mockResolvedValue(null);
    const res = await GET();
    expect(res.status).toBe(401);
  });

  it("returns the user's show profile", async () => {
    getAuthenticatedUser.mockResolvedValue({ id: "u1", email: "u@x.co" });
    ensureProfile.mockResolvedValue({});
    getShowProfileByUserId.mockResolvedValue({ id: "sp1", user_id: "u1", show_name: "hi" });
    const res = await GET();
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.show_profile.id).toBe("sp1");
    expect(body.podscan_id_label).toBe(SHOW_PROFILE_PODSCAN_ID_LABEL);
  });
});

describe("PUT /api/show-profile", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 when unauthenticated", async () => {
    getAuthenticatedUser.mockResolvedValue(null);
    const res = await PUT(jsonRequest({}) as never);
    expect(res.status).toBe(401);
  });

  it("sanitizes body before upserting and never passes through unknown keys", async () => {
    getAuthenticatedUser.mockResolvedValue({ id: "u1", email: "u@x.co" });
    ensureProfile.mockResolvedValue({});
    upsertShowProfile.mockResolvedValue({ id: "sp1", user_id: "u1", show_name: "Saunas" });

    const res = await PUT(
      jsonRequest({
        show_name: "Saunas",
        platform: "malicious", // rejected
        onboarded_at: "2026-01-01", // rejected
        audience_size: 12000,
      }) as never
    );

    expect(res.status).toBe(200);
    const call = upsertShowProfile.mock.calls[0];
    expect(call[0]).toBe("u1");
    expect(call[1]).toEqual({ show_name: "Saunas", audience_size: 12000 });
    expect(applyAudienceGeographyToShow).not.toHaveBeenCalled();
  });

  it("does not save a client podscan id for another show", async () => {
    getAuthenticatedUser.mockResolvedValue({ id: "u1", email: "u@x.co" });
    ensureProfile.mockResolvedValue({});
    upsertShowProfile.mockResolvedValue({ id: "sp1", user_id: "u1", show_name: "Mine" });

    const res = await PUT(
      jsonRequest({
        show_name: "Mine",
        podscan_id: "pd_smartless",
      }) as never
    );

    expect(res.status).toBe(200);
    expect(upsertShowProfile.mock.calls[0][1]).toEqual({ show_name: "Mine" });
  });

  it("parses a media kit into country shares and copies them onto the show", async () => {
    getAuthenticatedUser.mockResolvedValue({ id: "u1", email: "u@x.co" });
    ensureProfile.mockResolvedValue({});
    getShowProfileByUserId.mockResolvedValue({ show_name: "Saunas" });
    upsertShowProfile.mockResolvedValue({
      id: "sp1",
      show_name: "Saunas",
      audience_geography: { us: 62, uk: 11 },
    });

    const res = await PUT(
      jsonRequest({
        media_kit_text: "United States 62%\nUnited Kingdom 11%",
        audience_geography: { us: 1 },
      }) as never
    );

    expect(res.status).toBe(200);
    const saved = upsertShowProfile.mock.calls[0][1];
    expect(saved.media_kit_text).toBe("United States 62%\nUnited Kingdom 11%");
    expect(saved.audience_geography).toEqual({ us: 62, uk: 11 });
    expect(saved.show_slug).toBe("saunas");
    expect(applyAudienceGeographyToShow).toHaveBeenCalledTimes(1);
  });
});

// The /complete route has its own colocated tests in ./complete/route.test.ts
// (it now reads a request + return cookie, so its coverage lives there).

function lookupReq(body: unknown): Request {
  return new Request("http://x/api/show-profile/lookup", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("POST /api/show-profile/lookup", () => {
  beforeEach(() => vi.clearAllMocks());

  it("requires auth", async () => {
    getAuthenticatedUser.mockResolvedValue(null);
    const res = await LOOKUP_POST(lookupReq({ url: "feeds.example.com/rss" }) as never);
    expect(res.status).toBe(401);
  });

  it("returns found:false when Podscan is unavailable", async () => {
    getAuthenticatedUser.mockResolvedValue({ id: "u1" });
    getPodscanClientSafe.mockReturnValue(null);
    const res = await LOOKUP_POST(lookupReq({ url: "feeds.example.com/rss" }) as never);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ found: false });
  });

  it("returns found:false (not 500) when Podscan throws", async () => {
    getAuthenticatedUser.mockResolvedValue({ id: "u1" });
    getPodscanClientSafe.mockReturnValue({});
    lookupShowByUrl.mockRejectedValue(new Error("podscan down"));
    const res = await LOOKUP_POST(lookupReq({ url: "feeds.example.com/rss" }) as never);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ found: false });
  });

  it("returns the podscan id and does not return Podscan payload fields", async () => {
    getAuthenticatedUser.mockResolvedValue({ id: "u1" });
    getPodscanClientSafe.mockReturnValue({});
    lookupShowByUrl.mockResolvedValue({
      podcast_id: "p1",
      podcast_name: "My Show",
      podcast_description: "desc",
      podcast_image_url: "https://img/x.jpg",
      podcast_categories: ["Business", { category_id: "c1", category_name: "Tech" }],
      episode_count: 42,
      reach: { audience_size: 12500, email: null, website: null, social_links: [], itunes: [], spotify: [] },
    });
    const res = await LOOKUP_POST(lookupReq({ url: "feeds.example.com/rss" }) as never);
    const body = await res.json();
    expect(body.found).toBe(true);
    expect(body.podcast).toEqual({
      podscan_id: "p1",
      podscan_id_label: SHOW_PROFILE_PODSCAN_ID_LABEL,
      show_name: null,
      show_description: null,
      show_image_url: null,
      show_categories: [],
      episode_count: null,
      audience_size: null,
    });
    expect(JSON.stringify(body)).not.toContain("12500");
    expect(JSON.stringify(body)).not.toContain("My Show");
  });

  it("does not return a Podscan description, including HTML", async () => {
    getAuthenticatedUser.mockResolvedValue({ id: "u1" });
    getPodscanClientSafe.mockReturnValue({});
    lookupShowByUrl.mockResolvedValue({
      podcast_id: "p1",
      podcast_name: "My Show",
      podcast_description:
        "<p>Interviews with <strong>builders</strong>.</p><p>New episodes every week.</p>",
      podcast_image_url: null,
      podcast_categories: [],
      episode_count: 10,
      reach: null,
    });
    const res = await LOOKUP_POST(lookupReq({ url: "https://feeds.example.com/rss" }) as never);
    const body = await res.json();
    expect(body.podcast.show_description).toBeNull();
    expect(JSON.stringify(body)).not.toContain("builders");
  });
});
