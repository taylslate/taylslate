import { describe, it, expect } from "vitest";
import type { Show } from "@/lib/data/types";
import type { TieredShow } from "./tiered-universe";
import { tieredShowToScoredShowRecord } from "./scored-show-adapter";
import { spotPrice } from "@/lib/utils/pricing";

function show(over: Partial<Show> = {}): Show {
  return {
    id: "show-1",
    name: "The Recovery Lab",
    description: "Recovery science.",
    image_url: "https://img/recovery.jpg",
    categories: ["Health & Wellness"],
    network: "Wellness Network",
    audience_size: 40_000,
    current_sponsors: ["AG1", "Eight Sleep"],
    rss_url: "https://feed/recovery.xml",
    contact: { name: "Host", email: "host@example.test", method: "email" },
    ...over,
  } as unknown as Show;
}

function tiered(over: Partial<TieredShow> = {}): TieredShow {
  return {
    showId: "show-1",
    show: show(),
    ringHypothesisId: "ring-1",
    band: "medium",
    audienceFit: 50,
    topicalRelevance: 85,
    purchasePower: 70,
    composite: 67,
    reasoning: "Probable fit.",
    tier: "test",
    perSpotCents: 88_000, // 40k/1000 * $22 = $880
    threeSpotCents: 264_000,
    cpmUsedCents: 2_200, // $22.00
    costBasis: "derived",
    isEstimate: true,
    needsQuote: false,
    placement: "midroll",
    budgetDeltaCents: null,
    brandSaved: false,
    brandDismissed: false,
    computedOnRead: false,
    ...over,
  };
}

