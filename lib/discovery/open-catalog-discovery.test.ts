import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { searchOpenCatalog } = vi.hoisted(() => ({
  searchOpenCatalog: vi.fn(),
}));

vi.mock("@/lib/catalog/read", () => ({
  searchOpenCatalog: (...args: unknown[]) => searchOpenCatalog(...args),
}));

import { persistPayloadForShow } from "./podscan-persist";
import { discoverFromOpenCatalog } from "./open-catalog-discovery";

const NOW = Date.parse("2026-12-05T00:00:00.000Z");

function row(over: Record<string, unknown> = {}) {
  return {
    podcast_index_id: 1,
    apple_id: "11",
    feed_url: "https://feeds.example/one.xml",
    title: "Sauna Health",
    author: "Ada",
    categories: ["Health"],
    episode_count: 100,
    last_episode_at: "2026-12-01T00:00:00.000Z",
    cadence_episodes_per_week: 1,
    audience_low: null,
    audience_high: null,
    audience_confidence: null,
    ...over,
  };
}

beforeEach(() => {
  searchOpenCatalog.mockReset();
  delete process.env.OPEN_CATALOG_READ;
});

afterEach(() => {
  delete process.env.OPEN_CATALOG_READ;
});

describe("discoverFromOpenCatalog", () => {
  it("returns open catalog shows from a 3-row catalog and drops stale or unlinkable rows", async () => {
    searchOpenCatalog.mockResolvedValue([
      row(),
      row({
        podcast_index_id: 2,
        title: "Money Talk",
        author: "Sauna Host",
        categories: ["Business"],
        feed_url: null,
        apple_id: "22",
        episode_count: 10,
        last_episode_at: "2026-11-20T00:00:00.000Z",
      }),
      row({
        podcast_index_id: 3,
        title: "Fresh Third",
        author: "Bea",
        categories: ["Fitness"],
        feed_url: "https://feeds.example/three.xml",
        apple_id: "33",
        episode_count: 12,
        last_episode_at: "2026-12-04T00:00:00.000Z",
      }),
      row({
        podcast_index_id: 4,
        title: "Stale Show",
        last_episode_at: "2026-01-01T00:00:00.000Z",
      }),
      row({
        podcast_index_id: 5,
        title: "No Link",
        feed_url: null,
        apple_id: null,
        last_episode_at: "2026-12-04T00:00:00.000Z",
      }),
    ]);
    const errors: string[] = [];
    const shows = await discoverFromOpenCatalog(
      {
        target_interests: ["Health & Wellness"],
        keywords: ["sauna"],
        ring_terms: ["recovery"],
      },
      errors,
      NOW
    );
    expect(errors).toEqual([]);
    expect(shows.map((show) => show.id)).toEqual([
      "discovered-opencatalog-1",
      "discovered-opencatalog-3",
      "discovered-opencatalog-2",
    ]);
    expect(shows.every((show) => show.data_sources?.[0] === "open_catalog")).toBe(true);
    expect(shows.every((show) => show.audience_size === 0)).toBe(true);
    expect(shows.every((show) => show.contact.email === "")).toBe(true);
    const payload = persistPayloadForShow(shows[0]!);
    expect(JSON.stringify(payload)).not.toContain("owner_email");
    expect(payload.podscan_id).toBeUndefined();
  });

  it("pushes a fixed sentence when the catalog is empty", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    searchOpenCatalog.mockResolvedValue([]);
    const errors: string[] = [];
    const shows = await discoverFromOpenCatalog(
      { target_interests: ["Health & Wellness"], keywords: ["sauna"] },
      errors,
      NOW
    );
    expect(shows).toEqual([]);
    expect(errors).toEqual(["The podcast catalog returned no shows."]);
    expect(warn).toHaveBeenCalledWith("[open-catalog] empty");
    expect(JSON.stringify(errors)).not.toContain("sauna");
  });

  it("does not search when the read flag is off", async () => {
    process.env.OPEN_CATALOG_READ = "off";
    const errors: string[] = [];
    const shows = await discoverFromOpenCatalog(
      { target_interests: [], keywords: ["sauna"] },
      errors,
      NOW
    );
    expect(shows).toEqual([]);
    expect(errors).toEqual([]);
    expect(searchOpenCatalog).not.toHaveBeenCalled();
  });
});
