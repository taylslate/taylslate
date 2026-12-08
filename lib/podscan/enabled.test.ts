import { describe, expect, it } from "vitest";
import * as enabled from "./enabled";

describe("podscan live switch", () => {
  it("is not part of the app", () => {
    expect(enabled).not.toHaveProperty("podscanLiveEnabled");
    expect(Object.keys(enabled)).toEqual([]);
  });
});
