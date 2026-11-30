import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readCheckpoint } from "./checkpoint";
import { HostLimiter } from "./rate-limit";
import { parseArgs, runImport, type Db, type PodscanCaller, type RunDeps, type ShowLink } from "./run";

const FIXTURE_EMAIL = "owner@sponsor.example";
const HIDDEN_EMAIL = "hidden@sponsor.example";
const FEED_EMAIL = "itunes-owner@sponsor.example";
const API_KEY = "podscan-test-key-should-not-leak";
const SERVICE_KEY = "service-role-test-key-should-not-leak";

const dirs: string[] = [];

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "podscan-run-"));
  dirs.push(dir);
  return dir;
}

function fastLimiter(): HostLimiter {
  return new HostLimiter(100_000, 8, () => Date.now(), async () => {});
}

interface Hit {
  id: string;
  audience: number | null;
  email: string | null;
  itunes: string | null;
  rss: string | null;
  hasSponsors: boolean;
}

function hit(partial: Hit): Hit {
  return partial;
}

function podcastBody(row: Hit): Record<string, unknown> {
  return {
    podcast_id: row.id,
    podcast_name: row.id,
    podcast_categories: ["News"],
    podcast_has_sponsors: row.hasSponsors,
    podcast_itunes_id: row.itunes ?? undefined,
    rss_url: row.rss ?? undefined,
    listener_engagement: { total_listeners: 4 },
    reach: {
      audience_size: row.audience,
      email: row.email,
      website: null,
      social_links: [],
      itunes: [],
      spotify: [],
      feed_email: HIDDEN_EMAIL,
    },
  };
}

function makeCaller(sponsored: Hit[], unsponsored: Hit[], failDaily = false) {
  const calls: string[] = [];
  const posts: Array<Record<string, unknown>> = [];
  let remaining = 100;
  const caller: PodscanCaller = {
    async get<T>(path: string, params?: Record<string, string | number | boolean | undefined>): Promise<T> {
      calls.push(`GET ${path}`);
      remaining = Math.max(0, remaining - 1);
      if (failDaily) {
        throw Object.assign(new Error(`daily quota ${API_KEY} ${FIXTURE_EMAIL}`), {
          status: 429,
          retryAfter: 7200,
          rateLimitRemaining: 0,
        });
      }
      if (path === "/podcasts/search") {
        const rows = params?.has_sponsors === true ? sponsored : unsponsored;
        return {
          podcasts: rows.map(podcastBody),
          pagination: {
            total: rows.length,
            per_page: 50,
            current_page: 1,
            last_page: 1,
            from: rows.length ? 1 : null,
            to: rows.length ? rows.length : null,
          },
        } as T;
      }
      if (path.endsWith("/demographics")) return { ok: true } as T;
      if (path.endsWith("/latest/sponsor")) return { posted_at: "2026-11-01T00:00:00.000Z" } as T;
      throw Object.assign(new Error(SERVICE_KEY), { status: 404 });
    },
    async post<T>(path: string, body: Record<string, unknown>): Promise<T> {
      calls.push(`POST ${path}`);
      posts.push(body);
      remaining = Math.max(0, remaining - 1);
      const ids = Array.isArray(body.podcast_ids) ? body.podcast_ids.map(String) : [];
      const sponsoredIds = new Set(sponsored.map((row) => row.id));
      const results: Record<string, string | null> = {};
      for (const id of ids) results[id] = sponsoredIds.has(id) ? `ep_${id}` : null;
      return { results } as T;
    },
    rateLimit: () => ({ limit: 120, remaining }),
  };
  return { caller, calls, posts };
}

function memoryDb(shows: ShowLink[], missing = false, missingColumns = false) {
  const tables: Record<string, Array<Record<string, unknown>>> = {
    shows: shows.map((row) => ({ ...row })),
    podscan_catalog: [],
    show_contacts: [],
  };
  const upserts: Array<{ table: string; onConflict: string; rows: Record<string, unknown>[] }> = [];
  const db: Db = {
    from(table: string) {
      return {
        select(columns: string) {
          return {
            async limit() {
              if (missing && table !== "shows") return { data: null, error: { code: "42P01" } };
              if (
                missingColumns &&
                table === "podscan_catalog" &&
                columns.includes("podcast_reach_score")
              ) {
                return { data: null, error: { code: "42703" } };
              }
              return { data: [], error: null };
            },
            async in(column, values) {
              const rows = (tables[table] ?? []).filter((row) =>
                values.includes(String(row[column] ?? ""))
              );
              return { data: rows as unknown as ShowLink[], error: null };
            },
          };
        },
        async upsert(rows, options) {
          upserts.push({ table, onConflict: options.onConflict, rows });
          const keys = options.onConflict.split(",").map((key) => key.trim());
          const existing = tables[table] ?? [];
          for (const row of rows) {
            const idx = existing.findIndex((item) => keys.every((key) => item[key] === row[key]));
            if (idx === -1) existing.push({ ...row });
            else existing[idx] = { ...existing[idx], ...row };
          }
          tables[table] = existing;
          return { data: null, error: null };
        },
      };
    },
  };
  return { db, tables, upserts };
}

