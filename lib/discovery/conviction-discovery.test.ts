import { describe, it, expect, vi } from "vitest";

// The orchestrator statically imports the real DB modules for its default
// deps (queries / reasoning-log / events), which transitively construct the
// admin Supabase client at import time. Tests inject fakes, so the real client
// is never used — stub the module so import doesn't require live env. Matches
// the convention in pattern-library-retrieval.test.ts.
vi.mock("@/lib/supabase/admin", () => ({ supabaseAdmin: { from: vi.fn() } }));

import {
  runConvictionDiscovery,
  scoreCandidatesAgainstRings,
  fillPurchasePower,
  isMediumOrAbove,
  daiModifier,
  buildDiscoveryBrief,
  mapTopicsToInterests,
  INTEREST_TOPIC_RULES,
  type ConvictionDiscoveryDeps,
} from "./conviction-discovery";
import {
  excludeDeadYouTube,
  excludeExcludedGenres,
  isExcludedGenre,
  mergeSimulcasts,
  type DiscoveryResult,
} from "./discover-shows";
import { isKnownPodscanInterest } from "./category-mapping";
import { PURCHASE_POWER_SCORE } from "@/lib/scoring/purchase-power";
import { OWNERSHIP_RANK_BONUS } from "@/lib/ownership/tier";
import type {
  Show,
  ShowDemographics,
  RingHypothesisRow,
  CampaignPatternRow,
  Platform,
  AovBucket,
  BrandDecision,
} from "@/lib/data/types";
import type { RecordConvictionScoreInput } from "@/lib/data/reasoning-log";
import type { LogEventInput } from "@/lib/data/events";

// ---- Fixture factories ----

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

function makeRing(overrides: Partial<RingHypothesisRow> = {}): RingHypothesisRow {
  return {
    id: "ring-1",
    campaign_pattern_id: "cp-1",
    created_at: "2026-01-01T00:00:00.000Z",
    kind: "primary",
    label: "protocol-driven recovery and biohacking",
    reasoning: "host runs recovery protocols personally",
    confidence: "high",
    confidence_score: 80,
    brand_confirmed: true,
    brand_decision: "confirmed",
    slot_position: 0,
    ...overrides,
  };
}

function makePattern(
  aov: AovBucket | null = "mid",
  productAttributes: Record<string, unknown> = {}
): CampaignPatternRow {
  return {
    id: "cp-1",
    campaign_id: "camp-1",
    customer_id: "cust-1",
    created_at: "2026-01-01T00:00:00.000Z",
    product_attributes: {
      category: "recovery hardware",
      key_attributes: ["cold plunge", "sauna"],
      ...productAttributes,
    },
    customer_description: null,
    aov_bucket: aov,
    scoring_weights: null,
  };
}

// A show whose category directly matches the ring → topical 85; with default
// (empty) demographics audience-fit degrades to neutral. "business" lifts
// purchase power to the high anchor. Net band = medium.
function recoveryShow(overrides: Partial<Show> = {}): Show {
  return makeShow({
    id: "discovered-podscan-recovery",
    name: "Recovery Lab",
    categories: ["business", "recovery"],
    audience_interests: ["recovery"],
    ...overrides,
  });
}

// A show with no topical overlap and no demographics → band low. No longer
// excluded (the conviction floor was retired); it still scores and surfaces,
// ranked below stronger matches.
function offTopicShow(overrides: Partial<Show> = {}): Show {
  return makeShow({
    id: "discovered-podscan-offtopic",
    name: "Gardening Hour",
    categories: ["gardening"],
    audience_interests: ["gardening"],
    ...overrides,
  });
}

// ---- DI harness ----

interface DepsHarness {
  deps: ConvictionDiscoveryDeps;
  recordCalls: RecordConvictionScoreInput[];
  events: LogEventInput[];
  persistCalls: Array<Partial<Show>>;
  reasoningCalls: number;
  clearCalls: () => number;
  /** Pattern ids passed to the Phase 2C tier pass, in call order. */
  tierCalls: string[];
  /** Candidate arrays handed to the pre-scoring demographics hydration. */
  hydrateCalls: Show[][];
  /** (id, input) pairs from the slug-collision podscan write-back. */
  backfillCalls: Array<{
    id: string;
    input: { podscan_id?: string; demographics?: Show["demographics"] };
  }>;
  /** (id, input) pairs from the slug-collision surfaces / medium_priors write-back. */
  mediumBackfillCalls: Array<{
    id: string;
    input: {
      surfaces?: Show["surfaces"];
      medium_priors?: Show["medium_priors"];
    };
  }>;
}

