import { describe, expect, it } from "vitest";
import { parseArgs } from "./args";

describe("parseArgs", () => {
  it("defaults to a dry run", () => {
    expect(parseArgs([])).toEqual({
      dumpPath: null,
      checkpointDir: null,
      commit: false,
      confirm: null,
      rss: false,
      apple: false,
      fresh: false,
    });
  });

  it("reads inline and following values", () => {
    expect(parseArgs(["--commit", "--confirm=2", "--dump", "feeds.db", "--rss", "--apple", "--fresh"]).confirm).toBe(2);
    expect(parseArgs(["--confirm", "0"]).confirm).toBe(0);
  });

  it("rejects a bad flag or a bad number without echoing the value", () => {
    expect(() => parseArgs(["--nope"])).toThrow("Unknown flag.");
    expect(() => parseArgs(["--confirm"])).toThrow("Missing a flag value.");
    expect(() => parseArgs(["--confirm=1.5"])).toThrow("Bad number.");
    expect(() => parseArgs(["--confirm=owner@show.example"])).toThrow("Bad number.");
  });
});
