import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PODCAST_INDEX_CREDIT } from "./credit";

function sources(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (!name.endsWith(".ts") || name.endsWith(".test.ts") || name.endsWith(".d.ts")) continue;
    out.push(readFileSync(join(dir, name), "utf8"));
  }
  return out;
}

describe("open catalog boundary", () => {
  it("credits Podcast Index and does not import Podscan or the payment lanes", () => {
    expect(PODCAST_INDEX_CREDIT).toBe("Data from Podcast Index (podcastindex.org)");
    const text = [...sources(join(__dirname)), readFileSync(join(__dirname, "../../scripts/open-catalog/import.ts"), "utf8")].join("\n");
    expect(text).not.toMatch(/from ["'][^"']*podscan/);
    expect(text).not.toMatch(/lib\/discovery/);
    expect(text).not.toMatch(/lib\/airchecks/);
    expect(text).not.toMatch(/lib\/stripe/);
    expect(text).not.toMatch(/lib\/payouts/);
    expect(text).not.toMatch(/lib\/billing/);
  });
});
