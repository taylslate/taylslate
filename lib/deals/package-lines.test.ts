import { describe, expect, it } from "vitest";
import {
  PACKAGE_READ_CAP,
  packageLineMoney,
  packageLinesMatchSplit,
  splitPackageCents,
} from "./package-lines";

describe("splitPackageCents", () => {
  it("puts leftover cents on the last line and sums exactly", () => {
    const parts = splitPackageCents(10000, 3);
    expect(parts).toEqual([3333, 3333, 3334]);
    expect(parts.reduce((sum, cents) => sum + cents, 0)).toBe(10000);
    expect(parts.every((cents) => cents > 0)).toBe(true);
  });

  it("rejects a base under 50 cents", () => {
    expect(() => splitPackageCents(100, 7)).toThrow(/\$0\.50/);
  });

  it("rejects non-integers, zero reads, and reads above the cap", () => {
    expect(() => splitPackageCents(10.5, 1)).toThrow(/whole numbers/);
    expect(() => splitPackageCents(100, 1.2)).toThrow(/whole numbers/);
    expect(() => splitPackageCents(100, 0)).toThrow();
    expect(() => splitPackageCents(100000, PACKAGE_READ_CAP + 1)).toThrow(/104/);
    expect(splitPackageCents(PACKAGE_READ_CAP * 50, PACKAGE_READ_CAP)).toHaveLength(PACKAGE_READ_CAP);
  });

  it("builds flat lines whose dollars match the cents share", () => {
    const money = packageLineMoney(3334);
    expect(money).toMatchObject({
      price_type: "flat_rate",
      gross_rate: 33.34,
      net_due: 33.34,
      gross_cpm: 0,
      guaranteed_downloads: 0,
      verified: false,
    });
    expect(packageLinesMatchSplit([money, packageLineMoney(3333)], [3333, 3334])).toBe(false);
    expect(packageLinesMatchSplit([packageLineMoney(3333), money], [3333, 3334])).toBe(true);
  });
});
