import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { inkGoldHex, stripeFieldHex } from "./tokens";

const RETIRED = ["#1c1915", "#5c564c", "#c17a45", "#f2ebe1"];

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

describe("Stripe card field colors", () => {
  it("shares the Ink & Gold ink and muted channels", () => {
    expect(stripeFieldHex.text).toBe(inkGoldHex.ink);
    expect(stripeFieldHex.text).toBe("#141c2b");
    expect(stripeFieldHex.placeholder).toBe("#46526a");
  });

  it("is the only color source for the card field and the deal page", () => {
    for (const rel of [
      "components/payments/CardForm.tsx",
      "components/deals/Wave12DealClient.tsx",
    ]) {
      const src = read(rel).toLowerCase();
      expect(src, rel).toContain("stripefieldhex.text");
      expect(src, rel).toContain("stripefieldhex.placeholder");
      for (const hex of RETIRED) {
        expect(src, rel).not.toContain(hex);
      }
    }
  });
});
