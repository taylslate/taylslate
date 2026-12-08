import { describe, expect, it } from "vitest";
import { safeRedirectPath, safeRedirectPathOrNull } from "./safe-redirect";

const ORIGIN = "https://www.taylslate.com";
const FALLBACK = "/settings/youtube";

const REJECTED: unknown[] = [
  "//evil.example",
  "/\\evil.example",
  "/\\\\evil.example",
  "/\\/evil.example",
  "\\/evil.example",
  "https://evil.example",
  "http:evil.example",
  "javascript:alert(1)",
  "data:text/html,x",
  "evil.example",
  "/..//evil.example",
  "/..///evil.example",
  "/%2e%2e//evil.example",
  "/.%2e//evil.example",
  "/x/..//evil.example",
  "/../\\evil.example",
  "/%2F%2Fevil.example",
  "/%2f%2fevil.example",
  "/%5Cevil.example",
  "/%252F%252Fevil.example",
  "/%2e%2e/%2e%2e//evil.example",
  "/\t//evil.example",
  "/\n//evil.example",
  "/\r/evil.example",
  "/\u0000//evil.example",
  "/%09//evil.example",
  " /dashboard",
  "/dashboard ",
  "",
  null,
  undefined,
  42,
  // Host-looking value with no leading slash. Escaped so the source has no raw at-sign.
  "\u0040evil.example/path",
];

const ACCEPTED = [
  "/dashboard",
  "/deals/new?x=1",
  "/onboarding/show",
  "/outreach/abc.def?x=1",
  "/settings/youtube?connected=1",
  "/dashboard#section",
  "/campaigns/abc",
];

function expectOnOurHost(output: string) {
  expect(new URL(output, ORIGIN).host).toBe("www.taylslate.com");
}

describe("safeRedirectPath", () => {
  it.each(REJECTED)("rejects %j and stays on our host", (input) => {
    const output = safeRedirectPath(input, FALLBACK, ORIGIN);
    expect(output).toBe(FALLBACK);
    expectOnOurHost(output);
    expect(safeRedirectPathOrNull(input, ORIGIN)).toBeNull();
  });

  it.each(ACCEPTED)("accepts %j unchanged", (input) => {
    expect(safeRedirectPath(input, FALLBACK, ORIGIN)).toBe(input);
    expect(safeRedirectPathOrNull(input, ORIGIN)).toBe(input);
    expectOnOurHost(input);
  });

  it("returns /dashboard when the fallback itself is unsafe", () => {
    expect(safeRedirectPath("//evil.example", "//evil.example", ORIGIN)).toBe("/dashboard");
    expect(safeRedirectPath("/..//evil.example", "https://evil.example", ORIGIN)).toBe(
      "/dashboard",
    );
    expect(safeRedirectPath("javascript:alert(1)", "/\\evil.example", ORIGIN)).toBe("/dashboard");
    expectOnOurHost("/dashboard");
  });
});
