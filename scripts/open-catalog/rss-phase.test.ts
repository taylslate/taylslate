import { randomBytes } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { afterEach, describe, expect, it } from "vitest";
import { readRss } from "../../lib/catalog/checkpoint";
import { createCatalogFixture } from "../../lib/catalog/fixture";
import { emptyShow, type DumpShow } from "../../lib/catalog/filter";
import { parseFeed } from "../../lib/catalog/rss";
import { runImport } from "./import";
import { consumeFeedResponse, FEED_COMPRESSED_BYTE_CAP, FEED_DECODED_BYTE_CAP, readDoneIds } from "./rss-phase";

const NOW = new Date("2026-11-30T00:00:00.000Z");
const NOW_MS = NOW.getTime();
const NOW_S = Math.floor(NOW_MS / 1000);
const FRESH = NOW_S - 10 * 24 * 60 * 60;

const FEED = `<?xml version="1.0"?>
<rss><channel>
  <itunes:owner><itunes:email><![CDATA[ Owner@Show.Example ]]></itunes:email></itunes:owner>
  <item>
    <title>A\u0000BC</title>
    <pubDate>Wed, 01 Jan 2020 00:00:00 GMT</pubDate>
    <description><![CDATA[<p>Old</p>]]></description>
  </item>
  <item>
    <title>Fresh</title>
    <pubDate>Thu, 01 Oct 2026 00:00:00 GMT</pubDate>
    <content:encoded><![CDATA[<p>Hello</p> person@show.example]]></content:encoded>
  </item>
</channel></rss>`;

const dirs: string[] = [];

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

function shows(): DumpShow[] {
  return [
    emptyShow({
      id: 1,
      newestItemPubdate: FRESH,
      oldestItemPubdate: FRESH - 86_400 * 400,
      itunesId: 4242,
      feedUrl: "https://shows.example/a.xml",
      title: "Hello",
    }),
    emptyShow({ id: 2, newestItemPubdate: FRESH, feedUrl: "https://shows.example/b.xml", title: "Second" }),
    emptyShow({ id: 3, dead: 1, newestItemPubdate: FRESH, title: "Dead" }),
  ];
}

async function fixture(rows: DumpShow[] = shows()): Promise<{ dumpPath: string; checkpointDir: string }> {
  const dir = await mkdtemp(join(tmpdir(), "open-catalog-rss-"));
  dirs.push(dir);
  const dumpPath = join(dir, "podcastindex_feeds.db");
  const checkpointDir = join(dir, "checkpoint");
  createCatalogFixture(dumpPath, rows);
  return { dumpPath, checkpointDir };
}

function args(paths: { dumpPath: string; checkpointDir: string }, extra: string[] = []): string[] {
  return ["--dump", paths.dumpPath, "--checkpoint", paths.checkpointDir, ...extra];
}

