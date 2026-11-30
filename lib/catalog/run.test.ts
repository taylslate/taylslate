import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { readRss } from "./checkpoint";
import { createCatalogFixture } from "./fixture";
import { emptyShow, type DumpShow } from "./filter";
import { runOpenCatalog, type CatalogDb } from "./run";

const NOW = new Date("2026-11-30T00:00:00.000Z");
const NOW_S = Math.floor(NOW.getTime() / 1000);
const FRESH = NOW_S - 10 * 24 * 60 * 60;

const dirs: string[] = [];

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

function sample(): DumpShow[] {
  return [
    emptyShow({
      id: 1,
      newestItemPubdate: FRESH,
      oldestItemPubdate: FRESH - 86_400 * 400,
      itunesId: 4242,
      feedUrl: "https://shows.example/a.xml",
      title: "Hello @ Nine",
    }),
    emptyShow({ id: 2, newestItemPubdate: FRESH, feedUrl: "https://shows.example/b.xml", title: "Second" }),
    emptyShow({ id: 3, dead: 1, newestItemPubdate: FRESH, title: "Dead" }),
  ];
}

const FEED = `<?xml version="1.0"?><rss><channel>
  <itunes:owner><itunes:email>Owner@Show.Example</itunes:email></itunes:owner>
  <item><title>Ep</title><pubDate>Thu, 01 Oct 2026 00:00:00 GMT</pubDate>
  <description>Talk to person@show.example</description></item>
</channel></rss>`;

async function setup(): Promise<{ dir: string; dumpPath: string; checkpointDir: string }> {
  const dir = await mkdtemp(join(tmpdir(), "open-catalog-run-"));
  dirs.push(dir);
  const dumpPath = join(dir, "podcastindex_feeds.db");
  const checkpointDir = join(dir, "checkpoint");
  createCatalogFixture(dumpPath, sample());
  return { dir, dumpPath, checkpointDir };
}

function base(paths: { dumpPath: string; checkpointDir: string }) {
  return {
    dumpPath: paths.dumpPath,
    checkpointDir: paths.checkpointDir,
    commit: false,
    confirm: null as number | null,
    rss: false,
    apple: false,
    fresh: false,
    now: NOW,
  };
}

