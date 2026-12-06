import { describe, expect, it } from "vitest";
import { APPLE_PER_MINUTE, lookupAppleIds, MinuteLimiter, parseLookupBody } from "./apple";

describe("parseLookupBody", () => {
  it("keeps only the feed url for the requested id", () => {
    const feeds = parseLookupBody(
      {
        resultCount: 1,
        results: [
          {
            wrapperType: "track",
            kind: "podcast",
            collectionId: 4242,
            feedUrl: "https://shows.example/feed.xml",
            artistName: "host@show.example",
            userRatingCount: 99,
            averageUserRating: 4.8,
            artworkUrl600: "https://art.example/a.jpg",
            collectionViewUrl: "https://podcasts.apple.com/us/podcast/id4242",
          },
        ],
      },
      ["4242", "999"]
    );
    expect(feeds.get("4242")).toBe("https://shows.example/feed.xml");
    expect(feeds.get("999")).toBeNull();
    expect([...feeds.values()].join(" ")).not.toContain("userRating");
    expect([...feeds.values()].join(" ")).not.toContain("@");
  });

  it("drops a feed url that is not http(s)", () => {
    const feeds = parseLookupBody({ results: [{ collectionId: 5, feedUrl: "javascript:alert(1)" }] }, ["5"]);
    expect(feeds.get("5")).toBeNull();
  });
});

describe("MinuteLimiter", () => {
  it("waits once the minute window is full", async () => {
    let now = 0;
    const waits: number[] = [];
    const limiter = new MinuteLimiter(2, () => now, async (ms) => {
      waits.push(ms);
      now += ms;
    });
    await limiter.take();
    await limiter.take();
    await limiter.take();
    expect(waits).toEqual([60_000]);
  });
});

describe("lookupAppleIds", () => {
  it("batches ids, sets the user agent, and retries a 429", async () => {
    const urls: string[] = [];
    let calls = 0;
    const sleeps: number[] = [];
    const limiter = new MinuteLimiter(APPLE_PER_MINUTE, () => 0, async () => undefined);
    const result = await lookupAppleIds(["4242", "0", "nope"], {
      limiter,
      sleepFn: async (ms) => {
        sleeps.push(ms);
      },
      fetchImpl: async (url, init) => {
        calls += 1;
        urls.push(String(url));
        expect(new Headers(init?.headers).get("user-agent")).toContain("TaylslateCatalog/");
        if (calls === 1) return new Response("busy", { status: 429 });
        return new Response(
          JSON.stringify({
            results: [{ collectionId: 4242, feedUrl: "https://cdn.example/feed.xml", userRatingCount: 12 }],
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      },
    });
    expect(urls).toEqual([
      "https://itunes.apple.com/lookup?id=4242&entity=podcast",
      "https://itunes.apple.com/lookup?id=4242&entity=podcast",
    ]);
    expect(sleeps).toEqual([30_000]);
    expect(result.stopped).toBe(false);
    expect(result.requests).toBe(2);
    expect(result.feeds.get("4242")).toBe("https://cdn.example/feed.xml");
    expect(result.feeds.has("0")).toBe(false);
  });
});