describe("consumeFeedResponse", () => {
  it("matches a bounded parse when the feed arrives one byte at a time", async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const bytes = new TextEncoder().encode(FEED);
        for (const byte of bytes) controller.enqueue(new Uint8Array([byte]));
        controller.close();
      },
    });
    const result = await consumeFeedResponse(new Response(stream, { status: 200 }), NOW_MS);
    const direct = parseFeed(FEED, NOW_MS);
    expect(result.kind).toBe("ok");
    if (result.kind !== "ok") return;
    expect(result.feed.ownerEmail).toBe(direct.ownerEmail);
    expect(result.feed.episodesPerWeek).toBe(direct.episodesPerWeek);
    expect(result.feed.recentEpisodes).toEqual(direct.recentEpisodes);
  });

  it("drops a doctype that is split across chunks", async () => {
    const parts = ["<rss>", "<!DOC", "TYPE rss>", "<item><title>X</title></item></rss>"];
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const part of parts) controller.enqueue(new TextEncoder().encode(part));
        controller.close();
      },
    });
    const result = await consumeFeedResponse(new Response(stream, { status: 200 }), NOW_MS);
    expect(result.kind).toBe("skip");
  });

  it("stops a gzip stream once the decoded body passes the cap", async () => {
    const payload = Buffer.alloc(FEED_DECODED_BYTE_CAP + 1024 * 1024, 0x61);
    const gz = gzipSync(payload);
    expect(gz.length).toBeLessThan(FEED_COMPRESSED_BYTE_CAP);
    let sent = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (sent >= gz.length) {
          controller.close();
          return;
        }
        const end = Math.min(gz.length, sent + 1024);
        controller.enqueue(gz.subarray(sent, end));
        sent = end;
      },
    });
    const result = await consumeFeedResponse(
      new Response(stream, { status: 200, headers: { "content-encoding": "gzip" } }),
      NOW_MS
    );
    expect(result.kind).toBe("too_large");
    if (result.kind === "too_large") expect(JSON.stringify(result)).not.toContain("aaaa");
  });

  it("stops reading a gzip stream once the compressed bytes pass the cap", async () => {
    const payload = randomBytes(FEED_COMPRESSED_BYTE_CAP + 512 * 1024);
    const gz = gzipSync(payload);
    expect(gz.length).toBeGreaterThan(FEED_COMPRESSED_BYTE_CAP);
    let sent = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (sent >= gz.length) {
          controller.close();
          return;
        }
        const end = Math.min(gz.length, sent + 8 * 1024);
        controller.enqueue(gz.subarray(sent, end));
        sent = end;
      },
    });
    const result = await consumeFeedResponse(
      new Response(stream, { status: 200, headers: { "content-encoding": "gzip" } }),
      NOW_MS
    );
    expect(result.kind).toBe("too_large");
    expect(sent).toBeLessThan(gz.length);
    // The reader may already be holding the next chunk when the cap trips.
    expect(sent).toBeLessThanOrEqual(FEED_COMPRESSED_BYTE_CAP + 64 * 1024);
  });
});

