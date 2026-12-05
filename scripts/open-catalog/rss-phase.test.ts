import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { gzipSync } from "node:zlib";
import { afterEach, describe, expect, it } from "vitest";
import { readRss } from "../../lib/catalog/checkpoint";
import { createCatalogFixture } from "../../lib/catalog/fixture";
import { emptyShow, type DumpShow } from "../../lib/catalog/filter";
import { parseFeed } from "../../lib/catalog/rss";
import { runImport } from "./import";
import {
  consumeFeedResponse,
  FEED_COMPRESSED_BYTE_CAP,
  FEED_CONCURRENCY,
  FEED_DECODED_BYTE_CAP,
  rawCatalogFetch,
  readDoneIds,
  reportRssFault,
  responseFromIncoming,
  RSS_RETRY_STREAK_LIMIT,
  runRssPhase,
} from "./rss-phase";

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
const closers: Array<() => Promise<void>> = [];

afterEach(async () => {
  await Promise.all(closers.splice(0).map((close) => close()));
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

function fakeIncoming(status: number, headers: IncomingMessage["headers"] = {}, body = ""): IncomingMessage {
  const stream = Readable.from(body ? [Buffer.from(body)] : []) as IncomingMessage;
  stream.statusCode = status;
  stream.headers = headers;
  return stream;
}

function listen(onRequest: (req: IncomingMessage, res: ServerResponse) => void): Promise<number> {
  const server = createServer(onRequest);
  return new Promise((resolve, reject) => {
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        reject(new Error("port"));
        return;
      }
      closers.push(() => new Promise((done) => server.close(() => done())));
      resolve(address.port);
    });
  });
}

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

  it("counts a 304 and a status 0 as failed feeds and continues", async () => {
    const port = await listen((req, res) => {
      if (req.url === "/304") {
        res.writeHead(304, { etag: "abc" });
        res.end();
        return;
      }
      res.writeHead(200, { "content-type": "text/xml" });
      res.end(FEED);
    });
    const paths = await fixture([
      emptyShow({ id: 11, newestItemPubdate: FRESH, feedUrl: "https://shows.example/not-modified.xml" }),
      emptyShow({ id: 12, newestItemPubdate: FRESH, feedUrl: "https://shows.example/zero.xml" }),
      emptyShow({ id: 13, newestItemPubdate: FRESH, feedUrl: "https://shows.example/next.xml" }),
    ]);
    const seen: string[] = [];
    const fetchImpl = async (url: string) => {
      seen.push(String(url));
      if (String(url).endsWith("/not-modified.xml")) return rawCatalogFetch(`http://127.0.0.1:${port}/304`);
      if (String(url).endsWith("/zero.xml")) return responseFromIncoming(fakeIncoming(0));
      return rawCatalogFetch(`http://127.0.0.1:${port}/ok`);
    };
    const lines: string[] = [];
    const code = await runImport(args(paths, ["--rss"]), {
      now: NOW,
      log: (line) => lines.push(line),
      lookup: async () => ["1.1.1.1"],
      fetchImpl,
    });
    expect(code).toBe(0);
    expect(lines).toContain("RSS fetched: 1");
    expect(lines).toContain("RSS failed: 2");
    expect(lines.join("\n")).not.toContain("@");
    const saved = readRss(paths.checkpointDir);
    expect(saved.get(11)?.ok).toBe(false);
    expect(saved.get(12)?.ok).toBe(false);
    expect(saved.get(13)?.ok).toBe(true);
    expect(saved.get(13)?.ownerEmail).toBe("owner@show.example");

    seen.length = 0;
    const again: string[] = [];
    const second = await runImport(args(paths, ["--rss"]), {
      now: NOW,
      log: (line) => again.push(line),
      lookup: async () => ["1.1.1.1"],
      fetchImpl,
    });
    expect(second).toBe(0);
    expect(again).toContain("RSS skipped: 3");
    expect(again).toContain("RSS fetched: 0");
    expect(seen).toEqual([]);
  });

  it("counts a bad header, a bad redirect, and a redirect loop as failed feeds", async () => {
    const paths = await fixture([
      emptyShow({ id: 21, newestItemPubdate: FRESH, feedUrl: "https://shows.example/header.xml" }),
      emptyShow({ id: 22, newestItemPubdate: FRESH, feedUrl: "https://shows.example/redirect.xml" }),
      emptyShow({ id: 23, newestItemPubdate: FRESH, feedUrl: "https://shows.example/loop.xml" }),
      emptyShow({ id: 24, newestItemPubdate: FRESH, feedUrl: "https://shows.example/after.xml" }),
    ]);
    const lines: string[] = [];
    const code = await runImport(args(paths, ["--rss"]), {
      now: NOW,
      log: (line) => lines.push(line),
      lookup: async () => ["1.1.1.1"],
      fetchImpl: async (url) => {
        const target = String(url);
        if (target.endsWith("/header.xml")) return responseFromIncoming(fakeIncoming(200, { "x-bad": "a\nb" }, FEED));
        if (target.endsWith("/redirect.xml")) return new Response(null, { status: 302, headers: { location: "http://[" } });
        if (target.endsWith("/loop.xml")) return new Response(null, { status: 302, headers: { location: target } });
        return new Response(FEED, { status: 200 });
      },
    });
    expect(code).toBe(0);
    expect(lines).toContain("RSS failed: 3");
    expect(lines).toContain("RSS fetched: 1");
    const saved = readRss(paths.checkpointDir);
    expect(saved.get(21)?.ok).toBe(false);
    expect(saved.get(22)?.ok).toBe(false);
    expect(saved.get(23)?.ok).toBe(false);
    expect(saved.get(24)?.ok).toBe(true);
  });

  it("continues after a socket closes mid-body", async () => {
    const port = await listen((req, res) => {
      if (req.url === "/cut") {
        res.writeHead(200, { "content-type": "text/xml" });
        res.write("<rss>");
        setTimeout(() => res.destroy(), 15);
        return;
      }
      res.writeHead(200, { "content-type": "text/xml" });
      res.end(FEED);
    });
    const paths = await fixture([
      emptyShow({ id: 31, newestItemPubdate: FRESH, feedUrl: "https://shows.example/cut.xml" }),
      emptyShow({ id: 32, newestItemPubdate: FRESH, feedUrl: "https://shows.example/kept.xml" }),
    ]);
    const lines: string[] = [];
    const code = await runImport(args(paths, ["--rss"]), {
      now: NOW,
      log: (line) => lines.push(line),
      lookup: async () => ["1.1.1.1"],
      fetchImpl: async (url) => rawCatalogFetch(`http://127.0.0.1:${port}${String(url).endsWith("/cut.xml") ? "/cut" : "/ok"}`),
    });
    expect(code).toBe(0);
    expect(lines).toContain("RSS fetched: 1");
    expect(lines).toContain("RSS failed: 1");
    expect(readRss(paths.checkpointDir).get(32)?.ok).toBe(true);
  });

  it("retries a thrown fetch and still records the next feed", async () => {
    const paths = await fixture([
      emptyShow({ id: 41, newestItemPubdate: FRESH, feedUrl: "https://shows.example/throw.xml" }),
      emptyShow({ id: 42, newestItemPubdate: FRESH, feedUrl: "https://shows.example/ok.xml" }),
    ]);
    const lines: string[] = [];
    const code = await runImport(args(paths, ["--rss"]), {
      now: NOW,
      log: (line) => lines.push(line),
      lookup: async () => ["1.1.1.1"],
      fetchImpl: async (url) => {
        if (String(url).endsWith("/throw.xml")) throw new Error("socket");
        return new Response(FEED, { status: 200 });
      },
    });
    expect(code).toBe(0);
    expect(lines).toContain("RSS failed: 1");
    expect(lines).toContain("RSS fetched: 1");
    const saved = readRss(paths.checkpointDir);
    expect(saved.has(41)).toBe(false);
    expect(saved.get(42)?.ok).toBe(true);
  });

  it("installs the process guard for the phase and removes it afterward", async () => {
    const paths = await fixture([
      emptyShow({ id: 51, newestItemPubdate: FRESH, feedUrl: "https://shows.example/guard.xml" }),
    ]);
    const beforeUncaught = process.listenerCount("uncaughtException");
    const beforeRejection = process.listenerCount("unhandledRejection");
    let duringUncaught = beforeUncaught;
    let duringRejection = beforeRejection;
    const code = await runImport(args(paths, ["--rss"]), {
      now: NOW,
      lookup: async () => ["1.1.1.1"],
      fetchImpl: async () => {
        duringUncaught = process.listenerCount("uncaughtException");
        duringRejection = process.listenerCount("unhandledRejection");
        return new Response(FEED, { status: 200 });
      },
    });
    expect(code).toBe(0);
    expect(duringUncaught).toBe(beforeUncaught + 1);
    expect(duringRejection).toBe(beforeRejection + 1);
    expect(process.listenerCount("uncaughtException")).toBe(beforeUncaught);
    expect(process.listenerCount("unhandledRejection")).toBe(beforeRejection);
  });

  it("records the current feed when the process guard fires and then fetches the next one", async () => {
    const paths = await fixture([
      emptyShow({ id: 61, newestItemPubdate: FRESH, feedUrl: "https://shows.example/fault.xml" }),
      emptyShow({ id: 62, newestItemPubdate: FRESH, feedUrl: "https://shows.example/later.xml" }),
    ]);
    const before = new Set(process.listeners("uncaughtException"));
    const lines: string[] = [];
    const exits: number[] = [];
    const code = await runRssPhase(
      { dumpPath: paths.dumpPath, checkpointDir: paths.checkpointDir, fresh: false, now: NOW },
      {
        log: (line) => lines.push(line),
        lookup: async () => ["1.1.1.1"],
        exit: (status) => exits.push(status),
        fetchImpl: async (url) => {
          if (String(url).endsWith("/fault.xml")) {
            const added = process.listeners("uncaughtException").filter((listener) => !before.has(listener));
            expect(added).toHaveLength(1);
            const guard = added[0];
            if (!guard) throw new Error("guard");
            guard(new Error("synthetic"), "uncaughtException");
          }
          return new Response(FEED, { status: 200 });
        },
      }
    );
    expect(code).toBe(0);
    expect(exits).toEqual([]);
    expect(lines).toContain("RSS feed error");
    expect(lines).not.toContain("RSS fatal");
    expect(lines).toContain("RSS failed: 1");
    expect(lines).toContain("RSS fetched: 1");
    expect(lines.join("\n")).not.toContain("synthetic");
    const saved = readRss(paths.checkpointDir);
    expect(saved.get(61)?.ok).toBe(false);
    expect(saved.get(62)?.ok).toBe(true);
  });

  it("exits non-zero when the checkpoint cannot be written", async () => {
    const paths = await fixture([
      emptyShow({ id: 71, newestItemPubdate: FRESH, feedUrl: "https://shows.example/write.xml" }),
    ]);
    await writeFile(paths.checkpointDir, "not-a-directory");
    const lines: string[] = [];
    const exits: number[] = [];
    const code = await runRssPhase(
      { dumpPath: paths.dumpPath, checkpointDir: paths.checkpointDir, fresh: false, now: NOW },
      {
        log: (line) => lines.push(line),
        lookup: async () => ["1.1.1.1"],
        exit: (status) => exits.push(status),
        fetchImpl: async () => new Response(FEED, { status: 200 }),
      }
    );
    expect(code).not.toBe(0);
    expect(exits).toContain(1);
    expect(lines).toContain("RSS fatal");
    expect(lines.join("\n")).not.toContain("@");
  });

  it("retries 500 and 429 and does not checkpoint them", async () => {
    const paths = await fixture([
      emptyShow({ id: 81, newestItemPubdate: FRESH, feedUrl: "https://shows.example/server.xml" }),
      emptyShow({ id: 82, newestItemPubdate: FRESH, feedUrl: "https://shows.example/rate.xml" }),
      emptyShow({ id: 83, newestItemPubdate: FRESH, feedUrl: "https://shows.example/fine.xml" }),
    ]);
    const seen: string[] = [];
    const lines: string[] = [];
    const fetchImpl = async (url: string) => {
      seen.push(String(url));
      if (String(url).endsWith("/server.xml")) return new Response(null, { status: 500 });
      if (String(url).endsWith("/rate.xml")) return new Response(null, { status: 429 });
      return new Response(FEED, { status: 200 });
    };
    const code = await runImport(args(paths, ["--rss"]), {
      now: NOW,
      log: (line) => lines.push(line),
      lookup: async () => ["1.1.1.1"],
      fetchImpl,
    });
    expect(code).toBe(0);
    expect(lines).toContain("RSS failed: 2");
    expect(lines).toContain("RSS fetched: 1");
    const saved = readRss(paths.checkpointDir);
    expect(saved.has(81)).toBe(false);
    expect(saved.has(82)).toBe(false);
    expect(saved.get(83)?.ok).toBe(true);

    seen.length = 0;
    const again: string[] = [];
    const second = await runImport(args(paths, ["--rss"]), {
      now: NOW,
      log: (line) => again.push(line),
      lookup: async () => ["1.1.1.1"],
      fetchImpl: async (url) => {
        seen.push(String(url));
        return new Response(FEED, { status: 200 });
      },
    });
    expect(second).toBe(0);
    expect(again).toContain("RSS skipped: 1");
    expect(seen.some((url) => url.endsWith("/server.xml"))).toBe(true);
    expect(seen.some((url) => url.endsWith("/rate.xml"))).toBe(true);
    expect(seen.some((url) => url.endsWith("/fine.xml"))).toBe(false);
  });

  it("aborts after a long streak of retries", async () => {
    const total = RSS_RETRY_STREAK_LIMIT + FEED_CONCURRENCY + 8;
    const paths = await fixture(
      Array.from({ length: total }, (_, index) =>
        emptyShow({
          id: index + 1,
          newestItemPubdate: FRESH,
          feedUrl: `https://shows.example/${index + 1}.xml`,
        })
      )
    );
    let calls = 0;
    const lines: string[] = [];
    const exits: number[] = [];
    const code = await runRssPhase(
      { dumpPath: paths.dumpPath, checkpointDir: paths.checkpointDir, fresh: false, now: NOW },
      {
        log: (line) => lines.push(line),
        lookup: async () => ["1.1.1.1"],
        exit: (status) => exits.push(status),
        fetchImpl: async () => {
          calls += 1;
          return new Response(null, { status: 503 });
        },
      }
    );
    expect(code).not.toBe(0);
    expect(exits).toContain(1);
    expect(lines).toContain("RSS fatal");
    expect(calls).toBeGreaterThanOrEqual(RSS_RETRY_STREAK_LIMIT);
    expect(calls).toBeLessThanOrEqual(RSS_RETRY_STREAK_LIMIT + FEED_CONCURRENCY);
    expect(calls).toBeLessThan(total);
    expect(readRss(paths.checkpointDir).size).toBe(0);
  });
});

