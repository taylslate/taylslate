import { describe, expect, it } from "vitest";
import { LIVE_UPLOAD_RECENCY_DAYS, newestPublishedAt, passesLiveUploadRecency } from "./recency";

const NOW = new Date("2026-12-01T00:00:00.000Z");

describe("passesLiveUploadRecency", () => {
  it("keeps an upload inside 180 days and drops an older one", () => {
    expect(LIVE_UPLOAD_RECENCY_DAYS).toBe(180);
    expect(passesLiveUploadRecency("2026-06-04T00:00:00.000Z", NOW)).toBe(true);
    const edge = new Date(NOW.getTime() - 180 * 24 * 60 * 60 * 1000).toISOString();
    expect(passesLiveUploadRecency(edge, NOW)).toBe(true);
    const stale = new Date(NOW.getTime() - 180 * 24 * 60 * 60 * 1000 - 1).toISOString();
    expect(passesLiveUploadRecency(stale, NOW)).toBe(false);
    expect(passesLiveUploadRecency("2025-01-01T00:00:00.000Z", NOW)).toBe(false);
  });

  it("does not invent a drop when the date is missing", () => {
    expect(passesLiveUploadRecency(null, NOW)).toBe(true);
    expect(passesLiveUploadRecency("", NOW)).toBe(true);
    expect(passesLiveUploadRecency("not-a-date", NOW)).toBe(true);
  });
});

describe("newestPublishedAt", () => {
  it("returns the newest parseable timestamp", () => {
    expect(
      newestPublishedAt(["2026-01-01T00:00:00.000Z", "", "2026-11-01T00:00:00.000Z", "nope"])
    ).toBe("2026-11-01T00:00:00.000Z");
    expect(newestPublishedAt([null, ""])).toBeNull();
  });
});
