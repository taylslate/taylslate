import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SellableSurface } from "@/lib/shows/surfaces";

const { contactVisibleShowIds } = vi.hoisted(() => ({
  contactVisibleShowIds: vi.fn(),
}));

vi.mock("@/lib/relay/contact-visibility", () => ({
  contactVisibleShowIds: (...args: unknown[]) => contactVisibleShowIds(...args),
}));

vi.mock("@/lib/supabase/admin", () => ({
  supabaseAdmin: {
    from() {
      throw new Error("surface visibility must not read the database");
    },
  },
}));

import { redactSurfaceSocials } from "./surface-visibility";

const HANDLE = "zz-hidden-handle";
const PROFILE = "https://zz-hidden.example/p";

function surface(over: Partial<SellableSurface> = {}): SellableSurface {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    show_id: "private-show",
    type: "instagram",
    audience_size: null,
    format: null,
    min_buy: null,
    creative_constraints: null,
    lead_time_days: null,
    posting_owner: "creator",
    price: 20,
    notes: null,
    published: true,
    handle: HANDLE,
    profile_url: PROFILE,
    ...over,
  };
}

beforeEach(() => {
  contactVisibleShowIds.mockReset();
  contactVisibleShowIds.mockResolvedValue(new Set());
});

describe("redactSurfaceSocials", () => {
  it("nulls social fields when the catalog id is not visible and does not mutate the input", async () => {
    const row = surface();
    const result = await redactSurfaceSocials({ catalog: [row] }, "brand-user");
    expect(result.catalog[0].handle).toBeNull();
    expect(result.catalog[0].profile_url).toBeNull();
    expect(row.handle).toBe(HANDLE);
    expect(row.profile_url).toBe(PROFILE);
    const json = JSON.stringify(result);
    expect(json).not.toContain(HANDLE);
    expect(json).not.toContain(PROFILE);
  });

  it("masks every group and does not call contactVisibleShowIds without a viewer", async () => {
    for (const viewer of [undefined, null, "", "   "]) {
      contactVisibleShowIds.mockClear();
      const result = await redactSurfaceSocials({ catalog: [surface()] }, viewer);
      expect(contactVisibleShowIds).not.toHaveBeenCalled();
      expect(result.catalog[0].handle).toBeNull();
      expect(JSON.stringify(result)).not.toContain(HANDLE);
    }
  });

  it("masks every group when contactVisibleShowIds throws", async () => {
    contactVisibleShowIds.mockImplementation(() => {
      throw new Error("visibility failed");
    });
    const result = await redactSurfaceSocials({ catalog: [surface()] }, "brand-user");
    expect(result.catalog[0].handle).toBeNull();
    expect(result.catalog[0].profile_url).toBeNull();
    expect(JSON.stringify(result)).not.toContain(HANDLE);
  });

  it("keeps the values when the viewer can see that show", async () => {
    contactVisibleShowIds.mockResolvedValue(new Set(["catalog"]));
    const result = await redactSurfaceSocials({ catalog: [surface()] }, "owner-user");
    expect(result.catalog[0].handle).toBe(HANDLE);
    expect(result.catalog[0].profile_url).toBe(PROFILE);
  });

  it("masks only the hidden show in a two-show list", async () => {
    contactVisibleShowIds.mockResolvedValue(new Set(["show-a"]));
    const result = await redactSurfaceSocials(
      {
        "show-a": [surface({ handle: "visible-handle", profile_url: "https://visible.example/a" })],
        "show-b": [surface({ handle: "masked-handle", profile_url: "https://masked.example/b" })],
      },
      "brand-user"
    );
    expect(result["show-a"][0].handle).toBe("visible-handle");
    expect(result["show-b"][0].handle).toBeNull();
    expect(result["show-b"][0].profile_url).toBeNull();
    expect(JSON.stringify(result["show-b"])).not.toContain("masked-handle");
    expect(JSON.stringify(result["show-b"])).not.toContain("https://masked.example/b");
  });

  it("uses the catalog group key for an aliased row", async () => {
    contactVisibleShowIds.mockResolvedValue(new Set(["private-show"]));
    const result = await redactSurfaceSocials({ catalog: [surface({ show_id: "private-show" })] }, "brand");
    expect(result.catalog[0].handle).toBeNull();
    expect(JSON.stringify(result)).not.toContain(HANDLE);
  });
});
