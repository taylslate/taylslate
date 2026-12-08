import { describe, expect, it, vi } from "vitest";
import type { YouTubeChannelDetails } from "@/lib/enrichment/youtube";
import {
  createMemoryYoutubeStore,
  draftToRecord,
  orderChannelRows,
  persistChannel,
  pickUniqueShowId,
  uploadsStatsAffordable,
  UPLOADS_STATS_UNITS,
  YOUTUBE_LIBRARY_PULL_BUDGET,
  type ChannelDraft,
} from "./store";

const CHANNEL = "UCabcdefghijklmnopqrstuv";

function details(overrides: Partial<YouTubeChannelDetails> = {}): YouTubeChannelDetails {
  return {
    channelId: CHANNEL,
    title: "Huberman Lab",
    description: "The channel for your training and your health",
    publishedAt: "2020-01-01T00:00:00Z",
    subscriberCount: 100000,
    videoCount: 40,
    totalViewCount: 2_000_000,
    topicCategories: ["Physical fitness"],
    keywords: ["workout"],
    country: "US",
    defaultLanguage: "en",
    customUrl: "@HubermanLab",
    ...overrides,
  };
}

function draft(overrides: Partial<ChannelDraft> = {}): ChannelDraft {
  return {
    details: details(),
    passedMarketFilter: true,
    brandFlag: null,
    source: "category",
    sourceQuery: "fitness coach",
    now: "2026-10-26T00:00:00.000Z",
    ...overrides,
  };
}

describe("unique show linking", () => {
  it("links one show and leaves zero or many matches empty", () => {
    const only = pickUniqueShowId(CHANNEL, "@HubermanLab", [
      { id: "show-1", platform: "youtube", youtube_channel_id: CHANNEL, surfaces: null },
    ]);
    expect(only).toBe("show-1");

    const podcast = pickUniqueShowId(CHANNEL, "@HubermanLab", [
      {
        id: "pod-1",
        platform: "podcast",
        youtube_channel_id: null,
        surfaces: { youtube: { links: { channel: "https://www.youtube.com/@HubermanLab" } } },
      },
    ]);
    expect(podcast).toBe("pod-1");

    const sameShowTwice = pickUniqueShowId(CHANNEL, "@HubermanLab", [
      {
        id: "pod-1",
        platform: "podcast",
        youtube_channel_id: CHANNEL,
        surfaces: { youtube: { links: { channel: `https://www.youtube.com/channel/${CHANNEL}` } } },
      },
    ]);
    expect(sameShowTwice).toBe("pod-1");

    expect(pickUniqueShowId(CHANNEL, "@HubermanLab", [])).toBeNull();
    expect(
      pickUniqueShowId(CHANNEL, "@HubermanLab", [
        { id: "a", platform: "youtube", youtube_channel_id: CHANNEL, surfaces: null },
        { id: "b", platform: "youtube", youtube_channel_id: CHANNEL, surfaces: null },
      ])
    ).toBeNull();
    expect(
      pickUniqueShowId(CHANNEL, "@HubermanLab", [
        {
          id: "other",
          platform: "podcast",
          youtube_channel_id: null,
          surfaces: { youtube: { links: { channel: "https://www.youtube.com/@SomeoneElse" } } },
        },
      ])
    ).toBeNull();
  });

  it("stores the link from the show list and does not create a show", async () => {
    const store = createMemoryYoutubeStore([
      { id: "show-1", platform: "youtube", youtube_channel_id: CHANNEL, surfaces: null },
    ]);
    const record = draftToRecord(null, draft(), await store.uniqueShowId(CHANNEL, "@HubermanLab"));
    await store.saveChannel(record);
    expect(store.channels.get(CHANNEL)?.show_id).toBe("show-1");
    expect(store.shows).toHaveLength(1);
    expect(store.channels.get(CHANNEL)?.niche_tags).toEqual([]);
    expect(store.channels.get(CHANNEL)?.subscriber_count).toBeNull();
    expect(store.channels.get(CHANNEL)?.passed_market_filter).toBe(true);
  });

  it("clears niche tags and made_for_kids when nulling a stale show-linked row", async () => {
    const store = createMemoryYoutubeStore();
    const saved = draftToRecord(null, draft({ authorized: true }), "show-1");
    saved.niche_tags = ["Health & Wellness"];
    saved.niche_tags_version = 1;
    saved.tagged_at = "2026-10-01T00:00:00.000Z";
    saved.made_for_kids = true;
    saved.show_id = "show-1";
    await store.saveChannel(saved);
    await store.nullStaleYoutubeFields(CHANNEL);
    const row = store.channels.get(CHANNEL);
    expect(row?.show_id).toBe("show-1");
    expect(row?.title).toBeNull();
    expect(row?.topic_categories).toEqual([]);
    expect(row?.keywords).toEqual([]);
    expect(row?.niche_tags).toEqual([]);
    expect(row?.niche_tags_version).toBe(0);
    expect(row?.tagged_at).toBeNull();
    expect(row?.made_for_kids).toBeNull();
  });
});

