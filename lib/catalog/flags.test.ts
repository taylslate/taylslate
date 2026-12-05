import { describe, expect, it } from "vitest";
import { openCatalogReadEnabled } from "./flags";

describe("openCatalogReadEnabled", () => {
  it("is on unless OPEN_CATALOG_READ is off", () => {
    expect(openCatalogReadEnabled({})).toBe(true);
    expect(openCatalogReadEnabled({ OPEN_CATALOG_READ: "" })).toBe(true);
    expect(openCatalogReadEnabled({ OPEN_CATALOG_READ: "on" })).toBe(true);
    expect(openCatalogReadEnabled({ OPEN_CATALOG_READ: "off" })).toBe(false);
    expect(openCatalogReadEnabled({ OPEN_CATALOG_READ: " OFF " })).toBe(false);
    expect(openCatalogReadEnabled({ OPEN_CATALOG_READ: "Off" })).toBe(false);
  });
});
