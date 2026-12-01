import { describe, expect, it } from "vitest";
import {
  countryMatchesLiveMarket,
  explicitCountryCode,
  liveMarketCodes,
  youtubeMarketFromBrief,
} from "./country";

describe("explicitCountryCode", () => {
  it("keeps a two-letter code and treats everything else as unset", () => {
    expect(explicitCountryCode("us")).toBe("US");
    expect(explicitCountryCode(" GB ")).toBe("GB");
    expect(explicitCountryCode("")).toBeNull();
    expect(explicitCountryCode(undefined)).toBeNull();
    expect(explicitCountryCode("United States")).toBeNull();
    expect(explicitCountryCode("North America")).toBeNull();
  });
});

describe("youtubeMarketFromBrief", () => {
  it("defaults to nothing when the brief names no market", () => {
    expect(youtubeMarketFromBrief(undefined)).toBeNull();
    expect(youtubeMarketFromBrief("")).toBeNull();
    expect(youtubeMarketFromBrief("North America")).toBeNull();
  });

  it("maps names and keeps an explicit ISO code", () => {
    expect(youtubeMarketFromBrief("United States")).toEqual(["US"]);
    expect(youtubeMarketFromBrief("UK")).toEqual(["GB"]);
    expect(youtubeMarketFromBrief("United Kingdom and Canada")).toEqual(["GB", "CA"]);
    expect(youtubeMarketFromBrief("Germany")).toEqual(["DE"]);
    expect(youtubeMarketFromBrief(["JP", "US"])).toEqual(["JP", "US"]);
  });
});

describe("countryMatchesLiveMarket", () => {
  it("keeps US and drops explicit non-US codes for a US brief", () => {
    expect(liveMarketCodes(undefined)).toEqual(["US"]);
    expect(countryMatchesLiveMarket("US", undefined)).toBe("match");
    expect(countryMatchesLiveMarket("us", ["US"])).toBe("match");
    expect(countryMatchesLiveMarket("", ["US"])).toBe("unset");
    expect(countryMatchesLiveMarket(null, ["US"])).toBe("unset");
    for (const code of ["GB", "AU", "NZ", "IN", "CA", "DE"]) {
      expect(countryMatchesLiveMarket(code, ["US"])).toBe("other");
    }
  });

  it("keeps the brief's market and still drops the rest", () => {
    expect(liveMarketCodes("UK")).toEqual(["GB"]);
    expect(countryMatchesLiveMarket("GB", "UK")).toBe("match");
    expect(countryMatchesLiveMarket("US", "UK")).toBe("other");
    expect(countryMatchesLiveMarket("AU", ["GB", "US"])).toBe("other");
    expect(countryMatchesLiveMarket("US", ["GB", "US"])).toBe("match");
  });
});
