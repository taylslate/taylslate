import { describe, expect, it } from "vitest";
import { partitionAnalogs, scrubDroppedBrands } from "./cited-analogs";

describe("cited analogs", () => {
  it("keeps library names and drops invented ones", () => {
    const result = partitionAnalogs(
      ["ColdCo", "Plunge", "coldco"],
      ["ColdCo", "HeatWorks"]
    );
    expect(result.kept).toEqual(["ColdCo"]);
    expect(result.dropped).toEqual(["Plunge"]);
  });

  it("removes a dropped brand from ring text without eating a longer name", () => {
    const text = scrubDroppedBrands(
      "This is the Plunge playbook, unlike ColdCo.",
      ["Plunge"]
    );
    expect(text).not.toContain("Plunge");
    expect(text).toContain("ColdCo");
  });
});
