import { describe, it, expect } from "vitest";

import { clearLivePodscanCache, peekLiveAudience } from "@/lib/podscan/live";
import { persistPayloadForShow } from "./podscan-persist";
import {
  openCatalogRowToShow,
  podscanPodcastToShow,
  podscanDemographicsToShowDemographics,
  youtubeChannelToShow,
} from "./format-discovered-show";
import type { YouTubeChannelDetails } from "@/lib/enrichment/youtube";
import type { PodscanDemographics, PodscanPodcast } from "@/lib/enrichment/podscan";

function makePodcast(overrides: Partial<PodscanPodcast> = {}): PodscanPodcast {
  return {
    podcast_id: "pd_abc123",
    podcast_name: "Recovery Lab",
    podcast_description: "A show about recovery",
    reach: { audience_size: 50000 },
    ...overrides,
  };
}

describe("podscanPodcastToShow", () => {
  it("carries podscan_id onto the Show (not just the temp id)", () => {
    const show = podscanPodcastToShow(makePodcast());
    expect(show.podscan_id).toBe("pd_abc123");
    expect(show.id).toBe("discovered-podscan-pd_abc123");
  });
});

describe("openCatalogRowToShow", () => {
  it("builds an owned podcast with unknown audience and no owner email", () => {
    clearLivePodscanCache();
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
    expect(show.podscan_id).toBeUndefined();
    expect(show.is_claimed).toBe(false);
    expect(show.is_verified).toBe(false);
    expect(show.episode_cadence).toBe("daily");
    expect(show.rate_card).toEqual({ midroll_cpm: 18, preroll_cpm: 12, postroll_cpm: 8 });
    expect(peekLiveAudience("pd_42")).toBeNull();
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

describe("podscanDemographicsToShowDemographics", () => {
  it("maps the 7 Podscan age buckets onto 5: drops 0-18, folds 55-64 + 65+ into age_55_plus", () => {
    const demo = podscanDemographicsToShowDemographics({
      age_distribution: [
        { age: "0-18", percentage: 4 },
        { age: "18-24", percentage: 10 },
        { age: "25-34", percentage: 30 },
        { age: "35-44", percentage: 26 },
        { age: "45-54", percentage: 15 },
        { age: "55-64", percentage: 10 },
        { age: "65+", percentage: 5 },
      ],
    });
    expect(demo).toMatchObject({
      age_18_24: 10,
      age_25_34: 30,
      age_35_44: 26,
      age_45_54: 15,
      age_55_plus: 15, // 10 + 5
    });
    expect("age_0_18" in demo).toBe(false);
  });

  it("prefers real age_gender_distribution sums over the categorical skew", () => {
    const demo = podscanDemographicsToShowDemographics({
      gender_skew: "heavily_male", // would anchor 85/15 — must be ignored
      age_gender_distribution: [
        { age: "25-34", gender: "male", percentage: 30 },
        { age: "35-44", gender: "male", percentage: 25 },
        { age: "25-34", gender: "female", percentage: 28 },
        { age: "35-44", gender: "female", percentage: 17 },
      ],
    });
    expect(demo.male).toBe(55);
    expect(demo.female).toBe(45);
  });

  it.each([
    ["heavily_male", 85, 15],
    ["mostly_male", 70, 30],
    ["leaning_male", 60, 40],
    ["balanced", 50, 50],
    ["diverse", 50, 50],
    ["mixed", 50, 50],
    ["leaning_female", 40, 60],
    ["mostly_female", 30, 70],
    ["heavily_female", 15, 85],
  ])("falls back to gender_skew %s → male %d / female %d", (skew, male, female) => {
    const demo = podscanDemographicsToShowDemographics({ gender_skew: skew });
    expect(demo.male).toBe(male);
    expect(demo.female).toBe(female);
  });

  it("unknown gender_skew leaves male/female unset", () => {
    const demo = podscanDemographicsToShowDemographics({
      gender_skew: "something_new",
    });
    expect(demo.male).toBeUndefined();
    expect(demo.female).toBeUndefined();
  });

  it("null/absent sections produce an empty object (scorer degrades honestly)", () => {
    expect(
      podscanDemographicsToShowDemographics({
        age_distribution: null,
        age_gender_distribution: null,
        gender_skew: null,
      })
    ).toEqual({});
    expect(podscanDemographicsToShowDemographics({} as PodscanDemographics)).toEqual({});
  });

  it("skips malformed entries (missing percentage / unknown bucket) without throwing", () => {
    const demo = podscanDemographicsToShowDemographics({
      age_distribution: [
        { age: "25-34", percentage: 40 },
        { age: "18ish", percentage: 10 }, // unknown bucket
        { age: "35-44" } as unknown as { age: string; percentage: number },
      ],
    });
    expect(demo).toEqual({ age_25_34: 40 });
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
    const podcast = podscanPodcastToShow({
      podcast_id: "pd_fit",
      podcast_name: "Fit Pod",
      podcast_categories: ["Physical fitness", "Nutrition", "fitness", "home workout"],
    });
    expect(show.categories).toEqual([
      "Physical fitness",
      "Nutrition",
      "fitness",
      "home workout",
    ]);
    expect(show.audience_interests).toEqual(show.categories);
    expect(show.categories).toEqual(podcast.categories);
    expect(show.audience_interests).toEqual(podcast.audience_interests);
  });

  it("leaves categories empty when the channel has no topics and no keywords", () => {
    const show = youtubeChannelToShow(youtubeChannel());
    expect(show.categories).toEqual([]);
    expect(show.audience_interests).toEqual([]);
  });
});
