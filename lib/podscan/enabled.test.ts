import { afterEach, describe, expect, it } from "vitest";
import { podscanLiveEnabled } from "./enabled";

afterEach(() => {
  delete process.env.PODSCAN_API_KEY;
  delete process.env.PODSCAN_LIVE;
});

describe("podscanLiveEnabled", () => {
  it("is false when the key is missing, blank, or only whitespace", () => {
    expect(podscanLiveEnabled({})).toBe(false);
    expect(podscanLiveEnabled({ PODSCAN_API_KEY: "" })).toBe(false);
    expect(podscanLiveEnabled({ PODSCAN_API_KEY: "   " })).toBe(false);
  });

  it("is false when the key is set and PODSCAN_LIVE is off, any case", () => {
    expect(podscanLiveEnabled({ PODSCAN_API_KEY: "dummy", PODSCAN_LIVE: "off" })).toBe(false);
    expect(podscanLiveEnabled({ PODSCAN_API_KEY: "dummy", PODSCAN_LIVE: " OFF " })).toBe(false);
    expect(podscanLiveEnabled({ PODSCAN_API_KEY: "dummy", PODSCAN_LIVE: "Off" })).toBe(false);
  });

  it("is true when the key is set and the flag is unset or any other value", () => {
    expect(podscanLiveEnabled({ PODSCAN_API_KEY: " dummy " })).toBe(true);
    expect(podscanLiveEnabled({ PODSCAN_API_KEY: "dummy", PODSCAN_LIVE: "" })).toBe(true);
    expect(podscanLiveEnabled({ PODSCAN_API_KEY: "dummy", PODSCAN_LIVE: "on" })).toBe(true);
  });

  it("does not read the key back out of the result", () => {
    const enabled = podscanLiveEnabled({ PODSCAN_API_KEY: "dummy-secret" });
    expect(enabled).toBe(true);
    expect(JSON.stringify(enabled)).not.toContain("dummy-secret");
  });
});
