import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { getAuthenticatedUser, ensureProfile, addDeals, createShow, createCampaign, from } = vi.hoisted(() => ({
  getAuthenticatedUser: vi.fn(),
  ensureProfile: vi.fn(),
  addDeals: vi.fn(),
  createShow: vi.fn(),
  createCampaign: vi.fn(),
  from: vi.fn(),
}));

vi.mock("@/lib/data/queries", () => ({
  getAuthenticatedUser: (...a: unknown[]) => getAuthenticatedUser(...a),
  ensureProfile: (...a: unknown[]) => ensureProfile(...a),
  addDeals: (...a: unknown[]) => addDeals(...a),
  createShow: (...a: unknown[]) => createShow(...a),
  createCampaign: (...a: unknown[]) => createCampaign(...a),
}));

vi.mock("@/lib/supabase/admin", () => ({
  supabaseAdmin: { from: (...a: unknown[]) => from(...a) },
}));

import { POST } from "./route";
import { clearLivePodscanCache } from "@/lib/podscan/live";

const { podscanGet, podscanOn } = vi.hoisted(() => ({
  podscanGet: vi.fn(),
  podscanOn: { on: false },
}));

vi.mock("@/lib/podscan/client", () => ({
  getPodscanClientSafe: () => (podscanOn.on ? { get: podscanGet } : null),
}));

const HIDDEN = "33333333-3333-4333-8333-333333333333";

function chain(data: unknown) {
  const builder: Record<string, unknown> = {};
  const self = () => builder;
  builder.select = self;
  builder.eq = self;
  builder.not = self;
  builder.maybeSingle = async () => ({ data, error: null });
  builder.then = (resolve: (value: unknown) => unknown) =>
    Promise.resolve({ data: Array.isArray(data) ? data : [], error: null }).then(resolve);
  return builder;
}

function podcast(overrides: Record<string, unknown> = {}) {
  return {
    show_id: "show-1",
    show_name: "Daily Briefing",
    platform: "podcast",
    fit_score: 80,
    estimated_cpm: 25,
    audience_size: 10000,
    categories: ["business"],
    current_sponsors: [],
    allocated_budget: 750,
    num_episodes: 3,
    placement: "mid-roll",
    estimated_impressions: 30000,
    overlap_flag: false,
    overlap_with: [],
    contact_email: "host@show.test",
    ...overrides,
  };
}