function makeDeps(opts: {
  discovered?: Show[];
  rings?: RingHypothesisRow[];
  pattern?: CampaignPatternRow | null;
  platforms?: Platform[];
  persistShow?: ConvictionDiscoveryDeps["persistShow"];
  discover?: ConvictionDiscoveryDeps["discover"];
  generateReasoning?: ConvictionDiscoveryDeps["generateReasoning"];
  tierPortfolio?: ConvictionDiscoveryDeps["tierPortfolio"];
  hydrateDemographics?: ConvictionDiscoveryDeps["hydrateDemographics"];
  backfillShowPodscanData?: ConvictionDiscoveryDeps["backfillShowPodscanData"];
  backfillShowMediumFields?: ConvictionDiscoveryDeps["backfillShowMediumFields"];
} = {}): DepsHarness {
  const recordCalls: RecordConvictionScoreInput[] = [];
  const events: LogEventInput[] = [];
  const persistCalls: Array<Partial<Show>> = [];
  const tierCalls: string[] = [];
  const hydrateCalls: Show[][] = [];
  const backfillCalls: DepsHarness["backfillCalls"] = [];
  const mediumBackfillCalls: DepsHarness["mediumBackfillCalls"] = [];
  const harness = { reasoningCalls: 0 };
  let clearCount = 0;
  let seq = 0;

  // One persist path: count every call, then delegate to the override (which
  // may return null to simulate a write failure) or the default UUID minter.
  const persistShow: ConvictionDiscoveryDeps["persistShow"] = async (input) => {
    persistCalls.push(input);
    if (opts.persistShow) return opts.persistShow(input);
    return { ...(input as Show), id: `uuid-${++seq}` };
  };

  const deps: ConvictionDiscoveryDeps = {
    discover:
      opts.discover ??
      (async (): Promise<DiscoveryResult> => ({
        discovered: opts.discovered ?? [],
        sources: { podscan: 0, youtube: 0, open_catalog: 0 },
        errors: [],
      })),
    loadCampaign: async () => ({ platforms: opts.platforms ?? ["podcast"] }),
    loadPattern: async () =>
      opts.pattern === undefined ? makePattern("mid") : opts.pattern,
    loadConfirmedRings: async () => opts.rings ?? [makeRing()],
    persistShow,
    clearScores: async () => {
      clearCount++;
      return true;
    },
    recordScore: async (input) => {
      recordCalls.push(input);
    },
    // Default: a no-op stand-in for the real Layer 4 module (the orchestrator's
    // job is to call it and persist whatever reasoning it attaches — the LLM
    // behavior is exercised in conviction-reasoning.test.ts). Tests that assert
    // the wiring inject their own.
    generateReasoning:
      opts.generateReasoning ??
      (async () => {
        harness.reasoningCalls++;
      }),
    emit: async (e) => {
      events.push(e);
      return null;
    },
    // Phase 2C Layer 3: capture the pattern id the orchestrator hands the tier
    // pass. Default returns a clean result; tests inject a throwing/erroring
    // override to exercise the fail-soft guard.
    tierPortfolio:
      opts.tierPortfolio ??
      (async (patternId) => {
        tierCalls.push(patternId);
        return {
          campaignPatternId: patternId,
          testCount: 0,
          scaleCount: 0,
          droppedCount: 0,
          testUnderfilled: true,
          showsClassified: 0,
          persisted: 0,
          errors: [],
        };
      }),
    // Audience-fit hydration: record every call, then delegate to the
    // override (a test may stamp demographics in place) or a no-op default.
    hydrateDemographics: async (candidates) => {
      hydrateCalls.push([...candidates]);
      if (opts.hydrateDemographics) return opts.hydrateDemographics(candidates);
      return { fromDb: 0, fromApi: 0, skipped: candidates.length, sponsorsFromDb: 0, errors: [] };
    },
    backfillShowPodscanData: async (id, input) => {
      backfillCalls.push({ id, input });
      if (opts.backfillShowPodscanData) {
        return opts.backfillShowPodscanData(id, input);
      }
      return true;
    },
    backfillShowMediumFields: async (id, input) => {
      mediumBackfillCalls.push({ id, input });
      if (opts.backfillShowMediumFields) {
        return opts.backfillShowMediumFields(id, input);
      }
      return true;
    },
  };

  return {
    deps,
    recordCalls,
    events,
    persistCalls,
    tierCalls,
    get reasoningCalls() {
      return harness.reasoningCalls;
    },
    clearCalls: () => clearCount,
    hydrateCalls,
    backfillCalls,
    mediumBackfillCalls,
  };
}

// ============================================================
// Pure helpers
// ============================================================

describe("genre exclusion (§11)", () => {
  it("excludes sleep / meditation / asmr by category", () => {
    expect(isExcludedGenre(makeShow({ categories: ["Sleep"] }))).toBe(true);
    expect(
      isExcludedGenre(makeShow({ categories: ["Meditation & Mindfulness"] }))
    ).toBe(true);
    expect(isExcludedGenre(makeShow({ categories: ["ASMR"] }))).toBe(true);
  });

  it("excludes a sleep cast by name even with a generic category", () => {
    expect(
      isExcludedGenre(makeShow({ name: "Get Sleepy", categories: ["Kids & Family"] }))
    ).toBe(true);
  });

  it("keeps a normal business show", () => {
    expect(
      isExcludedGenre(makeShow({ name: "Business Wars", categories: ["Business"] }))
    ).toBe(false);
  });

  it("exempts clinical sleep-medicine shows but still excludes sleep-aid casts", () => {
    expect(
      isExcludedGenre(
        makeShow({ name: "The Sleep Apnea Podcast", categories: ["Health & Fitness"] })
      )
    ).toBe(false);
    expect(
      isExcludedGenre(makeShow({ name: "Sleep Medicine Weekly", categories: ["Medicine"] }))
    ).toBe(false);
    // No clinical signal → still a sleep-aid genre show → excluded.
    expect(
      isExcludedGenre(makeShow({ name: "Get Sleepy", categories: ["Kids & Family"] }))
    ).toBe(true);
  });

  it("excludeExcludedGenres drops only the excluded genres", () => {
    const shows = [
      recoveryShow(),
      makeShow({ id: "s-sleep", name: "Sleep Sounds", categories: ["Sleep"] }),
      makeShow({ id: "s-asmr", name: "Tingle Time", categories: ["ASMR"] }),
    ];
    const kept = excludeExcludedGenres(shows);
    expect(kept.map((s) => s.id)).toEqual(["discovered-podscan-recovery"]);
  });
});