describe("avg views method", () => {
  it("does not store statistics or API-text tags for an unconnected channel", () => {
    const stored = draftToRecord(null, draft({ averageViews: 12000, viewsMethod: "recent" }), null);
    expect(stored.subscriber_count).toBeNull();
    expect(stored.video_count).toBeNull();
    expect(stored.total_view_count).toBeNull();
    expect(stored.avg_recent_views).toBeNull();
    expect(stored.avg_views_method).toBeNull();
    expect(stored.topic_categories).toEqual([]);
    expect(stored.keywords).toEqual([]);
    expect(stored.niche_tags).toEqual([]);
    expect(stored.channel_id).toBe(CHANNEL);
    expect(stored.brand_flag).toBeNull();
  });

  it("keeps an existing unconnected row's statistics instead of writing new ones", () => {
    const prior = draftToRecord(null, draft({ authorized: true, averageViews: 12000, viewsMethod: "recent" }), null);
    const next = draftToRecord(
      prior,
      draft({ averageViews: 9000, viewsMethod: "recent", now: "2026-11-01T00:00:00.000Z" }),
      null
    );
    expect(next.avg_recent_views).toBe(12000);
    expect(next.avg_views_method).toBe("recent");
    expect(next.subscriber_count).toBe(prior.subscriber_count);
    expect(next.niche_tags).toEqual(prior.niche_tags);
    expect(next.stats_refreshed_at).toBe(prior.stats_refreshed_at);
  });

  it("records recent for an authorized playlist measurement and estimated for the fallback", () => {
    expect(UPLOADS_STATS_UNITS).toBe(2);
    expect(YOUTUBE_LIBRARY_PULL_BUDGET).toBe(8000);
    expect(uploadsStatsAffordable(7998, 8000)).toBe(true);
    expect(uploadsStatsAffordable(7999, 8000)).toBe(false);

    const measured = draftToRecord(null, draft({ authorized: true, averageViews: 12000, viewsMethod: "recent" }), null);
    expect(measured.avg_views_method).toBe("recent");
    expect(measured.avg_recent_views).toBe(12000);

    const fallback = draftToRecord(null, draft({ authorized: true, viewsMethod: "estimated" }), null);
    expect(fallback.avg_views_method).toBe("estimated");
    expect(fallback.avg_recent_views).toBe(50000);

    const untouched = draftToRecord(null, draft({ authorized: true }), null);
    expect(untouched.avg_views_method).toBe("estimated");
    expect(untouched.avg_recent_views).toBe(50000);

    const emptyRead = draftToRecord(null, draft({ authorized: true, averageViews: 0, viewsMethod: "recent" }), null);
    expect(emptyRead.avg_views_method).toBe("estimated");
    expect(emptyRead.avg_recent_views).toBe(50000);
    expect(emptyRead.avg_recent_views).not.toBe(0);

    const aboveTotal = draftToRecord(
      null,
      draft({ authorized: true, averageViews: 9_000_000, viewsMethod: "recent" }),
      null
    );
    expect(aboveTotal.avg_views_method).toBe("estimated");
    expect(aboveTotal.avg_recent_views).toBe(50000);
    expect(aboveTotal.avg_recent_views).not.toBe(9_000_000);
  });

  it("keeps a recent measurement when the uploads read did not finish", () => {
    const prior = draftToRecord(null, draft({ authorized: true, averageViews: 12_000, viewsMethod: "recent" }), null);
    prior.stats_refreshed_at = "2026-08-01T00:00:00.000Z";
    const next = draftToRecord(
      prior,
      draft({
        authorized: true,
        viewsMethod: "estimated",
        keepExistingStats: true,
        now: "2026-10-26T00:00:00.000Z",
      }),
      null
    );
    expect(next.title).toBe("Huberman Lab");
    expect(next.avg_views_method).toBe("recent");
    expect(next.avg_recent_views).toBe(12_000);
    expect(next.stats_refreshed_at).toBe("2026-08-01T00:00:00.000Z");
    expect(next.updated_at).toBe("2026-10-26T00:00:00.000Z");
  });
});

describe("bulk channel reads", () => {
  it("returns existing rows in input order and skips the extra read when the row is passed", async () => {
    const store = createMemoryYoutubeStore();
    const first = draftToRecord(null, draft({ details: details({ channelId: "UC11111111111111111111" }) }), null);
    const second = draftToRecord(
      null,
      draft({ details: details({ channelId: "UC22222222222222222222" }), now: "2026-10-27T00:00:00.000Z" }),
      null
    );
    await store.saveChannel(first);
    await store.saveChannel(second);

    const rows = await store.getChannels([
      "UC22222222222222222222",
      "missing",
      "UC11111111111111111111",
      "UC22222222222222222222",
    ]);
    expect(rows.map((row) => row.channel_id)).toEqual(["UC22222222222222222222", "UC11111111111111111111"]);

    const load = vi.fn(async () => first);
    const write = vi.fn(async () => {});
    await persistChannel(second, first, load, write);
    expect(load).not.toHaveBeenCalled();
    expect(write).toHaveBeenCalledOnce();

    await persistChannel(second, undefined, load, write);
    expect(load).toHaveBeenCalledOnce();

    await store.saveChannel({ ...second, title: "Updated" }, second);
    expect(store.channels.get(second.channel_id)?.title).toBe("Updated");
    expect(orderChannelRows(["missing"], [])).toEqual([]);
  });
});

describe("queue dedupe", () => {
  it("inserts one row per kind and value", async () => {
    const store = createMemoryYoutubeStore();
    const first = await store.enqueue([
      { kind: "category_query", value: "health tips" },
      { kind: "category_query", value: "health tips" },
      { kind: "seed_channel", value: "https://www.youtube.com/@HubermanLab" },
    ]);
    const second = await store.enqueue([
      { kind: "category_query", value: "health tips" },
      { kind: "seed_channel", value: "https://www.youtube.com/@HubermanLab" },
    ]);
    expect(first).toBe(2);
    expect(second).toBe(0);
    expect(store.queue).toHaveLength(2);
  });
});
