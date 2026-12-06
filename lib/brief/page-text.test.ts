import { describe, expect, it } from "vitest";
import { assessPageText, MIN_PAGE_TEXT_CHARS } from "./page-text";

describe("assessPageText", () => {
  it("rejects a title-only page and a javascript wall", () => {
    expect(assessPageText("SaunaBox").ok).toBe(false);
    const wall = assessPageText("Just a moment. Checking your browser. Please enable JavaScript.");
    expect(wall).toEqual({ ok: false, reason: "blocked" });
  });

  it("accepts a page with enough product text", () => {
    const text = "Portable infrared sauna for home recovery. ".repeat(12);
    expect(text.replace(/\s/g, "").length).toBeGreaterThan(MIN_PAGE_TEXT_CHARS);
    const result = assessPageText(`<p>${text}</p>`);
    expect(result.ok).toBe(true);
  });
});