describe("runOpenCatalog", () => {
  it("prints filter counts and does not fetch or write on a dry run", async () => {
    const paths = await setup();
    const lines: string[] = [];
    let fetched = 0;
    const code = await runOpenCatalog(base(paths), {
      log: (line) => lines.push(line),
      fetchImpl: async () => {
        fetched += 1;
        return new Response("no");
      },
      db: {
        upsertOpenCatalog: async () => {
          throw new Error("write");
        },
      },
    });
    expect(code).toBe(0);
    expect(fetched).toBe(0);
    expect(lines.join("\n")).not.toContain("@");
    expect(lines).toEqual([
      "Scanned: 3",
      "Kept: 2",
      "Dropped duplicate: 0",
      "Dropped dead: 1",
      "Dropped not English: 0",
      "Dropped episode count under 10: 0",
      "Dropped newest episode older than 90 days: 0",
      "Dropped no categories: 0",
    ]);
  });

  it("refuses a commit until --confirm matches the kept count", async () => {
    const paths = await setup();
    let opened = 0;
    let fetched = 0;
    const lines: string[] = [];
    const deps = {
      log: (line: string) => lines.push(line),
      openDb: async (): Promise<CatalogDb> => {
        opened += 1;
        return { upsertOpenCatalog: async () => ({ error: null }) };
      },
      fetchImpl: async () => {
        fetched += 1;
        return new Response(FEED);
      },
      lookup: async () => ["1.1.1.1"],
    };
    expect(await runOpenCatalog({ ...base(paths), commit: true, rss: true }, deps)).toBe(1);
    expect(await runOpenCatalog({ ...base(paths), commit: true, confirm: 1, rss: true, apple: true }, deps)).toBe(1);
    expect(opened).toBe(0);
    expect(fetched).toBe(0);
    expect(lines.join("\n")).toContain("Refusing to write without --confirm.");
    expect(lines.join("\n")).toContain("Refusing to write. --confirm must equal the kept count (2).");
    expect(lines.join("\n")).not.toContain("@");
  });

  it("resumes RSS, stores the owner email, and upserts only after confirm", async () => {
    const paths = await setup();
    const lines: string[] = [];
    const seen: string[] = [];
    let failB = true;
    const fetchImpl = async (url: string | URL | Request) => {
      const value = String(url);
      seen.push(value);
      if (value.includes("itunes.apple.com")) {
        return new Response(
          JSON.stringify({
            results: [
              {
                collectionId: 4242,
                feedUrl: "https://cdn.example/a.xml",
                userRatingCount: 50,
                artistName: "host@show.example",
              },
            ],
          }),
          { status: 200 }
        );
      }
      if (value.endsWith("/b.xml") && failB) {
        throw Object.assign(new Error("slow"), { name: "TimeoutError" });
      }
      return new Response(FEED, { status: 200 });
    };
    const first = await runOpenCatalog(
      { ...base(paths), rss: true },
      { log: (line) => lines.push(line), fetchImpl, lookup: async () => ["1.1.1.1"] }
    );
    expect(first).toBe(0);
    expect(lines).toContain("RSS fetched: 1");
    expect(lines).toContain("RSS failed: 1");
    expect(lines).toContain("RSS owner stored: 1");
    const saved = readRss(paths.checkpointDir);
    expect(saved.get(1)?.ownerEmail).toBe("owner@show.example");
    expect(saved.has(2)).toBe(false);

    lines.length = 0;
    seen.length = 0;
    failB = false;
    const second = await runOpenCatalog(
      { ...base(paths), rss: true },
      { log: (line) => lines.push(line), fetchImpl, lookup: async () => ["1.1.1.1"] }
    );
    expect(second).toBe(0);
    expect(seen.every((url) => url.endsWith("/b.xml"))).toBe(true);
    expect(lines).toContain("RSS fetched: 1");

    const rows: Array<Record<string, unknown>> = [];
    const db: CatalogDb = {
      async upsertOpenCatalog(batch) {
        rows.push(...batch);
        return { error: null };
      },
    };
    lines.length = 0;
    seen.length = 0;
    const code = await runOpenCatalog(
      { ...base(paths), commit: true, confirm: 2, rss: true, apple: true },
      {
        log: (line) => lines.push(line),
        db,
        fetchImpl,
        lookup: async () => ["1.1.1.1"],
        batchSize: 1,
        sleepFn: async () => undefined,
        nowMs: () => 0,
      }
    );
    expect(code).toBe(0);
    expect(lines).toContain("Upserted: 2");
    expect(lines.join("\n")).not.toContain("@");
    expect(seen.some((url) => url.includes("/a.xml"))).toBe(false);
    expect(rows).toHaveLength(2);
    const firstRow = rows.find((row) => row.podcast_index_id === 1);
    expect(firstRow?.owner_email).toBe("owner@show.example");
    expect(firstRow?.apple_feed_url).toBe("https://cdn.example/a.xml");
    expect(firstRow?.audience_low).toBeNull();
    expect(firstRow?.audience_high).toBeNull();
    expect(firstRow?.audience_confidence).toBeNull();
    expect(firstRow).not.toHaveProperty("userRatingCount");
    expect(JSON.stringify(firstRow?.recent_episodes)).toContain("person@show.example");
    expect(rows.find((row) => row.podcast_index_id === 2)?.owner_email).toBe("owner@show.example");
  });

  it("does not print a database error or a row id when the upsert fails", async () => {
    const paths = await setup();
    const lines: string[] = [];
    const db: CatalogDb = {
      async upsertOpenCatalog() {
        return { error: { code: "23505" } };
      },
    };
    const code = await runOpenCatalog(
      { ...base(paths), commit: true, confirm: 2 },
      { log: (line) => lines.push(line), db }
    );
    expect(code).toBe(1);
    expect(lines).toContain("Upsert failed.");
    expect(lines.join("\n")).not.toContain("23505");
    expect(lines.join("\n")).not.toContain("@");
    expect(lines.join("\n")).not.toMatch(/\bid\b/i);
  });

  it("reports a missing column without the database message", async () => {
    const paths = await setup();
    const { DatabaseSync } = await import("node:sqlite");
    const db = new DatabaseSync(paths.dumpPath);
    db.exec("drop table podcasts; create table podcasts (id integer)");
    db.close();
    const lines: string[] = [];
    const code = await runOpenCatalog(base(paths), { log: (line) => lines.push(line) });
    expect(code).toBe(1);
    expect(lines).toEqual(["Dump is missing a required column."]);
  });
});
