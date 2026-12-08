import { describe, it, expect, vi } from "vitest";

// hydrate-demographics statically imports queries for its default deps, which
// constructs the admin Supabase client at import time. Tests inject fakes —
// stub the module so import doesn't require live env (same convention as
// conviction-discovery.test.ts).
vi.mock("@/lib/supabase/admin", () => ({ supabaseAdmin: { from: vi.fn() } }));

import {
  hydrateCandidateDemographics,
  hasDemographics,
  type HydrateDemographicsDeps,
} from "./hydrate-demographics";
import { stampRankingOwnership } from "@/lib/ownership/persist";
import { scoreShowConviction } from "@/lib/scoring/conviction";
import { OWNERSHIP_RANK_BONUS } from "@/lib/ownership/tier";
import type { CampaignPatternRow, RingHypothesisRow } from "@/lib/data/types";
import type { Show, ShowDemographics, Platform } from "@/lib/data/types";

// ---- Fixtures ----

function makeShow(overrides: Partial<Show> = {}): Show {
  const base = {
    id: "discovered-podscan-x",
    name: "Test Show",
    platform: "podcast" as Platform,
    description: "",
    categories: [] as string[],
    tags: [] as string[],
    contact: { name: "", email: "", method: "email" as const },
    audience_size: 50000,
    demographics: {} as ShowDemographics,
    audience_interests: [] as string[],
    rate_card: { midroll_cpm: 25 },
    price_type: "cpm" as const,
    ad_formats: ["host_read" as const],
    episode_cadence: "weekly" as const,
    avg_episode_length_min: 45,
    current_sponsors: [] as string[],
    is_claimed: false,
    is_verified: false,
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
  };
  return { ...base, ...overrides } as Show;
}

const STORED_DEMO: ShowDemographics = { age_25_34: 60, male: 55, female: 45 };

function makeDeps(opts: {
  rows?: Array<Show & { slug: string }>;
  lookupThrows?: boolean;
}) {
  const deps: HydrateDemographicsDeps = {
    lookupBySlugs: async () => {
      if (opts.lookupThrows) throw new Error("db down");
      return opts.rows ?? [];
    },
    stampOwnership: async () => {},
  };
  return { deps };
}

// ---- hasDemographics ----

describe("ownership stamp", () => {
  it("passes stored rows to the injected stamp and does not call the database helper", async () => {
    const seen: string[] = [];
    const candidate = makeShow({ name: "Recovery Lab" });
    const { deps } = makeDeps({
      rows: [
        {
          ...makeShow({ id: "cat-recovery", name: "Recovery Lab", ownership_status: "verified" }),
          slug: "recovery-lab",
        },
      ],
    });
    deps.stampOwnership = async (pairs) => {
      seen.push(pairs[0]?.stored.id ?? "");
    };
    await hydrateCandidateDemographics([candidate], deps);
    expect(seen).toEqual(["cat-recovery"]);
    expect(candidate.ownership_status).toBeUndefined();
  });

  it("applies the ranking bonus from the raw stored status", async () => {
    const candidate = makeShow({ name: "Recovery Lab" });
    const plain = makeShow({ name: "Recovery Lab" });
    const { deps } = makeDeps({
      rows: [
        {
          ...makeShow({
            id: "cat-recovery",
            name: "Recovery Lab",
            ownership_status: "verified",
          }),
          slug: "recovery-lab",
        },
      ],
    });
    deps.stampOwnership = stampRankingOwnership;
    await hydrateCandidateDemographics([candidate], deps);
    expect(candidate.ownership_status).toBe("verified");
    const ring = { id: "ring-1", confidence: "high" } as RingHypothesisRow;
    const pattern = { id: "cp-1", aov_bucket: "high", product_attributes: {} } as CampaignPatternRow;
    const scored = scoreShowConviction(candidate, ring, pattern);
    const unscored = scoreShowConviction(plain, ring, pattern);
    expect(scored.composite).toBe(unscored.composite + OWNERSHIP_RANK_BONUS.verified);
  });
});

