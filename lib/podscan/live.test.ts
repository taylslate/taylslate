import { afterEach, describe, expect, it, vi } from "vitest";
import {
  claimedAudienceSize,
  ownedNonPodscanAudience,
  resolveAudienceSize,
  selectAudience,
} from "./live";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("selectAudience", () => {
  it("prefers a claimed number over a live number", () => {
    expect(selectAudience({ claimed: 12000, live: 80000, owned: 5000 })).toBe(12000);
  });

  it("uses a caller-supplied live number when nothing was claimed", () => {
    expect(selectAudience({ claimed: null, live: 80000, owned: 5000 })).toBe(80000);
  });

  it("uses a non-Podscan measurement when no other number is positive", () => {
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

describe("resolveAudienceSize", () => {
  it("returns claimed, then owned non-Podscan, else null, and does not fetch", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      throw new Error(`unexpected fetch ${String(input)}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      resolveAudienceSize({
        audience_size: 12000,
        podscan_id: "pd_show",
        is_claimed: true,
        data_sources: ["onboarding"],
      })
    ).resolves.toBe(12000);

    await expect(
      resolveAudienceSize({
        platform: "youtube",
        audience_size: 20000,
        podscan_id: "pd_show",
      })
    ).resolves.toBe(20000);

    await expect(
      resolveAudienceSize({
        platform: "podcast",
        audience_size: 5000,
        data_sources: ["open_catalog"],
      })
    ).resolves.toBe(5000);

    await expect(
      resolveAudienceSize({
        audience_size: 80000,
        podscan_id: "pd_show",
        platform: "podcast",
        data_sources: ["discovery"],
        is_claimed: false,
      })
    ).resolves.toBeNull();

    expect(fetchMock).not.toHaveBeenCalled();
  });
});
