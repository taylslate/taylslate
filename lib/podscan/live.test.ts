import { beforeEach, describe, expect, it, vi } from "vitest";

const get = vi.fn();

vi.mock("./client", () => ({
  getPodscanClientSafe: () => ({ get }),
}));

import {
  PODSCAN_LIVE_CACHE_MAX,
  PODSCAN_LIVE_TTL_MS,
  claimedAudienceSize,
  clearLivePodscanCache,
  getLivePodscanShow,
  ownedNonPodscanAudience,
  peekLiveAudience,
  rememberLiveAudience,
  resolveAudienceSize,
  selectAudience,
} from "./live";

beforeEach(() => {
  clearLivePodscanCache();
  get.mockReset();
});

describe("selectAudience", () => {
  it("prefers a claimed number over a live Podscan number", () => {
    expect(selectAudience({ claimed: 12000, live: 80000, owned: 5000 })).toBe(12000);
  });

  it("uses the live Podscan number when nothing was claimed", () => {
    expect(selectAudience({ claimed: null, live: 80000, owned: 5000 })).toBe(80000);
  });

  it("uses a non-Podscan measurement when Podscan has no number", () => {
    expect(selectAudience({ claimed: null, live: null, owned: 5000 })).toBe(5000);
  });

  it("returns null instead of inventing a number", () => {
    expect(selectAudience({ claimed: 0, live: Number.NaN, owned: null })).toBeNull();
    expect(selectAudience({ claimed: null, live: null, owned: null })).toBeNull();
  });
});

describe("claimedAudienceSize", () => {
  it("does not treat a Podscan-sourced audience_size as claimed", () => {
    expect(
      claimedAudienceSize({
        audience_size: 80000,
        podscan_id: "pd_show",
        data_sources: ["discovery"],
        is_claimed: false,
      })
    ).toBeNull();
  });

  it("keeps a show-entered audience", () => {
    expect(
      claimedAudienceSize({
        audience_size: 12000,
        podscan_id: "pd_show",
        data_sources: ["onboarding"],
        is_claimed: true,
      })
    ).toBe(12000);
  });
});

describe("ownedNonPodscanAudience", () => {
  it("keeps a YouTube measurement", () => {
    expect(
      ownedNonPodscanAudience({
        platform: "youtube",
        audience_size: 20000,
        podscan_id: "pd_show",
      })
    ).toBe(20000);
  });
});

describe("getLivePodscanShow", () => {
  it("caches a hit and does not call Podscan again inside the TTL", async () => {
    get.mockImplementation(async (path: string) => {
      if (path.endsWith("/demographics")) return null;
      if (path.endsWith("/analysis")) return { sponsors: [{ name: "LMNT" }] };
      return {
        podcast_id: "pd_show",
        podcast_description: "From Podscan",
        reach: { audience_size: 44000 },
        podcast_categories: ["Health"],
      };
    });

    const first = await getLivePodscanShow("pd_show");
    const calls = get.mock.calls.length;
    const second = await getLivePodscanShow("pd_show");

    expect(first?.audienceSize).toBe(44000);
    expect(first?.sponsors).toEqual(["LMNT"]);
    expect(second).toEqual(first);
    expect(get.mock.calls.length).toBe(calls);
    expect(get.mock.calls[0]?.[2]).toMatchObject({ cache: "no-store" });
  });

  it("returns null and does not throw when Podscan fails", async () => {
    get.mockRejectedValue(new Error("network down"));
    await expect(getLivePodscanShow("pd_show")).resolves.toBeNull();
    get.mockRejectedValue(new Error("still down"));
    await expect(getLivePodscanShow("pd_show")).resolves.toBeNull();
  });

  it("treats a missing audience as unknown", async () => {
    get.mockImplementation(async (path: string) => {
      if (String(path).includes("/podcasts/pd_show/")) return null;
      return { podcast_id: "pd_show", reach: {} };
    });
    const row = await getLivePodscanShow("pd_show");
    expect(row?.audienceSize).toBeNull();
  });

  it("refetches after the TTL", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-11-30T00:00:00.000Z"));
      get.mockResolvedValue({ podcast_id: "pd_show", reach: { audience_size: 1000 } });
      await getLivePodscanShow("pd_show");
      vi.setSystemTime(new Date(Date.now() + PODSCAN_LIVE_TTL_MS + 1000));
      get.mockResolvedValue({ podcast_id: "pd_show", reach: { audience_size: 2000 } });
      const again = await getLivePodscanShow("pd_show");
      expect(again?.audienceSize).toBe(2000);
    } finally {
      vi.useRealTimers();
    }
  });

  it("drops the oldest entry once the cache is full", () => {
    for (let i = 0; i < PODSCAN_LIVE_CACHE_MAX + 1; i += 1) {
      rememberLiveAudience(`pd_${i}`, 1000 + i);
    }
    expect(peekLiveAudience("pd_0")).toBeNull();
    expect(peekLiveAudience(`pd_${PODSCAN_LIVE_CACHE_MAX}`)).toBe(1000 + PODSCAN_LIVE_CACHE_MAX);
  });
});

describe("resolveAudienceSize", () => {
  it("does not call Podscan when the show claimed a number", async () => {
    rememberLiveAudience("pd_show", 80000);
    const size = await resolveAudienceSize({
      audience_size: 12000,
      podscan_id: "pd_show",
      is_claimed: true,
      data_sources: ["onboarding"],
    });
    expect(size).toBe(12000);
    expect(get).not.toHaveBeenCalled();
  });

  it("uses a remembered live audience before a stored Podscan copy", async () => {
    rememberLiveAudience("pd_show", 15000);
    const size = await resolveAudienceSize({
      audience_size: 80000,
      podscan_id: "pd_show",
      platform: "podcast",
      data_sources: ["discovery"],
      is_claimed: false,
    });
    expect(size).toBe(15000);
    expect(get).not.toHaveBeenCalled();
  });

  it("returns null when Podscan has nothing", async () => {
    get.mockRejectedValue(new Error("down"));
    const size = await resolveAudienceSize({
      audience_size: 80000,
      podscan_id: "pd_missing",
      platform: "podcast",
      data_sources: ["discovery"],
    });
    expect(size).toBeNull();
  });
});
