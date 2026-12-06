import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const catalog = vi.hoisted(() => ({
  rows: [] as Array<Record<string, unknown>>,
}));

vi.mock("@/lib/supabase/admin", () => ({
  supabaseAdmin: {
    from: () => {
      const builder: Record<string, unknown> = {};
      const chain = () => builder;
      builder.select = chain;
      builder.ilike = chain;
      builder.overlaps = chain;
      builder.eq = chain;
      builder.order = chain;
      builder.limit = chain;
      builder.abortSignal = chain;
      builder.maybeSingle = async () => ({ data: catalog.rows[0] ?? null, error: null });
      builder.then = (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
        Promise.resolve({ data: catalog.rows, error: null }).then(resolve, reject);
      return builder;
    },
  },
}));

vi.mock("@/lib/data/queries", () => ({
  getShowsFiltered: vi.fn(async () => []),
  getAuthenticatedUser: vi.fn(async () => ({ id: "user-1" })),
  getUserProfile: vi.fn(async () => ({ id: "user-1", role: "brand" })),
  getCampaignById: vi.fn(async () => null),
  createShow: vi.fn(async () => null),
  getShowsBySlugs: vi.fn(async () => []),
  generateSlug: (name: string) =>
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "show",
}));

vi.mock("@/lib/youtube-library/read", async () => {
  const actual = await vi.importActual<typeof import("@/lib/youtube-library/read")>(
    "@/lib/youtube-library/read"
  );
  return {
    ...actual,
    takeLibraryThenLive: vi.fn(async () => []),
  };
});

function catalogRows() {
  const recent = new Date().toISOString();
  return [1, 2, 3].map((id) => ({
    podcast_index_id: id,
    apple_id: String(100 + id),
    feed_url: `https://feeds.example/${id}.xml`,
    title: `Catalog ${id}`,
    author: "Catalog Host",
    categories: ["Health"],
    episode_count: 20,
    last_episode_at: recent,
    cadence_episodes_per_week: 1,
    audience_low: null,
    audience_high: null,
    audience_confidence: null,
  }));
}

const brief = {
  target_interests: ["Health & Wellness"],
  keywords: ["health"],
  platforms: ["podcast", "youtube"],
  ring_terms: ["recovery"],
};

function podscanResponse(): Response {
  return new Response(
    JSON.stringify({
      episodes: [
        {
          episode_id: "ep_fixture",
          podcast_id: "pd_fixture",
          podcast_name: "Health Cast",
          podcast: {
            podcast_id: "pd_fixture",
            podcast_name: "Health Cast",
            podcast_categories: ["Health"],
            reach: { audience_size: 20000 },
            rss_url: "https://example.com/feed.xml",
          },
        },
      ],
      pagination: { total: 1, per_page: 25, current_page: 1, last_page: 1 },
    }),
    { status: 200, headers: { "Content-Type": "application/json" } }
  );
}

async function loadModules() {
  vi.resetModules();
  const [client, enrichment, live, discovery, direct, hydrate, lookup, format] = await Promise.all([
    import("@/lib/podscan/client"),
    import("@/lib/enrichment/podscan"),
    import("@/lib/podscan/live"),
    import("@/lib/discovery/discover-shows"),
    import("@/lib/discovery/direct-search"),
    import("@/lib/discovery/hydrate-demographics"),
    import("@/app/api/show-profile/lookup/route"),
    import("@/lib/discovery/format-discovered-show"),
  ]);
  return { client, enrichment, live, discovery, direct, hydrate, lookup, format };
}

async function exercise(fetchMock: ReturnType<typeof vi.fn>, expectPodscan: boolean) {
  catalog.rows = catalogRows();
  const loaded = await loadModules();
  expect(loaded.client.getPodscanClientSafe() == null).toBe(!expectPodscan);
  expect(loaded.enrichment.getPodscanClientSafe() == null).toBe(!expectPodscan);
  if (expectPodscan) {
    expect(loaded.client.getPodscanClient()).toBeTruthy();
    expect(loaded.enrichment.getPodscanClient()).toBeTruthy();
  } else {
    expect(() => loaded.client.getPodscanClient()).toThrow("PODSCAN_API_KEY is not set");
    expect(() => loaded.enrichment.getPodscanClient()).toThrow("PODSCAN_API_KEY is not set");
  }

  await expect(loaded.live.getLivePodscanShow("pd_abc123")).resolves.toBeNull();
  await expect(loaded.live.resolveAudienceSize({ podscan_id: "pd_abc123" })).resolves.toBeNull();

  const discovered = await loaded.discovery.discoverShows(brief);
  expect(Array.isArray(discovered.discovered)).toBe(true);
  expect(discovered.sources.open_catalog).toBe(3);
  expect(discovered.discovered.filter((show) => show.data_sources?.[0] === "open_catalog")).toHaveLength(3);
  expect(discovered.discovered.every((show) => show.contact.email === "")).toBe(true);
  if (expectPodscan) {
    expect(discovered.sources.podscan).toBeGreaterThan(0);
    expect(discovered.discovered.some((show) => show.podscan_id === "pd_fixture")).toBe(true);
  } else {
    expect(discovered.sources.podscan).toBe(0);
    expect(discovered.errors.some((message) => message.includes("podscan.fm"))).toBe(false);
  }

  const found = await loaded.direct.searchShowsByName("user-1", "Catalog");
  expect(found.results.length).toBeGreaterThan(0);
  expect(found.results.every((hit) => hit.key.startsWith("catalog:"))).toBe(true);
  expect(JSON.stringify(found)).not.toContain("owner_email");

  const candidate = loaded.format.openCatalogRowToShow({
    podcast_index_id: 9,
    title: "Catalog 9",
    feed_url: "https://feeds.example/9.xml",
    apple_id: "109",
  });
  candidate.podscan_id = "pd_abc123";
  const hydrated = await loaded.hydrate.hydrateCandidateDemographics([candidate]);
  expect(hydrated.fromApi).toBe(0);
  expect(hydrated.skipped).toBeGreaterThanOrEqual(0);

  const res = await loaded.lookup.POST(
    new NextRequest("https://www.taylslate.com/api/show-profile/lookup", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ url: "https://feeds.example/1.xml" }),
    })
  );
  expect(await res.json()).toEqual({ found: false });

  const podscanCalls = fetchMock.mock.calls.filter((call) => String(call[0]).includes("podscan.fm"));
  if (expectPodscan) expect(podscanCalls.length).toBeGreaterThan(0);
  else expect(podscanCalls).toEqual([]);
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  delete process.env.PODSCAN_API_KEY;
  delete process.env.PODSCAN_LIVE;
  delete process.env.OPEN_CATALOG_READ;
});

