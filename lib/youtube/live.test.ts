import { afterEach, describe, expect, it, vi } from "vitest";
import { YOUTUBE_IDS_PER_CALL } from "@/lib/enrichment/youtube";
import { clearLiveChannelCache, fetchLiveChannelDescription, fetchLiveChannelStats, liveCacheSize } from "./live";
import { LIVE_CACHE_MAX_MS } from "./policy";

const KEY = "test-key";

function channel(id: string, stats: { subscriberCount?: string; videoCount?: string; viewCount?: string } = {}) {
  return {
    id,
    statistics: {
      subscriberCount: stats.subscriberCount,
      videoCount: stats.videoCount,
      viewCount: stats.viewCount,
    },
  };
}

function idFor(n: number): string {
  return `UC${n.toString(36).padStart(22, "a")}`;
}

afterEach(() => {
  clearLiveChannelCache();
  vi.unstubAllGlobals();
});

describe("fetchLiveChannelStats", () => {
  it("returns API counts unchanged, batches 50 ids, and caches in memory for at most 24 hours", async () => {
    const calls: string[] = [];
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      expect(url.searchParams.get("part")).toBe("snippet,statistics");
      calls.push(url.searchParams.get("id") ?? "");
      const ids = (url.searchParams.get("id") ?? "").split(",");
      return new Response(JSON.stringify({ items: ids.map((id) => channel(id, { subscriberCount: "12000", videoCount: "40", viewCount: "2000000" })) }), {
        status: 200,
      });
    });
    const quota = { day: "2026-11-30", commit: vi.fn(async () => ({ accepted: 1 })) };
    const ids = Array.from({ length: YOUTUBE_IDS_PER_CALL + 1 }, (_, index) => idFor(index + 1));
    const first = await fetchLiveChannelStats(ids, {
      apiKey: KEY,
      fetchImpl: fetchImpl as typeof fetch,
      quota,
      clock: () => 1_000,
      ttlMs: LIVE_CACHE_MAX_MS + 5_000,
    });
    expect(first.meta.units).toBe(2);
    expect(first.meta.cacheHits).toBe(0);
    expect(quota.commit).toHaveBeenCalledTimes(2);
    expect(calls).toHaveLength(2);
    expect(calls[0].split(",")).toHaveLength(50);
    expect(first.stats.get(ids[0])).toEqual({
      channelId: ids[0],
      subscriberCount: 12000,
      videoCount: 40,
      viewCount: 2000000,
      hiddenSubscriberCount: false,
      country: null,
      defaultLanguage: null,
      title: null,
      description: null,
    });
    expect(first.stats.get(ids[0])?.subscriberCount).not.toBe(0);
    expect(liveCacheSize()).toBe(ids.length);

    const cached = await fetchLiveChannelStats([ids[0]], {
      apiKey: KEY,
      fetchImpl: fetchImpl as typeof fetch,
      quota,
      clock: () => 1_000 + LIVE_CACHE_MAX_MS - 1,
    });
    expect(cached.meta.cacheHits).toBe(1);
    expect(cached.meta.units).toBe(0);
    expect(fetchImpl).toHaveBeenCalledTimes(2);

    const expired = await fetchLiveChannelStats([ids[0]], {
      apiKey: KEY,
      fetchImpl: fetchImpl as typeof fetch,
      quota,
      clock: () => 1_000 + LIVE_CACHE_MAX_MS,
    });
    expect(expired.meta.cacheHits).toBe(0);
    expect(expired.meta.units).toBe(1);
  });

  it("leaves a missing count null and stops when quota accepts nothing", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ items: [channel(idFor(1), { videoCount: "3" })] }), { status: 200 }));
    const quota = { day: "2026-11-30", commit: vi.fn(async () => ({ accepted: 0 })) };
    const blocked = await fetchLiveChannelStats([idFor(1)], {
      apiKey: KEY,
      fetchImpl: fetchImpl as typeof fetch,
      quota,
    });
    expect(blocked.meta.quotaLimited).toBe(true);
    expect(blocked.stats.size).toBe(0);
    expect(fetchImpl).not.toHaveBeenCalled();

    const open = await fetchLiveChannelStats([idFor(1)], {
      apiKey: KEY,
      fetchImpl: fetchImpl as typeof fetch,
      quota: { day: "2026-11-30", commit: async () => ({ accepted: 1 }) },
    });
    expect(open.stats.get(idFor(1))?.subscriberCount).toBeNull();
    expect(open.stats.get(idFor(1))?.viewCount).toBeNull();
    expect(open.stats.get(idFor(1))?.videoCount).toBe(3);
  });

  it("keeps snippet country and description in memory and does not require a second call", async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(
        JSON.stringify({
          items: [
            {
              ...channel(idFor(2), { subscriberCount: "10", videoCount: "12", viewCount: "90000" }),
              snippet: {
                country: "GB",
                defaultLanguage: "en",
                title: "London Fit",
                description: "Training in the UK",
              },
            },
          ],
        }),
        { status: 200 }
      )
    );
    const first = await fetchLiveChannelStats([idFor(2)], {
      apiKey: KEY,
      fetchImpl: fetchImpl as typeof fetch,
      quota: { day: "2026-11-30", commit: async () => ({ accepted: 1 }) },
      clock: () => 5_000,
    });
    expect(first.stats.get(idFor(2))).toMatchObject({
      country: "GB",
      defaultLanguage: "en",
      title: "London Fit",
      description: "Training in the UK",
      subscriberCount: 10,
    });
    const cached = await fetchLiveChannelStats([idFor(2)], {
      apiKey: KEY,
      fetchImpl: fetchImpl as typeof fetch,
      quota: { day: "2026-11-30", commit: async () => ({ accepted: 1 }) },
      clock: () => 5_000 + 1_000,
    });
    expect(cached.meta.cacheHits).toBe(1);
    expect(cached.meta.units).toBe(0);
    expect(cached.stats.get(idFor(2))?.country).toBe("GB");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});

describe("fetchLiveChannelDescription", () => {
  it("reads one snippet and does not cache it", async () => {
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      expect(url.searchParams.get("part")).toBe("snippet");
      return new Response(JSON.stringify({ items: [{ snippet: { description: "Ads: host@show.test" } }] }), { status: 200 });
    });
    const quota = { day: "2026-11-30", commit: vi.fn(async () => ({ accepted: 1 })) };
    const text = await fetchLiveChannelDescription(idFor(4), {
      apiKey: KEY,
      fetchImpl: fetchImpl as typeof fetch,
      quota,
    });
    expect(text).toBe("Ads: host@show.test");
    expect(liveCacheSize()).toBe(0);
    expect(quota.commit).toHaveBeenCalledWith(1);
  });
});
