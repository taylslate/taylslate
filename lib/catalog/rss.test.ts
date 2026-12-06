import { describe, expect, it } from "vitest";
import { episodesPerWeek, fetchFeed, parseFeed } from "./rss";

const NOW = Date.parse("2026-11-30T00:00:00.000Z");

function feedXml(): string {
  return `<?xml version="1.0"?>
<rss><channel>
  <itunes:owner><itunes:email><![CDATA[ Owner@Show.Example ]]></itunes:email></itunes:owner>
  <item>
    <title>A\u0000B\uD800C</title>
    <pubDate>Wed, 01 Jan 2020 00:00:00 GMT</pubDate>
    <description><![CDATA[<p>Old</p>]]></description>
  </item>
  <item>
    <title>Fresh</title>
    <pubDate>Thu, 01 Oct 2026 00:00:00 GMT</pubDate>
    <content:encoded><![CDATA[<p>Hello</p> person@show.example]]></content:encoded>
  </item>
</channel></rss>`;
}

describe("parseFeed", () => {
  it("reads the owner email, cadence, and the newest item text", () => {
    const parsed = parseFeed(feedXml(), NOW);
    expect(parsed.status).toBe("ok");
    expect(parsed.ownerEmail).toBe("owner@show.example");
    expect(parsed.episodesPerWeek).toBe(0.08);
    expect(parsed.recentEpisodes).toHaveLength(2);
    expect(parsed.recentEpisodes[0]?.title).toBe("ABC");
    expect(parsed.recentEpisodes[1]?.description).toBe("Hello person@show.example");
    expect(parsed.recentEpisodes[1]?.publishedAt).toBe("2026-10-01T00:00:00.000Z");
  });

  it("skips a doctype and an entity declaration", () => {
    expect(parseFeed("<!DOCTYPE rss><rss></rss>", NOW).status).toBe("skip");
    expect(parseFeed("<!ENTITY x 'y'><rss></rss>", NOW).status).toBe("skip");
  });
});

describe("episodesPerWeek", () => {
  it("turns a 90-day count into a weekly rate", () => {
    expect(episodesPerWeek(0)).toBe(0);
    expect(episodesPerWeek(13)).toBe(1.01);
    expect(episodesPerWeek(90)).toBe(7);
  });
});

describe("fetchFeed", () => {
  it("does not fetch a private address", async () => {
    let called = 0;
    const result = await fetchFeed("http://10.1.1.1/feed.xml", {
      nowMs: NOW,
      fetchImpl: async () => {
        called += 1;
        return new Response("nope");
      },
      lookup: async () => ["10.1.1.1"],
    });
    expect(called).toBe(0);
    expect(result.status).toBe("skip");
  });

  it("blocks a redirect onto a loopback host", async () => {
    const urls: string[] = [];
    const result = await fetchFeed("https://shows.example/feed.xml", {
      nowMs: NOW,
      lookup: async (host) => (host === "shows.example" ? ["1.1.1.1"] : ["127.0.0.1"]),
      fetchImpl: async (url) => {
        urls.push(String(url));
        return new Response(null, { status: 302, headers: { location: "http://127.0.0.1/secret.xml" } });
      },
    });
    expect(urls).toEqual(["https://shows.example/feed.xml"]);
    expect(result.status).toBe("skip");
  });

  it("retries a timeout and parses a public feed", async () => {
    const timed = await fetchFeed("https://shows.example/feed.xml", {
      nowMs: NOW,
      lookup: async () => ["1.1.1.1"],
      fetchImpl: async () => {
        throw Object.assign(new Error("slow"), { name: "TimeoutError" });
      },
    });
    expect(timed.status).toBe("retry");

    const parsed = await fetchFeed("https://shows.example/feed.xml", {
      nowMs: NOW,
      lookup: async () => ["1.1.1.1"],
      fetchImpl: async () => new Response(feedXml(), { status: 200 }),
    });
    expect(parsed.ownerEmail).toBe("owner@show.example");
  });
});
