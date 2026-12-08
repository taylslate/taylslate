import { describe, expect, it } from "vitest";
import {
  AUDIENCE_FIELD_KEYS,
  BRAND_AUDIENCE_RANGE_ENABLED,
  audienceDisplay,
  audienceForViewer,
  audienceTotalDisplay,
  brandMayViewRange,
  findAudienceLeaks,
  redactGroupedSurfaceAudience,
} from "./audience-visibility";

const show = {
  id: "show-1",
  name: "Night Desk",
  audience_size: 12000,
  audience_low: 5000,
  audience_high: 25000,
  audienceSize: 12000,
  audienceLow: 5000,
  audienceHigh: 25000,
  subscriberCount: 9000,
  averageViews: 4000,
  videoCount: 40,
  rate_card: { midroll_cpm: 25 },
  contact: { email: "host@show.test" },
};

describe("audienceForViewer", () => {
  it("returns the owner object unchanged", () => {
    expect(audienceForViewer(show, "owner")).toBe(show);
    expect(audienceForViewer(null, "owner")).toBeNull();
    expect(audienceForViewer(undefined, "brand")).toBeUndefined();
  });

  it("strips size and range for a brand and keeps every other key", () => {
    const hidden = audienceForViewer(show, "brand");
    expect(hidden).not.toBe(show);
    expect(hidden.audience_size).toBeNull();
    expect(hidden.audience_low).toBeNull();
    expect(hidden.audience_high).toBeNull();
    expect(hidden.audienceSize).toBeNull();
    expect(hidden.audienceLow).toBeNull();
    expect(hidden.audienceHigh).toBeNull();
    expect(hidden.subscriberCount).toBeNull();
    expect(hidden.averageViews).toBeNull();
    expect((hidden as { audience_unmeasured?: boolean }).audience_unmeasured).toBe(true);
    expect(hidden.videoCount).toBe(40);
    expect(hidden.name).toBe("Night Desk");
    expect(hidden.rate_card).toEqual({ midroll_cpm: 25 });
    expect(hidden.contact).toEqual({ email: "host@show.test" });
    expect(findAudienceLeaks(hidden)).toEqual([]);
  });

  it("keeps the flag off", () => {
    expect(BRAND_AUDIENCE_RANGE_ENABLED).toBe(false);
  });

  it("refuses a brand range for every input while the flag is off", () => {
    expect(brandMayViewRange(null)).toBe(false);
    expect(brandMayViewRange(undefined)).toBe(false);
    expect(brandMayViewRange({})).toBe(false);
    expect(brandMayViewRange({ claimed: true })).toBe(false);
    expect(brandMayViewRange({ ownerEntered: true })).toBe(false);
    expect(brandMayViewRange({ claimed: true, ownerEntered: true })).toBe(false);
    const hidden = audienceForViewer(show, "brand", { claimed: true, ownerEntered: true });
    expect(hidden.audience_size).toBeNull();
    expect(hidden.audience_low).toBeNull();
    expect(hidden.audienceSize).toBeNull();
  });

  it("keeps only the range when enabled, claimed, and owner-entered are all true", () => {
    expect(brandMayViewRange({ claimed: true, ownerEntered: true }, true)).toBe(true);
    expect(brandMayViewRange({ claimed: true, ownerEntered: false }, true)).toBe(false);
    expect(brandMayViewRange({ claimed: false, ownerEntered: true }, true)).toBe(false);
    expect(brandMayViewRange({ claimed: true, ownerEntered: true }, false)).toBe(false);

    const ranged = audienceForViewer(show, "brand", {
      claimed: true,
      ownerEntered: true,
      enabled: true,
    });
    expect(ranged.audience_size).toBeNull();
    expect(ranged.audienceSize).toBeNull();
    expect(ranged.subscriberCount).toBeNull();
    expect(ranged.averageViews).toBeNull();
    expect(ranged.audience_low).toBe(5000);
    expect(ranged.audience_high).toBe(25000);
    expect(ranged.audienceLow).toBe(5000);
    expect(ranged.audienceHigh).toBe(25000);
    expect((ranged as { audience_unmeasured?: boolean }).audience_unmeasured).toBe(true);
    expect(findAudienceLeaks(ranged)).toEqual([
      "audience_low",
      "audience_high",
      "audienceLow",
      "audienceHigh",
    ]);
  });
});

describe("audienceDisplay", () => {
  it("hides the brand text and shows the owner count", () => {
    expect(audienceDisplay(show, "brand")).toEqual({ text: null, hidden: true });
    expect(audienceDisplay(show, "owner")).toEqual({ text: "5k\u201325k", hidden: false });
    expect(audienceDisplay({ audience_size: 12000 }, "owner")).toEqual({
      text: "12K",
      hidden: false,
    });
    expect(audienceDisplay({ audience_size: 800 }, "owner")).toEqual({
      text: "800",
      hidden: false,
    });
  });

  it("formats a brand range only when the hook allows it", () => {
    expect(
      audienceDisplay(show, "brand", { claimed: true, ownerEntered: true, enabled: true })
    ).toEqual({ text: "5k\u201325k", hidden: false });
    expect(audienceDisplay({ audience_size: 12000 }, "brand", { enabled: true })).toEqual({
      text: null,
      hidden: true,
    });
  });

  it("hides impression totals for a brand", () => {
    expect(audienceTotalDisplay(70000, "brand")).toEqual({ text: null, hidden: true });
    expect(audienceTotalDisplay(70000, "owner")).toEqual({ text: "70K", hidden: false });
  });
});

describe("findAudienceLeaks", () => {
  it("walks nested values and ignores nulls and audience_unmeasured", () => {
    expect(
      findAudienceLeaks({
        audience_size: null,
        audience_unmeasured: true,
        results: [{ name: "Night Desk", audienceSize: 0, videoCount: 3 }],
        nested: { estimated_views: 10 },
      })
    ).toEqual(["results[0].audienceSize", "nested.estimated_views"]);
    expect(findAudienceLeaks([{ totalImpressions: null }])).toEqual([]);
  });

  it("lists every audience field key", () => {
    expect(AUDIENCE_FIELD_KEYS).toContain("audience_size");
    expect(AUDIENCE_FIELD_KEYS).toContain("totalImpressions");
    expect(AUDIENCE_FIELD_KEYS).not.toContain("videoCount");
  });
});

describe("redactGroupedSurfaceAudience", () => {
  it("nulls a brand surface and keeps the owner number", () => {
    const grouped = {
      "show-brand": [{ id: "s1", audience_size: 4000, price: 500 }],
      "show-owner": [{ id: "s2", audience_size: 8000, price: 700 }],
    };
    const out = redactGroupedSurfaceAudience(grouped, new Set(["show-owner"]));
    expect(out["show-brand"][0].audience_size).toBeNull();
    expect(out["show-brand"][0].price).toBe(500);
    expect(out["show-owner"][0]).toBe(grouped["show-owner"][0]);
    expect(out["show-owner"][0].audience_size).toBe(8000);
    expect(findAudienceLeaks(out["show-brand"])).toEqual([]);
  });
});
