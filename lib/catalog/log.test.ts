import { describe, expect, it } from "vitest";
import { createLogger, formatCounts } from "./log";

describe("createLogger", () => {
  it("prints count lines and drops any line containing @", () => {
    const lines: string[] = [];
    const log = createLogger((line) => lines.push(line));
    log("Kept: 2");
    log("owner@show.example");
    log("Kept: owner@show.example");
    log("RSS owner stored: 1");
    log("title has an @ inside");
    expect(lines).toEqual(["Kept: 2", "RSS owner stored: 1"]);
  });

  it("prints the fixed refusal lines and nothing else", () => {
    const lines: string[] = [];
    const log = createLogger((line) => lines.push(line));
    log("Refusing to write without --confirm.");
    log("Refusing to write. --confirm must equal the kept count (12).");
    log("Refusing to write. Database said duplicate key for id 9.");
    log("Upsert failed.");
    expect(lines).toEqual([
      "Refusing to write without --confirm.",
      "Refusing to write. --confirm must equal the kept count (12).",
      "Upsert failed.",
    ]);
  });
});

describe("formatCounts", () => {
  it("uses the dry-run labels", () => {
    expect(
      formatCounts({
        scanned: 8,
        kept: 2,
        duplicate: 1,
        dead: 1,
        language: 1,
        episodeCount: 1,
        stale: 1,
        categories: 1,
      })
    ).toEqual([
      "Scanned: 8",
      "Kept: 2",
      "Dropped duplicate: 1",
      "Dropped dead: 1",
      "Dropped not English: 1",
      "Dropped episode count under 10: 1",
      "Dropped newest episode older than 90 days: 1",
      "Dropped no categories: 1",
    ]);
  });
});
