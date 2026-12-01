import { describe, expect, it } from "vitest";
import { assertPublicHost, cleanHttpUrl, isBlockedIp } from "./url";

describe("cleanHttpUrl", () => {
  it("keeps a public http(s) url and drops everything else", () => {
    expect(cleanHttpUrl(" https://shows.example/feed.xml ")).toBe("https://shows.example/feed.xml");
    expect(cleanHttpUrl("http://shows.example/a")).toBe("http://shows.example/a");
    expect(cleanHttpUrl("ftp://shows.example/a")).toBeNull();
    expect(cleanHttpUrl("javascript:alert(1)")).toBeNull();
    expect(cleanHttpUrl("https://user:pass@shows.example/a")).toBeNull();
    expect(cleanHttpUrl("https://shows.example/a@b")).toBeNull();
    expect(cleanHttpUrl("")).toBeNull();
    expect(cleanHttpUrl(null)).toBeNull();
  });
});

describe("isBlockedIp", () => {
  it("blocks loopback, private, link-local, and multicast addresses", () => {
    expect(isBlockedIp("127.0.0.1")).toBe(true);
    expect(isBlockedIp("10.1.2.3")).toBe(true);
    expect(isBlockedIp("172.16.0.1")).toBe(true);
    expect(isBlockedIp("192.168.1.1")).toBe(true);
    expect(isBlockedIp("169.254.169.254")).toBe(true);
    expect(isBlockedIp("100.64.0.1")).toBe(true);
    expect(isBlockedIp("224.0.0.1")).toBe(true);
    expect(isBlockedIp("240.0.0.1")).toBe(true);
    expect(isBlockedIp("::1")).toBe(true);
    expect(isBlockedIp("::ffff:127.0.0.1")).toBe(true);
    expect(isBlockedIp("fe80::1")).toBe(true);
    expect(isBlockedIp("fd00::1")).toBe(true);
  });

  it("allows a public address", () => {
    expect(isBlockedIp("1.1.1.1")).toBe(false);
    expect(isBlockedIp("8.8.8.8")).toBe(false);
  });
});

describe("assertPublicHost", () => {
  it("blocks localhost and a name that resolves to a private address", async () => {
    expect(await assertPublicHost("localhost", async () => ["1.1.1.1"])).toBe("loopback");
    expect(await assertPublicHost("shows.example", async () => ["1.1.1.1", "10.0.0.1"])).toBe("private");
    expect(await assertPublicHost("shows.example", async () => [])).toBe("dns");
    expect(
      await assertPublicHost("shows.example", async () => {
        throw new Error("dns");
      })
    ).toBe("dns");
    expect(await assertPublicHost("shows.example", async () => ["1.1.1.1"])).toBeNull();
  });
});
