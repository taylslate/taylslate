import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { appendRss, clearEnrichment, readRss } from "./checkpoint";

const dirs: string[] = [];

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("checkpoint", () => {
  it("stores an owner email in a private file and skips a damaged line", async () => {
    const dir = await mkdtemp(join(tmpdir(), "open-catalog-ck-"));
    dirs.push(dir);
    appendRss(dir, {
      id: 1,
      ownerEmail: "owner@show.example",
      episodesPerWeek: 1,
      recentEpisodes: [{ title: "A\u0000B", description: "Hi", publishedAt: null }],
      fetchedAt: "2026-11-30T00:00:00.000Z",
      ok: true,
    });
    const file = await stat(join(dir, "rss.jsonl"));
    const folder = await stat(dir);
    expect(file.mode & 0o777).toBe(0o600);
    expect(folder.mode & 0o777).toBe(0o700);
    const { appendFile } = await import("node:fs/promises");
    await appendFile(join(dir, "rss.jsonl"), "{bad\n", "utf8");
    const saved = readRss(dir);
    expect(saved.get(1)?.ownerEmail).toBe("owner@show.example");
    expect(saved.get(1)?.recentEpisodes[0]?.title).toBe("AB");
    clearEnrichment(dir);
    expect(readRss(dir).size).toBe(0);
  });
});