describe("runImport rss", () => {
  it("prints filter counts, stores the owner, and does not open the database", async () => {
    const paths = await fixture();
    const lines: string[] = [];
    let opened = 0;
    const code = await runImport(args(paths, ["--rss"]), {
      now: NOW,
      log: (line) => lines.push(line),
      lookup: async () => ["1.1.1.1"],
      openDb: async () => {
        opened += 1;
        return { upsertOpenCatalog: async () => ({ error: null }) };
      },
      fetchImpl: async () => new Response(FEED, { status: 200 }),
    });
    expect(code).toBe(0);
    expect(opened).toBe(0);
    expect(lines).toEqual([
      "Scanned: 3",
      "Kept: 2",
      "Dropped duplicate: 0",
      "Dropped dead: 1",
      "Dropped not English: 0",
      "Dropped episode count under 10: 0",
      "Dropped newest episode older than 90 days: 0",
      "Dropped no categories: 0",
      "RSS skipped: 0",
      "RSS fetched: 2",
      "RSS failed: 0",
      "RSS owner stored: 2",
      "Dropped feed too large: 0",
    ]);
    expect(lines.join("\n")).not.toContain("@");
    const saved = readRss(paths.checkpointDir);
    expect(saved.get(1)?.ownerEmail).toBe("owner@show.example");
    expect(saved.get(1)?.ok).toBe(true);
  });

  it("skips feeds already recorded and retries a feed that timed out", async () => {
    const paths = await fixture();
    const seen: string[] = [];
    let failB = true;
    const fetchImpl = async (url: string, init?: RequestInit) => {
      seen.push(String(url));
      if (String(url).endsWith("/b.xml") && failB) {
        return new Promise<Response>((_resolve, reject) => {
          const signal = init?.signal;
          const abort = () => reject(Object.assign(new Error("slow"), { name: "TimeoutError" }));
          if (signal?.aborted) abort();
          else signal?.addEventListener("abort", abort, { once: true });
        });
      }
      return new Response(FEED, { status: 200 });
    };
    const firstLines: string[] = [];
    const first = await runImport(args(paths, ["--rss"]), {
      now: NOW,
      log: (line) => firstLines.push(line),
      lookup: async () => ["1.1.1.1"],
      timeoutMs: 30,
      fetchImpl,
    });
    expect(first).toBe(0);
    expect(firstLines).toContain("RSS fetched: 1");
    expect(firstLines).toContain("RSS failed: 1");
    expect(firstLines).toContain("RSS skipped: 0");
    const done = await readDoneIds(paths.checkpointDir);
    expect(done.has(1)).toBe(true);
    expect(done.has(2)).toBe(false);

    seen.length = 0;
    failB = false;
    const secondLines: string[] = [];
    const second = await runImport(args(paths, ["--rss"]), {
      now: NOW,
      log: (line) => secondLines.push(line),
      lookup: async () => ["1.1.1.1"],
      timeoutMs: 30,
      fetchImpl,
    });
    expect(second).toBe(0);
    expect(secondLines).toContain("RSS skipped: 1");
    expect(secondLines).toContain("RSS fetched: 1");
    expect(seen.every((url) => url.endsWith("/b.xml"))).toBe(true);
    expect((await readDoneIds(paths.checkpointDir)).has(2)).toBe(true);
  });

  it("checkpoints an oversized feed and skips it on the next run", async () => {
    const paths = await fixture([
      emptyShow({ id: 7, newestItemPubdate: FRESH, feedUrl: "https://shows.example/big.xml" }),
    ]);
    const payload = Buffer.alloc(FEED_DECODED_BYTE_CAP + 64 * 1024, 0x62);
    const gz = gzipSync(payload);
    let calls = 0;
    const fetchImpl = async () => {
      calls += 1;
      let sent = 0;
      const stream = new ReadableStream<Uint8Array>({
        pull(controller) {
          if (sent >= gz.length) {
            controller.close();
            return;
          }
          const end = Math.min(gz.length, sent + 2048);
          controller.enqueue(gz.subarray(sent, end));
          sent = end;
        },
      });
      return new Response(stream, { status: 200, headers: { "content-encoding": "gzip" } });
    };
    const lines: string[] = [];
    const code = await runImport(args(paths, ["--rss"]), {
      now: NOW,
      log: (line) => lines.push(line),
      lookup: async () => ["1.1.1.1"],
      fetchImpl,
    });
    expect(code).toBe(0);
    expect(lines).toContain("Dropped feed too large: 1");
    expect(calls).toBe(1);
    const saved = readRss(paths.checkpointDir);
    expect(saved.get(7)?.ok).toBe(false);
    expect(saved.get(7)?.recentEpisodes).toEqual([]);

    const again: string[] = [];
    const second = await runImport(args(paths, ["--rss"]), {
      now: NOW,
      log: (line) => again.push(line),
      lookup: async () => ["1.1.1.1"],
      fetchImpl,
    });
    expect(second).toBe(0);
    expect(again).toContain("RSS skipped: 1");
    expect(again).toContain("Dropped feed too large: 0");
    expect(calls).toBe(1);
  });

  it("ignores the checkpoint when --fresh is set", async () => {
    const paths = await fixture([
      emptyShow({ id: 4, newestItemPubdate: FRESH, feedUrl: "https://shows.example/c.xml" }),
    ]);
    const fetchImpl = async () => new Response(FEED, { status: 200 });
    await runImport(args(paths, ["--rss"]), {
      now: NOW,
      lookup: async () => ["1.1.1.1"],
      fetchImpl,
    });
    let calls = 0;
    const lines: string[] = [];
    const code = await runImport(args(paths, ["--rss", "--fresh"]), {
      now: NOW,
      log: (line) => lines.push(line),
      lookup: async () => ["1.1.1.1"],
      fetchImpl: async () => {
        calls += 1;
        return fetchImpl();
      },
    });
    expect(code).toBe(0);
    expect(calls).toBe(1);
    expect(lines).toContain("RSS skipped: 0");
    expect(lines).toContain("RSS fetched: 1");
  });

  it("refuses a commit before any feed fetch", async () => {
    const paths = await fixture();
    let fetched = 0;
    let opened = 0;
    const lines: string[] = [];
    const deps = {
      now: NOW,
      log: (line: string) => lines.push(line),
      lookup: async () => ["1.1.1.1"],
      fetchImpl: async () => {
        fetched += 1;
        return new Response(FEED, { status: 200 });
      },
      openDb: async () => {
        opened += 1;
        return { upsertOpenCatalog: async () => ({ error: null }) };
      },
    };
    expect(await runImport(args(paths, ["--commit", "--rss"]), deps)).toBe(1);
    expect(await runImport(args(paths, ["--commit", "--confirm=1", "--rss"]), deps)).toBe(1);
    expect(fetched).toBe(0);
    expect(opened).toBe(0);
    expect(lines.join("\n")).toContain("Refusing to write without --confirm.");
    expect(lines.join("\n")).toContain("Refusing to write. --confirm must equal the kept count (2).");
  });

  it("writes kept rows from the checkpoint without holding the feed body", async () => {
    const paths = await fixture();
    await runImport(args(paths, ["--rss"]), {
      now: NOW,
      lookup: async () => ["1.1.1.1"],
      fetchImpl: async () => new Response(FEED, { status: 200 }),
    });
    const rows: Array<Record<string, unknown>> = [];
    let fetched = 0;
    const lines: string[] = [];
    const code = await runImport(args(paths, ["--commit", "--confirm=2"]), {
      now: NOW,
      log: (line) => lines.push(line),
      batchSize: 1,
      fetchImpl: async () => {
        fetched += 1;
        return new Response("no");
      },
      db: {
        async upsertOpenCatalog(batch) {
          rows.push(...batch);
          return { error: null };
        },
      },
    });
    expect(code).toBe(0);
    expect(fetched).toBe(0);
    expect(lines).toContain("Upserted: 2");
    expect(lines.join("\n")).not.toContain("@");
    expect(rows).toHaveLength(2);
    const first = rows.find((row) => row.podcast_index_id === 1);
    expect(first?.owner_email).toBe("owner@show.example");
    expect(JSON.stringify(first?.recent_episodes)).toContain("person@show.example");
    const checkpoint = await readFile(join(paths.checkpointDir, "rss.jsonl"), "utf8");
    expect(checkpoint.length).toBeGreaterThan(0);
  });

  it("does not fetch a private address", async () => {
    const paths = await fixture([
      emptyShow({ id: 9, newestItemPubdate: FRESH, feedUrl: "http://10.1.1.1/feed.xml" }),
    ]);
    let calls = 0;
    const lines: string[] = [];
    const code = await runImport(args(paths, ["--rss"]), {
      now: NOW,
      log: (line) => lines.push(line),
      lookup: async () => ["10.1.1.1"],
      fetchImpl: async () => {
        calls += 1;
        return new Response(FEED, { status: 200 });
      },
    });
    expect(code).toBe(0);
    expect(calls).toBe(0);
    expect(lines).toContain("RSS failed: 1");
    expect((await readDoneIds(paths.checkpointDir)).has(9)).toBe(true);
  });

  it("prints only the filter counts on a dry run", async () => {
    const paths = await fixture();
    const lines: string[] = [];
    const code = await runImport(args(paths), {
      now: NOW,
      log: (line) => lines.push(line),
      fetchImpl: async () => {
        throw new Error("fetch");
      },
      db: {
        upsertOpenCatalog: async () => {
          throw new Error("write");
        },
      },
    });
    expect(code).toBe(0);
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
});
