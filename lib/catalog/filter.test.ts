import { describe, expect, it } from "vitest";
import { classifyDumpShow, countShows, emptyShow, isEnglish, MIN_EPISODE_COUNT } from "./filter";

const NOW = Math.floor(Date.parse("2026-11-30T00:00:00.000Z") / 1000);
const FRESH = NOW - 10 * 24 * 60 * 60;
const EDGE = NOW - 90 * 24 * 60 * 60;
const STALE = NOW - 91 * 24 * 60 * 60;

describe("isEnglish", () => {
  it("accepts en tags and rejects lookalikes", () => {
    expect(isEnglish("en")).toBe(true);
    expect(isEnglish(" EN-us ")).toBe(true);
    expect(isEnglish("en_GB")).toBe(true);
    expect(isEnglish("ena")).toBe(false);
    expect(isEnglish("english")).toBe(false);
    expect(isEnglish("fr")).toBe(false);
    expect(isEnglish("")).toBe(false);
  });
});

describe("classifyDumpShow", () => {
  it("keeps a fresh English show and counts the first failed rule only", () => {
    expect(classifyDumpShow(emptyShow({ id: 1, newestItemPubdate: FRESH }), NOW)).toBeNull();
    expect(classifyDumpShow(emptyShow({ id: 2, newestItemPubdate: EDGE }), NOW)).toBeNull();
    expect(classifyDumpShow(emptyShow({ id: 3, newestItemPubdate: EDGE, episodeCount: MIN_EPISODE_COUNT }), NOW)).toBeNull();
    expect(
      classifyDumpShow(emptyShow({ id: 4, duplicateOf: 9, dead: 1, language: "fr", newestItemPubdate: FRESH }), NOW)
    ).toBe("duplicate");
    expect(classifyDumpShow(emptyShow({ id: 5, dead: 1, language: "fr", newestItemPubdate: FRESH }), NOW)).toBe("dead");
    expect(classifyDumpShow(emptyShow({ id: 6, dead: null, newestItemPubdate: FRESH }), NOW)).toBe("dead");
    expect(classifyDumpShow(emptyShow({ id: 7, language: "fr", newestItemPubdate: FRESH }), NOW)).toBe("language");
    expect(classifyDumpShow(emptyShow({ id: 8, episodeCount: 9, newestItemPubdate: FRESH }), NOW)).toBe("episode_count");
    expect(classifyDumpShow(emptyShow({ id: 9, episodeCount: null, newestItemPubdate: FRESH }), NOW)).toBe("episode_count");
    expect(classifyDumpShow(emptyShow({ id: 10, newestItemPubdate: STALE }), NOW)).toBe("stale");
    expect(classifyDumpShow(emptyShow({ id: 11, newestItemPubdate: null }), NOW)).toBe("stale");
    expect(classifyDumpShow(emptyShow({ id: 12, newestItemPubdate: FRESH, categories: ["  "] }), NOW)).toBe("categories");
    expect(classifyDumpShow(emptyShow({ id: 13, duplicateOf: 0, newestItemPubdate: FRESH }), NOW)).toBeNull();
  });
});

describe("countShows", () => {
  it("adds the exclusive drops up to the scanned count", () => {
    const shows = [
      emptyShow({ id: 1, newestItemPubdate: FRESH }),
      emptyShow({ id: 2, newestItemPubdate: EDGE }),
      emptyShow({ id: 3, duplicateOf: 1, newestItemPubdate: FRESH }),
      emptyShow({ id: 4, dead: 1, newestItemPubdate: FRESH }),
      emptyShow({ id: 5, language: "es", newestItemPubdate: FRESH }),
      emptyShow({ id: 6, episodeCount: 1, newestItemPubdate: FRESH }),
      emptyShow({ id: 7, newestItemPubdate: STALE }),
      emptyShow({ id: 8, newestItemPubdate: FRESH, categories: [] }),
    ];
    const counts = countShows(shows, NOW);
    expect(counts).toEqual({
      scanned: 8,
      kept: 2,
      duplicate: 1,
      dead: 1,
      language: 1,
      episodeCount: 1,
      stale: 1,
      categories: 1,
    });
    expect(counts.kept + counts.duplicate + counts.dead + counts.language + counts.episodeCount + counts.stale + counts.categories).toBe(counts.scanned);
  });
});