describe("simulcast merge", () => {
  it("folds a podcast + YouTube of the same name into one record with both surfaces", () => {
    const shows = [
      makeShow({
        id: "pod-1",
        name: "Huberman Lab",
        platform: "podcast",
        rss_url: "https://feeds.example/huberman",
        audience_size: 80_000,
        rate_card: { preroll_cpm: 20, midroll_cpm: 28, postroll_cpm: 14 },
      }),
      makeShow({
        id: "yt-1",
        name: "Huberman Lab Podcast",
        platform: "youtube",
        youtube_channel_id: "UC123",
        audience_size: 120_000,
        price_type: "flat_rate",
        rate_card: { flat_rate: 5000 },
      }),
    ];
    const merged = mergeSimulcasts(shows);
    expect(merged).toHaveLength(1);
    expect(merged[0].platform).toBe("podcast");
    expect(merged[0].id).toBe("pod-1");
    // Podcast audience stays on the row. YouTube audience is on the surface
    // and is not added into audience_size.
    expect(merged[0].audience_size).toBe(80_000);
    expect(merged[0].surfaces?.podcast?.rss_url).toBe("https://feeds.example/huberman");
    expect(merged[0].surfaces?.podcast?.audience_size).toBe(80_000);
    expect(merged[0].surfaces?.podcast?.cpm_range).toEqual({ min: 14, max: 28 });
    expect(merged[0].surfaces?.podcast?.links?.rss).toBe(
      "https://feeds.example/huberman"
    );
    expect(merged[0].surfaces?.youtube?.youtube_channel_id).toBe("UC123");
    expect(merged[0].surfaces?.youtube?.audience_size).toBe(120_000);
    expect(merged[0].surfaces?.youtube?.links?.channel).toBe(
      "https://www.youtube.com/channel/UC123"
    );
    expect(merged[0].surfaces?.youtube?.cpm_range?.min).toBeGreaterThan(0);
    expect(merged[0].surfaces?.youtube?.cpm_range?.max).toBeGreaterThan(
      merged[0].surfaces!.youtube!.cpm_range!.min
    );
    expect(merged[0].youtube_channel_id).toBe("UC123");
    expect(merged[0].medium_priors?.podcast?.cpm_min).toBe(14);
    expect(merged[0].medium_priors?.podcast?.cpm_max).toBe(28);
    expect(merged[0].medium_priors?.podcast?.engagement_weight).toBe(1);
    expect(merged[0].medium_priors?.podcast?.frequency_spots).toBe(3);
    expect(merged[0].medium_priors?.youtube?.engagement_weight).toBe(1);
    expect(merged[0].medium_priors?.youtube?.frequency_spots).toBe(3);
  });

  it("leaves a single-medium show without surfaces and records that medium's prior", () => {
    const shows = [recoveryShow(), offTopicShow()];
    const merged = mergeSimulcasts(shows);
    expect(merged).toHaveLength(2);
    expect(merged.every((s) => s.surfaces === undefined)).toBe(true);
    expect(merged[0].medium_priors?.podcast?.engagement_weight).toBe(1);
    expect(merged[0].medium_priors?.youtube).toBeUndefined();
    expect(merged[0].medium_priors?.podcast?.cpm_min).toBe(25);
    expect(merged[0].medium_priors?.podcast?.cpm_max).toBe(25);
  });

  it("drops a second YouTube duplicate instead of replacing the first surface", () => {
    const shows = [
      makeShow({ id: "pod-1", name: "Same Show", platform: "podcast" }),
      makeShow({
        id: "yt-1",
        name: "Same Show",
        platform: "youtube",
        youtube_channel_id: "UCfirst",
      }),
      makeShow({
        id: "yt-2",
        name: "Same Show YouTube",
        platform: "youtube",
        youtube_channel_id: "UCsecond",
      }),
    ];
    const merged = mergeSimulcasts(shows);
    expect(merged).toHaveLength(1);
    expect(merged[0].surfaces?.youtube?.youtube_channel_id).toBe("UCfirst");
  });

  it("does not mutate the input shows", () => {
    const pod = makeShow({ id: "pod-1", name: "Same", platform: "podcast" });
    const yt = makeShow({ id: "yt-1", name: "Same", platform: "youtube" });
    mergeSimulcasts([pod, yt]);
    expect(pod.surfaces).toBeUndefined();
    expect(pod.medium_priors).toBeUndefined();
    expect(yt.surfaces).toBeUndefined();
  });
});

describe("fillPurchasePower (Layer 3 fills, Layer 2 strict)", () => {
  it("fills from categories when absent", () => {
    const shows = [makeShow({ categories: ["business"] })];
    fillPurchasePower(shows);
    expect(shows[0].audience_purchase_power).toBe(PURCHASE_POWER_SCORE.high);
  });

  it("does not clobber an existing value", () => {
    const shows = [makeShow({ categories: ["business"], audience_purchase_power: 12 })];
    fillPurchasePower(shows);
    expect(shows[0].audience_purchase_power).toBe(12);
  });
});

describe("inclusion floor + DAI seam", () => {
  it("isMediumOrAbove: high/medium in, low/speculative out", () => {
    expect(isMediumOrAbove("high")).toBe(true);
    expect(isMediumOrAbove("medium")).toBe(true);
    expect(isMediumOrAbove("low")).toBe(false);
    expect(isMediumOrAbove("speculative")).toBe(false);
  });

  it("daiModifier is a no-op (1.0) — no invented down-weight", () => {
    expect(daiModifier(recoveryShow())).toBe(1.0);
  });
});

describe("scoreCandidatesAgainstRings (pure)", () => {
  it("keeps ALL shows (no conviction floor), sorted by composite desc", () => {
    // Deliberately worst-first so the sort is exercised, not the input order.
    const candidates = [offTopicShow(), recoveryShow()];
    fillPurchasePower(candidates);
    const groups = scoreCandidatesAgainstRings(candidates, [makeRing()], makePattern("mid"));
    expect(groups).toHaveLength(1);
    const ids = groups[0].shows.map((s) => s.show.id);
    // The off-topic show is now SURFACED, not dropped — curation is by sort order.
    expect(ids).toContain("discovered-podscan-recovery");
    expect(ids).toContain("discovered-podscan-offtopic");
    // Strong match leads; the off-topic show trails.
    expect(ids[0]).toBe("discovered-podscan-recovery");
    expect(ids[ids.length - 1]).toBe("discovered-podscan-offtopic");
    // Composite is non-increasing across the group (it is the sort key).
    const comps = groups[0].shows.map((s) => s.score.composite);
    for (let i = 1; i < comps.length; i++) {
      expect(comps[i]).toBeLessThanOrEqual(comps[i - 1]);
    }
  });

  it("keeps an unclaimed show and ranks better fit above a verified show", () => {
    const weak = offTopicShow({ ownership_status: "verified" });
    const strong = recoveryShow({ ownership_status: "unclaimed" });
    fillPurchasePower([weak, strong]);
    const groups = scoreCandidatesAgainstRings([weak, strong], [makeRing()], makePattern("mid"));
    const shows = groups[0].shows;
    expect(shows.map((entry) => entry.show.id)).toEqual([
      "discovered-podscan-recovery",
      "discovered-podscan-offtopic",
    ]);
    expect(shows[0].show.ownership_status).toBe("unclaimed");
    expect(shows[1].show.ownership_status).toBe("verified");
    expect(shows[0].score.composite - shows[1].score.composite).toBeGreaterThan(
      OWNERSHIP_RANK_BONUS.verified
    );
  });

  it("keeps a show whose geography barely overlaps the target market", () => {
    const weak = makeShow({
      id: "discovered-podscan-weak-geo",
      name: "Mostly Elsewhere",
      categories: ["Cooking"],
      demographics: { us: 2, uk: 70, canada: 20, australia: 8 },
    });
    const groups = scoreCandidatesAgainstRings(
      [weak],
      [makeRing()],
      makePattern("mid", { target_geography: "US" })
    );
    expect(groups[0].shows).toHaveLength(1);
    expect(groups[0].shows[0].show.id).toBe("discovered-podscan-weak-geo");
    expect(groups[0].shows[0].score.guidanceLines?.join(" ")).toMatch(/Audience geography/);
  });
});