function deps(dir: string, caller: PodscanCaller, db: Db | null): RunDeps {
  return {
    caller,
    db,
    checkpointDir: dir,
    now: () => new Date("2026-11-17T12:00:00.000Z"),
    sleepFn: async () => {},
    rng: () => 0,
    podscanLimiter: fastLimiter(),
    appleLimiter: fastLimiter(),
    lookup: async () => ["1.1.1.1"],
    dns: {
      resolveMx: async () => [{ exchange: "mx.sponsor.example", priority: 1 }],
      resolve4: async () => ["1.1.1.1"],
      resolve6: async () => [],
    },
    fetchImpl: async (input) => {
      const url = String(input);
      if (url.includes("itunes.apple.com")) {
        const ids = new URL(url).searchParams.get("id")?.split(",") ?? [];
        return new Response(
          JSON.stringify({
            resultCount: ids.length,
            results: ids.map((id) => ({
              collectionId: Number(id),
              feedUrl: `https://feeds.example.test/${id}.xml`,
            })),
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      return new Response(
        `<rss><channel><itunes:owner><itunes:email>${FEED_EMAIL}</itunes:email></itunes:owner></channel></rss>`,
        { status: 200 }
      );
    },
  };
}

function spyLogs(): string[] {
  const lines: string[] = [];
  for (const method of ["log", "info", "warn", "error", "debug"] as const) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      lines.push(args.map((arg) => (typeof arg === "string" ? arg : JSON.stringify(arg))).join(" "));
    });
  }
  return lines;
}

function assertNoSecrets(text: string): void {
  expect(text).not.toContain("@");
  expect(text).not.toContain(API_KEY);
  expect(text).not.toContain(SERVICE_KEY);
  expect(text).not.toContain(FIXTURE_EMAIL);
  expect(text).not.toContain(HIDDEN_EMAIL);
  expect(text).not.toContain(FEED_EMAIL);
}

const sponsoredTwenty: Hit[] = Array.from({ length: 20 }, (_, index) =>
  hit({
    id: `sp_${String(index).padStart(2, "0")}`,
    audience: 1000 + index,
    email: `  ${FIXTURE_EMAIL.toUpperCase()} `,
    itunes: String(3000 + index),
    rss: `https://rss.example.test/${index}.xml`,
    hasSponsors: true,
  })
);

const oneFloor: Hit[] = [
  hit({
    id: "un_z",
    audience: 4000,
    email: null,
    itunes: "3999",
    rss: "https://rss.example.test/z.xml",
    hasSponsors: false,
  }),
];

describe("runImport", () => {
  it("refuses a write before any Podscan call when the flags are wrong", async () => {
    const dir = await tempDir();
    const logs = spyLogs();
    const world = makeCaller(sponsoredTwenty, oneFloor);
    const base = deps(dir, world.caller, null);
    expect((await runImport(parseArgs(["--commit", "--dry-run"]), base)).exitCode).toBe(1);
    expect((await runImport(parseArgs(["--commit", "--sample", "25", "--floor", "1000", "--confirm", "1"]), base)).exitCode).toBe(1);
    expect((await runImport(parseArgs(["--commit", "--confirm", "1"]), base)).exitCode).toBe(1);
    expect((await runImport(parseArgs(["--commit", "--floor", "1000"]), base)).exitCode).toBe(1);
    expect(world.calls).toEqual([]);
    expect(logs.join("\n")).toContain("Pass either --commit or --dry-run.");
    expect(logs.join("\n")).toContain("Refusing to write a sample. Run --commit without --sample.");
    expect(logs.join("\n")).toContain("Refusing to write without --floor.");
    expect(logs.join("\n")).toContain("Refusing to write without --confirm.");
    assertNoSecrets(logs.join("\n"));
  });

  it("prints the three proof lines and writes a report with no email", async () => {
    const dir = await tempDir();
    const logs = spyLogs();
    const world = makeCaller(sponsoredTwenty, oneFloor);
    const store = memoryDb([
      { id: "show_0", podscan_id: "sp_00" },
      { id: "show_1a", podscan_id: "sp_01" },
      { id: "show_1b", podscan_id: "sp_01" },
    ]);
    const result = await runImport(parseArgs(["--dry-run", "--sample", "25"]), deps(dir, world.caller, store.db));
    expect(result.exitCode).toBe(0);
    const text = logs.join("\n");
    expect(text).toContain("DEMOGRAPHICS: PASS");
    expect(text).toContain("LISTENER DATA: PASS");
    expect(text).toContain("SPONSOR PROBE: PASS");
    expect(text).toContain("This sample is not the catalog.");
    assertNoSecrets(text);
    expect(world.calls.includes("GET /podcasts/sp_00")).toBe(false);
    expect(world.calls.filter((call) => call.includes("/demographics"))).toHaveLength(5);
    expect(world.posts[0]).toMatchObject({
      has_sponsors: true,
      active_within_days: 365,
      episodes_to_check: 25,
    });
    expect(store.upserts).toEqual([]);
    const names = await readdir(dir);
    const reportName = names.find((name) => name.startsWith("report-") && name.endsWith(".json"));
    expect(reportName).toBeTruthy();
    const report = await readFile(join(dir, reportName ?? ""), "utf8");
    const markdown = await readFile(join(dir, (reportName ?? "").replace(/\.json$/, ".md")), "utf8");
    assertNoSecrets(report);
    assertNoSecrets(markdown);
    expect(report).not.toContain("http");
    expect(report).toContain("\"alreadyInShows\"");
    const parsed = JSON.parse(report) as { alreadyInShows: { 1000: number } };
    expect(parsed.alreadyInShows[1000]).toBe(2);
  });

  it("refuses a missing migration, a wrong confirm, and then upserts once", async () => {
    const dir = await tempDir();
    const logs = spyLogs();
    const sponsored = [
      hit({
        id: "sp_a",
        audience: 100,
        email: ` ${FIXTURE_EMAIL.toUpperCase()} `,
        itunes: "1001",
        rss: "https://rss.example.test/a.xml",
        hasSponsors: true,
      }),
      hit({
        id: "sp_b",
        audience: null,
        email: FIXTURE_EMAIL,
        itunes: "1002",
        rss: null,
        hasSponsors: true,
      }),
    ];
    const unsponsored = [
      hit({
        id: "un_c",
        audience: 3000,
        email: null,
        itunes: null,
        rss: "https://rss.example.test/c.xml",
        hasSponsors: false,
      }),
      hit({
        id: "un_d",
        audience: 800,
        email: FIXTURE_EMAIL,
        itunes: null,
        rss: null,
        hasSponsors: false,
      }),
    ];
    const world = makeCaller(sponsored, unsponsored);
    const missing = memoryDb([], true);
    const refused = await runImport(
      parseArgs(["--commit", "--floor", "1000", "--confirm", "3"]),
      deps(dir, world.caller, missing.db)
    );
    expect(refused.exitCode).toBe(1);
    expect(logs.join("\n")).toContain("Migration 093 is not applied.");
    expect(missing.upserts).toEqual([]);
    expect(world.calls).toEqual([]);

    const wrong = memoryDb([], false);
    const wrongLogs = spyLogs();
    const wrongRun = await runImport(
      parseArgs(["--commit", "--floor", "1000", "--confirm", "1"]),
      deps(dir, world.caller, wrong.db)
    );
    expect(wrongRun.exitCode).toBe(1);
    expect(wrongLogs.join("\n")).toContain(
      "Refusing to write. --confirm must equal the kept count for this floor (3)."
    );
    expect(wrong.upserts).toEqual([]);

    const store = memoryDb([
      { id: "show_a", podscan_id: "sp_a" },
      { id: "show_b1", podscan_id: "sp_b" },
      { id: "show_b2", podscan_id: "sp_b" },
    ]);
    const wrote = await runImport(
      parseArgs(["--commit", "--floor", "1000", "--confirm", "3"]),
      deps(dir, world.caller, store.db)
    );
    expect(wrote.exitCode).toBe(0);
    expect(store.upserts.map((item) => item.onConflict)).toEqual(["podscan_id", "podscan_id,source,email"]);
    expect(store.tables.podscan_catalog).toHaveLength(3);
    expect(store.tables.show_contacts).toHaveLength(5);
    const catalogA = store.tables.podscan_catalog.find((row) => row.podscan_id === "sp_a");
    const catalogB = store.tables.podscan_catalog.find((row) => row.podscan_id === "sp_b");
    expect(catalogA?.show_id).toBe("show_a");
    expect(catalogB?.show_id).toBeNull();
    expect(catalogA?.latest_sponsored_at).toBe("2026-11-01T00:00:00.000Z");
    expect(catalogA).not.toHaveProperty("imported_at");
    expect(catalogA).not.toHaveProperty("id");
    expect(JSON.stringify(store.tables)).not.toContain(HIDDEN_EMAIL);
    expect(JSON.stringify(store.tables.show_contacts)).toContain(FIXTURE_EMAIL);
    expect(JSON.stringify(store.tables.show_contacts)).not.toContain(FIXTURE_EMAIL.toUpperCase());
    const before = JSON.stringify(store.tables.podscan_catalog);
    const callsBefore = world.calls.length;
    const file = join(dir, "checkpoint.json");
    const saved = JSON.parse(await readFile(file, "utf8")) as {
      searchSavedAt?: string;
      probeSavedAt?: string;
      contactsSavedAt?: string;
    };
    saved.searchSavedAt = "2026-11-01T00:00:00.000Z";
    saved.probeSavedAt = "2026-11-01T00:00:00.000Z";
    saved.contactsSavedAt = "2026-11-01T00:00:00.000Z";
    await writeFile(file, JSON.stringify(saved), "utf8");
    const again = await runImport(
      parseArgs(["--commit", "--floor", "1000", "--confirm", "3"]),
      deps(dir, world.caller, store.db)
    );
    expect(again.exitCode).toBe(0);
    expect(store.tables.podscan_catalog).toHaveLength(3);
    expect(store.tables.show_contacts).toHaveLength(5);
    expect(JSON.stringify(store.tables.podscan_catalog)).toBe(before);
    expect(world.calls.length).toBe(callsBefore);
    assertNoSecrets(logs.join("\n") + wrongLogs.join("\n"));
  });

  it("stops on the daily limit, saves the checkpoint, and does not print the error body", async () => {
    const dir = await tempDir();
    const logs = spyLogs();
    const world = makeCaller(sponsoredTwenty, oneFloor, true);
    const result = await runImport(parseArgs(["--dry-run", "--sample", "25"]), deps(dir, world.caller, null));
    expect(result.exitCode).toBe(0);
    expect(logs.join("\n")).toContain(
      "Daily Podscan limit reached. Re-run the same command tomorrow to resume."
    );
    assertNoSecrets(logs.join("\n"));
    const saved = await readCheckpoint(join(dir, "checkpoint.json"));
    expect(saved.version).toBe(1);
  });

  it("keeps a stale dry-run checkpoint until --fresh", async () => {
    const dir = await tempDir();
    spyLogs();
    const world = makeCaller(sponsoredTwenty, oneFloor);
    const first = await runImport(parseArgs(["--dry-run", "--sample", "25"]), deps(dir, world.caller, null));
    expect(first.exitCode).toBe(0);
    const file = join(dir, "checkpoint.json");
    const checkpoint = JSON.parse(await readFile(file, "utf8")) as {
      searchSavedAt?: string;
      probeSavedAt?: string;
      search?: { rows?: Array<{ podcastId: string }> };
    };
    checkpoint.searchSavedAt = "2026-11-01T00:00:00.000Z";
    checkpoint.probeSavedAt = "2026-11-01T00:00:00.000Z";
    const keptId = checkpoint.search?.rows?.[0]?.podcastId;
    await writeFile(file, JSON.stringify(checkpoint), "utf8");
    const before = world.calls.filter((call) => call === "GET /podcasts/search").length;
    const second = await runImport(parseArgs(["--dry-run", "--sample", "25"]), deps(dir, world.caller, null));
    expect(second.exitCode).toBe(0);
    const after = world.calls.filter((call) => call === "GET /podcasts/search").length;
    expect(after).toBe(before);
    const still = await readCheckpoint(file);
    expect(still.search?.rows.some((row) => row.podcastId === keptId)).toBe(true);
    const fresh = await runImport(parseArgs(["--dry-run", "--sample", "25", "--fresh"]), deps(dir, world.caller, null));
    expect(fresh.exitCode).toBe(0);
    expect(world.calls.filter((call) => call === "GET /podcasts/search").length).toBeGreaterThan(after);
  });

  it("upserts enriched shows when the budget stops and finishes them on the next run", async () => {
    const dir = await tempDir();
    const logs = spyLogs();
    const shows = [
      hit({
        id: "sp_hi",
        audience: 400,
        email: FIXTURE_EMAIL,
        itunes: "11",
        rss: "https://rss.example.test/hi.xml",
        hasSponsors: true,
      }),
      hit({
        id: "sp_mid",
        audience: 300,
        email: FIXTURE_EMAIL,
        itunes: "12",
        rss: "https://rss.example.test/mid.xml",
        hasSponsors: true,
      }),
      hit({
        id: "sp_lo",
        audience: 200,
        email: FIXTURE_EMAIL,
        itunes: "13",
        rss: "https://rss.example.test/lo.xml",
        hasSponsors: true,
      }),
      hit({
        id: "sp_min",
        audience: 100,
        email: FIXTURE_EMAIL,
        itunes: "14",
        rss: "https://rss.example.test/min.xml",
        hasSponsors: true,
      }),
    ];
    const world = makeCaller(shows, []);
    const store = memoryDb([]);
    const args = parseArgs(["--commit", "--floor", "1000", "--confirm", "4", "--max-podscan-calls", "11"]);
    const stopped = await runImport(args, deps(dir, world.caller, store.db));
    expect(stopped.exitCode).toBe(0);
    expect(logs.join("\n")).toContain("Upserted 2 of 4. Re-run the same command to continue.");
    expect(store.tables.podscan_catalog.map((row) => row.podscan_id).sort()).toEqual(["sp_hi", "sp_mid"]);
    expect(store.upserts.map((item) => item.onConflict)).toEqual(["podscan_id", "podscan_id,source,email"]);
    const contactKeys = () =>
      store.tables.show_contacts.map((row) => `${row.podscan_id}|${row.source}|${row.email}`);
    expect(new Set(contactKeys()).size).toBe(contactKeys().length);
    const afterStop = contactKeys().length;

    const finished = await runImport(args, deps(dir, world.caller, store.db));
    expect(finished.exitCode).toBe(0);
    expect(store.tables.podscan_catalog.map((row) => row.podscan_id).sort()).toEqual([
      "sp_hi",
      "sp_lo",
      "sp_mid",
      "sp_min",
    ]);
    expect(new Set(contactKeys()).size).toBe(contactKeys().length);
    expect(contactKeys().length).toBeGreaterThan(afterStop);
    assertNoSecrets(logs.join("\n"));
  });

  it("starts a full dry run over when the checkpoint came from a sample", async () => {
    const dir = await tempDir();
    const logs = spyLogs();
    const sponsored = Array.from({ length: 30 }, (_, index) =>
      hit({
        id: `sp_${String(index).padStart(2, "0")}`,
        audience: 2000,
        email: FIXTURE_EMAIL,
        itunes: String(5000 + index),
        rss: `https://rss.example.test/${index}.xml`,
        hasSponsors: true,
      })
    );
    const world = makeCaller(sponsored, []);
    const first = await runImport(parseArgs(["--dry-run", "--sample", "25"]), deps(dir, world.caller, null));
    expect(first.exitCode).toBe(0);
    const saved = await readCheckpoint(join(dir, "checkpoint.json"));
    expect(saved.sample).toBe(25);
    expect(saved.search?.passCounts.sponsored).toBe(25);
    const searches = () => world.calls.filter((call) => call === "GET /podcasts/search").length;
    const afterSample = searches();
    const again = await runImport(parseArgs(["--dry-run", "--sample", "25"]), deps(dir, world.caller, null));
    expect(again.exitCode).toBe(0);
    expect(searches()).toBe(afterSample);
    const full = await runImport(parseArgs(["--dry-run"]), deps(dir, world.caller, null));
    expect(full.exitCode).toBe(0);
    expect(searches()).toBeGreaterThan(afterSample);
    expect(logs.join("\n")).toContain("Checkpoint sample does not match this run. Starting the search over.");
    expect(logs.join("\n")).toContain("Candidates sponsored pass: 30");
    const after = await readCheckpoint(join(dir, "checkpoint.json"));
    expect(after.sample).toBeNull();
    expect(after.search?.passCounts.sponsored).toBe(30);
    expect(after.search?.rows.some((row) => row.podcastId === "sp_29")).toBe(true);
    assertNoSecrets(logs.join("\n"));
  });

  it("does not commit the sample shows when the checkpoint was a sample", async () => {
    const dir = await tempDir();
    spyLogs();
    const sponsored = Array.from({ length: 30 }, (_, index) =>
      hit({
        id: `sp_${String(index).padStart(2, "0")}`,
        audience: 2000,
        email: FIXTURE_EMAIL,
        itunes: String(6000 + index),
        rss: `https://rss.example.test/c${index}.xml`,
        hasSponsors: true,
      })
    );
    const world = makeCaller(sponsored, []);
    const sample = await runImport(parseArgs(["--dry-run", "--sample", "25"]), deps(dir, world.caller, null));
    expect(sample.exitCode).toBe(0);
    const store = memoryDb([]);
    const wrote = await runImport(
      parseArgs(["--commit", "--floor", "1000", "--confirm", "30"]),
      deps(dir, world.caller, store.db)
    );
    expect(wrote.exitCode).toBe(0);
    const ids = store.tables.podscan_catalog.map((row) => row.podscan_id);
    expect(ids).toHaveLength(30);
    expect(ids).toContain("sp_25");
    expect(ids).toContain("sp_29");
    expect(store.upserts.map((item) => item.onConflict)).toEqual(["podscan_id", "podscan_id,source,email"]);
  });

  it("continues without category slicing when categories fails, and the log has no email or key", async () => {
    const dir = await tempDir();
    const logs = spyLogs();
    const searches: Array<Record<string, string | number | boolean | undefined>> = [];
    const caller = cappedCaller(searches, () => {
      throw new TypeError(
        `Unexpected token < in JSON at position 0 ${FIXTURE_EMAIL} ${API_KEY} ${SERVICE_KEY} https://podscan.fm/api/v1/categories?api_key=${API_KEY}`
      );
    });
    const result = await runImport(parseArgs(["--dry-run"]), deps(dir, caller, null));
    expect(result.exitCode).toBe(0);
    const text = logs.join("\n");
    expect(text).toContain("podscan-import failed step=categories name=TypeError reason=");
    expect(text).toContain("Unexpected token < in JSON at position 0");
    expect(text.match(/step=categories/g)).toHaveLength(1);
    assertNoSecrets(text);
    expect(text).not.toContain("http");
    expect(text).not.toContain("?");
    expect(searches.some((params) => params.category_ids != null)).toBe(false);
  });

  it("slices with the documented categories body and logs an unexpected body once", async () => {
    const documented = {
      categories: [
        {
          category_id: "ct_akrev35b2454ypql",
          category_name: "health",
          category_display_name: "Health",
        },
      ],
    };
    const dir = await tempDir();
    const logs = spyLogs();
    const searches: Array<Record<string, string | number | boolean | undefined>> = [];
    const ok = await runImport(
      parseArgs(["--dry-run"]),
      deps(dir, cappedCaller(searches, () => documented), null)
    );
    expect(ok.exitCode).toBe(0);
    expect(searches.some((params) => params.category_ids === "ct_akrev35b2454ypql")).toBe(true);
    expect(logs.join("\n")).not.toContain("step=categories");

    const badDir = await tempDir();
    const badLogs = spyLogs();
    const badSearches: Array<Record<string, string | number | boolean | undefined>> = [];
    const bad = await runImport(
      parseArgs(["--dry-run"]),
      deps(badDir, cappedCaller(badSearches, () => ({ categories: { health: { category_id: "ct_hidden" } } })), null)
    );
    expect(bad.exitCode).toBe(0);
    const badText = badLogs.join("\n");
    expect(badText).toContain("step=categories name=TypeError reason=unexpected categories shape");
    expect(badText.match(/step=categories/g)).toHaveLength(1);
    expect(badText).not.toContain("ct_hidden");
    expect(badSearches.some((params) => params.category_ids != null)).toBe(false);
    assertNoSecrets(badText);
  });

  it("still stops for a daily limit raised by the categories call", async () => {
    const dir = await tempDir();
    const logs = spyLogs();
    const searches: Array<Record<string, string | number | boolean | undefined>> = [];
    const caller = cappedCaller(searches, () => {
      throw Object.assign(new Error(`daily quota ${API_KEY} ${FIXTURE_EMAIL}`), {
        status: 429,
        retryAfter: 7200,
        rateLimitRemaining: 0,
      });
    });
    const result = await runImport(parseArgs(["--dry-run"]), deps(dir, caller, null));
    expect(result.exitCode).toBe(0);
    const text = logs.join("\n");
    expect(text).toContain("Daily Podscan limit reached. Re-run the same command tomorrow to resume.");
    expect(text).not.toContain("step=categories");
    assertNoSecrets(text);
  });

  it("retries a terminated search and then finishes", async () => {
    const dir = await tempDir();
    const logs = spyLogs();
    const world = makeCaller(sponsoredTwenty, oneFloor);
    const flaky = failSearches(world.caller, 1);
    const result = await runImport(parseArgs(["--dry-run", "--sample", "25"]), deps(dir, flaky.caller, null));
    expect(result.exitCode).toBe(0);
    expect(flaky.searches()).toBeGreaterThan(1);
    expect(logs.join("\n")).toContain("Sample: 25");
    assertNoSecrets(logs.join("\n"));
  });

  it("saves the checkpoint when a terminated search keeps failing", async () => {
    const dir = await tempDir();
    const logs = spyLogs();
    const world = makeCaller(sponsoredTwenty, oneFloor);
    const flaky = failSearches(world.caller, 20);
    const result = await runImport(parseArgs(["--dry-run", "--sample", "25"]), deps(dir, flaky.caller, null));
    expect(result.exitCode).toBe(1);
    expect(flaky.searches()).toBe(5);
    const text = logs.join("\n");
    expect(text).toContain("podscan-import failed step=search name=TypeError reason=terminated");
    assertNoSecrets(text);
    const saved = await readCheckpoint(join(dir, "checkpoint.json"));
    expect(saved.version).toBe(1);
    expect(saved.sample).toBe(25);
    expect(saved.search?.started).toBe(true);
    expect(saved.search?.complete).toBe(false);
  });

  it("keeps an unfinished stale search and its probe", async () => {
    const dir = await tempDir();
    spyLogs();
    const world = makeCaller(
      [hit({ id: "sp_new", audience: 2000, email: FIXTURE_EMAIL, itunes: "9", rss: "https://rss.example.test/new.xml", hasSponsors: true })],
      []
    );
    const file = join(dir, "checkpoint.json");
    await writeFile(
      file,
      JSON.stringify({
        version: 1,
        sample: null,
        searchSavedAt: "2020-01-01T00:00:00.000Z",
        probeSavedAt: "2020-01-01T00:00:00.000Z",
        search: {
          started: true,
          complete: false,
          queue: [
            {
              pass: "unsponsored",
              hasSponsors: false,
              minAudience: 1000,
              maxAudience: null,
              categoryId: null,
              audienceSplit: false,
              categoryOnly: false,
            },
          ],
          rows: [
            {
              podcastId: "from_disk",
              name: "from_disk",
              itunesId: null,
              rssUrl: null,
              hasSponsors: true,
              audienceSize: 50,
              podscanEmail: null,
              language: "en",
              region: null,
              categories: [],
              lastPostedAt: null,
              episodeCount: null,
              listenerEngagement: null,
              pass: "sponsored",
            },
          ],
          passCounts: { sponsored: 1, unsponsored: 0 },
          cappedSlices: [],
        },
        probe: { from_disk: "ep_old" },
      }),
      "utf8"
    );
    const result = await runImport(parseArgs(["--dry-run"]), deps(dir, world.caller, null));
    expect(result.exitCode).toBe(0);
    const saved = await readCheckpoint(file);
    expect(saved.search?.rows.some((row) => row.podcastId === "from_disk")).toBe(true);
    expect(saved.probe?.from_disk).toBe("ep_old");
  });

  it("writes the checkpoint when a search slice finishes and throttles a split", async () => {
    const dir = await tempDir();
    spyLogs();
    const file = join(dir, "checkpoint.json");
    let nowMs = Date.parse("2026-11-17T12:00:00.000Z");
    const queues: string[][] = [];
    const caller = searchCaller(() => ({
      categories: [{ category_id: "cat_a", category_name: "news", category_display_name: "News" }],
    }));
    const held = await runImport(parseArgs(["--dry-run"]), {
      ...deps(dir, caller, null),
      now: () => new Date(nowMs),
      onCheckpoint: (checkpoint) => {
        queues.push(queueLabels(checkpoint));
      },
    });
    expect(held.exitCode).toBe(0);
    const bands = (queue: string[]) => queue.filter((item) => item.startsWith("band:")).length;
    const catAt = queues.findIndex((queue) => queue.some((item) => item.includes("cat_a")));
    expect(queues[0]?.some((item) => item.startsWith("only:"))).toBe(true);
    expect(catAt).toBeGreaterThan(1);
    expect(bands(queues[catAt] ?? [])).toBeLessThan(bands(queues[catAt - 1] ?? []));
    const mode = await import("node:fs/promises").then((fs) => fs.stat(file));
    expect(mode.mode & 0o777).toBe(0o600);

    const dir2 = await tempDir();
    const advanced: string[][] = [];
    const caller2 = searchCaller(() => {
      nowMs += 60_000;
      return { categories: [{ category_id: "cat_a", category_name: "news", category_display_name: "News" }] };
    });
    const moved = await runImport(parseArgs(["--dry-run"]), {
      ...deps(dir2, caller2, null),
      now: () => new Date(nowMs),
      onCheckpoint: (checkpoint) => {
        advanced.push(queueLabels(checkpoint));
      },
    });
    expect(moved.exitCode).toBe(0);
    const advancedCat = advanced.findIndex((queue) => queue.some((item) => item.includes("cat_a")));
    expect(advancedCat).toBeGreaterThan(0);
    expect(bands(advanced[advancedCat] ?? [])).toBe(bands(advanced[advancedCat - 1] ?? []));
  });

  it("saves contacts every 500 feeds and throttles enrich writes", async () => {
    const dir = await tempDir();
    spyLogs();
    const many = Array.from({ length: 500 }, (_, index) =>
      hit({
        id: `sp_${index}`,
        audience: 2000,
        email: null,
        itunes: null,
        rss: `https://rss.example.test/${index}.xml`,
        hasSponsors: true,
      })
    );
    const world = makeCaller(many, []);
    const contactSizes: number[] = [];
    const run = deps(dir, world.caller, null);
    const first = await runImport(parseArgs(["--dry-run", "--no-enrich"]), {
      ...run,
      onCheckpoint: (checkpoint) => {
        contactSizes.push(Object.keys(checkpoint.contacts ?? {}).length);
      },
    });
    expect(first.exitCode).toBe(0);
    expect(contactSizes.filter((size) => size === 500).length).toBeGreaterThanOrEqual(2);

    const enrichDir = await tempDir();
    const shows = [
      hit({ id: "sp_hi", audience: 300, email: null, itunes: null, rss: null, hasSponsors: true }),
      hit({ id: "sp_mid", audience: 200, email: null, itunes: null, rss: null, hasSponsors: true }),
      hit({ id: "sp_lo", audience: 100, email: null, itunes: null, rss: null, hasSponsors: true }),
    ];
    const enrichWorld = makeCaller(shows, []);
    const enrichSizes: number[] = [];
    const enriched = await runImport(parseArgs(["--dry-run"]), {
      ...deps(enrichDir, enrichWorld.caller, null),
      onCheckpoint: (checkpoint) => {
        if (checkpoint.enrich) enrichSizes.push(Object.keys(checkpoint.enrich).length);
      },
    });
    expect(enriched.exitCode).toBe(0);
    expect(enrichSizes).toContain(1);
    expect(enrichSizes).toContain(3);
    expect(enrichSizes).not.toContain(2);
  });

  it("prints both kept counts and the Podscan calls for the chosen flags", async () => {
    const dir = await tempDir();
    const logs = spyLogs();
    const shows = [
      hit({ id: "sp_lo", audience: 50, email: FIXTURE_EMAIL, itunes: "1", rss: "https://rss.example.test/lo.xml", hasSponsors: true }),
      hit({ id: "sp_hi", audience: 5000, email: FIXTURE_EMAIL, itunes: "2", rss: "https://rss.example.test/hi.xml", hasSponsors: true }),
      hit({ id: "un_hi", audience: 4000, email: null, itunes: null, rss: null, hasSponsors: false }),
    ];
    const world = makeCaller(shows.slice(0, 2), shows.slice(2));
    const result = await runImport(parseArgs(["--dry-run", "--floor", "1000"]), deps(dir, world.caller, null));
    expect(result.exitCode).toBe(0);
    const text = logs.join("\n");
    expect(text).toContain("Kept for --floor 1000: 3");
    expect(text).toContain("Kept for --floor 1000 with --floor-sponsored: 2");
    expect(text).toContain("Kept at 1000 with --floor-sponsored: 2");
    expect(text).toContain("Podscan calls for these flags: 0");
    assertNoSecrets(text);

    const filteredDir = await tempDir();
    const filteredLogs = spyLogs();
    const filtered = makeCaller(shows.slice(0, 2), shows.slice(2));
    const narrowed = await runImport(
      parseArgs(["--dry-run", "--floor", "1000", "--floor-sponsored", "--no-enrich"]),
      deps(filteredDir, filtered.caller, null)
    );
    expect(narrowed.exitCode).toBe(0);
    const probed = filtered.posts.flatMap((body) =>
      Array.isArray(body.podcast_ids) ? body.podcast_ids.map(String) : []
    );
    expect(probed).toContain("sp_hi");
    expect(probed).toContain("un_hi");
    expect(probed).not.toContain("sp_lo");
    expect(filtered.calls.some((call) => call.endsWith("/demographics"))).toBe(false);
    const narrowedText = filteredLogs.join("\n");
    expect(narrowedText).toContain("Podscan calls for these flags: 0");
    expect(narrowedText).toContain("Sponsor probe skipped shows under 1000 because --floor-sponsored is on.");
    assertNoSecrets(narrowedText);
  });

  it("commits a partial checkpoint without enrich calls and keeps saved enrich data", async () => {
    const dir = await tempDir();
    const logs = spyLogs();
    const file = join(dir, "checkpoint.json");
    const contact = {
      appleFeedUrl: null,
      feedSource: "none",
      feedUrl: null,
      feedSkip: null,
      rssEmail: null,
      checks: [],
      syntaxFailureReasons: {},
    };
    const row = (id: string, audience: number) => ({
      podcastId: id,
      name: id,
      itunesId: null,
      rssUrl: null,
      hasSponsors: true,
      audienceSize: audience,
      podscanEmail: null,
      language: "en",
      region: null,
      categories: [],
      lastPostedAt: null,
      episodeCount: null,
      listenerEngagement: { total_listeners: 4 },
      pass: "sponsored",
    });
    await writeFile(
      file,
      JSON.stringify({
        version: 1,
        sample: null,
        searchSavedAt: "2026-11-01T00:00:00.000Z",
        search: {
          started: true,
          complete: false,
          queue: [
            {
              pass: "unsponsored",
              hasSponsors: false,
              minAudience: 1000,
              maxAudience: null,
              categoryId: null,
              audienceSplit: false,
              categoryOnly: false,
            },
          ],
          rows: [row("sp_hi", 5000), row("sp_lo", 50)],
          passCounts: { sponsored: 2, unsponsored: 0 },
          cappedSlices: [],
        },
        probeSavedAt: "2026-11-01T00:00:00.000Z",
        probe: { sp_hi: "ep_hi", sp_lo: "ep_lo" },
        probeCheckSavedAt: "2026-11-01T00:00:00.000Z",
        probeCheck: { pass: true, mismatches: [], checked: 0, checks: [] },
        contactsSavedAt: "2026-11-01T00:00:00.000Z",
        contacts: { sp_hi: contact, sp_lo: contact },
        enrich: { sp_hi: { demographics: { band: "a" }, listener: { total_listeners: 9 } } },
      }),
      "utf8"
    );
    const calls: string[] = [];
    const caller: PodscanCaller = {
      async get(path) {
        calls.push(`GET ${path}`);
        throw new Error("search continued");
      },
      async post() {
        calls.push("POST");
        throw new Error("probe continued");
      },
      rateLimit: () => ({ limit: 120, remaining: 100 }),
    };
    const store = memoryDb([]);
    const wrote = await runImport(
      parseArgs(["--commit", "--partial", "--no-enrich", "--floor", "1000", "--confirm", "2"]),
      deps(dir, caller, store.db)
    );
    expect(wrote.exitCode).toBe(0);
    expect(calls).toEqual([]);
    expect(store.tables.podscan_catalog).toHaveLength(2);
    const hi = store.tables.podscan_catalog.find((item) => item.podscan_id === "sp_hi");
    const lo = store.tables.podscan_catalog.find((item) => item.podscan_id === "sp_lo");
    expect(hi?.demographics).toEqual({ band: "a" });
    expect(hi?.listener_engagement).toEqual({ total_listeners: 9 });
    expect(lo?.demographics).toBeNull();
    expect(lo?.listener_engagement).toEqual({ total_listeners: 4 });
    expect(lo?.sponsor_history).toBeNull();
    expect(lo).not.toHaveProperty("podcast_reach_score");
    expect(lo).not.toHaveProperty("brand_safety");
    const saved = await readCheckpoint(file);
    expect(saved.search?.complete).toBe(false);
    expect(saved.search?.rows).toHaveLength(2);

    const missing = memoryDb([], true);
    const refused = await runImport(
      parseArgs(["--commit", "--partial", "--no-enrich", "--floor", "1000", "--confirm", "2"]),
      deps(dir, caller, missing.db)
    );
    expect(refused.exitCode).toBe(1);
    expect(logs.join("\n")).toContain("Migration 093 is not applied.");
    expect(calls).toEqual([]);

    const wrong = memoryDb([]);
    const mismatch = await runImport(
      parseArgs(["--commit", "--partial", "--floor", "1000", "--confirm", "1"]),
      deps(dir, caller, wrong.db)
    );
    expect(mismatch.exitCode).toBe(1);
    expect(logs.join("\n")).toContain("Refusing to write. --confirm must equal the kept count for this floor (2).");
    expect(wrong.upserts).toEqual([]);
    assertNoSecrets(logs.join("\n"));
  });

  it("resumes an older checkpoint without searching again and fetches analysis for old enrich rows", async () => {
    const dir = await tempDir();
    const logs = spyLogs();
    const file = join(dir, "checkpoint.json");
    const oldRow = (id: string, audience: number) => ({
      podcastId: id,
      name: id,
      itunesId: null,
      rssUrl: null,
      hasSponsors: true,
      audienceSize: audience,
      podscanEmail: null,
      language: "en",
      region: null,
      categories: [],
      lastPostedAt: null,
      episodeCount: null,
      listenerEngagement: { total_listeners: 4 },
      pass: "sponsored",
    });
    const contact = emptyContact();
    await writeFile(
      file,
      JSON.stringify({
        version: 1,
        sample: null,
        searchSavedAt: "2026-11-01T00:00:00.000Z",
        search: {
          started: true,
          complete: true,
          queue: [],
          rows: [oldRow("old_hi", 8000), oldRow("old_lo", 1200)],
          passCounts: { sponsored: 2, unsponsored: 0 },
          cappedSlices: [],
        },
        probeSavedAt: "2026-11-01T00:00:00.000Z",
        probe: { old_hi: "ep_hi", old_lo: "ep_lo" },
        probeCheckSavedAt: "2026-11-01T00:00:00.000Z",
        probeCheck: { pass: true, mismatches: [], checked: 0, checks: [] },
        contactsSavedAt: "2026-11-01T00:00:00.000Z",
        contacts: { old_hi: contact, old_lo: contact },
        enrich: { old_hi: { demographics: { band: "a" }, listener: { total_listeners: 9 } } },
      }),
      "utf8"
    );
    const calls: string[] = [];
    const caller: PodscanCaller = {
      async get<T>(path: string): Promise<T> {
        calls.push(path);
        if (path.endsWith("/demographics")) return { ok: true } as T;
        if (path.endsWith("/analysis")) {
          return {
            episodes_analyzed: 6,
            sponsors: [{ name: "Acme", episode_count: 2, url: "https://secret.example/acme" }],
          } as T;
        }
        throw new Error("search continued");
      },
      async post() {
        throw new Error("probe continued");
      },
      rateLimit: () => ({ limit: 120, remaining: 100 }),
    };
    const store = memoryDb([]);
    const wrote = await runImport(
      parseArgs(["--commit", "--floor", "1000", "--confirm", "2"]),
      deps(dir, caller, store.db)
    );
    expect(wrote.exitCode).toBe(0);
    expect(calls.some((path) => path === "/podcasts/search")).toBe(false);
    expect(calls.filter((path) => path.endsWith("/demographics"))).toEqual(["/podcasts/old_lo/demographics"]);
    expect(calls.filter((path) => path.endsWith("/analysis")).sort()).toEqual([
      "/podcasts/old_hi/analysis",
      "/podcasts/old_lo/analysis",
    ]);
    expect(calls.some((path) => path === "/podcasts/old_hi" || path === "/podcasts/old_lo")).toBe(false);
    const hi = store.tables.podscan_catalog.find((row) => row.podscan_id === "old_hi");
    const lo = store.tables.podscan_catalog.find((row) => row.podscan_id === "old_lo");
    expect(hi?.demographics).toEqual({ band: "a" });
    expect(hi?.listener_engagement).toEqual({ total_listeners: 9 });
    expect(lo?.demographics).toEqual({ ok: true });
    expect(lo?.listener_engagement).toEqual({ total_listeners: 4 });
    expect(hi?.sponsor_history).toEqual({
      sponsors: [{ name: "Acme", episode_count: 2 }],
      episode_counts: { episodes_analyzed: 6 },
    });
    expect(JSON.stringify(store.tables.podscan_catalog)).not.toContain("http");
    const saved = await readCheckpoint(file);
    expect(saved.search?.complete).toBe(true);
    expect(saved.search?.rows.map((row) => row.podcastId).sort()).toEqual(["old_hi", "old_lo"]);
    expect(logs.join("\n")).not.toContain("Starting the search over");
    assertNoSecrets(logs.join("\n"));
  });

  it("continues an older unfinished search from its queue", async () => {
    const dir = await tempDir();
    const logs = spyLogs();
    const file = join(dir, "checkpoint.json");
    const searches: Array<Record<string, string | number | boolean | undefined>> = [];
    await writeFile(
      file,
      JSON.stringify({
        version: 1,
        sample: null,
        searchSavedAt: "2026-11-01T00:00:00.000Z",
        search: {
          started: true,
          complete: false,
          queue: [
            {
              pass: "unsponsored",
              hasSponsors: false,
              minAudience: 1000,
              maxAudience: null,
              categoryId: null,
              audienceSplit: false,
              categoryOnly: false,
            },
          ],
          rows: [
            {
              podcastId: "from_disk",
              name: "from_disk",
              itunesId: null,
              rssUrl: null,
              hasSponsors: true,
              audienceSize: 50,
              podscanEmail: null,
              language: "en",
              region: null,
              categories: [],
              lastPostedAt: null,
              episodeCount: null,
              listenerEngagement: { total_listeners: 4 },
              pass: "sponsored",
            },
          ],
          passCounts: { sponsored: 1, unsponsored: 0 },
          cappedSlices: [],
        },
      }),
      "utf8"
    );
    const caller: PodscanCaller = {
      async get<T>(path: string, params?: Record<string, string | number | boolean | undefined>): Promise<T> {
        if (path === "/podcasts/search") {
          searches.push(params ?? {});
          return {
            podcasts: [],
            pagination: { total: 0, per_page: 50, current_page: 1, last_page: 1, from: null, to: null },
          } as T;
        }
        if (path === "/categories") return { categories: [] } as T;
        if (path.endsWith("/demographics")) return { ok: true } as T;
        if (path.endsWith("/analysis")) return { episodes_analyzed: 0, sponsors: [] } as T;
        if (path.endsWith("/latest/sponsor")) return { posted_at: "2026-11-01T00:00:00.000Z" } as T;
        throw Object.assign(new Error("missing"), { status: 404 });
      },
      async post<T>(_path: string, body: Record<string, unknown>): Promise<T> {
        const ids = Array.isArray(body.podcast_ids) ? body.podcast_ids.map(String) : [];
        const results: Record<string, string | null> = {};
        for (const id of ids) results[id] = id === "from_disk" ? "ep_old" : null;
        return { results } as T;
      },
      rateLimit: () => ({ limit: 120, remaining: 100 }),
    };
    const result = await runImport(parseArgs(["--dry-run", "--no-enrich"]), deps(dir, caller, null));
    expect(result.exitCode).toBe(0);
    expect(searches[0]?.has_sponsors).toBe(false);
    expect(searches[0]?.min_audience_size).toBe(1000);
    expect(searches.some((params) => params.has_sponsors === true && params.min_audience_size == null)).toBe(false);
    const saved = await readCheckpoint(file);
    expect(saved.search?.rows.some((row) => row.podcastId === "from_disk")).toBe(true);
    expect(saved.search?.rows.find((row) => row.podcastId === "from_disk")).not.toHaveProperty("reachScore");
    expect(logs.join("\n")).not.toContain("Starting the search over");
    assertNoSecrets(logs.join("\n"));
  });

  it("writes below-gate shows when the daily budget stops during enrich", async () => {
    const dir = await tempDir();
    const logs = spyLogs();
    const file = join(dir, "checkpoint.json");
    const rows = [
      scoredRow("q_hi", 8000, "sponsored", 40),
      scoredRow("q_lo", 7000, "sponsored", 30),
      scoredRow("u_hi", 2000, "unsponsored", 2),
      scoredRow("u_lo", 1500, "unsponsored", 1),
      scoredRow("drop", 100, "unsponsored", 1),
    ];
    await writeFile(file, JSON.stringify(finishedCheckpoint(rows)), "utf8");
    const calls: string[] = [];
    let podscanCalls = 0;
    const caller = detailCaller(calls, () => ({ podcast_reach_score: 1, brand_safety: { max_risk_level: "low" } }));
    const limited: PodscanCaller = {
      async get(path, params) {
        podscanCalls += 1;
        if (podscanCalls === 3) {
          throw Object.assign(new Error("daily quota"), {
            status: 429,
            retryAfter: 7200,
            rateLimitRemaining: 0,
          });
        }
        return caller.get(path, params);
      },
      post: (path, body) => caller.post(path, body),
      rateLimit: () => caller.rateLimit(),
    };
    const store = memoryDb([]);
    const stopped = await runImport(
      parseArgs([
        "--commit",
        "--floor",
        "1000",
        "--confirm",
        "4",
        "--enrich-min-audience",
        "5000",
        "--enrich-min-panel-listeners",
        "10",
        "--backfill-scoring-fields",
      ]),
      deps(dir, limited, store.db)
    );
    expect(stopped.exitCode).toBe(0);
    expect(logs.join("\n")).toContain("Upserted 3 of 4. Re-run the same command to continue.");
    expect(store.tables.podscan_catalog.map((row) => row.podscan_id).sort()).toEqual(["q_hi", "u_hi", "u_lo"]);
    const contacts = store.tables.show_contacts.map((row) => row.podscan_id);
    expect(contacts.sort()).toEqual(["q_hi", "u_hi", "u_lo"]);
    const below = store.tables.podscan_catalog.find((row) => row.podscan_id === "u_lo");
    expect(below?.listener_engagement).toEqual({ total_listeners: 1 });
    expect(below?.demographics).toBeNull();
    expect(below?.sponsor_history).toBeNull();
    expect(calls.some((path) => path === "/podcasts/u_lo" || path === "/podcasts/q_hi")).toBe(false);
    expect(logs.join("\n")).not.toContain("Backfill updated");
    assertNoSecrets(logs.join("\n"));
  });

  it("refuses a commit when migration 097 is missing", async () => {
    const dir = await tempDir();
    const logs = spyLogs();
    const calls: string[] = [];
    const caller: PodscanCaller = {
      async get(path) {
        calls.push(path);
        throw new Error("should not call");
      },
      async post() {
        throw new Error("should not call");
      },
      rateLimit: () => ({ limit: 120, remaining: 100 }),
    };
    const store = memoryDb([], false, true);
    const result = await runImport(
      parseArgs(["--commit", "--floor", "1000", "--confirm", "1"]),
      deps(dir, caller, store.db)
    );
    expect(result.exitCode).toBe(1);
    expect(logs.join("\n")).toContain("Migration 097 is not applied.");
    expect(calls).toEqual([]);
    expect(store.upserts).toEqual([]);
    assertNoSecrets(logs.join("\n"));
  });

  it("reports gated enrich calls apart from backfill calls", async () => {
    const dir = await tempDir();
    const logs = spyLogs();
    const rows = [9000, 8000, 7000, 6000, 5500, 5000, 2000].map((audience, index) =>
      scoredRow(`pd_${index}`, audience, "sponsored", audience >= 5000 ? 20 : 1)
    );
    const enrich: Record<string, unknown> = {};
    for (const row of rows.slice(0, 5)) {
      enrich[row.podcastId] = {
        demographics: { ok: true },
        listener: row.listenerEngagement,
        sponsorHistory: { sponsors: [], episode_counts: { episodes_analyzed: 1 } },
      };
    }
    await writeFile(join(dir, "checkpoint.json"), JSON.stringify(finishedCheckpoint(rows, { enrich })), "utf8");
    const caller: PodscanCaller = {
      async get() {
        throw new Error("dry run should not enrich the remainder");
      },
      async post() {
        throw new Error("probe continued");
      },
      rateLimit: () => ({ limit: 120, remaining: 100 }),
    };
    const result = await runImport(
      parseArgs([
        "--dry-run",
        "--floor",
        "1000",
        "--enrich-min-audience",
        "5000",
        "--enrich-min-panel-listeners",
        "10",
        "--backfill-scoring-fields",
      ]),
      deps(dir, caller, null)
    );
    expect(result.exitCode).toBe(0);
    const text = logs.join("\n");
    expect(text).toContain("Podscan calls for these flags: 2");
    expect(text).toContain("Write run at 1000: calls 2, days 1");
    expect(text).toContain("Backfill scoring calls: 7 to 14");
    expect(text).toContain("Backfill scoring days: 1 to 1");
    assertNoSecrets(text);
  });

  it("backfills scoring only after the write, gated shows first, and keeps a partial backfill", async () => {
    const dir = await tempDir();
    const logs = spyLogs();
    const rows = [
      scoredRow("g_hi", 9000, "sponsored", 40),
      scoredRow("g_lo", 6000, "sponsored", 3),
      scoredRow("r_hi", 4000, "unsponsored", 2),
      scoredRow("r_lo", 2000, "unsponsored", 1),
      scoredRow("drop", 100, "unsponsored", 1),
    ];
    const enrich: Record<string, unknown> = {};
    for (const row of rows) {
      if (row.audienceSize < 1000 && row.pass !== "sponsored") continue;
      enrich[row.podcastId] = {
        demographics: { ok: true },
        listener: row.listenerEngagement,
        sponsorHistory: { sponsors: [], episode_counts: {} },
      };
    }
    await writeFile(join(dir, "checkpoint.json"), JSON.stringify(finishedCheckpoint(rows, { enrich })), "utf8");
    const order: string[] = [];
    const calls: string[] = [];
    const caller = detailCaller(calls, (id) => ({
      podcast_id: id,
      podcast_reach_score: id === "g_hi" ? 90 : id === "g_lo" ? 60 : id === "r_hi" ? 40 : 20,
      brand_safety: { max_risk_level: "low", most_common_recommendation: "safe" },
      podcast_description: "skip me",
      reach: { email: FIXTURE_EMAIL, website: "https://secret.example" },
    }));
    const wrapped: PodscanCaller = {
      get: (path, params) => {
        order.push(`GET ${path}`);
        return caller.get(path, params);
      },
      post: (path, body) => caller.post(path, body),
      rateLimit: () => caller.rateLimit(),
    };
    const store = memoryDb([]);
    const original = store.db.from.bind(store.db);
    store.db.from = (table: string) => {
      const query = original(table);
      return {
        ...query,
        upsert: async (batch, options) => {
          order.push(`UPSERT ${table}`);
          return query.upsert(batch, options);
        },
      };
    };
    const args = [
      "--commit",
      "--floor",
      "1000",
      "--confirm",
      "4",
      "--enrich-min-audience",
      "5000",
      "--enrich-min-panel-listeners",
      "10",
      "--backfill-scoring-fields",
    ];
    const stopped = await runImport(
      parseArgs([...args, "--max-podscan-calls", "2"]),
      deps(dir, wrapped, store.db)
    );
    expect(stopped.exitCode).toBe(0);
    const firstDetail = order.findIndex((item) => item === "GET /podcasts/g_hi");
    const catalogWrite = order.findIndex((item) => item === "UPSERT podscan_catalog");
    const contactWrite = order.findIndex((item) => item === "UPSERT show_contacts");
    expect(catalogWrite).toBeGreaterThanOrEqual(0);
    expect(contactWrite).toBeGreaterThan(catalogWrite);
    expect(firstDetail).toBeGreaterThan(contactWrite);
    expect(calls.filter((path) => /^\/podcasts\/[^/]+$/.test(path))).toEqual(["/podcasts/g_hi", "/podcasts/g_lo"]);
    expect(store.tables.podscan_catalog.find((row) => row.podscan_id === "g_hi")?.podcast_reach_score).toBe(90);
    expect(store.tables.podscan_catalog.find((row) => row.podscan_id === "g_lo")?.brand_safety).toEqual({
      max_risk_level: "low",
      most_common_recommendation: "safe",
    });
    expect(store.tables.podscan_catalog.find((row) => row.podscan_id === "r_hi")).not.toHaveProperty("podcast_reach_score");
    expect(store.tables.podscan_catalog.find((row) => row.podscan_id === "drop")).toBeUndefined();
    expect(JSON.stringify(store.tables.podscan_catalog)).not.toContain("http");
    expect(JSON.stringify(store.tables.podscan_catalog)).not.toContain("skip me");

    const againCalls: string[] = [];
    const again = detailCaller(againCalls, (id) => ({
      podcast_id: id,
      podcast_reach_score: id === "r_hi" ? 40 : 20,
      brand_safety: { max_risk_level: "medium", most_common_recommendation: "warning" },
    }));
    const finished = await runImport(parseArgs(args), deps(dir, again, store.db));
    expect(finished.exitCode).toBe(0);
    expect(againCalls.filter((path) => /^\/podcasts\/[^/]+$/.test(path))).toEqual([
      "/podcasts/r_hi",
      "/podcasts/r_lo",
    ]);
    expect(store.tables.podscan_catalog.find((row) => row.podscan_id === "g_hi")?.podcast_reach_score).toBe(90);
    expect(store.tables.podscan_catalog.find((row) => row.podscan_id === "r_lo")?.podcast_reach_score).toBe(20);
    expect(logs.join("\n")).toContain("Backfill updated 2 of 4. Re-run the same command to continue.");
    assertNoSecrets(logs.join("\n"));
  });

  it("does not backfill unless the flag is set", async () => {
    const dir = await tempDir();
    spyLogs();
    const rows = [scoredRow("kept", 8000, "sponsored", 20)];
    const enrich = {
      kept: {
        demographics: { ok: true },
        listener: rows[0].listenerEngagement,
        sponsorHistory: { sponsors: [], episode_counts: {} },
      },
    };
    await writeFile(join(dir, "checkpoint.json"), JSON.stringify(finishedCheckpoint(rows, { enrich })), "utf8");
    const calls: string[] = [];
    const store = memoryDb([]);
    const result = await runImport(
      parseArgs(["--commit", "--floor", "1000", "--confirm", "1"]),
      deps(dir, detailCaller(calls, () => ({ podcast_reach_score: 1, brand_safety: { max_risk_level: "low" } })), store.db)
    );
    expect(result.exitCode).toBe(0);
    expect(calls.filter((path) => path === "/podcasts/kept")).toEqual([]);
    expect(store.tables.podscan_catalog[0]).not.toHaveProperty("podcast_reach_score");
  });

  it("falls back to brand safety once and marks nulls only after both calls", async () => {
    const dir = await tempDir();
    const logs = spyLogs();
    const rows = [
      scoredRow("missing", 9000, "sponsored", 20),
      scoredRow("partial", 8000, "sponsored", 20),
      scoredRow("ready", 7000, "sponsored", 20),
      scoredRow("empty", 6000, "sponsored", 20),
    ];
    const enrich: Record<string, unknown> = {};
    for (const row of rows) {
      enrich[row.podcastId] = {
        demographics: { ok: true },
        listener: row.listenerEngagement,
        sponsorHistory: { sponsors: [], episode_counts: {} },
      };
    }
    await writeFile(join(dir, "checkpoint.json"), JSON.stringify(finishedCheckpoint(rows, { enrich })), "utf8");
    const calls: string[] = [];
    const caller: PodscanCaller = {
      async get<T>(path: string): Promise<T> {
        calls.push(path);
        if (path === "/podcasts/missing" || path === "/podcasts/empty") {
          throw Object.assign(new Error("missing"), { status: 404 });
        }
        if (path === "/podcasts/missing/brand-safety") {
          return {
            aggregation: { max_risk_level: "low", most_common_recommendation: "safe" },
            categories: [{ evidence: [{ excerpt: FIXTURE_EMAIL }] }],
          } as T;
        }
        if (path === "/podcasts/empty/brand-safety") {
          throw Object.assign(new Error("missing"), { status: 404 });
        }
        if (path === "/podcasts/partial") return { podcast_reach_score: 44, brand_safety: null } as T;
        if (path === "/podcasts/partial/brand-safety") {
          return { aggregation: { max_risk_level: "medium", most_common_recommendation: "warning" } } as T;
        }
        if (path === "/podcasts/ready") {
          return { podcast_reach_score: 10, brand_safety: { max_risk_level: "none" } } as T;
        }
        throw new Error("unexpected path");
      },
      async post() {
        throw new Error("probe continued");
      },
      rateLimit: () => ({ limit: 120, remaining: 100 }),
    };
    const store = memoryDb([]);
    const args = [
      "--commit",
      "--floor",
      "1000",
      "--confirm",
      "4",
      "--backfill-scoring-fields",
    ];
    const first = await runImport(parseArgs(args), deps(dir, caller, store.db));
    expect(first.exitCode).toBe(0);
    expect(calls.filter((path) => path.includes("brand-safety")).sort()).toEqual([
      "/podcasts/empty/brand-safety",
      "/podcasts/missing/brand-safety",
      "/podcasts/partial/brand-safety",
    ]);
    expect(calls).not.toContain("/podcasts/ready/brand-safety");
    const row = (id: string) => store.tables.podscan_catalog.find((item) => item.podscan_id === id);
    expect(row("missing")?.podcast_reach_score).toBeNull();
    expect(row("missing")?.brand_safety).toEqual({ max_risk_level: "low", most_common_recommendation: "safe" });
    expect(JSON.stringify(row("missing")?.brand_safety)).not.toContain("@");
    expect(row("partial")?.podcast_reach_score).toBe(44);
    expect(row("partial")?.brand_safety).toEqual({
      max_risk_level: "medium",
      most_common_recommendation: "warning",
    });
    expect(row("ready")?.brand_safety).toEqual({ max_risk_level: "none" });
    expect(row("empty")?.podcast_reach_score).toBeNull();
    expect(row("empty")?.brand_safety).toBeNull();
    const before = calls.length;
    const again = await runImport(parseArgs(args), deps(dir, caller, store.db));
    expect(again.exitCode).toBe(0);
    expect(calls.length).toBe(before);
    assertNoSecrets(logs.join("\n"));
  });

  it("keeps the reach score when the limit stops on the brand safety fallback", async () => {
    const dir = await tempDir();
    const logs = spyLogs();
    const rows = [scoredRow("held", 8000, "sponsored", 20)];
    const enrich = {
      held: {
        demographics: { ok: true },
        listener: rows[0].listenerEngagement,
        sponsorHistory: { sponsors: [], episode_counts: {} },
      },
    };
    await writeFile(join(dir, "checkpoint.json"), JSON.stringify(finishedCheckpoint(rows, { enrich })), "utf8");
    const firstCalls: string[] = [];
    const stoppedCaller: PodscanCaller = {
      async get<T>(path: string): Promise<T> {
        firstCalls.push(path);
        if (path === "/podcasts/held") return { podcast_reach_score: 77 } as T;
        throw Object.assign(new Error("daily quota"), {
          status: 429,
          retryAfter: 7200,
          rateLimitRemaining: 0,
        });
      },
      async post() {
        throw new Error("probe continued");
      },
      rateLimit: () => ({ limit: 120, remaining: 100 }),
    };
    const store = memoryDb([]);
    const args = ["--commit", "--floor", "1000", "--confirm", "1", "--backfill-scoring-fields"];
    const stopped = await runImport(parseArgs(args), deps(dir, stoppedCaller, store.db));
    expect(stopped.exitCode).toBe(0);
    expect(firstCalls).toEqual(["/podcasts/held", "/podcasts/held/brand-safety"]);
    expect(store.tables.podscan_catalog[0]).not.toHaveProperty("podcast_reach_score");
    const saved = await readCheckpoint(join(dir, "checkpoint.json"));
    expect(saved.scoring?.held).toEqual({ reachScore: 77, brandSafety: null, safetyPending: true });
    const againCalls: string[] = [];
    const againCaller: PodscanCaller = {
      async get<T>(path: string): Promise<T> {
        againCalls.push(path);
        if (path === "/podcasts/held") throw new Error("detail repeated");
        if (path === "/podcasts/held/brand-safety") {
          return { aggregation: { max_risk_level: "low", most_common_recommendation: "safe" } } as T;
        }
        throw new Error("unexpected path");
      },
      async post() {
        throw new Error("probe continued");
      },
      rateLimit: () => ({ limit: 120, remaining: 100 }),
    };
    const finished = await runImport(parseArgs(args), deps(dir, againCaller, store.db));
    expect(finished.exitCode).toBe(0);
    expect(againCalls).toEqual(["/podcasts/held/brand-safety"]);
    const row = store.tables.podscan_catalog.find((item) => item.podscan_id === "held");
    expect(row?.podcast_reach_score).toBe(77);
    expect(row?.brand_safety).toEqual({ max_risk_level: "low", most_common_recommendation: "safe" });
    const after = await readCheckpoint(join(dir, "checkpoint.json"));
    expect(after.scoring?.held).toEqual({
      reachScore: 77,
      brandSafety: { max_risk_level: "low", most_common_recommendation: "safe" },
    });
    assertNoSecrets(logs.join("\n"));
  });

  it("does not mark a show done when the brand safety call fails", async () => {
    const dir = await tempDir();
    const logs = spyLogs();
    const rows = [scoredRow("boom", 9000, "sponsored", 20)];
    const enrich = {
      boom: {
        demographics: { ok: true },
        listener: rows[0].listenerEngagement,
        sponsorHistory: { sponsors: [], episode_counts: {} },
      },
    };
    await writeFile(join(dir, "checkpoint.json"), JSON.stringify(finishedCheckpoint(rows, { enrich })), "utf8");
    const calls: string[] = [];
    const caller: PodscanCaller = {
      async get<T>(path: string): Promise<T> {
        calls.push(path);
        if (path === "/podcasts/boom") throw Object.assign(new Error("missing"), { status: 404 });
        throw Object.assign(new Error("down"), { status: 400 });
      },
      async post() {
        throw new Error("probe continued");
      },
      rateLimit: () => ({ limit: 120, remaining: 100 }),
    };
    const store = memoryDb([]);
    const result = await runImport(
      parseArgs(["--commit", "--floor", "1000", "--confirm", "1", "--backfill-scoring-fields"]),
      deps(dir, caller, store.db)
    );
    expect(result.exitCode).toBe(1);
    expect(calls).toEqual(["/podcasts/boom", "/podcasts/boom/brand-safety"]);
    expect(store.tables.podscan_catalog[0]).not.toHaveProperty("podcast_reach_score");
    const saved = await readCheckpoint(join(dir, "checkpoint.json"));
    expect(saved.scoring?.boom).toBeUndefined();
    assertNoSecrets(logs.join("\n"));
  });

  it("does not null stored scores when a batch mixes rows with and without them", async () => {
    const dir = await tempDir();
    spyLogs();
    const oldRow = scoredRow("old_show", 9000, "sponsored", 20);
    const freshRow = {
      ...scoredRow("new_show", 8000, "sponsored", 20),
      reachScore: 55,
      brandSafety: { max_risk_level: "low" },
    };
    const enrich = {
      old_show: {
        demographics: { ok: true },
        listener: oldRow.listenerEngagement,
        sponsorHistory: { sponsors: [], episode_counts: {} },
      },
      new_show: {
        demographics: { ok: true },
        listener: freshRow.listenerEngagement,
        sponsorHistory: { sponsors: [], episode_counts: {} },
      },
    };
    await writeFile(
      join(dir, "checkpoint.json"),
      JSON.stringify(finishedCheckpoint([oldRow, freshRow], { enrich })),
      "utf8"
    );
    const store = supabaseBatchDb([
      {
        podscan_id: "old_show",
        podcast_reach_score: 80,
        brand_safety: { max_risk_level: "medium" },
      },
    ]);
    const result = await runImport(
      parseArgs(["--commit", "--floor", "1000", "--confirm", "2"]),
      deps(dir, detailCaller([], () => { throw new Error("no podscan"); }), store.db)
    );
    expect(result.exitCode).toBe(0);
    const old = store.tables.podscan_catalog.find((row) => row.podscan_id === "old_show");
    const fresh = store.tables.podscan_catalog.find((row) => row.podscan_id === "new_show");
    expect(old?.podcast_reach_score).toBe(80);
    expect(old?.brand_safety).toEqual({ max_risk_level: "medium" });
    expect(fresh?.podcast_reach_score).toBe(55);
    expect(fresh?.brand_safety).toEqual({ max_risk_level: "low" });
    const catalogBatches = store.upserts.filter((item) => item.table === "podscan_catalog");
    expect(catalogBatches).toHaveLength(2);
    expect(catalogBatches.some((item) => item.rows.every((row) => !("podcast_reach_score" in row)))).toBe(true);
    expect(catalogBatches.some((item) => item.rows.every((row) => "podcast_reach_score" in row))).toBe(true);
  });

  it("passes sanitized catalog, contact, and backfill rows to upsert", async () => {
    const dir = await tempDir();
    const logs = spyLogs();
    const nul = "\u0000";
    const high = "\uD800";
    const low = "\uDC00";
    const emoji = "\uD83D\uDE00";
    const dirtyName = `Show${nul}Name${emoji}${high}`;
    const dirtyEmail = `owner${nul}@sponsor.example`;
    const row = {
      ...scoredRow("nul_show", 4000, "sponsored", 20),
      name: dirtyName,
      categories: [`News${nul}`, `${high}Talk`],
    };
    const enrich = {
      nul_show: {
        demographics: { age: `25${nul}`, rings: [{ label: `a${high}b` }, 7] },
        listener: { total_listeners: 20, note: `panel${nul}` },
        sponsorHistory: {
          sponsors: [{ name: `Acme${nul}`, episode_count: 2 }],
          episode_counts: { [`ep${nul}`]: 2 },
        },
      },
    };
    const checkpoint = finishedCheckpoint([row], { enrich });
    checkpoint.contacts = {
      nul_show: {
        ...emptyContact(),
        checks: [
          {
            source: "podscan",
            email: dirtyEmail,
            syntaxOk: true,
            mxOk: true,
            status: "ok",
            syntaxFailReason: null,
          },
        ],
      },
    };
    await writeFile(join(dir, "checkpoint.json"), JSON.stringify(checkpoint), "utf8");
    const store = memoryDb([]);
    const caller = detailCaller([], () => ({
      podcast_reach_score: 7,
      brand_safety: { [`risk${nul}`]: `lo${nul}w`, score: 1, flags: [true, null], note: `${low}safe` },
    }));
    const result = await runImport(
      parseArgs([
        "--commit",
        "--floor",
        "1000",
        "--confirm",
        "1",
        "--no-enrich",
        "--backfill-scoring-fields",
      ]),
      deps(dir, caller, store.db)
    );
    expect(result.exitCode).toBe(0);
    const catalogWrites = store.upserts.filter((item) => item.table === "podscan_catalog");
    const contactWrite = store.upserts.find((item) => item.table === "show_contacts");
    expect(catalogWrites).toHaveLength(2);
    expect(contactWrite?.rows).toHaveLength(1);
    const main = catalogWrites[0].rows[0];
    const backfill = catalogWrites[1].rows[0];
    expect(main?.name).toBe(`ShowName${emoji}`);
    expect(main?.categories).toEqual(["News", "Talk"]);
    expect(main?.demographics).toEqual({ age: "25", rings: [{ label: "ab" }, 7] });
    expect(main?.listener_engagement).toEqual({ total_listeners: 20, note: "panel" });
    expect(main?.sponsor_history).toEqual({
      sponsors: [{ name: "Acme", episode_count: 2 }],
      episode_counts: { ep: 2 },
    });
    expect(main?.podscan_audience_estimate).toBe(4000);
    expect(main).not.toHaveProperty("podcast_reach_score");
    expect(contactWrite?.rows[0].email).toBe("owner@sponsor.example");
    expect(contactWrite?.rows[0].syntax_ok).toBe(true);
    expect(backfill?.podcast_reach_score).toBe(7);
    expect(backfill?.brand_safety).toEqual({ risk: "low", score: 1, flags: [true, null], note: "safe" });
    for (const item of store.upserts) {
      expect(hasUnstorableText(item.rows)).toBe(false);
    }
    const saved = await readCheckpoint(join(dir, "checkpoint.json"));
    expect(saved.search?.rows[0]?.name).toBe(dirtyName);
    expect(saved.contacts?.nul_show.checks[0]?.email).toBe(dirtyEmail);
    const storedSafety = saved.scoring?.nul_show.brandSafety as Record<string, unknown>;
    expect(Object.keys(storedSafety).some((key) => key.includes(nul))).toBe(true);
    expect(Object.values(storedSafety).some((value) => typeof value === "string" && value.includes(nul))).toBe(true);
    assertNoSecrets(logs.join("\n"));
  });

  it("logs a write failure with code, table, batch, and count and no address", async () => {
    const dir = await tempDir();
    const logs = spyLogs();
    const row = { ...scoredRow("bad_show", 4000, "sponsored", 20), name: FIXTURE_EMAIL };
    await writeFile(join(dir, "checkpoint.json"), JSON.stringify(finishedCheckpoint([row])), "utf8");
    const store = memoryDb([]);
    const inner = store.db.from.bind(store.db);
    store.db.from = (table: string) => {
      const query = inner(table);
      return {
        select: query.select.bind(query),
        upsert: async (rows: Record<string, unknown>[], options: { onConflict: string }) => {
          store.upserts.push({ table, onConflict: options.onConflict, rows });
          const error: { code?: string } = { code: "22P05" };
          Object.assign(error, {
            message: `invalid byte sequence ${FIXTURE_EMAIL}`,
            details: FIXTURE_EMAIL,
            hint: `row ${FIXTURE_EMAIL}`,
          });
          return { data: null, error };
        },
      };
    };
    const result = await runImport(
      parseArgs(["--commit", "--floor", "1000", "--confirm", "1", "--no-enrich"]),
      deps(dir, detailCaller([], () => { throw new Error("no podscan"); }), store.db)
    );
    expect(result.exitCode).toBe(1);
    const text = logs.join("\n");
    expect(text).toContain("podscan-import write failed code=22P05 table=podscan_catalog batch=0 rows=1");
    expect(text).not.toContain("@");
    expect(text).not.toContain(FIXTURE_EMAIL);
    expect(text).not.toContain("invalid byte");
    expect(text).not.toContain("details");
    expect(store.upserts).toHaveLength(1);
    expect(store.upserts[0].rows[0].name).toBe(FIXTURE_EMAIL);
  });
});

function supabaseBatchDb(catalog: Array<Record<string, unknown>>) {
  const tables: Record<string, Array<Record<string, unknown>>> = {
    shows: [],
    podscan_catalog: catalog.map((row) => ({ ...row })),
    show_contacts: [],
  };
  const upserts: Array<{ table: string; onConflict: string; rows: Record<string, unknown>[] }> = [];
  const db: Db = {
    from(table: string) {
      return {
        select() {
          return {
            async limit() {
              return { data: [], error: null };
            },
            async in(column, values) {
              const rows = (tables[table] ?? []).filter((row) => values.includes(String(row[column] ?? "")));
              return { data: rows as unknown as ShowLink[], error: null };
            },
          };
        },
        async upsert(rows, options) {
          upserts.push({ table, onConflict: options.onConflict, rows: rows.map((row) => ({ ...row })) });
          const columns = new Set<string>();
          for (const row of rows) {
            for (const key of Object.keys(row)) columns.add(key);
          }
          const keys = options.onConflict.split(",").map((key) => key.trim());
          const existing = tables[table] ?? [];
          for (const row of rows) {
            const full: Record<string, unknown> = {};
            for (const column of columns) full[column] = column in row ? row[column] : null;
            const idx = existing.findIndex((item) => keys.every((key) => item[key] === full[key]));
            if (idx === -1) existing.push(full);
            else existing[idx] = { ...existing[idx], ...full };
          }
          tables[table] = existing;
          return { data: null, error: null };
        },
      };
    },
  };
  return { db, tables, upserts };
}

function emptyContact(): Record<string, unknown> {
  return {
    appleFeedUrl: null,
    feedSource: "none",
    feedUrl: null,
    feedSkip: null,
    rssEmail: null,
    checks: [
      {
        source: "podscan",
        email: FIXTURE_EMAIL,
        syntaxOk: true,
        mxOk: true,
        status: "ok",
        syntaxFailReason: null,
      },
    ],
    syntaxFailureReasons: {},
  };
}

function hasUnstorableText(value: unknown): boolean {
  if (typeof value === "string") {
    if (value.includes("\u0000")) return true;
    for (let i = 0; i < value.length; i += 1) {
      const code = value.charCodeAt(i);
      if (code >= 0xd800 && code <= 0xdbff) {
        const next = value.charCodeAt(i + 1);
        if (next >= 0xdc00 && next <= 0xdfff) {
          i += 1;
          continue;
        }
        return true;
      }
      if (code >= 0xdc00 && code <= 0xdfff) return true;
    }
    return false;
  }
  if (Array.isArray(value)) return value.some((item) => hasUnstorableText(item));
  if (value && typeof value === "object") {
    return Object.entries(value).some(([key, item]) => hasUnstorableText(key) || hasUnstorableText(item));
  }
  return false;
}

function scoredRow(
  id: string,
  audience: number,
  pass: "sponsored" | "unsponsored",
  listeners: number
): Record<string, unknown> & { podcastId: string; audienceSize: number; pass: string; listenerEngagement: { total_listeners: number } } {
  return {
    podcastId: id,
    name: id,
    itunesId: null,
    rssUrl: null,
    hasSponsors: pass === "sponsored",
    audienceSize: audience,
    podscanEmail: null,
    language: "en",
    region: null,
    categories: [],
    lastPostedAt: null,
    episodeCount: null,
    listenerEngagement: { total_listeners: listeners },
    pass,
  };
}

function finishedCheckpoint(rows: Array<{ podcastId: string; pass: string }>, extra: Record<string, unknown> = {}): Record<string, unknown> {
  const contact = emptyContact();
  const probe: Record<string, string | null> = {};
  const contacts: Record<string, unknown> = {};
  for (const row of rows) {
    probe[row.podcastId] = row.pass === "sponsored" ? `ep_${row.podcastId}` : null;
    contacts[row.podcastId] = contact;
  }
  return {
    version: 1,
    sample: null,
    searchSavedAt: "2026-11-01T00:00:00.000Z",
    search: {
      started: true,
      complete: true,
      queue: [],
      rows,
      passCounts: {
        sponsored: rows.filter((row) => row.pass === "sponsored").length,
        unsponsored: rows.filter((row) => row.pass === "unsponsored").length,
      },
      cappedSlices: [],
    },
    probeSavedAt: "2026-11-01T00:00:00.000Z",
    probe,
    probeCheckSavedAt: "2026-11-01T00:00:00.000Z",
    probeCheck: { pass: true, mismatches: [], checked: 0, checks: [] },
    contactsSavedAt: "2026-11-01T00:00:00.000Z",
    contacts,
    ...extra,
  };
}

function detailCaller(
  calls: string[],
  detail: (id: string) => unknown
): PodscanCaller {
  return {
    async get<T>(path: string): Promise<T> {
      calls.push(path);
      if (path.endsWith("/demographics")) return { ok: true } as T;
      if (path.endsWith("/analysis")) return { episodes_analyzed: 1, sponsors: [{ name: "Acme", episode_count: 1 }] } as T;
      if (path.endsWith("/latest/sponsor")) return { posted_at: "2026-11-01T00:00:00.000Z" } as T;
      const id = path.split("/")[2] ?? "";
      if (/^\/podcasts\/[^/]+$/.test(path)) return detail(id) as T;
      throw new Error("unexpected path");
    },
    async post<T>(_path: string, body: Record<string, unknown>): Promise<T> {
      const ids = Array.isArray(body.podcast_ids) ? body.podcast_ids.map(String) : [];
      const results: Record<string, string | null> = {};
      for (const id of ids) results[id] = null;
      return { results } as T;
    },
    rateLimit: () => ({ limit: 120, remaining: 100 }),
  };
}

function queueLabels(checkpoint: { search?: { queue?: Array<{ categoryOnly?: boolean; categoryId?: string | null; minAudience?: number | null }> } }): string[] {
  return (checkpoint.search?.queue ?? []).map(
    (slice) => `${slice.categoryOnly ? "only" : "band"}:${slice.categoryId ?? "-"}:${slice.minAudience ?? "-"}`
  );
}

function searchCaller(categories: () => unknown): PodscanCaller {
  return {
    async get<T>(path: string, params?: Record<string, string | number | boolean | undefined>): Promise<T> {
      if (path === "/categories") return categories() as T;
      if (path === "/podcasts/search") {
        const open =
          params?.has_sponsors === true && params.category_ids == null && params.min_audience_size == null;
        if (open) {
          return {
            podcasts: [],
            pagination: { total: 10000, per_page: 50, current_page: 1, last_page: 200, from: null, to: null },
          } as T;
        }
        const id = `pd_${String(params?.category_ids ?? params?.min_audience_size ?? "u")}`;
        return {
          podcasts: [
            {
              podcast_id: id,
              podcast_name: id,
              podcast_categories: ["News"],
              listener_engagement: { total_listeners: 1 },
              reach: { audience_size: 2000, email: null, website: null, social_links: [], itunes: [], spotify: [] },
            },
          ],
          pagination: { total: 1, per_page: 50, current_page: 1, last_page: 1, from: 1, to: 1 },
        } as T;
      }
      if (path.endsWith("/latest/sponsor")) return { posted_at: "2026-11-01T00:00:00.000Z" } as T;
      if (path.endsWith("/demographics")) return { ok: true } as T;
      throw Object.assign(new Error("missing"), { status: 404 });
    },
    async post<T>(_path: string, body: Record<string, unknown>): Promise<T> {
      const ids = Array.isArray(body.podcast_ids) ? body.podcast_ids.map(String) : [];
      const results: Record<string, string | null> = {};
      for (const id of ids) results[id] = null;
      return { results } as T;
    },
    rateLimit: () => ({ limit: 120, remaining: 100 }),
  };
}

function failSearches(inner: PodscanCaller, failCount: number): { caller: PodscanCaller; searches: () => number } {
  let searches = 0;
  return {
    searches: () => searches,
    caller: {
      async get<T>(path: string, params?: Record<string, string | number | boolean | undefined>): Promise<T> {
        if (path === "/podcasts/search") {
          searches += 1;
          if (searches <= failCount) {
            throw Object.assign(new TypeError(`terminated ${FIXTURE_EMAIL} ${API_KEY}`), {
              cause: Object.assign(new Error("socket hang up"), { code: "UND_ERR_SOCKET" }),
            });
          }
        }
        return inner.get(path, params);
      },
      post: (path, body) => inner.post(path, body),
      rateLimit: () => inner.rateLimit(),
    },
  };
}

function cappedCaller(
  searches: Array<Record<string, string | number | boolean | undefined>>,
  categories: () => unknown
): PodscanCaller {
  let remaining = 100;
  return {
    async get<T>(path: string, params?: Record<string, string | number | boolean | undefined>): Promise<T> {
      remaining = Math.max(0, remaining - 1);
      if (path === "/categories") return categories() as T;
      if (path === "/podcasts/search") {
        searches.push(params ?? {});
        const broad =
          params?.has_sponsors === true && params.category_ids == null && params.min_audience_size == null;
        if (broad) {
          return {
            podcasts: [],
            pagination: { total: 10000, per_page: 50, current_page: 1, last_page: 200, from: null, to: null },
          } as T;
        }
        const id = `pd_${String(params?.category_ids ?? params?.min_audience_size ?? "u")}`;
        return {
          podcasts: [
            {
              podcast_id: id,
              podcast_name: id,
              podcast_categories: ["News"],
              listener_engagement: { total_listeners: 1 },
              reach: {
                audience_size: 2000,
                email: null,
                website: null,
                social_links: [],
                itunes: [],
                spotify: [],
              },
            },
          ],
          pagination: { total: 1, per_page: 50, current_page: 1, last_page: 1, from: 1, to: 1 },
        } as T;
      }
      if (path.endsWith("/latest/sponsor")) return { posted_at: "2026-11-01T00:00:00.000Z" } as T;
      if (path.endsWith("/demographics")) return { ok: true } as T;
      throw Object.assign(new Error("missing"), { status: 404 });
    },
    async post<T>(path: string, body: Record<string, unknown>): Promise<T> {
      remaining = Math.max(0, remaining - 1);
      const ids = Array.isArray(body.podcast_ids) ? body.podcast_ids.map(String) : [];
      const results: Record<string, string | null> = {};
      for (const id of ids) results[id] = null;
      return { results } as T;
    },
    rateLimit: () => ({ limit: 120, remaining }),
  };
}