describe("responseFromIncoming", () => {
  it("does not throw for 304, 0, or other statuses the Response constructor rejects", () => {
    const notModified = responseFromIncoming(fakeIncoming(304, { etag: "abc" }));
    expect(notModified.status).toBe(304);
    expect(notModified.ok).toBe(false);
    expect(notModified.body).toBeNull();

    for (const status of [0, 101, 103, 600]) {
      const response = responseFromIncoming(fakeIncoming(status));
      expect(response.ok).toBe(false);
      expect(response.status).toBe(400);
    }

    const noContent = responseFromIncoming(fakeIncoming(204));
    expect(noContent.status).toBe(204);
    expect(noContent.body).toBeNull();

    const reset = responseFromIncoming(fakeIncoming(205));
    expect(reset.status).toBe(205);
    expect(reset.body).toBeNull();

    const badHeader = responseFromIncoming(fakeIncoming(200, { "x-bad": "a\nb" }, FEED));
    expect(badHeader.ok).toBe(false);
    expect(badHeader.status).toBe(400);
  });
});

describe("rawCatalogFetch", () => {
  it("resolves a local 304 without throwing", async () => {
    const port = await listen((_req, res) => {
      res.writeHead(304, { etag: "abc" });
      res.end();
    });
    const response = await rawCatalogFetch(`http://127.0.0.1:${port}/feed.xml`);
    expect(response.status).toBe(304);
    expect(response.ok).toBe(false);
  });

  it("rejects when the request times out", async () => {
    const port = await listen(() => {});
    await expect(rawCatalogFetch(`http://127.0.0.1:${port}/feed.xml`, { signal: AbortSignal.timeout(40) })).rejects.toThrow();
  });
});

