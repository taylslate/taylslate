import { describe, expect, it } from "vitest";
import {
  AUTH_REVERIFY_MS,
  LIVE_CACHE_MAX_MS,
  REVOCATION_DELETE_MS,
  bulkDiscoveryEnabled,
  clampLiveTtl,
  emailCaptureEnabled,
  holdNonAuthorizedChannel,
  needsReverify,
  revocationDue,
  type ChannelStatFields,
} from "./policy";

function fields(overrides: Partial<ChannelStatFields> = {}): ChannelStatFields {
  return {
    subscriber_count: 10,
    video_count: 4,
    total_view_count: 100,
    avg_recent_views: 25,
    avg_views_method: "recent",
    topic_categories: ["Health"],
    keywords: ["run"],
    niche_tags: ["Health & Wellness"],
    niche_tags_version: 1,
    tagged_at: "2026-01-01T00:00:00.000Z",
    stats_refreshed_at: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("youtube policy flags", () => {
  it("keeps bulk discovery and email capture off unless the flag is 1 or true", () => {
    expect(bulkDiscoveryEnabled({})).toBe(false);
    expect(bulkDiscoveryEnabled({ YOUTUBE_BULK_DISCOVERY: "0" })).toBe(false);
    expect(bulkDiscoveryEnabled({ YOUTUBE_BULK_DISCOVERY: "yes" })).toBe(false);
    expect(bulkDiscoveryEnabled({ YOUTUBE_BULK_DISCOVERY: "1" })).toBe(true);
    expect(bulkDiscoveryEnabled({ YOUTUBE_BULK_DISCOVERY: "true" })).toBe(true);
    expect(emailCaptureEnabled({})).toBe(false);
    expect(emailCaptureEnabled({ YOUTUBE_EMAIL_CAPTURE: "1" })).toBe(true);
  });

  it("caps a live cache at 24 hours", () => {
    expect(clampLiveTtl(undefined)).toBe(LIVE_CACHE_MAX_MS);
    expect(clampLiveTtl(60_000)).toBe(60_000);
    expect(clampLiveTtl(LIVE_CACHE_MAX_MS + 1)).toBe(LIVE_CACHE_MAX_MS);
  });
});

describe("non-authorized writes", () => {
  it("drops new statistics and API-text tags", () => {
    const stored = holdNonAuthorizedChannel(fields(), null);
    expect(stored.subscriber_count).toBeNull();
    expect(stored.video_count).toBeNull();
    expect(stored.total_view_count).toBeNull();
    expect(stored.avg_recent_views).toBeNull();
    expect(stored.avg_views_method).toBeNull();
    expect(stored.topic_categories).toEqual([]);
    expect(stored.keywords).toEqual([]);
    expect(stored.niche_tags).toEqual([]);
  });

  it("keeps statistics already stored on an existing row", () => {
    const existing = fields({ subscriber_count: 3, avg_recent_views: 8, avg_views_method: "estimated" });
    const stored = holdNonAuthorizedChannel(fields({ subscriber_count: 99, avg_recent_views: 1000 }), existing);
    expect(stored.subscriber_count).toBe(3);
    expect(stored.avg_recent_views).toBe(8);
    expect(stored.avg_views_method).toBe("estimated");
    expect(stored.niche_tags).toEqual(existing.niche_tags);
    expect(stored.stats_refreshed_at).toBe(existing.stats_refreshed_at);
  });

  it("moves the refresh stamp only when the row has no leftover API stats or tags", () => {
    const empty = fields({
      subscriber_count: null,
      video_count: null,
      total_view_count: null,
      avg_recent_views: null,
      avg_views_method: null,
      topic_categories: [],
      keywords: [],
      niche_tags: [],
      stats_refreshed_at: "2026-01-01T00:00:00.000Z",
    });
    const next = fields({
      subscriber_count: 9,
      stats_refreshed_at: "2026-11-30T00:00:00.000Z",
    });
    expect(holdNonAuthorizedChannel(next, empty).stats_refreshed_at).toBe("2026-11-30T00:00:00.000Z");
    expect(holdNonAuthorizedChannel(next, fields()).stats_refreshed_at).toBe("2026-01-01T00:00:00.000Z");
  });
});

describe("authorization windows", () => {
  const now = new Date("2026-11-30T00:00:00.000Z");

  it("re-verifies at 30 days and deletes authorized data at 7 days", () => {
    expect(AUTH_REVERIFY_MS).toBe(30 * 24 * 60 * 60 * 1000);
    expect(REVOCATION_DELETE_MS).toBe(7 * 24 * 60 * 60 * 1000);
    expect(needsReverify(null, now)).toBe(true);
    expect(needsReverify(new Date(now.getTime() - AUTH_REVERIFY_MS + 1000).toISOString(), now)).toBe(false);
    expect(needsReverify(new Date(now.getTime() - AUTH_REVERIFY_MS).toISOString(), now)).toBe(true);
    expect(revocationDue(null, now)).toBe(false);
    expect(revocationDue(new Date(now.getTime() - REVOCATION_DELETE_MS + 1000).toISOString(), now)).toBe(false);
    expect(revocationDue(new Date(now.getTime() - REVOCATION_DELETE_MS).toISOString(), now)).toBe(true);
  });
});
