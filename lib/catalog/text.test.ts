import { describe, expect, it } from "vitest";
import { cleanText, normalizeEmail, sanitizeText } from "./text";

describe("sanitizeText", () => {
  it("strips NUL and keeps the surrounding characters", () => {
    expect(sanitizeText("a\u0000b\u0000c")).toBe("abc");
  });

  it("drops a lone high surrogate and a lone low surrogate", () => {
    expect(sanitizeText("a\uD800b\uDC00c")).toBe("abc");
  });

  it("keeps a valid surrogate pair", () => {
    expect(sanitizeText("hi \uD83D\uDE00")).toBe("hi \uD83D\uDE00");
  });

  it("returns an empty string when the input is only a lone surrogate", () => {
    expect(sanitizeText("\uD800")).toBe("");
  });
});

describe("cleanText", () => {
  it("collapses whitespace, trims, and caps the length", () => {
    expect(cleanText("  hello \n\t world  ", 8)).toBe("hello wo");
  });
});

describe("normalizeEmail", () => {
  it("lowercases a usable address", () => {
    expect(normalizeEmail("  Owner@Show.Example ")).toBe("owner@show.example");
  });

  it("strips a NUL before checking the address", () => {
    expect(normalizeEmail("owner\u0000@show.example")).toBe("owner@show.example");
  });

  it("rejects missing, empty, spaced, and overlong values", () => {
    expect(normalizeEmail(null)).toBeNull();
    expect(normalizeEmail("")).toBeNull();
    expect(normalizeEmail("not-an-email")).toBeNull();
    expect(normalizeEmail("a b@show.example")).toBeNull();
    expect(normalizeEmail("a@b@show.example")).toBeNull();
    expect(normalizeEmail(`${"a".repeat(250)}@show.example`)).toBeNull();
  });
});
