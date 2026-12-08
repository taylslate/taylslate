import { beforeEach, describe, expect, it, vi } from "vitest";

const { from, ties, grantIds, isShowsAdmin } = vi.hoisted(() => ({
  from: vi.fn(),
  ties: vi.fn(),
  grantIds: vi.fn(),
  isShowsAdmin: vi.fn(),
}));

vi.mock("@/lib/supabase/admin", () => ({
  supabaseAdmin: { from: (...args: unknown[]) => from(...args) },
}));

vi.mock("@/lib/shows/apply-geography", () => ({
  getVerifiedProfileTies: (...args: unknown[]) => ties(...args),
}));

vi.mock("@/lib/ownership/edit-rights", () => ({
  showEditGrantIds: (...args: unknown[]) => grantIds(...args),
}));

vi.mock("@/lib/shows/can-edit-show", () => ({
  isShowsAdmin: (...args: unknown[]) => isShowsAdmin(...args),
}));

import { findAudienceLeaks } from "./audience-visibility";
import {
  audienceOwnerIdsForCaller,
  fullShowIdsForCaller,
  ownershipVisibleIds,
  projectShows,
  projectShowsForViewer,
  PUBLIC_SHOW_FIELDS,
  toPublicShowFields,
} from "./public-fields";

const USER = "11111111-1111-4111-8111-111111111111";
const SHOW = "22222222-2222-4222-8222-222222222222";
const OTHER = "33333333-3333-4333-8333-333333333333";
const PROFILE = "44444444-4444-4444-8444-444444444444";

const secretShow = {
  id: SHOW,
  name: "Night Desk",
  platform: "podcast" as const,
  audience_size: 12000,
  categories: ["News", 3],
  image_url: "https://img.test/night.png",
  description: "Evening news",
  contact: { name: "Host", email: "host@show.test", method: "email" },
  rate_card: { midroll_cpm: 25 },
  demographics: { hhi_50k_plus: 40 },
  current_sponsors: ["Acme"],
  available_slots: 2,
  agent_id: "agent-secret",
  podscan_id: "pd_secret",
  data_sources: ["show_owner"],
  price_type: "cpm",
  min_buy: 500,
};

function chain(result: { data: unknown; error: { message: string } | null }) {
  const builder: Record<string, unknown> = {};
  const self = () => builder;
  builder.select = self;
  builder.eq = self;
  builder.in = self;
  builder.maybeSingle = async () => result;
  builder.then = (
    resolve: (value: unknown) => unknown,
    reject?: (reason: unknown) => unknown
  ) => Promise.resolve(result).then(resolve, reject);
  return builder;
}

