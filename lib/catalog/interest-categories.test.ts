import { describe, expect, it } from "vitest";
import { categoriesForInterests } from "./interest-categories";

// INTEREST_SEARCH_TERMS is not exported from the discovery category map.
// This list is the key set of that map, including the removed interests
// that adjacent search still uses. Hard-coded here on purpose.
const INTEREST_KEYS = [
  "Health & Wellness",
  "Technology",
  "Business & Finance",
  "Entertainment",
  "Sports",
  "Parenting & Family",
  "Education",
  "True Crime",
  "Comedy",
  "Self-Improvement",
  "Food & Cooking",
  "Travel",
  "Gaming",
  "Fashion & Beauty",
  "Politics & News",
  "Science",
  "Music",
];

describe("categoriesForInterests", () => {
  it("maps every interest key to at least one Podcast Index category", () => {
    for (const interest of INTEREST_KEYS) {
      expect(categoriesForInterests([interest]).length).toBeGreaterThan(0);
    }
  });

  it("maps the named examples and drops unknown labels", () => {
    expect(categoriesForInterests(["Health & Wellness"])).toEqual([
      "Health",
      "Fitness",
      "Medicine",
      "Mental Health",
      "Nutrition",
      "Health & Fitness",
    ]);
    expect(categoriesForInterests(["Technology"])).toEqual(["Technology", "Tech News"]);
    expect(categoriesForInterests(["Business & Finance"])).toEqual([
      "Business",
      "Investing",
      "Entrepreneurship",
      "Management",
      "Marketing",
    ]);
    expect(categoriesForInterests(["True Crime"])).toEqual(["True Crime"]);
    expect(categoriesForInterests(["Comedy"])).toEqual(["Comedy", "Comedy Interviews"]);
    expect(categoriesForInterests(["Sports"])).toContain("Soccer");
    expect(categoriesForInterests(["Not a real interest"])).toEqual([]);
  });

  it("dedupes and caps at 20", () => {
    const all = categoriesForInterests(INTEREST_KEYS);
    expect(new Set(all.map((category) => category.toLowerCase())).size).toBe(all.length);
    expect(all.length).toBeLessThanOrEqual(20);
    expect(all.length).toBe(20);
  });
});
