import { readdirSync, readFileSync, statSync } from "node:fs";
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

  it("is not imported by a client component or anything under components", () => {
    const root = join(__dirname, "../..");
    const files = walk(root);
    const importers = files.filter((file) => {
      const source = readFileSync(file, "utf8");
      return source.includes("lib/catalog/read");
    });
    for (const file of importers) {
      const source = readFileSync(file, "utf8");
      const relative = file.slice(root.length + 1);
      expect(relative.startsWith("components/"), relative).toBe(false);
      expect(source.slice(0, 200).includes("use client"), relative).toBe(false);
    }
    expect(files.some((file) => file.endsWith(join("lib", "catalog", "read.ts")))).toBe(true);
  });
});

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === ".next" || name === ".git") continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      out.push(...walk(path));
      continue;
    }
    if (name.endsWith(".ts") || name.endsWith(".tsx")) out.push(path);
  }
  return out;
}