function admin(opts: {
  profile?: { id: string } | null;
  deals?: Array<{ show_id: string; brand_id?: string; agency_id?: string }>;
  roster?: Array<{ show_id: string; status: string }>;
}) {
  from.mockImplementation((table: unknown) => {
    if (table === "show_profiles") {
      return chain({ data: opts.profile ?? null, error: null });
    }
    if (table === "deals") {
      return chain({ data: opts.deals ?? [], error: null });
    }
    if (table === "agent_show_relationships") {
      return chain({ data: opts.roster ?? [], error: null });
    }
    return chain({ data: null, error: null });
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  ties.mockResolvedValue([]);
  grantIds.mockResolvedValue(new Set());
  isShowsAdmin.mockResolvedValue(false);
  admin({});
});

describe("toPublicShowFields", () => {
  it("returns the allowlist and drops contact and rate card", () => {
    const pub = toPublicShowFields(secretShow);
    expect(Object.keys(pub).sort()).toEqual(
      [...PUBLIC_SHOW_FIELDS, "audience_high", "audience_low", "audience_unmeasured", "description", "image_url"].sort()
    );
    expect(pub).toEqual({
      id: SHOW,
      name: "Night Desk",
      platform: "podcast",
      audience_size: null,
      audience_low: null,
      audience_high: null,
      audience_unmeasured: true,
      categories: ["News"],
      image_url: "https://img.test/night.png",
      description: "Evening news",
    });
    expect(JSON.stringify(pub)).not.toContain("12000");
    expect(JSON.stringify(pub)).not.toContain("host@show.test");
    expect(JSON.stringify(pub)).not.toContain("midroll_cpm");
    expect(JSON.stringify(pub)).not.toContain("pd_secret");
  });

  it("omits image and description when they are missing or blank", () => {
    const pub = toPublicShowFields({
      id: OTHER,
      name: "Bare",
      platform: "youtube",
      audience_size: 40,
      categories: [],
      description: "   ",
      image_url: "",
      rate_card: { flat_rate: 900 },
      contact: { email: "other@show.test" },
    });
    expect(pub).toEqual({
      id: OTHER,
      name: "Bare",
      platform: "youtube",
      audience_size: null,
      audience_low: null,
      audience_high: null,
      audience_unmeasured: true,
      categories: [],
    });
    expect(pub).not.toHaveProperty("image_url");
    expect(pub).not.toHaveProperty("description");
    expect(pub).not.toHaveProperty("rate_card");
    expect(pub).not.toHaveProperty("contact");
    expect(pub.audience_low).toBeNull();
    expect(pub.audience_high).toBeNull();
  });

  it("nulls a stored audience range", () => {
    const pub = toPublicShowFields({
      ...secretShow,
      audience_low: 5_000,
      audience_high: 25_000,
    });
    expect(pub.audience_low).toBeNull();
    expect(pub.audience_high).toBeNull();
    expect(JSON.stringify(pub)).not.toContain("5000");
    expect(JSON.stringify(pub)).not.toContain("25000");
    expect(JSON.stringify(pub)).not.toContain("host@show.test");
  });

  it("returns null for a stored audience size as well as a missing one", () => {
    const missing = toPublicShowFields({
      id: OTHER,
      name: "Bare",
      platform: "podcast",
      categories: ["News"],
    });
    expect(missing.audience_size).toBeNull();
    expect(missing.audience_unmeasured).toBe(true);

    const zero = toPublicShowFields({
      id: OTHER,
      name: "Bare",
      platform: "podcast",
      audience_size: 0,
      categories: [],
    });
    expect(zero.audience_size).toBeNull();
    expect(zero.audience_unmeasured).toBe(true);
  });
});

describe("projectShows", () => {
  it("returns the original show only for an owner id", () => {
    const other = { ...secretShow, id: OTHER, name: "Bare", image_url: "", description: "" };
    const projected = projectShows([secretShow, other], new Set([SHOW]), new Set([SHOW]));
    expect(projected[0]).toBe(secretShow);
    expect(projected[1]).toEqual({
      id: OTHER,
      name: "Bare",
      platform: "podcast",
      audience_size: null,
      audience_low: null,
      audience_high: null,
      audience_unmeasured: true,
      categories: ["News"],
    });
  });

  it("strips audience on a full row when owner ids are omitted", () => {
    const projected = projectShows([secretShow], new Set([SHOW]));
    expect(projected[0]).not.toBe(secretShow);
    expect(projected[0]).toMatchObject({
      id: SHOW,
      name: "Night Desk",
      audience_size: null,
      audience_low: null,
      audience_high: null,
      audience_unmeasured: true,
      rate_card: secretShow.rate_card,
      contact: secretShow.contact,
    });
    expect(findAudienceLeaks(projected[0])).toEqual([]);
  });

  it("keeps a full show and blanks contact email until the id is visible", () => {
    const owners = new Set([SHOW]);
    const projected = projectShowsForViewer([secretShow], new Set([SHOW]), new Set(), owners);
    expect(projected[0]).toMatchObject({ id: SHOW, contact: { email: "" }, audience_size: 12000 });
    const opened = projectShowsForViewer([secretShow], new Set([SHOW]), new Set([SHOW]), owners);
    expect(opened[0]).toBe(secretShow);
  });

  it("nulls audience for a full row that is not an owner", () => {
    const projected = projectShowsForViewer([secretShow], new Set([SHOW]), new Set([SHOW]));
    expect(projected[0]).toMatchObject({
      audience_size: null,
      audience_low: null,
      audience_high: null,
      audience_unmeasured: true,
      contact: secretShow.contact,
      rate_card: secretShow.rate_card,
    });
    expect(findAudienceLeaks(projected[0])).toEqual([]);
  });
});

describe("ownershipVisibleIds", () => {
  it("uses the edit grant and ignores a loose profile tie", async () => {
    ties.mockResolvedValue([{ showId: SHOW, profileId: PROFILE }]);
    grantIds.mockResolvedValue(new Set());
    expect(await ownershipVisibleIds(USER, [secretShow], false)).toEqual(new Set());
    expect(grantIds).toHaveBeenCalledWith(USER, [SHOW]);

    grantIds.mockResolvedValue(new Set([SHOW]));
    expect(await ownershipVisibleIds(USER, [secretShow], false)).toEqual(new Set([SHOW]));
  });

  it("returns every id for an admin without asking the grant", async () => {
    expect(await ownershipVisibleIds(USER, [secretShow], true)).toEqual(new Set([SHOW]));
    expect(grantIds).not.toHaveBeenCalled();
  });
});

describe("audienceOwnerIdsForCaller", () => {
  it("includes an edit grant and an approved roster link, not a deal", async () => {
    grantIds.mockResolvedValue(new Set([SHOW]));
    expect(await audienceOwnerIdsForCaller(USER, [secretShow])).toEqual(new Set([SHOW]));

    grantIds.mockResolvedValue(new Set());
    admin({
      deals: [{ show_id: SHOW, brand_id: USER }],
      roster: [
        { show_id: SHOW, status: "approved" },
        { show_id: OTHER, status: "pending" },
      ],
    });
    expect(
      await audienceOwnerIdsForCaller(USER, [secretShow, { id: OTHER }])
    ).toEqual(new Set([SHOW]));
  });

  it("returns every id for an internal admin", async () => {
    isShowsAdmin.mockResolvedValue(true);
    expect(await audienceOwnerIdsForCaller(USER, [secretShow, { id: OTHER }])).toEqual(
      new Set([SHOW, OTHER])
    );
    expect(grantIds).not.toHaveBeenCalled();
  });
});

describe("fullShowIdsForCaller", () => {
  it("returns nothing for a brand with no grant and does not pass podscan id", async () => {
    const ids = await fullShowIdsForCaller(USER, [secretShow]);
    expect(ids).toEqual(new Set());
    expect(grantIds).toHaveBeenCalledWith(USER, [SHOW]);
    expect(ties).not.toHaveBeenCalled();
    expect(JSON.stringify(grantIds.mock.calls)).not.toContain("pd_secret");
  });

  it("includes the show when the edit grant allows it and ignores a loose profile tie", async () => {
    ties.mockResolvedValue([{ showId: SHOW, profileId: PROFILE }]);
    grantIds.mockResolvedValue(new Set());
    expect(await fullShowIdsForCaller(USER, [secretShow])).toEqual(new Set());

    grantIds.mockResolvedValue(new Set([SHOW]));
    expect(await fullShowIdsForCaller(USER, [secretShow])).toEqual(new Set([SHOW]));
  });

  it("includes a show the brand or agency already has a deal on", async () => {
    admin({
      deals: [{ show_id: SHOW, brand_id: USER }],
    });
    expect(await fullShowIdsForCaller(USER, [secretShow])).toEqual(new Set([SHOW]));

    admin({
      deals: [{ show_id: SHOW, agency_id: USER }],
    });
    expect(await fullShowIdsForCaller(USER, [secretShow])).toEqual(new Set([SHOW]));

    admin({
      deals: [{ show_id: SHOW, brand_id: "other-brand" }],
    });
    expect(await fullShowIdsForCaller(USER, [secretShow])).toEqual(new Set());
  });

  it("includes an approved roster show and skips a pending link", async () => {
    admin({
      roster: [
        { show_id: SHOW, status: "approved" },
        { show_id: OTHER, status: "pending" },
      ],
    });
    expect(
      await fullShowIdsForCaller(USER, [secretShow, { ...secretShow, id: OTHER }])
    ).toEqual(new Set([SHOW]));
  });
});