describe("hasDemographics", () => {
  it("treats {} (the discovered-show default), null, and undefined as empty", () => {
    expect(hasDemographics({})).toBe(false);
    expect(hasDemographics(null)).toBe(false);
    expect(hasDemographics(undefined)).toBe(false);
    expect(hasDemographics({ age_25_34: 60 })).toBe(true);
  });
});

// ---- hydrateCandidateDemographics ----

describe("hydrateCandidateDemographics", () => {
  it("does not copy stored demographics onto the candidate", async () => {
    const candidate = makeShow({ name: "Recovery Lab", podscan_id: "pd_1" });
    const { deps } = makeDeps({
      rows: [
        {
          ...makeShow({ name: "Recovery Lab", demographics: STORED_DEMO }),
          slug: "recovery-lab",
        },
      ],
    });
    const result = await hydrateCandidateDemographics([candidate], deps);
    expect(candidate.demographics).not.toEqual(STORED_DEMO);
    expect(result.fromDb).toBe(0);
    expect(result.sponsorsFromDb).toBe(0);
    expect(result.fromApi).toBe(0);
    expect(candidate.demographics).toEqual({});
  });

  it("copies a stored podscan_id onto a candidate that lacks one", async () => {
    const candidate = makeShow({ name: "Recovery Lab" });
    const { deps } = makeDeps({
      rows: [
        {
          ...makeShow({
            name: "Recovery Lab",
            podscan_id: "pd_stored",
            demographics: STORED_DEMO,
          }),
          slug: "recovery-lab",
        },
      ],
    });
    await hydrateCandidateDemographics([candidate], deps);
    expect(candidate.podscan_id).toBe("pd_stored");
  });

  it("does not copy stored Podscan sponsors onto the candidate", async () => {
    const candidate = makeShow({ name: "Recovery Lab", podscan_id: "pd_1" });
    const { deps } = makeDeps({
      rows: [
        {
          ...makeShow({
            name: "Recovery Lab",
            demographics: STORED_DEMO,
            current_sponsors: ["Shimmer", "LMNT"],
          }),
          slug: "recovery-lab",
        },
      ],
    });
    const result = await hydrateCandidateDemographics([candidate], deps);
    expect(candidate.current_sponsors).toEqual([]);
    expect(result.sponsorsFromDb).toBe(0);
  });

  it("does NOT overwrite a candidate that already has sponsors", async () => {
    const candidate = makeShow({
      name: "Recovery Lab",
      podscan_id: "pd_1",
      current_sponsors: ["Existing Brand"],
    });
    const { deps } = makeDeps({
      rows: [
        {
          ...makeShow({
            name: "Recovery Lab",
            demographics: STORED_DEMO,
            current_sponsors: ["Shimmer"],
          }),
          slug: "recovery-lab",
        },
      ],
    });
    const result = await hydrateCandidateDemographics([candidate], deps);
    expect(candidate.current_sponsors).toEqual(["Existing Brand"]);
    expect(result.sponsorsFromDb).toBe(0);
  });

  it("does not fetch demographics for a stored row with empty demographics", async () => {
    const candidate = makeShow({ name: "Recovery Lab", podscan_id: "pd_1" });
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const { deps } = makeDeps({
      rows: [
        { ...makeShow({ name: "Recovery Lab", demographics: {} }), slug: "recovery-lab" },
      ],
    });
    const result = await hydrateCandidateDemographics([candidate], deps);
    expect(result.fromApi).toBe(0);
    expect(candidate.demographics).toEqual({});
    expect(fetchMock).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("does not hydrate two candidates that share a podscan_id", async () => {
    const a = makeShow({ id: "a", name: "Show A", podscan_id: "pd_shared" });
    const b = makeShow({ id: "b", name: "Show B", podscan_id: "pd_shared" });
    const { deps } = makeDeps({});
    const result = await hydrateCandidateDemographics([a, b], deps);
    expect(result.fromApi).toBe(0);
    expect(a.demographics).toEqual({});
    expect(b.demographics).toEqual({});
  });

  it("skips candidates without a podscan_id and non-podcast platforms", async () => {
    const noId = makeShow({ id: "no-id", name: "No Id" });
    const yt = makeShow({
      id: "yt",
      name: "YT Show",
      platform: "youtube",
      podscan_id: "pd_yt",
    });
    const { deps } = makeDeps({});
    const result = await hydrateCandidateDemographics([noId, yt], deps);
    expect(result.skipped).toBe(2);
    expect(result.fromApi).toBe(0);
  });

  it("leaves a podcast with a podscan_id unhydrated and records no fetch error", async () => {
    const candidate = makeShow({ podscan_id: "pd_1" });
    const { deps } = makeDeps({});
    const result = await hydrateCandidateDemographics([candidate], deps);
    expect(result.errors).toHaveLength(0);
    expect(result.fromApi).toBe(0);
    expect(result.skipped).toBe(1);
    expect(candidate.demographics).toEqual({});
  });

  it("a throwing DB lookup notes the failure and does not fetch", async () => {
    const candidate = makeShow({ podscan_id: "pd_1" });
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const { deps } = makeDeps({ lookupThrows: true });
    const result = await hydrateCandidateDemographics([candidate], deps);
    expect(result.errors.some((e) => e.includes("DB lookup failed"))).toBe(true);
    expect(result.fromApi).toBe(0);
    expect(fetchMock).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("does not copy geography from a same-name profile with no verified tie", async () => {
    const candidate = makeShow({
      name: "Recovery Lab",
      demographics: { male: 60, us: 80 },
    });
    const { deps } = makeDeps({
      rows: [
        {
          ...makeShow({
            id: "cat-recovery",
            name: "Recovery Lab",
            demographics: { male: 60, us: 80 },
            contact: { name: "Host", email: "host@recovery.test", method: "email" },
            data_sources: ["podscan"],
          }),
          slug: "recovery-lab",
        },
      ],
    });
    deps.lookupGeography = async (identities) => {
      expect(identities).toEqual([
        expect.objectContaining({
          podscanId: undefined,
        }),
      ]);
      expect(identities[0]?.showId).toBeUndefined();
      expect(identities.some((row) => "slug" in row)).toBe(false);
      return [{ showId: "cat-recovery", geography: { uk: 99 } }];
    };
    await hydrateCandidateDemographics([candidate], deps);
    expect(candidate.demographics.male).toBe(60);
    expect(candidate.demographics.us).toBe(80);
    expect(candidate.demographics.uk).toBeUndefined();
  });

  it("does not copy geography from a profile that only shares a podscan id", async () => {
    const candidate = makeShow({
      name: "Recovery Lab",
      podscan_id: "pd_recovery",
      demographics: { male: 60, us: 80 },
    });
    const { deps } = makeDeps({});
    deps.lookupGeography = async (identities) => {
      expect(identities[0]?.podscanId).toBe("pd_recovery");
      return [{ geography: { uk: 99 } }];
    };
    await hydrateCandidateDemographics([candidate], deps);
    expect(candidate.demographics.uk).toBeUndefined();
    expect(candidate.demographics.us).toBe(80);
  });

  it("fills missing country shares when the candidate id is the catalog show", async () => {
    const catalogId = "11111111-1111-4111-8111-111111111111";
    const candidate = makeShow({
      id: catalogId,
      name: "Recovery Lab",
      podscan_id: "pd_recovery",
      demographics: { male: 60, us: 80 },
    });
    const { deps } = makeDeps({
      rows: [
        {
          ...makeShow({
            id: "22222222-2222-4222-8222-222222222222",
            name: "Recovery Lab",
            podscan_id: "pd_recovery",
            demographics: { male: 60, us: 80 },
          }),
          slug: "recovery-lab",
        },
      ],
    });
    deps.lookupGeography = async (identities) => {
      expect(identities[0]?.showId).toBe(catalogId);
      return [{ showId: catalogId, geography: { us: 10, uk: 9 } }];
    };
    await hydrateCandidateDemographics([candidate], deps);
    expect(candidate.demographics.male).toBe(60);
    expect(candidate.demographics.us).toBe(80);
    expect(candidate.demographics.uk).toBe(9);
  });

  it("empty candidate pool is a clean no-op", async () => {
    const { deps } = makeDeps({});
    const result = await hydrateCandidateDemographics([], deps);
    expect(result).toEqual({
      fromDb: 0,
      fromApi: 0,
      skipped: 0,
      sponsorsFromDb: 0,
      errors: [],
    });
  });
});
