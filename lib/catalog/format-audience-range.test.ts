import { describe, expect, it } from "vitest";
import {
  audienceRangeColumns,
  audienceRangeProps,
  formatAudienceRange,
  formatAudienceRangeOr,
  formatCompactAudience,
} from "./format-audience-range";

describe("formatAudienceRange", () => {
  it("formats a valid positive range with compact numbers", () => {
    expect(formatAudienceRange(5_000, 25_000)).toBe("5k\u201325k");
    expect(formatAudienceRange(1_500, 8_000)).toBe("1.5k\u20138k");
    expect(formatAudienceRange(100_000, 1_500_000)).toBe("100k\u20131.5m");
    expect(formatAudienceRange(800, 2_500)).toBe("800\u20132.5k");
  });

  it("shows one value when the ends are equal", () => {
    expect(formatAudienceRange(5_000, 5_000)).toBe("5k");
    expect(formatAudienceRange(800, 800)).toBe("800");
    expect(formatAudienceRange(1_500_000, 1_500_000)).toBe("1.5m");
  });

  it("formats a single-sided range", () => {
    expect(formatAudienceRange(10_000, null)).toBe("10k+");
    expect(formatAudienceRange(10_000, undefined)).toBe("10k+");
    expect(formatAudienceRange(null, 25_000)).toBe("\u226425k");
    expect(formatAudienceRange(undefined, 1_500)).toBe("\u22641.5k");
  });

  it("orders a reversed pair as a low-to-high range", () => {
    expect(formatAudienceRange(25_000, 5_000)).toBe("5k\u201325k");
  });

  it("returns null when both ends are null", () => {
    expect(formatAudienceRange(null, null)).toBeNull();
    expect(formatAudienceRange(undefined, undefined)).toBeNull();
  });

  it("returns null for invalid, zero, and negative values", () => {
    expect(formatAudienceRange(0, 0)).toBeNull();
    expect(formatAudienceRange(-5_000, -1)).toBeNull();
    expect(formatAudienceRange(Number.NaN, Number.POSITIVE_INFINITY)).toBeNull();
    expect(formatAudienceRange("5000", "25000")).toBeNull();
    expect(formatAudienceRange(Number.NaN, null)).toBeNull();
  });

  it("drops an invalid end and keeps the usable side", () => {
    expect(formatAudienceRange(-1, 25_000)).toBe("\u226425k");
    expect(formatAudienceRange(10_000, 0)).toBe("10k+");
    expect(formatAudienceRange(10_000, Number.NaN)).toBe("10k+");
  });
});

describe("formatAudienceRangeOr", () => {
  it("uses the range when both ends are present", () => {
    expect(formatAudienceRangeOr(5_000, 25_000, "Unknown")).toBe("5k\u201325k");
    expect(formatAudienceRangeOr(5_000, 25_000, "100K")).toBe("5k\u201325k");
  });

  it("falls back when both ends are null", () => {
    expect(formatAudienceRangeOr(null, null, "Unknown")).toBe("Unknown");
    expect(formatAudienceRangeOr(null, null, "12,400")).toBe("12,400");
    expect(formatAudienceRangeOr(undefined, undefined, "100K")).toBe("100K");
  });

  it("falls back for a single-sided range only when that side is unusable", () => {
    expect(formatAudienceRangeOr(10_000, null, "Unknown")).toBe("10k+");
    expect(formatAudienceRangeOr(null, 25_000, "100K")).toBe("\u226425k");
    expect(formatAudienceRangeOr(5_000, 5_000, "Unknown")).toBe("5k");
  });

  it("falls back for invalid and negative values", () => {
    expect(formatAudienceRangeOr(-10, -1, "Unknown")).toBe("Unknown");
    expect(formatAudienceRangeOr(0, Number.NaN, "40K")).toBe("40K");
    expect(formatAudienceRangeOr("5k", "25k", "12,400")).toBe("12,400");
  });
});

describe("formatCompactAudience", () => {
  it("uses k and m without a trailing .0", () => {
    expect(formatCompactAudience(999)).toBe("999");
    expect(formatCompactAudience(1_000)).toBe("1k");
    expect(formatCompactAudience(10_000)).toBe("10k");
    expect(formatCompactAudience(1_000_000)).toBe("1m");
    expect(formatCompactAudience(12_500_000)).toBe("12.5m");
  });
});

describe("audienceRangeProps", () => {
  it("copies positive bounds and drops null, negative, and missing ends", () => {
    expect(audienceRangeProps({ audience_low: 5_000, audience_high: 25_000 })).toEqual({
      audienceLow: 5_000,
      audienceHigh: 25_000,
    });
    expect(audienceRangeProps({ audienceLow: 10_000, audienceHigh: null })).toEqual({
      audienceLow: 10_000,
    });
    expect(audienceRangeProps({ audience_low: null, audience_high: null })).toEqual({});
    expect(audienceRangeProps({ audience_low: -1, audience_high: 0 })).toEqual({});
    expect(audienceRangeProps(null)).toEqual({});
  });

  it("maps usable bounds back to show columns", () => {
    expect(audienceRangeColumns({ audienceLow: 5_000, audienceHigh: 25_000 })).toEqual({
      audience_low: 5_000,
      audience_high: 25_000,
    });
    expect(audienceRangeColumns({ audience_low: null, audience_high: 25_000 })).toEqual({
      audience_high: 25_000,
    });
  });
});