describe("the app with Podscan switched off", () => {
  it("does not call Podscan when the key is deleted", async () => {
    delete process.env.PODSCAN_API_KEY;
    delete process.env.PODSCAN_LIVE;
    const fetchMock = vi.fn(async (url: string) => {
      if (String(url).includes("podscan.fm")) throw new Error("podscan.fm was called");
      throw new Error("unexpected fetch");
    });
    vi.stubGlobal("fetch", fetchMock);
    await exercise(fetchMock, false);
  });

  it("does not call Podscan when the key is set and PODSCAN_LIVE is off", async () => {
    vi.stubEnv("PODSCAN_API_KEY", "dummy-key");
    vi.stubEnv("PODSCAN_LIVE", "off");
    const fetchMock = vi.fn(async (url: string) => {
      if (String(url).includes("podscan.fm")) throw new Error("podscan.fm was called");
      throw new Error("unexpected fetch");
    });
    vi.stubGlobal("fetch", fetchMock);
    await exercise(fetchMock, false);
  });

  it("keeps the Podscan path when the key is set and the flag is unset", async () => {
    vi.stubEnv("PODSCAN_API_KEY", "dummy-key");
    delete process.env.PODSCAN_LIVE;
    const fetchMock = vi.fn(async (url: string) => {
      if (String(url).includes("podscan.fm")) return podscanResponse();
      throw new Error("unexpected fetch");
    });
    vi.stubGlobal("fetch", fetchMock);
    await exercise(fetchMock, true);
  });
});
