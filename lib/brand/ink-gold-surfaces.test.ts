import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SHARE_IMAGE_ALT } from "@/lib/marketing/site";
import { inkGoldHex } from "./tokens";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

function pngSize(rel: string): { width: number; height: number } {
  const buf = readFileSync(join(process.cwd(), rel));
  expect(buf.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))).toBe(
    true,
  );
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const n = parseInt(hex.slice(1), 16);
    const channel = (c: number) => {
      const s = c / 255;
      return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    };
    return (
      0.2126 * channel((n >> 16) & 255) +
      0.7152 * channel((n >> 8) & 255) +
      0.0722 * channel(n & 255)
    );
  };
  const hi = Math.max(lum(a), lum(b));
  const lo = Math.min(lum(a), lum(b));
  return (hi + 0.05) / (lo + 0.05);
}

const RETIRED = ["#f2ebe1", "#1c1915", "#c17a45", "#2e7de8"];

describe("share card and global defaults", () => {
  it("keeps the retired palette out of the owned surfaces", () => {
    const globals = read("app/globals.css");
    for (const hex of RETIRED) {
      expect(globals.toLowerCase()).not.toContain(hex);
    }
    expect(globals).not.toContain("--brand-");
  });

  it("serves the approved static share card", () => {
    expect(existsSync(join(process.cwd(), "app/opengraph-image.tsx"))).toBe(
      false,
    );
    expect(pngSize("app/opengraph-image.png")).toEqual({
      width: 1200,
      height: 630,
    });
    expect(read("app/opengraph-image.alt.txt").trim()).toBe(SHARE_IMAGE_ALT);
    expect(inkGoldHex.navy).toBe("#1b2a4a");
    expect(inkGoldHex.cream).toBe("#fbf7ee");
    expect(inkGoldHex.gold).toBe("#8c6e1f");
    expect(contrast(inkGoldHex.gold, inkGoldHex.navy)).toBeLessThan(3);
    expect(contrast(inkGoldHex.goldOnNavy, inkGoldHex.navy)).toBeGreaterThan(3);
    expect(contrast(inkGoldHex.cream, inkGoldHex.navy)).toBeGreaterThan(4.5);
  });

  it("sets the unwrapped defaults and a gold focus ring", () => {
    const globals = read("app/globals.css");
    expect(globals).toContain("var(--font-app-sans), Figtree, sans-serif");
    expect(globals).toContain(inkGoldHex.canvas);
    expect(globals).toContain(inkGoldHex.ink);
    expect(globals).toContain(inkGoldHex.hairline);
    expect(globals).toContain(`2px solid ${inkGoldHex.gold}`);
    expect(globals).toContain("outline-offset: 2px");
    expect(globals).toContain("border-radius: 8px");
    expect(globals).toContain(":root:root *:focus-visible");
    expect(contrast(inkGoldHex.gold, inkGoldHex.canvas)).toBeGreaterThan(3);
    expect(contrast(inkGoldHex.navy, inkGoldHex.navy)).toBe(1);
  });
});
