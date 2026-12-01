import { describe, expect, it } from "vitest";
import {
  cadenceFromEpisodesPerWeek,
  estimateAudienceRange,
  type AudienceCadence,
  type AudienceRange,
} from "./audience-range";

const CADENCES: AudienceCadence[] = ["daily", "multi_weekly", "weekly", "slower"];

function range(reviewCount: number, showAgeDays: number, cadence: AudienceCadence): AudienceRange {
  const value = estimateAudienceRange({ reviewCount, showAgeDays, cadence });
  if (!value) throw new Error("expected a range");
  return value;
}

describe("estimateAudienceRange", () => {
  it("returns null when any input is missing", () => {
    expect(estimateAudienceRange({ reviewCount: null, showAgeDays: 400, cadence: "weekly" })).toBeNull();
    expect(estimateAudienceRange({ reviewCount: 10, showAgeDays: null, cadence: "weekly" })).toBeNull();
    expect(estimateAudienceRange({ reviewCount: 10, showAgeDays: 400, cadence: null })).toBeNull();
  });

  it("returns null for zero, fractional, negative, and non-finite inputs", () => {
    expect(estimateAudienceRange({ reviewCount: 0, showAgeDays: 400, cadence: "weekly" })).toBeNull();
    expect(estimateAudienceRange({ reviewCount: 1.5, showAgeDays: 400, cadence: "weekly" })).toBeNull();
    expect(estimateAudienceRange({ reviewCount: -3, showAgeDays: 400, cadence: "weekly" })).toBeNull();
    expect(estimateAudienceRange({ reviewCount: Number.NaN, showAgeDays: 400, cadence: "weekly" })).toBeNull();
    expect(estimateAudienceRange({ reviewCount: Number.POSITIVE_INFINITY, showAgeDays: 400, cadence: "weekly" })).toBeNull();
    expect(estimateAudienceRange({ reviewCount: 10, showAgeDays: 0, cadence: "weekly" })).toBeNull();
    expect(estimateAudienceRange({ reviewCount: 10, showAgeDays: 0.5, cadence: "weekly" })).toBeNull();
    expect(estimateAudienceRange({ reviewCount: 10, showAgeDays: Number.NaN, cadence: "weekly" })).toBeNull();
    expect(estimateAudienceRange({ reviewCount: 10 ** 20, showAgeDays: 400, cadence: "weekly" })).toBeNull();
    expect(estimateAudienceRange({ reviewCount: 10_000_001, showAgeDays: 400, cadence: "weekly" })).toBeNull();
    expect(estimateAudienceRange({ reviewCount: 10_000_000, showAgeDays: 400, cadence: "weekly" })).not.toBeNull();
  });

  it("returns a coarse weekly range and high confidence for a mature show", () => {
    const value = range(100, 365.25, "weekly");
    expect(value).toEqual({ low: 4000, high: 40000, confidence: "high" });
  });

  it("adjusts a daily show down from the weekly band", () => {
    const daily = range(100, 365.25, "daily");
    const weekly = range(100, 365.25, "weekly");
    expect(daily).toEqual({ low: 500, high: 5800, confidence: "medium" });
    expect(daily.high).toBeLessThan(weekly.high);
    expect(daily.low).toBeLessThan(weekly.low);
  });

  it("places multi-weekly between daily and weekly", () => {
    const daily = range(100, 365.25, "daily");
    const multi = range(100, 365.25, "multi_weekly");
    const weekly = range(100, 365.25, "weekly");
    expect(multi).toEqual({ low: 1000, high: 14000, confidence: "medium" });
    expect(multi.high).toBeGreaterThan(daily.high);
    expect(multi.high).toBeLessThan(weekly.high);
  });

  it("does not inflate a slower show above the weekly band", () => {
    const slower = range(100, 365.25, "slower");
    const weekly = range(100, 365.25, "weekly");
    expect(slower.low).toBe(weekly.low);
    expect(slower.high).toBe(weekly.high);
    expect(slower.confidence).toBe("medium");
  });

  it("uses a low-confidence band for a young show with few reviews", () => {
    expect(range(5, 30, "weekly")).toEqual({ low: 800, high: 8000, confidence: "low" });
    expect(range(1, 1, "daily")).toEqual({ low: 0, high: 250, confidence: "low" });
  });

  it("keeps a real range across a grid of inputs", () => {
    for (const reviewCount of [1, 10, 25, 100, 1000]) {
      for (const showAgeDays of [1, 30, 180, 365, 2000]) {
        for (const cadence of CADENCES) {
          const value = range(reviewCount, showAgeDays, cadence);
          expect(Object.keys(value).sort()).toEqual(["confidence", "high", "low"]);
          expect(Number.isInteger(value.low)).toBe(true);
          expect(Number.isInteger(value.high)).toBe(true);
          expect(value.high).toBeGreaterThan(value.low);
          expect(value.low).toBeGreaterThanOrEqual(0);
          expect(["low", "medium", "high"]).toContain(value.confidence);
        }
      }
    }
  });

  it("is pure", () => {
    const input = { reviewCount: 40, showAgeDays: 500, cadence: "weekly" as const };
    expect(estimateAudienceRange(input)).toEqual(estimateAudienceRange(input));
  });
});

describe("cadenceFromEpisodesPerWeek", () => {
  it("maps publish rate onto the four labels", () => {
    expect(cadenceFromEpisodesPerWeek(null)).toBeNull();
    expect(cadenceFromEpisodesPerWeek(Number.NaN)).toBeNull();
    expect(cadenceFromEpisodesPerWeek(-1)).toBeNull();
    expect(cadenceFromEpisodesPerWeek(0)).toBe("slower");
    expect(cadenceFromEpisodesPerWeek(0.5)).toBe("slower");
    expect(cadenceFromEpisodesPerWeek(0.74)).toBe("slower");
    expect(cadenceFromEpisodesPerWeek(0.75)).toBe("weekly");
    expect(cadenceFromEpisodesPerWeek(1)).toBe("weekly");
    expect(cadenceFromEpisodesPerWeek(1.99)).toBe("weekly");
    expect(cadenceFromEpisodesPerWeek(2)).toBe("multi_weekly");
    expect(cadenceFromEpisodesPerWeek(4.9)).toBe("multi_weekly");
    expect(cadenceFromEpisodesPerWeek(5)).toBe("daily");
    expect(cadenceFromEpisodesPerWeek(7)).toBe("daily");
  });
});