describe("reportRssFault", () => {
  it("keeps going when the fault is tied to one feed", () => {
    const lines: string[] = [];
    const exits: number[] = [];
    let failed = 0;
    reportRssFault((line) => lines.push(line), "/tmp/unused-checkpoint", (code) => exits.push(code), {
      id: 7,
      fail: () => {
        failed += 1;
      },
    });
    expect(lines).toEqual(["RSS feed error"]);
    expect(exits).toEqual([]);
    expect(failed).toBe(1);
  });

  it("flushes the checkpoint and exits when the fault is not tied to a feed", async () => {
    const dir = await mkdtemp(join(tmpdir(), "open-catalog-fault-"));
    dirs.push(dir);
    mkdirSync(dir, { recursive: true });
    await writeFile(join(dir, "rss.jsonl"), "{\"id\":1}\n");
    const lines: string[] = [];
    const exits: number[] = [];
    let closed = 0;
    reportRssFault((line) => lines.push(line), dir, (code) => exits.push(code), undefined, () => {
      closed += 1;
    });
    expect(lines).toEqual(["RSS fatal"]);
    expect(exits).toEqual([1]);
    expect(closed).toBe(1);
    expect(await readFile(join(dir, "rss.jsonl"), "utf8")).toBe("{\"id\":1}\n");
  });

  it("exits when the tied feed cannot be recorded", () => {
    const lines: string[] = [];
    const exits: number[] = [];
    reportRssFault((line) => lines.push(line), "/tmp/unused-checkpoint", (code) => exits.push(code), {
      id: 8,
      fail: () => {
        throw new Error("disk full at shows.example/secret.xml");
      },
    });
    expect(lines).toEqual(["RSS feed error", "RSS fatal"]);
    expect(exits).toEqual([1]);
    expect(lines.join("\n")).not.toContain("@");
    expect(lines.join("\n")).not.toContain("secret");
  });
});