describe("buildDiscoveryBrief", () => {
  it("derives keywords from the CATEGORY only — drops sentence-like attributes + ring labels", () => {
    const brief = buildDiscoveryBrief(
      makePattern("mid"), // category "recovery hardware", key_attributes ["cold plunge","sauna"]
      [makeRing({ label: "endurance athletes" })],
      ["podcast"]
    );
    expect(brief.platforms).toEqual(["podcast"]);
    expect(brief.keywords).toContain("recovery hardware");
    expect(brief.keywords).not.toContain("cold plunge"); // key_attribute → dropped
    expect(brief.keywords).not.toContain("endurance athletes"); // ring label → dropped
    expect(brief.keywords.length).toBeLessThanOrEqual(6);
  });

  it("splits a delimited category (/ & , ;) into clean keyword fragments", () => {
    const brief = buildDiscoveryBrief(
      makePattern("mid", { category: "protein snacks / functional food", key_attributes: [] }),
      [],
      ["podcast"]
    );
    expect(brief.keywords).toEqual(["protein snacks", "functional food"]);
  });

  it("maps product + ring topics into target_interests so category targeting fires", () => {
    const brief = buildDiscoveryBrief(
      makePattern("mid", { category: "protein snacks", key_attributes: [] }),
      [makeRing({ label: "busy parents & family convenience" })],
      ["podcast"]
    );
    expect(brief.target_interests).toContain("Health & Wellness"); // protein
    expect(brief.target_interests).toContain("Parenting & Family"); // parents/family ring
    // every emitted interest is a real Podscan bucket (no near-miss keys)
    for (const i of brief.target_interests) expect(isKnownPodscanInterest(i)).toBe(true);
  });

  it("passes confirmed ring labels through for YouTube search, and not as keywords", () => {
    const brief = buildDiscoveryBrief(
      makePattern("mid"),
      [
        makeRing({ label: "endurance athletes" }),
        makeRing({ label: "busy parents", slot_position: 1 }),
        makeRing({ label: "   " }),
        makeRing({ label: "endurance athletes", slot_position: 2 }),
      ],
      ["podcast", "youtube"]
    );
    expect(brief.ring_terms).toEqual(["endurance athletes", "busy parents"]);
    expect(brief.keywords).not.toContain("endurance athletes");
    expect(brief.keywords).not.toContain("busy parents");
  });

  it("passes the searching brand and a non-US market through to live discovery", () => {
    const brief = buildDiscoveryBrief(
      makePattern("mid", { brand_name: "Sun Home Saunas", target_geography: "United Kingdom" }),
      [],
      ["youtube"]
    );
    expect(brief.brand_name).toBe("Sun Home Saunas");
    expect(brief.market).toEqual(["GB"]);
    const unnamed = buildDiscoveryBrief(makePattern("mid"), [], ["youtube"]);
    expect(unnamed.brand_name).toBeUndefined();
    expect(unnamed.market).toBeUndefined();
  });
});

describe("mapTopicsToInterests", () => {
  it("matches buckets by topic keyword, in priority order, capped at 3", () => {
    const got = mapTopicsToInterests(
      "protein nutrition for entrepreneurs and busy parents who love running and cooking"
    );
    expect(got).toContain("Health & Wellness");
    expect(got.length).toBeLessThanOrEqual(3);
    expect(got[0]).toBe("Health & Wellness"); // highest-priority match leads
  });

  it("returns [] when no topic matches (keyword-only fallback)", () => {
    expect(mapTopicsToInterests("zxqw blorptide kelvinate")).toEqual([]);
  });

  it("every rule bucket resolves byte-for-byte in category-mapping (no silent near-miss)", () => {
    for (const rule of INTEREST_TOPIC_RULES) {
      expect(isKnownPodscanInterest(rule.interest), rule.interest).toBe(true);
    }
  });
});

// ============================================================
// Orchestration
// ============================================================

