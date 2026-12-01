import { describe, expect, it } from "vitest";
import type { AppleRecord, RssRecord } from "./checkpoint";
import { emptyShow } from "./filter";
import { catalogRow, OPEN_CATALOG_SOURCE } from "./rows";

const SHOW = emptyShow({
  id: 7,
  title: "  Hello \u0000World ",
  author: "",
  newestItemPubdate: 1_764_460_800,
  oldestItemPubdate: 1_700_000_000,
  itunesId: 99,
  feedUrl: "https://user:secret@shows.example/feed.xml",
  categories: ["Society", ""],
});

describe("catalogRow", () => {
  it("leaves the audience range empty and stores a normalized owner email", () => {
    const rss: RssRecord = {
      id: 7,
      ownerEmail: "Owner@Show.Example",
      episodesPerWeek: 1.011,
      recentEpisodes: [{ title: "Ep", description: "Hi", publishedAt: null }],
      fetchedAt: "2026-11-30T00:00:00.000Z",
      ok: true,
    };
    const apple: AppleRecord = {
      id: 7,
      feedUrl: "https://cdn.example/feed.xml",
      fetchedAt: "2026-11-30T00:00:00.000Z",
    };
    const row = catalogRow(SHOW, rss, apple, "2026-11-30T00:00:00.000Z");
    expect(row.title).toBe("Hello World");
    expect(row.author).toBeNull();
    expect(row.feed_url).toBeNull();
    expect(row.owner_email).toBe("owner@show.example");
    expect(row.apple_id).toBe("99");
    expect(row.apple_feed_url).toBe("https://cdn.example/feed.xml");
    expect(row.cadence_episodes_per_week).toBe(1.01);
    expect(row.audience_low).toBeNull();
    expect(row.audience_high).toBeNull();
    expect(row.audience_confidence).toBeNull();
    expect(row.source).toBe(OPEN_CATALOG_SOURCE);
    expect(row).not.toHaveProperty("userRatingCount");
  });

  it("does not copy enrichment from a failed feed fetch", () => {
    const rss: RssRecord = {
      id: 7,
      ownerEmail: "owner@show.example",
      episodesPerWeek: 2,
      recentEpisodes: [],
      fetchedAt: "2026-11-30T00:00:00.000Z",
      ok: false,
    };
    const row = catalogRow(SHOW, rss, undefined, "2026-11-30T00:00:00.000Z");
    expect(row.owner_email).toBeNull();
    expect(row.recent_episodes).toBeNull();
    expect(row.cadence_episodes_per_week).toBeNull();
    expect(row.rss_fetched_at).toBe("2026-11-30T00:00:00.000Z");
  });
});
