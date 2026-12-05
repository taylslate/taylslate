import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Call = {
  op: string;
  column?: string;
  value?: unknown;
  limit?: number;
};

const state = vi.hoisted(() => ({
  rows: [] as unknown[],
  error: null as { code?: string; message?: string } | null,
  calls: [] as Call[],
  hang: false,
  failColumns: [] as string[],
}));

vi.mock("@/lib/supabase/admin", () => ({
  supabaseAdmin: {
    from: (table: string) => {
      state.calls.push({ op: "from", value: table });
      const meta = { column: "" };
      const builder: Record<string, unknown> = {};
      const chain = () => builder;
      builder.select = (columns: string) => {
        state.calls.push({ op: "select", value: columns });
        return builder;
      };
      builder.ilike = (column: string, pattern: string) => {
        meta.column = column;
        state.calls.push({ op: "ilike", column, value: pattern });
        return builder;
      };
      builder.overlaps = (column: string, values: string[]) => {
        state.calls.push({ op: "overlaps", column, value: values });
        return builder;
      };
      builder.eq = (column: string, value: string) => {
        state.calls.push({ op: "eq", column, value });
        return builder;
      };
      builder.order = (column: string, options: { ascending: boolean }) => {
        state.calls.push({ op: "order", column, value: options.ascending });
        return builder;
      };
      builder.limit = (count: number) => {
        state.calls.push({ op: "limit", limit: count });
        return builder;
      };
      builder.abortSignal = () => builder;
      builder.maybeSingle = () => {
        if (state.hang) return new Promise(() => {});
        return Promise.resolve({
          data: state.error ? null : (state.rows[0] ?? null),
          error: state.error,
        });
      };
      builder.then = (
        resolve: (value: unknown) => unknown,
        reject?: (reason: unknown) => unknown
      ) => {
        if (state.hang) return new Promise(() => {});
        if (state.failColumns.includes(meta.column)) {
          return Promise.resolve({ data: null, error: { code: "57014" } }).then(resolve, reject);
        }
        return Promise.resolve({
          data: state.error ? null : state.rows,
          error: state.error,
        }).then(resolve, reject);
      };
      return chain();
    },
  },
}));

import { OPEN_CATALOG_READ_COLUMNS, queryOpenCatalog, searchOpenCatalog, findOpenCatalogByIds, getOpenCatalogRow, matchOpenCatalogShow, sanitizeCatalogTerm } from "./read";

function row(over: Record<string, unknown> = {}) {
  return {
    podcast_index_id: 42,
    apple_id: "999",
    feed_url: "https://feeds.example/show.xml",
    title: "Health Cast",
    author: "Health House",
    categories: ["Health"],
    episode_count: 40,
    last_episode_at: "2026-12-01T00:00:00.000Z",
    cadence_episodes_per_week: 1,
    audience_low: null,
    audience_high: null,
    audience_confidence: null,
    owner_email: "owner@example.com",
    recent_episodes: [{ title: "secret episode" }],
    ...over,
  };
}

beforeEach(() => {
  state.rows = [];
  state.error = null;
  state.calls = [];
  state.hang = false;
  state.failColumns = [];
  delete process.env.OPEN_CATALOG_READ;
});

afterEach(() => {
  vi.restoreAllMocks();
  delete process.env.OPEN_CATALOG_READ;
});