function post(body: unknown) {
  return new Request("http://localhost/api/campaigns/deals", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-06-01T18:00:00.000Z"));
  getAuthenticatedUser.mockResolvedValue({ id: "user-1", email: "brand@x.com" });
  ensureProfile.mockResolvedValue({ id: "user-1" });
  createCampaign.mockResolvedValue({ id: "camp-1" });
  addDeals.mockImplementation(async (rows: unknown[]) => rows);
  createShow.mockResolvedValue({ id: "made-1", name: "Discovered" });
  podscanOn.on = false;
  clearLivePodscanCache();
  from.mockImplementation((table: string) => {
    if (table === "shows") return chain({ id: HIDDEN, is_discoverable: false });
    return chain([]);
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("POST /api/campaigns/deals flight dates", () => {
  it("puts deals on the campaign flight when the brief has dates", async () => {
    const res = await POST(
      post({
        campaign_name: "Fall",
        brief: {
          version: 2,
          flight: { mode: "dates", start_date: "2026-09-01", end_date: "2026-10-15" },
        },
        recommendations: [podcast()],
        youtube_recommendations: [
          {
            show_id: "yt-1",
            show_name: "Long Form",
            platform: "youtube",
            fit_score: 70,
            audience_size: 50000,
            categories: [],
            current_sponsors: [],
            allocated_budget: 4000,
            flat_fee_per_video: 2000,
            num_videos: 2,
            estimated_views: 100000,
            overlap_flag: false,
            overlap_with: [],
            contact_email: "yt@show.test",
          },
        ],
      }) as never
    );

    expect(res.status).toBe(200);
    const flights = addDeals.mock.calls.map((call) => {
      const row = (call[0] as { flight_start: string; flight_end: string }[])[0];
      return { flight_start: row.flight_start, flight_end: row.flight_end };
    });
    expect(flights).toEqual([
      { flight_start: "2026-09-01", flight_end: "2026-10-15" },
      { flight_start: "2026-09-01", flight_end: "2026-10-15" },
    ]);
    expect(addDeals.mock.calls[0][0][0].status).toBe("planning");
  });

  it("falls back to today+30 and a cadence-derived end when the brief has no start", async () => {
    const res = await POST(
      post({
        campaign_name: "No dates",
        brief: { version: 2 },
        recommendations: [podcast({ num_episodes: 3 })],
        youtube_recommendations: [],
      }) as never
    );

    expect(res.status).toBe(200);
    const row = addDeals.mock.calls[0][0][0];
    expect(row.flight_start).toBe("2026-07-01");
    expect(row.flight_end).toBe("2026-07-15");
    expect(row.status).toBe("planning");
  });

  it("prices a Podscan show from the live audience when the recommendation stores 0", async () => {
    podscanOn.on = true;
    podscanGet.mockImplementation(async (path: string) => {
      if (String(path).includes("/demographics") || String(path).includes("/analysis")) return null;
      return { podcast_id: "pd_night", reach: { audience_size: 40000 } };
    });
    from.mockImplementation((table: string) => {
      if (table === "shows") {
        return chain({
          audience_size: 0,
          podscan_id: "pd_night",
          platform: "podcast",
          is_claimed: false,
          data_sources: ["discovery"],
          ownership_status: "unclaimed",
          min_buy: null,
        });
      }
      return chain([]);
    });

    const res = await POST(
      post({
        campaign_name: "Fall",
        brief: { version: 2 },
        recommendations: [podcast({ audience_size: 0, estimated_cpm: 25, num_episodes: 3 })],
        youtube_recommendations: [],
      }) as never
    );
    expect(res.status).toBe(200);
    const row = addDeals.mock.calls[0][0][0];
    expect(row.guaranteed_downloads).toBe(40000);
    expect(row.net_per_episode).toBe(1000);
    expect(row.total_net).toBe(3000);
  });

  it("does not plant a contact or a discoverable show, and skips a hidden uuid", async () => {
    const res = await POST(
      post({
        campaign_name: "Fall",
        brief: { version: 2 },
        recommendations: [
          podcast({ show_id: "discovered-1", contact_email: "planted@example.test" }),
          podcast({ show_id: HIDDEN, contact_email: "hidden@example.test" }),
        ],
        youtube_recommendations: [],
      }) as never
    );
    expect(res.status).toBe(200);
    expect(createShow).toHaveBeenCalledTimes(1);
    const saved = createShow.mock.calls[0][0] as {
      is_discoverable?: boolean;
      agent_id?: string;
      contact: { email: string };
    };
    expect(saved.is_discoverable).toBe(false);
    expect(saved.agent_id).toBeUndefined();
    expect(saved.contact.email).toBe("");
    expect(JSON.stringify(createShow.mock.calls)).not.toContain("planted@example.test");
    expect(createShow.mock.calls[0]).toHaveLength(1);
    const body = await res.json();
    expect(body.skipped).toBe(1);
    expect(addDeals).toHaveBeenCalledTimes(1);
    expect(addDeals.mock.calls[0][0][0].show_id).toBe("made-1");
    const savedCampaign = createCampaign.mock.calls[0][0] as {
      recommendations: Array<{ contact_email?: string }>;
    };
    expect(savedCampaign.recommendations[0]).not.toHaveProperty("contact_email");
    expect(JSON.stringify(savedCampaign)).not.toContain("planted@example.test");
  });

  it("returns a generic deal error and hides the database message", async () => {
    const leak = 'duplicate key value violates unique constraint "deals_show_id_key"';
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    addDeals.mockRejectedValue(new Error(leak));

    try {
      const res = await POST(
        post({
          campaign_name: "Fall",
          brief: { version: 2 },
          recommendations: [podcast({ show_id: "show-1" })],
          youtube_recommendations: [],
        }) as never
      );
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.created).toBe(0);
      expect(body.failed).toBe(1);
      expect(body.errors).toEqual(["Could not create a deal for this show."]);
      const raw = JSON.stringify(body);
      expect(raw).not.toContain(leak);
      expect(raw).not.toContain("deals_show_id_key");
      expect(raw).not.toContain("show-1");
      expect(errorSpy).toHaveBeenCalledWith("[campaigns/deals] Error for show show-1:", leak);
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("does not copy a non-Error deal failure into the response", async () => {
    const leak = 'relation "deals" does not exist';
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    addDeals.mockRejectedValue({ message: leak, code: "42P01" });

    try {
      const res = await POST(
        post({
          campaign_name: "Fall",
          brief: { version: 2 },
          recommendations: [podcast()],
          youtube_recommendations: [],
        }) as never
      );
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.errors).toEqual(["Could not create a deal for this show."]);
      const raw = JSON.stringify(body);
      expect(raw).not.toContain(leak);
      expect(raw).not.toContain("42P01");
      expect(errorSpy).toHaveBeenCalledWith(
        "[campaigns/deals] Error for show show-1:",
        "Unknown error"
      );
    } finally {
      errorSpy.mockRestore();
    }
  });
});
