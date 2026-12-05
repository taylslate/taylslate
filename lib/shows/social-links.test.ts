import { describe, expect, it } from "vitest";
import { parseHttpsUrl, sanitizeHandle } from "./social-links";

describe("sanitizeHandle", () => {
  it("trims and drops one leading at sign", () => {
    expect(sanitizeHandle("  @dailybrief  ")).toBe("dailybrief");
    expect(sanitizeHandle("dailybrief")).toBe("dailybrief");
  });

  it("rejects whitespace, brackets, quotes, and overlong values", () => {
    expect(sanitizeHandle("my show")).toBeNull();
    expect(sanitizeHandle("bad<name")).toBeNull();
    expect(sanitizeHandle('bad"name')).toBeNull();
    expect(sanitizeHandle(`@${"a".repeat(101)}`)).toBeNull();
    expect(sanitizeHandle("")).toBeNull();
    expect(sanitizeHandle("@")).toBeNull();
    expect(sanitizeHandle(12)).toBeNull();
  });
});

describe("parseHttpsUrl", () => {
  it("returns the parsed https url", () => {
    expect(parseHttpsUrl(" https://example.com/post ")).toBe("https://example.com/post");
    expect(parseHttpsUrl("https://sub.example.co.uk/path?q=1")).toBe(
      "https://sub.example.co.uk/path?q=1"
    );
  });

  it("rejects http, javascript, credentials, localhost, and ip hosts", () => {
    expect(parseHttpsUrl("http://example.com/a")).toBeNull();
    expect(parseHttpsUrl("javascript:alert(1)")).toBeNull();
    expect(parseHttpsUrl("https://user:pass@example.com/a")).toBeNull();
    expect(parseHttpsUrl("https://user@example.com/a")).toBeNull();
    expect(parseHttpsUrl("https://localhost/a")).toBeNull();
    expect(parseHttpsUrl("https://127.0.0.1/a")).toBeNull();
    expect(parseHttpsUrl("https://[::1]/a")).toBeNull();
    expect(parseHttpsUrl("https://127.1/a")).toBeNull();
    expect(parseHttpsUrl("https://example")).toBeNull();
    expect(parseHttpsUrl("")).toBeNull();
    expect(parseHttpsUrl("not a url")).toBeNull();
  });

  it("rejects a value over 500 characters", () => {
    expect(parseHttpsUrl(`https://example.com/${"a".repeat(500)}`)).toBeNull();
  });
});