describe("open catalog reader", () => {
  it("never selects owner_email or recent_episodes", () => {
    expect(OPEN_CATALOG_READ_COLUMNS).not.toContain("owner_email");
    expect(OPEN_CATALOG_READ_COLUMNS).not.toContain("recent_episodes");
    expect(OPEN_CATALOG_READ_COLUMNS).toContain("podcast_index_id");
    expect(OPEN_CATALOG_READ_COLUMNS).toContain("feed_url");
  });

  it("returns nothing and does not query when the read flag is off", async () => {
    process.env.OPEN_CATALOG_READ = "off";
    state.rows = [row()];
    await expect(searchOpenCatalog({ terms: ["health"], categories: ["Health"] })).resolves.toEqual([]);
    await expect(getOpenCatalogRow("42")).resolves.toBeNull();
    await expect(findOpenCatalogByIds({ appleId: "999" })).resolves.toBeNull();
    expect(state.calls).toEqual([]);
  });

  it("drops unsafe characters, escapes like wildcards, and caps terms", () => {
    expect(sanitizeCatalogTerm("100%_off")).toBe("100\\%\\_off");
    expect(sanitizeCatalogTerm("sauna, wellness")).toBe("sauna wellness");
    expect(sanitizeCatalogTerm("a")).toBeNull();
    expect(sanitizeCatalogTerm("x".repeat(61))).toBeNull();
  });

  it("queries title and author with ilike and categories with both cases", async () => {
    state.rows = [row()];
    const found = await queryOpenCatalog({
      terms: ["Health", "100%_off", ";", "x"],
      categories: ["True Crime", "Health"],
      limit: 10,
    });
    expect(found.ok).toBe(true);
    expect(found.rows).toHaveLength(1);
    expect(found.rows[0]).not.toHaveProperty("owner_email");
    expect(JSON.stringify(found.rows)).not.toContain("owner@example.com");
    expect(JSON.stringify(found.rows)).not.toContain("secret episode");
    const selects = state.calls.filter((call) => call.op === "select");
    expect(selects.every((call) => !String(call.value).includes("owner_email"))).toBe(true);
    expect(selects.every((call) => !String(call.value).includes("recent_episodes"))).toBe(true);
    const likes = state.calls.filter((call) => call.op === "ilike");
    expect(likes.map((call) => `${call.column}:${call.value}`)).toEqual([
      "title:%Health%",
      "author:%Health%",
      "title:%100\\%\\_off%",
      "author:%100\\%\\_off%",
    ]);
    expect(state.calls.filter((call) => call.op === "or")).toEqual([]);
    const overlap = state.calls.find((call) => call.op === "overlaps");
    expect(overlap?.value).toEqual(["True Crime", "true crime", "Health", "health"]);
    const limits = state.calls.filter((call) => call.op === "limit").map((call) => call.limit);
    expect(limits.slice(0, 4)).toEqual([10, 10, 10, 10]);
    expect(limits.at(-1)).toBe(80);

    state.calls = [];
    await queryOpenCatalog({
      terms: ["Health"],
      categories: ["He{alth", 'Say "hi"', "A\\B", "Health}"],
      match: "title",
    });
    expect(state.calls.find((call) => call.op === "overlaps")).toBeUndefined();

    state.calls = [];
    await queryOpenCatalog({ terms: ["Health"], match: "title", limit: 10 });
    expect(state.calls.filter((call) => call.op === "ilike").map((call) => call.column)).toEqual(["title"]);
  });

  it("keeps rows from the queries that succeed", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    state.failColumns = ["author"];
    state.rows = [row(), row({ podcast_index_id: 43, title: "Other Cast" })];
    const found = await queryOpenCatalog({ terms: ["Health"], limit: 10 });
    expect(found.ok).toBe(true);
    expect(found.rows.map((item) => item.podcast_index_id)).toEqual([42, 43]);
    expect(errorSpy).toHaveBeenCalledWith("[open-catalog] read", "57014");
    expect(JSON.stringify(errorSpy.mock.calls)).not.toContain("owner@example.com");

    state.failColumns = ["title", "author"];
    const none = await queryOpenCatalog({ terms: ["Health"], limit: 10 });
    expect(none).toEqual({ ok: false, rows: [] });
  });

  it("logs only an error code and returns an empty list", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    state.error = { code: "42501", message: "permission denied for table open_catalog owner@example.com" };
    const found = await searchOpenCatalog({ terms: ["health"] });
    expect(found).toEqual([]);
    expect(errorSpy).toHaveBeenCalledWith("[open-catalog] read", "42501");
    expect(JSON.stringify(errorSpy.mock.calls)).not.toContain("owner@example.com");
    expect(JSON.stringify(errorSpy.mock.calls)).not.toContain("permission denied");
  });

  it("reads one row by apple id, feed url, or podcast index id", async () => {
    state.rows = [row()];
    expect((await findOpenCatalogByIds({ appleId: "999" }))?.podcast_index_id).toBe(42);
    expect(state.calls.some((call) => call.op === "eq" && call.column === "apple_id")).toBe(true);
    state.calls = [];
    state.rows = [];
    expect(await findOpenCatalogByIds({ appleId: "1", feedUrl: "https://feeds.example/show.xml" })).toBeNull();
    expect(await findOpenCatalogByIds({ feedUrl: "javascript:alert(1)" })).toBeNull();
    expect(await findOpenCatalogByIds({ feedUrl: "http://user:pass@feeds.example/a.xml" })).toBeNull();
    expect(await getOpenCatalogRow("0")).toBeNull();
    expect(await getOpenCatalogRow("12a")).toBeNull();
    state.rows = [row({ podcast_index_id: 12 })];
    expect((await getOpenCatalogRow("12"))?.title).toBe("Health Cast");
  });

  it("matches one exact title and refuses two", async () => {
    state.rows = [row({ title: "Night Desk" }), row({ podcast_index_id: 43, title: "Night Desk Podcast" })];
    expect(await matchOpenCatalogShow({ title: "Night Desk" })).toBeNull();
    state.rows = [row({ title: "Night Desk Podcast", apple_id: null })];
    const hit = await matchOpenCatalogShow({ title: "Night Desk" });
    expect(hit?.podcast_index_id).toBe(42);
    state.rows = [row({ apple_id: "55", title: "Other" })];
    expect((await matchOpenCatalogShow({ appleId: "55", title: "Missing" }))?.apple_id).toBe("55");
  });
});
