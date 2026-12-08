import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const {
  createShow,
  claimShow,
  getUserProfile,
  getUser,
  getAllShows,
  getShowsFiltered,
  isShowsAdmin,
  from,
  ties,
  grantIds,
} = vi.hoisted(() => ({
  createShow: vi.fn(),
  claimShow: vi.fn(),
  getUserProfile: vi.fn(),
  getUser: vi.fn(),
  getAllShows: vi.fn(),
  getShowsFiltered: vi.fn(),
  isShowsAdmin: vi.fn(),
  from: vi.fn(),
  ties: vi.fn(),
  grantIds: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { getUser } }),
}));

vi.mock("@/lib/data/queries", () => ({
  getShowsFiltered,
  getAllShows,
  createShow,
  claimShow,
  getUserProfile,
}));

vi.mock("@/lib/shows/can-edit-show", () => ({
  isShowsAdmin,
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

import { findAudienceLeaks } from "@/lib/shows/audience-visibility";
import { GET, POST } from "./route";

function call(extra: Record<string, unknown> = {}) {
  return POST(
    new NextRequest("http://x/api/shows", {
      method: "POST",
      body: JSON.stringify({
        name: "Night Desk",
        platform: "podcast",
        is_discoverable: true,
        is_verified: true,
        is_claimed: true,
        podscan_id: "pod-1",
        agent_id: "someone-else",
        ...extra,
      }),
    })
  );
}

const SHOW = "22222222-2222-4222-8222-222222222222";
const OTHER = "33333333-3333-4333-8333-333333333333";
const PROFILE = "44444444-4444-4444-8444-444444444444";

function catalogShow(id: string, email: string) {
  return {
    id,
    name: id === SHOW ? "Night Desk" : "Bare",
    platform: "podcast" as const,
    audience_size: id === SHOW ? 12000 : 800,
    categories: id === SHOW ? ["News"] : [],
    image_url: id === SHOW ? "https://img.test/night.png" : "",
    description: id === SHOW ? "Evening news" : "",
    contact: { name: "Host", email, method: "email" as const },
    rate_card: { midroll_cpm: 25 },
    demographics: { hhi_50k_plus: 40 },
    current_sponsors: ["Acme"],
    available_slots: 2,
    podscan_id: "pd_secret",
    data_sources: ["show_owner"],
  };
}

function chain(result: { data: unknown; error: { code: string } | null }) {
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
  deals?: Array<{
    show_id: string;
    brand_id?: string;
    agency_id?: string;
    brand_profile_id?: string;
    show_signed_at?: string | null;
    brand_signed_at?: string | null;
    status?: string;
  }>;
  roster?: Array<{ show_id: string; status: string }>;
  ownership?: Array<{ id: string; ownership_status: string }>;
  proofs?: Array<{ show_id: string; status: string }>;
  showsError?: { code: string } | null;
}) {
  from.mockImplementation((table: unknown) => {
    if (table === "shows") {
      return chain({ data: opts.ownership ?? [], error: opts.showsError ?? null });
    }
    if (table === "show_ownership_proofs") {
      return chain({ data: opts.proofs ?? [], error: null });
    }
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
  getUser.mockResolvedValue({ data: { user: { id: "agent-1" } } });
  getUserProfile.mockResolvedValue({ role: "agent" });
  isShowsAdmin.mockResolvedValue(false);
  createShow.mockResolvedValue({ id: "show-1", name: "Night Desk" });
  claimShow.mockResolvedValue({ id: "rel-1" });
  ties.mockResolvedValue([]);
  grantIds.mockResolvedValue(new Set());
  admin({});
});

describe("GET /api/shows", () => {
  it("returns 401 when signed out", async () => {
    getUser.mockResolvedValueOnce({ data: { user: null } });
    const res = await GET(new NextRequest("http://x/api/shows"));
    expect(res.status).toBe(401);
    expect(getAllShows).not.toHaveBeenCalled();
    expect(ties).not.toHaveBeenCalled();
  });

  it("returns public fields only for a brand with no tie", async () => {
    getUser.mockResolvedValueOnce({ data: { user: { id: "brand-1" } } });
    getUserProfile.mockResolvedValueOnce({ role: "brand" });
    const catalog = [
      catalogShow(SHOW, "host@show.test"),
      catalogShow(OTHER, "other@show.test"),
    ];
    getAllShows.mockResolvedValueOnce(catalog);
    const res = await GET(new NextRequest("http://x/api/shows"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual([
      {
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
        verified: false,
      },
      {
        id: OTHER,
        name: "Bare",
        platform: "podcast",
        audience_size: null,
        audience_low: null,
        audience_high: null,
        audience_unmeasured: true,
        categories: [],
        verified: false,
      },
    ]);
    const encoded = JSON.stringify(body);
    expect(encoded).not.toContain("host@show.test");
    expect(encoded).not.toContain("other@show.test");
    expect(encoded).not.toContain("rate_card");
    expect(encoded).not.toContain("midroll_cpm");
    expect(encoded).not.toContain("pd_secret");
    expect(encoded).not.toContain("12000");
    expect(encoded).not.toContain("800");
    expect(findAudienceLeaks(body)).toEqual([]);
    expect(grantIds).toHaveBeenCalledWith("brand-1", [SHOW, OTHER]);
    expect(JSON.stringify(grantIds.mock.calls)).not.toContain("pd_secret");
    expect(ties).not.toHaveBeenCalled();
  });

  it("returns the full row for a show the caller owns", async () => {
    getUser.mockResolvedValueOnce({ data: { user: { id: "show-user" } } });
    getUserProfile.mockResolvedValueOnce({ role: "show" });
    const owned = catalogShow(SHOW, "host@show.test");
    const other = catalogShow(OTHER, "other@show.test");
    getAllShows.mockResolvedValueOnce([owned, other]);
    grantIds.mockResolvedValue(new Set([SHOW]));

    const res = await GET(new NextRequest("http://x/api/shows"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body[0]).toEqual({ ...owned, verified: false });
    expect(body[0].audience_size).toBe(12000);
    expect(body[0].contact.email).toBe("host@show.test");
    expect(body[0].rate_card).toEqual({ midroll_cpm: 25 });
    expect(body[1]).not.toHaveProperty("contact");
    expect(body[1]).not.toHaveProperty("rate_card");
    expect(JSON.stringify(body[1])).not.toContain("other@show.test");
  });

  it("returns the full show for a deal and hides the email until unlock", async () => {
    getUser.mockResolvedValue({ data: { user: { id: "brand-1" } } });
    getUserProfile.mockResolvedValue({ role: "brand" });
    getAllShows.mockResolvedValue([catalogShow(SHOW, "host@show.test")]);
    grantIds.mockResolvedValue(new Set());
    admin({ deals: [{ show_id: SHOW, brand_id: "brand-1", status: "planning" }] });

    const locked = await GET(new NextRequest("http://x/api/shows"));
    const lockedBody = await locked.json();
    expect(lockedBody[0].rate_card).toEqual({ midroll_cpm: 25 });
    expect(lockedBody[0].audience_size).toBeNull();
    expect(lockedBody[0].audience_low).toBeNull();
    expect(lockedBody[0].audience_high).toBeNull();
    expect(lockedBody[0].audience_unmeasured).toBe(true);
    expect(lockedBody[0].contact.email).toBe("");
    expect(JSON.stringify(lockedBody)).not.toContain("host@show.test");
    expect(JSON.stringify(lockedBody)).not.toContain("12000");
    expect(findAudienceLeaks(lockedBody)).toEqual([]);

    admin({
      deals: [
        {
          show_id: SHOW,
          brand_id: "brand-1",
          status: "show_signed",
          brand_signed_at: "2026-11-01T00:00:00.000Z",
          show_signed_at: "2026-11-02T00:00:00.000Z",
        },
      ],
    });
    const opened = await GET(new NextRequest("http://x/api/shows"));
    const openedBody = await opened.json();
    expect(openedBody[0].contact.email).toBe("host@show.test");
  });

  it("reads ownership_status from the raw row for the owner only", async () => {
    getUser.mockResolvedValueOnce({ data: { user: { id: "show-user" } } });
    getUserProfile.mockResolvedValueOnce({ role: "show" });
    const owned = catalogShow(SHOW, "host@show.test");
    const other = catalogShow(OTHER, "other@show.test");
    getAllShows.mockResolvedValueOnce([owned, other]);
    admin({
      profile: { id: PROFILE },
      ownership: [
        { id: SHOW, ownership_status: "claimed" },
        { id: OTHER, ownership_status: "verified" },
      ],
    });
    ties.mockResolvedValue([{ showId: SHOW, profileId: PROFILE }]);
    grantIds.mockResolvedValue(new Set([SHOW]));

    const body = await (await GET(new NextRequest("http://x/api/shows"))).json();
    expect(body[0].ownership_status).toBe("claimed");
    expect(body[0].rate_card).toEqual({ midroll_cpm: 25 });
    expect(body[1]).not.toHaveProperty("ownership_status");
    expect(body[1]).not.toHaveProperty("rate_card");
  });

  it("returns the full row for a verified rep's own roster", async () => {
    getUser.mockResolvedValueOnce({ data: { user: { id: "rep-1" } } });
    getUserProfile.mockResolvedValueOnce({ role: "agent" });
    const roster = [catalogShow(SHOW, "host@show.test")];
    getShowsFiltered.mockResolvedValueOnce(roster);

    const res = await GET(new NextRequest("http://x/api/shows?limit=50"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual(roster);
    expect(body[0].audience_size).toBe(12000);
    expect(getShowsFiltered).toHaveBeenCalledWith(
      expect.objectContaining({ agent_id: "rep-1", limit: 50 })
    );
    expect(getAllShows).not.toHaveBeenCalled();
    expect(ties).not.toHaveBeenCalled();
  });

  it("keeps a requested limit of 50 for a brand", async () => {
    getUser.mockResolvedValueOnce({ data: { user: { id: "brand-1" } } });
    getUserProfile.mockResolvedValueOnce({ role: "brand" });
    getShowsFiltered.mockResolvedValueOnce([]);
    const res = await GET(new NextRequest("http://x/api/shows?limit=50"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([]);
    expect(getShowsFiltered).toHaveBeenCalledWith(
      expect.objectContaining({ limit: 50 })
    );
    expect(getShowsFiltered.mock.calls[0][0]).not.toHaveProperty("agent_id");
    expect(getAllShows).not.toHaveBeenCalled();
  });

  it("forwards the raw search param for an agent", async () => {
    getUser.mockResolvedValueOnce({ data: { user: { id: "rep-1" } } });
    getUserProfile.mockResolvedValueOnce({ role: "agent" });
    getShowsFiltered.mockResolvedValueOnce([]);
    const res = await GET(new NextRequest("http://x/api/shows?search=*"));
    expect(res.status).toBe(200);
    expect(getShowsFiltered).toHaveBeenCalledWith(
      expect.objectContaining({ search: "*", agent_id: "rep-1" })
    );
  });

  it("forwards the raw search param for a brand", async () => {
    getUser.mockResolvedValueOnce({ data: { user: { id: "brand-1" } } });
    getUserProfile.mockResolvedValueOnce({ role: "brand" });
    getShowsFiltered.mockResolvedValueOnce([]);
    const res = await GET(new NextRequest("http://x/api/shows?search=%25"));
    expect(res.status).toBe(200);
    expect(getShowsFiltered).toHaveBeenCalledWith(expect.objectContaining({ search: "%" }));
    expect(getShowsFiltered.mock.calls[0][0]).not.toHaveProperty("agent_id");
    expect(getAllShows).not.toHaveBeenCalled();
  });

  it("returns the full row for a show the brand already has a deal on", async () => {
    getUser.mockResolvedValueOnce({ data: { user: { id: "brand-1" } } });
    getUserProfile.mockResolvedValueOnce({ role: "brand" });
    const tied = { ...catalogShow(SHOW, "host@show.test"), ownership_status: "claimed" };
    const open = catalogShow(OTHER, "other@show.test");
    getAllShows.mockResolvedValueOnce([tied, open]);
    admin({ deals: [{ show_id: SHOW, brand_id: "brand-1" }] });

    const res = await GET(new NextRequest("http://x/api/shows"));
    const body = await res.json();
    expect(body[0].rate_card).toEqual(tied.rate_card);
    expect(body[0].audience_size).toBeNull();
    expect(body[0].audience_low).toBeNull();
    expect(body[0].audience_high).toBeNull();
    expect(body[0].audience_unmeasured).toBe(true);
    expect(body[0]).not.toHaveProperty("ownership_status");
    expect(findAudienceLeaks(body)).toEqual([]);
    expect(body[1]).not.toHaveProperty("rate_card");
    expect(body[1]).not.toHaveProperty("contact");
  });

  it("returns audience numbers for an approved roster link that is not an agent role", async () => {
    getUser.mockResolvedValueOnce({ data: { user: { id: "rep-1" } } });
    getUserProfile.mockResolvedValueOnce({ role: "brand" });
    const rosterShow = catalogShow(SHOW, "host@show.test");
    const open = catalogShow(OTHER, "other@show.test");
    getAllShows.mockResolvedValueOnce([rosterShow, open]);
    admin({
      roster: [{ show_id: SHOW, status: "approved" }],
    });

    const body = await (await GET(new NextRequest("http://x/api/shows"))).json();
    expect(body[0].audience_size).toBe(12000);
    expect(body[0].rate_card).toEqual({ midroll_cpm: 25 });
    expect(body[1].audience_size).toBeNull();
    expect(findAudienceLeaks([body[1]])).toEqual([]);
  });

  it("sets verified only when ownership_status and a proof are both verified", async () => {
    getUser.mockResolvedValueOnce({ data: { user: { id: "brand-1" } } });
    getUserProfile.mockResolvedValueOnce({ role: "brand" });
    getAllShows.mockResolvedValueOnce([
      catalogShow(SHOW, "host@show.test"),
      catalogShow(OTHER, "other@show.test"),
    ]);
    admin({
      ownership: [
        { id: SHOW, ownership_status: "verified" },
        { id: OTHER, ownership_status: "verified" },
      ],
      proofs: [{ show_id: SHOW, status: "verified" }],
    });

    const body = await (await GET(new NextRequest("http://x/api/shows"))).json();
    expect(body[0].verified).toBe(true);
    expect(body[1].verified).toBe(false);
    expect(body[0]).not.toHaveProperty("ownership_status");
    expect(body[1]).not.toHaveProperty("ownership_status");
    expect(JSON.stringify(body)).not.toContain("host@show.test");
  });

  it("leaves verified false when the ownership read fails", async () => {
    getUser.mockResolvedValueOnce({ data: { user: { id: "brand-1" } } });
    getUserProfile.mockResolvedValueOnce({ role: "brand" });
    getAllShows.mockResolvedValueOnce([catalogShow(SHOW, "host@show.test")]);
    admin({ showsError: { code: "08006" } });

    const body = await (await GET(new NextRequest("http://x/api/shows"))).json();
    expect(body[0].verified).toBe(false);
    expect(body[0]).not.toHaveProperty("ownership_status");
  });
});

describe("POST /api/shows", () => {
  it("returns 403 for a brand and does not create a show", async () => {
    getUser.mockResolvedValue({ data: { user: { id: "brand-1" } } });
    getUserProfile.mockResolvedValue({ role: "brand" });
    const res = await call();
    expect(res.status).toBe(403);
    expect(createShow).not.toHaveBeenCalled();
    expect(claimShow).not.toHaveBeenCalled();
  });

  it("creates an agent's show as not discoverable and ignores privilege fields", async () => {
    const res = await call();
    expect(res.status).toBe(201);
    expect(createShow).toHaveBeenCalledTimes(1);
    const [payload, options] = createShow.mock.calls[0];
    expect(payload.is_discoverable).toBe(false);
    expect(payload.agent_id).toBe("agent-1");
    expect(payload).not.toHaveProperty("is_verified");
    expect(payload).not.toHaveProperty("is_claimed");
    expect(payload).not.toHaveProperty("podscan_id");
    expect(options).toEqual({ actor: { userId: "agent-1", admin: false } });
  });

  it("reports a roster-link failure instead of returning the show as created", async () => {
    const leak =
      'duplicate key value violates unique constraint "agent_show_relationships_pkey"';
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    claimShow.mockRejectedValue(new Error(leak));

    try {
      const res = await call();
      expect(res.status).toBe(500);
      const body = await res.json();
      expect(body.error).toBe("Show created, but the roster link failed.");
      expect(body.show.id).toBe("show-1");
      const raw = JSON.stringify(body);
      expect(raw).not.toContain(leak);
      expect(raw).not.toContain("agent_show_relationships_pkey");
      expect(claimShow).toHaveBeenCalledWith("show-1", undefined);
      expect(errorSpy).toHaveBeenCalledWith("Roster link failed after creating show:", leak);
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("does not copy a non-Error roster-link failure into the response", async () => {
    const leak = 'null value in column "agent_id" of relation "agent_show_relationships"';
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    claimShow.mockRejectedValue({ message: leak, code: "23502" });

    try {
      const res = await call();
      expect(res.status).toBe(500);
      const body = await res.json();
      expect(body.error).toBe("Show created, but the roster link failed.");
      expect(JSON.stringify(body)).not.toContain(leak);
      expect(JSON.stringify(body)).not.toContain("23502");
      expect(errorSpy).toHaveBeenCalledWith(
        "Roster link failed after creating show:",
        "Unknown error"
      );
    } finally {
      errorSpy.mockRestore();
    }
  });
});
