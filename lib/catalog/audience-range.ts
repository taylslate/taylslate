// Per-episode audience as a range. Never a single number.
// Reviews are a sparse lifetime signal. The band is wide on purpose.
// Daily and multi-weekly shows are divided down so the same review
// count does not make them look bigger than a weekly show.
// Slower shows stay on the weekly divisor so this does not inflate them.
// Null when a required input is missing or not usable.
// This module is not wired into the UI or into pricing.
// A stored range is formatted by formatAudienceRange. That helper does
// not call estimateAudienceRange.

export const AUDIENCE_WEEKLY_LOW = 40;
export const AUDIENCE_WEEKLY_HIGH = 400;
export const AUDIENCE_MIN_AGE_DAYS = 1;
export const AUDIENCE_MIN_AGE_YEARS = 0.25;
export const AUDIENCE_YEAR_DAYS = 365.25;
export const AUDIENCE_MAX_REVIEW_COUNT = 10_000_000;

export const CADENCE_DIVISOR = {
  daily: 7,
  multi_weekly: 3,
  weekly: 1,
  slower: 1,
} as const;

export type AudienceCadence = keyof typeof CADENCE_DIVISOR;
export type AudienceConfidence = "low" | "medium" | "high";

export interface AudienceRangeInput {
  reviewCount: number | null;
  showAgeDays: number | null;
  cadence: AudienceCadence | null;
}

export interface AudienceRange {
  low: number;
  high: number;
  confidence: AudienceConfidence;
}

export function cadenceFromEpisodesPerWeek(episodesPerWeek: number | null): AudienceCadence | null {
  if (episodesPerWeek == null || !Number.isFinite(episodesPerWeek) || episodesPerWeek < 0) return null;
  if (episodesPerWeek >= 5) return "daily";
  if (episodesPerWeek >= 2) return "multi_weekly";
  if (episodesPerWeek >= 0.75) return "weekly";
  return "slower";
}

function stepFor(rawHigh: number): number {
  if (rawHigh < 1000) return 50;
  if (rawHigh < 10_000) return 100;
  if (rawHigh < 100_000) return 1000;
  return 5000;
}

function confidenceFor(reviewCount: number, showAgeDays: number, cadence: AudienceCadence): AudienceConfidence {
  if (reviewCount >= 100 && showAgeDays >= 365 && cadence === "weekly") return "high";
  if (reviewCount >= 25 && showAgeDays >= 180) return "medium";
  return "low";
}

export function estimateAudienceRange(input: AudienceRangeInput): AudienceRange | null {
  const { reviewCount, showAgeDays, cadence } = input;
  if (reviewCount == null || showAgeDays == null || cadence == null) return null;
  if (!Number.isInteger(reviewCount) || reviewCount < 1 || reviewCount > AUDIENCE_MAX_REVIEW_COUNT) return null;
  if (!Number.isFinite(showAgeDays) || showAgeDays < AUDIENCE_MIN_AGE_DAYS) return null;
  const divisor = CADENCE_DIVISOR[cadence];
  if (!divisor) return null;

  const ageYears = Math.max(showAgeDays / AUDIENCE_YEAR_DAYS, AUDIENCE_MIN_AGE_YEARS);
  const reviewsPerYear = reviewCount / ageYears;
  const rawLow = (reviewsPerYear * AUDIENCE_WEEKLY_LOW) / divisor;
  const rawHigh = (reviewsPerYear * AUDIENCE_WEEKLY_HIGH) / divisor;
  if (!Number.isFinite(rawLow) || !Number.isFinite(rawHigh) || rawHigh <= 0) return null;

  const step = stepFor(rawHigh);
  const low = Math.floor(rawLow / step) * step;
  let high = Math.ceil(rawHigh / step) * step;
  if (high <= low) high = low + step;
  if (!Number.isFinite(low) || !Number.isFinite(high)) return null;

  return {
    low,
    high,
    confidence: confidenceFor(reviewCount, showAgeDays, cadence),
  };
}