describe("runConvictionDiscovery", () => {
  it("passes youtube to discover() for a new campaign", async () => {
    const briefs: Array<{ platforms: string[] }> = [];
    const { deps } = makeDeps({
      platforms: ["podcast", "youtube"],
      discover: async (brief) => {
        briefs.push(brief);
        return { discovered: [], sources: { podscan: 0, youtube: 0, open_catalog: 0 }, errors: [] };
      },
    });

    await runConvictionDiscovery("camp-1", deps);

    expect(briefs).toHaveLength(1);
    expect(briefs[0].platforms).toEqual(["podcast", "youtube"]);
  });

  it("falls back to podcast and youtube when platforms is empty", async () => {
    const briefs: Array<{ platforms: string[] }> = [];
    const { deps } = makeDeps({
      platforms: [],
      discover: async (brief) => {
        briefs.push(brief);
        return { discovered: [], sources: { podscan: 0, youtube: 0, open_catalog: 0 }, errors: [] };
      },
    });

    await runConvictionDiscovery("camp-1", deps);

    expect(briefs).toHaveLength(1);
    expect(briefs[0].platforms).toEqual(["podcast", "youtube"]);
  });

  it("keeps an existing podcast-only campaign off YouTube", async () => {
    const briefs: Array<{ platforms: string[] }> = [];
    const { deps } = makeDeps({
      platforms: ["podcast"],
      discover: async (brief) => {
        briefs.push(brief);
        return { discovered: [], sources: { podscan: 0, youtube: 0, open_catalog: 0 }, errors: [] };
      },
    });

    await runConvictionDiscovery("camp-1", deps);

    expect(briefs[0].platforms).toEqual(["podcast"]);
  });

  it("scores a universe across multiple confirmed rings and records one row per (show, ring)", async () => {
    const rings = [
      makeRing({ id: "ring-a", slot_position: 0 }),
      makeRing({ id: "ring-b", slot_position: 1, label: "recovery and cold plunge" }),
    ];
    const { deps, recordCalls, persistCalls, events } = makeDeps({
      discovered: [recoveryShow()],
      rings,
    });

    const result = await runConvictionDiscovery("camp-1", deps);

    // medium+ on both rings → one conviction_scores row per ring.
    expect(recordCalls).toHaveLength(2);
    expect(new Set(recordCalls.map((r) => r.ringHypothesisId))).toEqual(
      new Set(["ring-a", "ring-b"])
    );
    // Show persisted exactly once and the UUID reused across both rings.
    expect(persistCalls).toHaveLength(1);
    expect(new Set(recordCalls.map((r) => r.showId)).size).toBe(1);
    expect(result.keptShowCount).toBe(1);
    expect(result.scoredCount).toBe(2);
    expect(events.map((e) => e.eventType)).toContain("conviction.scored");
  });

  it("persists every scored show — no conviction floor (below-floor surfaces, ranked)", async () => {
    const { deps, recordCalls } = makeDeps({
      discovered: [recoveryShow(), offTopicShow()],
      rings: [makeRing()],
    });
    const result = await runConvictionDiscovery("camp-1", deps);

    expect(result.candidateCount).toBe(2); // both discovered, both scored
    const scoredIds = recordCalls.map((r) => r.showId);
    expect(scoredIds).toHaveLength(2); // BOTH persisted now — the floor no longer drops the off-topic show
    const ringShows = result.rings[0].shows.map((s) => s.show.id);
    expect(ringShows).toContain("discovered-podscan-recovery");
    expect(ringShows).toContain("discovered-podscan-offtopic");
    // Curation is by sort order: the strong match leads, the off-topic trails.
    expect(ringShows[0]).toBe("discovered-podscan-recovery");
    expect(ringShows[ringShows.length - 1]).toBe("discovered-podscan-offtopic");
  });

  it("excludes Sleep / Meditation / ASMR before scoring", async () => {
    const sleep = makeShow({ id: "s-sleep", name: "Sleep With Me", categories: ["Sleep"] });
    const { deps, recordCalls } = makeDeps({
      discovered: [recoveryShow(), sleep],
      rings: [makeRing()],
    });
    const result = await runConvictionDiscovery("camp-1", deps);

    expect(result.candidateCount).toBe(1); // sleep dropped pre-scoring
    expect(recordCalls.every((r) => r.showId !== undefined)).toBe(true);
    const allShownIds = result.rings.flatMap((g) => g.shows.map((s) => s.show.id));
    expect(allShownIds).not.toContain("s-sleep");
  });

  it("dedups a simulcast into one candidate carrying both surfaces", async () => {
    const pod = recoveryShow({ id: "pod-1", name: "Recovery Lab", platform: "podcast" });
    const yt = recoveryShow({
      id: "yt-1",
      name: "Recovery Lab",
      platform: "youtube",
      youtube_channel_id: "UCabc",
    });
    const { deps, persistCalls, mediumBackfillCalls } = makeDeps({
      discovered: [pod, yt],
      rings: [makeRing()],
    });
    const result = await runConvictionDiscovery("camp-1", deps);

    expect(result.candidateCount).toBe(1);
    const merged = result.rings[0].shows[0].show;
    expect(merged.surfaces?.youtube?.youtube_channel_id).toBe("UCabc");
    expect(persistCalls[0].surfaces?.youtube?.youtube_channel_id).toBe("UCabc");
    expect(persistCalls[0].medium_priors?.podcast?.engagement_weight).toBe(1);
    expect(persistCalls[0].medium_priors?.youtube).toBeDefined();
    // Fresh insert already carries both columns → no medium write-back.
    expect(mediumBackfillCalls).toHaveLength(0);
  });

  it("slug collision: fills surfaces and medium_priors onto a row that has neither", async () => {
    const pod = recoveryShow({ id: "pod-1", name: "Recovery Lab", platform: "podcast" });
    const yt = recoveryShow({
      id: "yt-1",
      name: "Recovery Lab",
      platform: "youtube",
      youtube_channel_id: "UCabc",
    });
    const h = makeDeps({
      discovered: [pod, yt],
      rings: [makeRing()],
      persistShow: async (input) =>
        ({
          ...(input as Show),
          id: "uuid-existing",
          surfaces: undefined,
          medium_priors: undefined,
        }) as Show,
    });
    await runConvictionDiscovery("camp-1", h.deps);
    expect(h.mediumBackfillCalls).toHaveLength(1);
    expect(h.mediumBackfillCalls[0].id).toBe("uuid-existing");
    expect(h.mediumBackfillCalls[0].input.surfaces?.youtube?.youtube_channel_id).toBe(
      "UCabc"
    );
    expect(h.mediumBackfillCalls[0].input.medium_priors?.podcast?.engagement_weight).toBe(1);
    expect(h.mediumBackfillCalls[0].input.medium_priors?.youtube).toBeDefined();
  });

  it("returns a response when persistence fails, skipping the score write", async () => {
    const { deps, recordCalls } = makeDeps({
      discovered: [recoveryShow()],
      rings: [makeRing()],
      persistShow: async () => null, // every persist fails
    });
    const result = await runConvictionDiscovery("camp-1", deps);

    expect(recordCalls).toHaveLength(0); // no FK-bound write without a real id
    expect(result.scoredCount).toBe(0); // nothing persisted
    expect(result.keptShowCount).toBe(1); // still kept (medium+) in-memory
    // The in-memory score still surfaces for the brand.
    expect(result.rings[0].shows[0].persistedShowId).toBeNull();
    expect(result.rings[0].shows[0].show.id).toBe("discovered-podscan-recovery");
  });

  it("scores added-by-brand rings (and only the rings the reader returns)", async () => {
    const rings = [
      makeRing({ id: "ring-primary", brand_decision: "confirmed" as BrandDecision }),
      makeRing({
        id: "ring-added",
        brand_decision: "added_by_brand" as BrandDecision,
        slot_position: 1,
      }),
    ];
    const { deps, recordCalls } = makeDeps({ discovered: [recoveryShow()], rings });
    await runConvictionDiscovery("camp-1", deps);
    expect(new Set(recordCalls.map((r) => r.ringHypothesisId))).toEqual(
      new Set(["ring-primary", "ring-added"])
    );
  });

  it("dedups the write when two same-name candidates resolve to one real id (slug collision)", async () => {
    // Two distinct discovered candidates sharing a name → createShow's slug
    // dedup returns the SAME row for both. Only one (show, ring) row must be
    // written, not two.
    const a = recoveryShow({ id: "discovered-podscan-a", name: "Recovery Lab" });
    const b = recoveryShow({ id: "discovered-podscan-b", name: "Recovery Lab" });
    const { deps, recordCalls } = makeDeps({
      discovered: [a, b],
      rings: [makeRing()],
      persistShow: async () => ({ ...(a as Show), id: "uuid-shared" }), // slug collision
    });
    const result = await runConvictionDiscovery("camp-1", deps);
    const rows = recordCalls.filter((r) => r.showId === "uuid-shared");
    expect(rows).toHaveLength(1); // one (show, ring) row, not two
    expect(result.keptShowCount).toBe(1); // collapsed to one distinct real id
  });

  it("generates reasoning in pass and persists it onto the conviction_scores row", async () => {
    // Inject a Layer 4 stand-in that stamps each kept entry the way the real
    // module would (mutate-in-place), and assert the prose reaches recordScore.
    const generateReasoning: ConvictionDiscoveryDeps["generateReasoning"] = async (
      _campaignId,
      groups
    ) => {
      for (const group of groups) {
        for (const entry of group.shows) {
          entry.reasoning = `reasoned:${entry.show.id}:${group.ring.id}`;
        }
      }
    };
    const { deps, recordCalls } = makeDeps({
      discovered: [recoveryShow()],
      rings: [makeRing({ id: "ring-a" })],
      generateReasoning,
    });

    await runConvictionDiscovery("camp-1", deps);

    expect(recordCalls).toHaveLength(1);
    expect(recordCalls[0].reasoning).toBe("reasoned:discovered-podscan-recovery:ring-a");
  });

  it("persists null reasoning when Layer 4 fails soft (left every entry null)", async () => {
    // The real module is fail-soft, but defense-in-depth: even a generator that
    // throws must not abort the run, and the row still writes with null prose.
    const generateReasoning: ConvictionDiscoveryDeps["generateReasoning"] = async () => {
      throw new Error("reasoning blew up");
    };
    const { deps, recordCalls } = makeDeps({
      discovered: [recoveryShow()],
      rings: [makeRing()],
      generateReasoning,
    });

    const result = await runConvictionDiscovery("camp-1", deps);

    expect(result.scoredCount).toBe(1);
    expect(recordCalls).toHaveLength(1);
    expect(recordCalls[0].reasoning).toBeNull();
  });

  it("no regression: a single-ring campaign scores correctly", async () => {
    const { deps, recordCalls } = makeDeps({
      discovered: [recoveryShow()],
      rings: [makeRing()],
    });
    const result = await runConvictionDiscovery("camp-1", deps);
    expect(recordCalls).toHaveLength(1);
    expect(result.rings).toHaveLength(1);
  });

  it("fills purchase power in-memory before scoring (column source, not degraded neutral)", async () => {
    const { deps, recordCalls } = makeDeps({
      discovered: [recoveryShow()], // categories include "business" → high anchor
      rings: [makeRing()],
    });
    await runConvictionDiscovery("camp-1", deps);
    expect(recordCalls[0].purchasePowerScore).toBe(PURCHASE_POWER_SCORE.high);
  });

  it("guards: no pattern → empty result with an error, nothing scored", async () => {
    const { deps, recordCalls } = makeDeps({
      discovered: [recoveryShow()],
      pattern: null,
    });
    const result = await runConvictionDiscovery("camp-1", deps);
    expect(result.campaignPatternId).toBeNull();
    expect(result.rings).toHaveLength(0);
    expect(result.errors.length).toBeGreaterThan(0);
    expect(recordCalls).toHaveLength(0);
  });

  it("guards: no confirmed rings → empty result with an error", async () => {
    const { deps } = makeDeps({ discovered: [recoveryShow()], rings: [] });
    const result = await runConvictionDiscovery("camp-1", deps);
    expect(result.rings).toHaveLength(0);
    expect(result.errors.length).toBeGreaterThan(0);
  });

  // ---- Phase 2C Layer 3: tier-pass wiring ----

  it("runs the tier pass once with the pattern id after scoring persists", async () => {
    const { deps, tierCalls } = makeDeps({
      discovered: [recoveryShow()],
      rings: [makeRing()],
    });
    const result = await runConvictionDiscovery("camp-1", deps);

    expect(result.scoredCount).toBeGreaterThan(0);
    expect(tierCalls).toEqual(["cp-1"]); // exactly once, with pattern.id
  });

  it("skips the tier pass when nothing scored", async () => {
    // No candidates at all → scoredCount 0 → no rows to tier. (There is no
    // conviction floor anymore, so a low-conviction show would still score;
    // "nothing scored" now means an empty candidate universe.)
    const { deps, tierCalls } = makeDeps({
      discovered: [],
      rings: [makeRing()],
    });
    const result = await runConvictionDiscovery("camp-1", deps);

    expect(result.scoredCount).toBe(0);
    expect(tierCalls).toHaveLength(0);
  });

  it("fail-soft: a throwing tier pass never aborts the scored universe", async () => {
    const { deps } = makeDeps({
      discovered: [recoveryShow()],
      rings: [makeRing()],
      tierPortfolio: async () => {
        throw new Error("tiering blew up");
      },
    });
    // callSafe guards the throw — the run still returns the scored universe.
    const result = await runConvictionDiscovery("camp-1", deps);
    expect(result.scoredCount).toBeGreaterThan(0);
    expect(result.rings.length).toBeGreaterThan(0);
  });

  it("surfaces tier-pass soft errors on the result without aborting", async () => {
    const { deps } = makeDeps({
      discovered: [recoveryShow()],
      rings: [makeRing()],
      tierPortfolio: async (patternId) => ({
        campaignPatternId: patternId,
        testCount: 0,
        scaleCount: 0,
        droppedCount: 0,
        testUnderfilled: true,
        showsClassified: 1,
        persisted: 0,
        errors: ["persist returned false for show x."],
      }),
    });
    const result = await runConvictionDiscovery("camp-1", deps);
    expect(result.scoredCount).toBeGreaterThan(0);
    expect(result.errors).toContain("persist returned false for show x.");
  });

  // ---- Audience-fit hydration wiring ----

  // Target the pattern must carry for audience fit to score at all.
  const TARGETED = { target_audience: { age_min: 25, age_max: 44, gender: "mixed" } };

  it("hydrates candidates once, pre-scoring, with the post-merge pool", async () => {
    const h = makeDeps({
      discovered: [recoveryShow(), offTopicShow()],
      rings: [makeRing()],
    });
    await runConvictionDiscovery("camp-1", h.deps);
    expect(h.hydrateCalls).toHaveLength(1);
    expect(h.hydrateCalls[0].map((s) => s.id).sort()).toEqual([
      "discovered-podscan-offtopic",
      "discovered-podscan-recovery",
    ]);
  });

  it("hydrated demographics reach the scorer — audience fit leaves neutral-degraded", async () => {
    const demographics = { age_25_34: 60, age_35_44: 30, male: 50, female: 50 };
    const h = makeDeps({
      discovered: [recoveryShow()],
      rings: [makeRing()],
      pattern: makePattern("mid", TARGETED),
      // Stamp demographics in place, exactly like the real hydrator.
      hydrateDemographics: async (candidates) => {
        for (const c of candidates) c.demographics = demographics;
        return { fromDb: 0, fromApi: candidates.length, skipped: 0, sponsorsFromDb: 0, errors: [] };
      },
    });
    await runConvictionDiscovery("camp-1", h.deps);
    expect(h.recordCalls.length).toBeGreaterThan(0);
    // 90% of audience in-range + balanced gender for a mixed target → well
    // above the neutral 50 every show scored before hydration existed.
    for (const call of h.recordCalls) {
      expect(call.audienceFitScore).toBeGreaterThan(50);
    }
    // Demographics stay on the in-memory candidate for scoring. They are
    // not written onto the show row.
    expect(h.persistCalls[0].demographics).toBeUndefined();
    expect(h.persistCalls[0].audience_size).toBeUndefined();
    expect(h.persistCalls[0].current_sponsors).toBeUndefined();
    expect(h.persistCalls[0].podscan_id).toBeUndefined();
  });

  it("fail-soft: a throwing hydrator never aborts the run (neutral audience fit)", async () => {
    const h = makeDeps({
      discovered: [recoveryShow()],
      rings: [makeRing()],
      pattern: makePattern("mid", TARGETED),
      hydrateDemographics: async () => {
        throw new Error("hydration blew up");
      },
    });
    const result = await runConvictionDiscovery("camp-1", h.deps);
    expect(result.scoredCount).toBeGreaterThan(0);
    // No demographics → neutral-degraded, exactly the pre-hydration behavior.
    expect(h.recordCalls[0].audienceFitScore).toBeNull();
  });

  it("surfaces hydration soft errors and counts on the result/event", async () => {
    const h = makeDeps({
      discovered: [recoveryShow()],
      rings: [makeRing()],
      hydrateDemographics: async (candidates) => ({
        fromDb: 1,
        fromApi: 2,
        skipped: candidates.length,
        sponsorsFromDb: 0,
        errors: ["Podscan rate limit during demographics hydration — 3 podcast(s) left unhydrated this run."],
      }),
    });
    const result = await runConvictionDiscovery("camp-1", h.deps);
    expect(result.errors.some((e) => e.includes("rate limit"))).toBe(true);
    const scored = h.events.find((e) => e.eventType === "conviction.scored");
    expect(scored?.payload).toMatchObject({
      demographics_from_db: 1,
      demographics_from_api: 2,
    });
  });

  it("scores YouTube shows when every Podscan query returned 429", async () => {
    const youtube = recoveryShow({
      id: "yt-rate-limit",
      name: "Tube Lab",
      platform: "youtube",
      audience_size: 20000,
      youtube_channel_id: "UCtube",
    });
    const h = makeDeps({
      platforms: ["podcast", "youtube"],
      discover: async () => ({
        discovered: [youtube],
        sources: { podscan: 0, youtube: 1, open_catalog: 0 },
        errors: [
          'Podscan query "recovery hardware": Podscan API error: 429 Too Many Requests',
        ],
      }),
    });
    const result = await runConvictionDiscovery("camp-1", h.deps);
    expect(result.scoredCount).toBe(1);
    expect(result.candidateCount).toBe(1);
    expect(result.rings[0]?.shows.some((entry) => entry.show.platform === "youtube")).toBe(true);
    expect(h.recordCalls).toHaveLength(1);
    expect(result.errors.some((message) => message.includes("429"))).toBe(true);
  });

  it("persists podscan_id with the show", async () => {
    const h = makeDeps({
      discovered: [recoveryShow({ podscan_id: "pd_rec1" })],
      rings: [makeRing()],
    });
    await runConvictionDiscovery("camp-1", h.deps);
    expect(h.persistCalls[0].podscan_id).toBe("pd_rec1");
    expect(h.persistCalls[0].audience_size).toBeUndefined();
    expect(h.persistCalls[0].demographics).toBeUndefined();
    expect(h.persistCalls[0].description).toBeUndefined();
    expect(h.persistCalls[0].current_sponsors).toBeUndefined();
    // Fresh insert already carries podscan_id. No demographics write-back.
    expect(h.backfillCalls).toHaveLength(0);
  });

  it("slug collision: fills podscan_id only onto a stale existing row", async () => {
    const demographics = { age_25_34: 80, male: 60, female: 40 };
    const h = makeDeps({
      discovered: [
        recoveryShow({ podscan_id: "pd_rec1", demographics }),
      ],
      rings: [makeRing()],
      // Simulate createShow's collision branch: an existing row without
      // podscan_id comes back unmodified.
      persistShow: async (input) =>
        ({
          ...(input as Show),
          id: "uuid-existing",
          podscan_id: undefined,
          demographics: {},
        }) as Show,
    });
    await runConvictionDiscovery("camp-1", h.deps);
    expect(h.backfillCalls).toEqual([
      {
        id: "uuid-existing",
        input: { podscan_id: "pd_rec1" },
      },
    ]);
  });

  it("a throwing write-back never nullifies a successful persist", async () => {
    const h = makeDeps({
      discovered: [recoveryShow({ podscan_id: "pd_rec1" })],
      rings: [makeRing()],
      persistShow: async (input) =>
        ({
          ...(input as Show),
          id: "uuid-existing",
          podscan_id: undefined,
          demographics: {},
        }) as Show,
      backfillShowPodscanData: async () => {
        throw new Error("write-back blew up");
      },
    });
    const result = await runConvictionDiscovery("camp-1", h.deps);
    // Persist succeeded → conviction_scores rows still written.
    expect(result.scoredCount).toBeGreaterThan(0);
  });

  it("logs platform counts at each stage and returns the same scored shows", async () => {
    const podcast = recoveryShow({ id: "pod-1", name: "Recovery Lab", platform: "podcast" });
    const simulcast = recoveryShow({
      id: "yt-sim",
      name: "Recovery Lab",
      platform: "youtube",
      youtube_channel_id: "UCsim",
      audience_size: 12000,
    });
    const tube = recoveryShow({
      id: "yt-tube",
      name: "Tube Lab",
      platform: "youtube",
      audience_size: 20000,
    });
    const dead = recoveryShow({
      id: "yt-dead",
      name: "Dead Tube",
      platform: "youtube",
      audience_size: 0,
    });
    const sleep = recoveryShow({
      id: "yt-sleep",
      name: "Sleep Sounds",
      platform: "youtube",
      audience_size: 30000,
      categories: ["sleep"],
      audience_interests: ["sleep"],
    });
    const discovered = [podcast, simulcast, tube, dead, sleep];
    const rings = [makeRing(), makeRing({ id: "ring-2", slot_position: 1, label: "home cooks" })];
    const pattern = makePattern("mid");
    const discoveryErrors = ['YouTube query "ring": quotaExceeded', "channels.list down"];

    const expectedCandidates = mergeSimulcasts(
      excludeDeadYouTube(excludeExcludedGenres(discovered))
    );
    fillPurchasePower(expectedCandidates);
    const expectedGroups = scoreCandidatesAgainstRings(expectedCandidates, rings, pattern, {
      benchmarks: [],
      firstTimeBrand: false,
    });

    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const { deps } = makeDeps({
        discovered,
        rings,
        pattern,
        platforms: ["podcast", "youtube"],
        discover: async () => ({
          discovered,
          sources: { podscan: 1, youtube: 4, open_catalog: 0 },
          errors: discoveryErrors,
        }),
      });
      const result = await runConvictionDiscovery("camp-1", deps);

      expect(result.errors).toEqual(discoveryErrors);
      expect(result.candidateCount).toBe(expectedCandidates.length);
      expect(result.rings.map((group) => group.shows.map((entry) => entry.show))).toEqual(
        expectedGroups.map((group) => group.shows.map((entry) => entry.show))
      );
      expect(result.rings.map((group) => group.shows.map((entry) => entry.score))).toEqual(
        expectedGroups.map((group) => group.shows.map((entry) => entry.score))
      );
      expect(result.rings[0].shows[0].show.surfaces?.youtube?.youtube_channel_id).toBe("UCsim");
      expect(log.mock.calls.map((call) => call[0])).toEqual([
        "[conviction-discovery] after discover: podcast=1 youtube=4",
        "[conviction-discovery] after excludeExcludedGenres: podcast=1 youtube=3",
        "[conviction-discovery] after excludeDeadYouTube: podcast=1 youtube=2",
        "[conviction-discovery] after mergeSimulcasts: podcast=1 youtube=1",
        "[conviction-discovery] after scoring: podcast=2 youtube=2",
      ]);
      expect(warn.mock.calls.map((call) => call[0])).toEqual(
        discoveryErrors.map((message) => `[conviction-discovery] ${message}`)
      );
    } finally {
      log.mockRestore();
      warn.mockRestore();
    }
  });

  it("redacts a discovery error that contains key=ABC", async () => {
    const raw = "YouTube discovery failed: key=ABC";
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      const { deps } = makeDeps({
        discovered: [recoveryShow()],
        discover: async () => ({
          discovered: [recoveryShow()],
          sources: { podscan: 0, youtube: 0, open_catalog: 0 },
          errors: [raw],
        }),
      });
      const result = await runConvictionDiscovery("camp-1", deps);
      const warned = warn.mock.calls.map((call) => call.map((part) => String(part)).join(" ")).join("\n");
      const stored = result.errors.join("\n");
      expect(warned).toContain("[conviction-discovery] YouTube discovery failed: key=[redacted]");
      expect(warned).not.toContain("ABC");
      expect(stored).toContain("YouTube discovery failed: key=[redacted]");
      expect(stored).not.toContain("ABC");
    } finally {
      warn.mockRestore();
      log.mockRestore();
    }
  });
});
