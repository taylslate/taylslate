import { describe, it, expect } from "vitest";

import { openCatalogRowToShow, persistPayloadForShow, youtubeChannelToShow } from "./format-discovered-show";
import type { YouTubeChannelDetails } from "@/lib/enrichment/youtube";

describe("openCatalogRowToShow", () => {
  it("builds an owned podcast with unknown audience and no owner email", () => {
    const show = openCatalogRowToShow({
      podcast_index_id: 42,
      title: "Health &amp; Cast",
      author: "Health House",
      categories: ["Health", "Fitness"],
      feed_url: "https://example.com/feed.xml",
      apple_id: "99",
      cadence_episodes_per_week: 6,
      audience_low: null,
      audience_high: null,
      owner_email: "owner@example.com",
    } as Parameters<typeof openCatalogRowToShow>[0] & { owner_email: string });
    expect(show.id).toBe("discovered-opencatalog-42");
    expect(show.platform).toBe("podcast");
    expect(show.name).toBe("Health & Cast");
    expect(show.categories).toEqual(["Health", "Fitness"]);
    expect(show.audience_interests).toEqual(["Health", "Fitness"]);
    expect(show.network).toBe("Health House");
    expect(show.rss_url).toBe("https://example.com/feed.xml");
    expect(show.apple_id).toBe("99");
    expect(show.audience_size).toBe(0);
    expect(show.contact).toEqual({ name: "", email: "", method: "email" });
    expect(show.demographics).toEqual({});
    expect(show.data_sources).toEqual(["open_catalog"]);
        expect(show.is_claimed).toBe(false);
    expect(show.is_verified).toBe(false);
    expect(show.episode_cadence).toBe("daily");
    expect(show.rate_card).toEqual({ midroll_cpm: 18, preroll_cpm: 12, postroll_cpm: 8 });
    const payload = persistPayloadForShow(show);
    const raw = JSON.stringify(payload);
    expect(raw).not.toContain("owner_email");
    expect(raw).not.toContain("owner@example.com");
    expect(payload.audience_size).toBe(0);
    expect(payload.data_sources).toEqual(["open_catalog"]);
    expect(payload.contact).toEqual({ name: "", email: "", method: "email" });
  });

  it("uses the midpoint only when both stored audience ends are positive", () => {
    const show = openCatalogRowToShow({
      podcast_index_id: 8,
      title: "Range Show",
      audience_low: 1000,
      audience_high: 3000,
      cadence_episodes_per_week: 0.2,
    });
    expect(show.audience_size).toBe(2000);
    expect(show.audience_low).toBe(1000);
    expect(show.audience_high).toBe(3000);
    expect(show.episode_cadence).toBe("biweekly");
    expect(openCatalogRowToShow({
      podcast_index_id: 9,
      title: "Weekly",
      cadence_episodes_per_week: null,
    }).episode_cadence).toBe("weekly");
    expect(openCatalogRowToShow({
      podcast_index_id: 10,
      title: "Multi",
      cadence_episodes_per_week: 2,
    }).episode_cadence).toBe("weekly");
  });
});

function youtubeChannel(
  overrides: Partial<YouTubeChannelDetails> = {}
): YouTubeChannelDetails {
  return {
    channelId: "UCfit",
    title: "Fit Lab",
    description: "Training",
    publishedAt: "2020-01-01T00:00:00Z",
    subscriberCount: 100000,
    videoCount: 40,
    totalViewCount: 1_000_000,
    topicCategories: [],
    ...overrides,
  };
}

describe("youtubeChannelToShow topics", () => {
  it("maps topic URLs and keywords onto the same fields a podcast uses for genres", () => {
    const show = youtubeChannelToShow(
      youtubeChannel({
        topicCategories: ["https://en.wikipedia.org/wiki/Physical_fitness", "Nutrition"],
        keywords: ["fitness", "Nutrition", "home workout"],
      })
    );
    expect(show.categories).toEqual([
      "Physical fitness",
      "Nutrition",
      "fitness",
      "home workout",
    ]);
    expect(show.audience_interests).toEqual(show.categories);
  });

  it("leaves categories empty when the channel has no topics and no keywords", () => {
    const show = youtubeChannelToShow(youtubeChannel());
    expect(show.categories).toEqual([]);
    expect(show.audience_interests).toEqual([]);
  });
});
