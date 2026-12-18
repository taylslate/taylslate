import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const prompt = readFileSync(join(process.cwd(), "lib/prompts/interpret-brief.md"), "utf8");

describe("interpret brief prompt", () => {
  it("keeps customer-facing copy free of em dashes and internal shorthand", () => {
    expect(prompt).not.toContain("\u2014");
    expect(prompt).toMatch(/Oxford comma/);
    expect(prompt).toMatch(/test_channel/);
    expect(prompt).toMatch(/plain English/);
    expect(prompt).toMatch(/No library analog/);
    expect(prompt).toMatch(/Unproven, low not medium/);
    expect(prompt).not.toMatch(/Goals: test_channel/);
  });
});