describe("tieredShowToScoredShowRecord", () => {
  it("does not copy Podscan audience, description, or sponsors onto the plan record", () => {
    const rec = tieredShowToScoredShowRecord(
      tiered({
        show: show({
          id: "discovered-podscan-recovery",
          podscan_id: "pd_recovery",
          data_sources: ["discovery"],
          description: "Podscan blurb",
          audience_size: 40000,
          current_sponsors: ["AG1"],
          categories: ["Health"],
          network: "Podscan Net",
        }),
      })
    );
    expect(rec!.audienceSize).toBe(0);
    expect(rec!.description).toBe("");
    expect(rec!.sponsorCount).toBe(0);
    expect(rec!.categories).toEqual([]);
    expect(rec!.publisherName).toBeNull();
    expect(rec!.audienceIsEstimate).toBe(true);
    expect(JSON.stringify(rec)).not.toContain("Podscan blurb");
    expect(JSON.stringify(rec)).not.toContain("AG1");
  });

  it("maps a derived test show to a valid ScoredShowRecord", () => {
    const rec = tieredShowToScoredShowRecord(tiered());
    expect(rec).not.toBeNull();
    expect(rec!.podcastId).toBe("show-1"); // showId becomes podcastId
    expect(rec!.name).toBe("The Recovery Lab");
    expect(rec!.audienceSize).toBe(40_000);
    expect(rec).not.toHaveProperty("audienceLow");
    expect(rec).not.toHaveProperty("audienceHigh");
    expect(rec!.compositeScore).toBe(67);
    expect(rec!.publisherName).toBe("Wellness Network");
    expect(rec).not.toHaveProperty("contactEmail");
    expect(JSON.stringify(rec)).not.toContain("host@example.test");
    expect(rec!.sponsorCount).toBe(2);
    expect(rec!.source).toBe("discover");
  });

  it("copies a stored audience range and leaves the priced audience alone", () => {
    const rec = tieredShowToScoredShowRecord(
      tiered({
        show: show({ audience_low: 5_000, audience_high: 25_000, audience_size: 40_000 }),
      })
    );
    expect(rec!.audienceSize).toBe(40_000);
    expect(rec!.audienceLow).toBe(5_000);
    expect(rec!.audienceHigh).toBe(25_000);
    expect(rec!.estimatedCpm).toBe(22);
  });

  it("recovers estimatedCpm from cpmUsedCents (cents→dollars)", () => {
    const rec = tieredShowToScoredShowRecord(tiered({ cpmUsedCents: 2_800 }));
    expect(rec!.estimatedCpm).toBe(28); // $28.00
  });

  it("back-computes an effective CPM for a flat-fee show with no CPM", () => {
    // perSpot $4,000, audience 40k → effective CPM = 4000 / (40000/1000) = 100
    const rec = tieredShowToScoredShowRecord(
      tiered({
        cpmUsedCents: null,
        perSpotCents: 400_000,
        costBasis: "flat_fee",
        show: show({ audience_size: 40_000 }),
      })
    );
    expect(rec!.estimatedCpm).toBeCloseTo(100, 5);
  });

  it("returns 0 CPM when neither a CPM nor a usable per-spot/audience exists", () => {
    const rec = tieredShowToScoredShowRecord(
      tiered({ cpmUsedCents: null, perSpotCents: null })
    );
    expect(rec!.estimatedCpm).toBe(0);
  });

  it("returns null when the embedded Show is missing", () => {
    expect(tieredShowToScoredShowRecord(tiered({ show: null }))).toBeNull();
  });

  it("carries cost + audience estimate provenance into the plan record", () => {
    // Derived band CPM on a discovered show → both the CPM and the audience are estimates.
    const derived = tieredShowToScoredShowRecord(
      tiered({ costBasis: "derived", isEstimate: true })
    )!;
    expect(derived.costIsEstimate).toBe(true);
    expect(derived.audienceIsEstimate).toBe(true);

    // Onboarded rate card → neither is an estimate (real rate + self-reported reach).
    const onboarded = tieredShowToScoredShowRecord(
      tiered({ costBasis: "rate_card", isEstimate: false })
    )!;
    expect(onboarded.costIsEstimate).toBe(false);
    expect(onboarded.audienceIsEstimate).toBe(false);

    // Brand CPM override on a discovered show: the CPM is trusted, but the
    // audience is still a Podscan figure → cost not an estimate, audience is.
    const override = tieredShowToScoredShowRecord(
      tiered({ costBasis: "derived", isEstimate: false })
    )!;
    expect(override.costIsEstimate).toBe(false);
    expect(override.audienceIsEstimate).toBe(true);
  });

  it("maps the discovery placement to the Wave 7 vocabulary (Layer 5 handoff)", () => {
    expect(tieredShowToScoredShowRecord(tiered({ placement: "postroll" }))!.placement).toBe("post-roll");
    expect(tieredShowToScoredShowRecord(tiered({ placement: "preroll" }))!.placement).toBe("pre-roll");
    expect(tieredShowToScoredShowRecord(tiered({ placement: "midroll" }))!.placement).toBe("mid-roll");
  });

  it("prices a flat_fee show at the same 3-spot total the budget meter sums", () => {
    // The meter sums threeSpotCents. The plan prices audience × base CPM ×
    // placement multiplier × episodes. For a flat fee those must be the same
    // dollars, or the brand sees one spend and then a different plan.
    const threeSpotCents = 1_500_000;
    const rec = tieredShowToScoredShowRecord(
      tiered({
        cpmUsedCents: null,
        perSpotCents: 500_000,
        threeSpotCents,
        costBasis: "flat_fee",
        placement: "midroll",
        show: show({ audience_size: 40_000 }),
      })
    )!;
    const planLine = spotPrice(rec.audienceSize, rec.estimatedCpm, rec.placement!) * 3;
    expect(planLine).toBeCloseTo(threeSpotCents / 100, 5);
  });

  it("hands the builder a BASE CPM so it reproduces the discovery per-spot price (no double placement adjustment)", () => {
    // Discovery priced post-roll at $14 CPM on 50k downloads → $700/spot.
    const audience = 50_000;
    const discoveryPerSpotDollars = 700;
    for (const [placement, , cpmCents] of [
      ["postroll", "post-roll", 1400], // $14 post-roll
      ["preroll", "pre-roll", 1400],
      ["midroll", "mid-roll", 1400],
    ] as const) {
      const rec = tieredShowToScoredShowRecord(
        tiered({
          placement,
          cpmUsedCents: cpmCents,
          perSpotCents: 70_000,
          show: show({ audience_size: audience }),
        })
      )!;
      // The builder applies the placement multiplier to estimatedCpm — that
      // round-trip must equal the discovery price, not double-adjust it.
      const builderPerSpot = spotPrice(audience, rec.estimatedCpm, rec.placement!);
      expect(builderPerSpot).toBeCloseTo(discoveryPerSpotDollars, 5);
    }
  });
});
