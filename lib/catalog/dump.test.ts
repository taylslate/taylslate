import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import { CATALOG_USER_AGENT } from "./credit";
import { DumpError, downloadDump, openDump } from "./dump";
import { createCatalogFixture } from "./fixture";
import { countShows, emptyShow, type DumpShow } from "./filter";

const NOW = Math.floor(Date.parse("2026-11-30T00:00:00.000Z") / 1000);
const FRESH = NOW - 10 * 24 * 60 * 60;
const EDGE = NOW - 90 * 24 * 60 * 60;
const STALE = NOW - 91 * 24 * 60 * 60;

const dirs: string[] = [];

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

function shows(): DumpShow[] {
  return [
    emptyShow({ id: 1, language: "EN", newestItemPubdate: FRESH, oldestItemPubdate: FRESH - 5000, title: "a\u0000b", itunesId: 0 }),
    emptyShow({ id: 2, newestItemPubdate: EDGE, language: "en_GB" }),
    emptyShow({ id: 3, duplicateOf: 9, dead: 1, language: "fr", newestItemPubdate: FRESH }),
    emptyShow({ id: 4, dead: 1, newestItemPubdate: FRESH }),
    emptyShow({ id: 5, language: "es", newestItemPubdate: FRESH }),
    emptyShow({ id: 6, language: "ena", newestItemPubdate: FRESH }),
    emptyShow({ id: 7, episodeCount: 9, newestItemPubdate: FRESH }),
    emptyShow({ id: 8, newestItemPubdate: STALE }),
    emptyShow({ id: 9, newestItemPubdate: null }),
    emptyShow({ id: 10, newestItemPubdate: FRESH, categories: [] }),
    emptyShow({ id: 11, newestItemPubdate: FRESH, itunesId: 4242, feedUrl: "https://shows.example/4242.xml" }),
  ];
}

describe("openDump", () => {
  it("matches the javascript filter and strips NUL from text", async () => {
    const dir = await mkdtemp(join(tmpdir(), "open-catalog-dump-"));
    dirs.push(dir);
    const path = join(dir, "podcastindex_feeds.db");
    const rows = shows();
    createCatalogFixture(path, rows);
    const dump = openDump(path);
    try {
      expect(dump.count(NOW)).toEqual(countShows(rows, NOW));
      const kept = dump.kept(NOW).map((show) => show.id).sort((a, b) => a - b);
      expect(kept).toEqual([1, 2, 11]);
      const titled = dump.kept(NOW).find((show) => show.id === 1);
      expect(titled?.title.includes("\u0000")).toBe(false);
      expect(titled?.itunesId).toBeNull();
      expect(dump.kept(NOW).find((show) => show.id === 11)?.itunesId).toBe(4242);
    } finally {
      dump.close();
    }
  });

  it("refuses a dump that has no duplicate flag", async () => {
    const dir = await mkdtemp(join(tmpdir(), "open-catalog-schema-"));
    dirs.push(dir);
    const path = join(dir, "partial.db");
    const db = new DatabaseSync(path);
    db.exec("create table podcasts (id integer primary key, title text)");
    db.close();
    expect(() => openDump(path)).toThrow(DumpError);
    try {
      openDump(path);
    } catch (err) {
      expect(err).toBeInstanceOf(DumpError);
      expect((err as DumpError).kind).toBe("schema");
    }
  });

  it("refuses a file that is not a database", async () => {
    const dir = await mkdtemp(join(tmpdir(), "open-catalog-bad-"));
    dirs.push(dir);
    const path = join(dir, "notes.txt");
    await writeFile(path, "hello", "utf8");
    expect(() => openDump(path)).toThrow(DumpError);
  });
});

describe("downloadDump", () => {
  it("sends an identifying user agent and reads the extracted database", async () => {
    const dir = await mkdtemp(join(tmpdir(), "open-catalog-dl-"));
    dirs.push(dir);
    const source = join(dir, "src");
    const dest = join(dir, "dest");
    await import("node:fs/promises").then((fs) => fs.mkdir(source));
    createCatalogFixture(join(source, "podcastindex_feeds.db"), [
      emptyShow({ id: 1, newestItemPubdate: FRESH }),
    ]);
    const archive = join(dir, "podcastindex_feeds.db.tgz");
    await new Promise<void>((resolve, reject) => {
      execFile("tar", ["-czf", archive, "-C", source, "podcastindex_feeds.db"], (err) => (err ? reject(err) : resolve()));
    });
    const bytes = await readFile(archive);
    let userAgent = "";
    const fetchImpl = (async (_url: string, init?: RequestInit) => {
      userAgent = new Headers(init?.headers).get("user-agent") ?? "";
      return new Response(bytes);
    }) as typeof fetch;
    const path = await downloadDump(dest, { fetchImpl });
    expect(userAgent).toBe(CATALOG_USER_AGENT);
    const dump = openDump(path);
    try {
      expect(dump.count(NOW).kept).toBe(1);
    } finally {
      dump.close();
    }
  });
});
