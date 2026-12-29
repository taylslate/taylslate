import { describe, expect, it } from "vitest";
import { inkGoldHex } from "@/lib/brand/tokens";
import manifest from "./manifest";

describe("web app manifest", () => {
  it("names Taylslate and uses the Ink and Gold colors", () => {
    expect(manifest()).toMatchObject({
      name: "Taylslate",
      short_name: "Taylslate",
      background_color: inkGoldHex.canvas,
      theme_color: inkGoldHex.navy,
    });
    expect(manifest().icons?.map((icon) => icon.src)).toEqual([
      "/icon.png",
      "/apple-touch-icon.png",
      "/mark.png",
    ]);
  });
});
