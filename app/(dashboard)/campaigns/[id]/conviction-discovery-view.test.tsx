// @vitest-environment jsdom

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  render,
  screen,
  cleanup,
  fireEvent,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import "@testing-library/jest-dom/vitest";
import type {
  RingHypothesisRow,
  ConvictionScoreRow,
  FounderAnnotationRow,
  Show,
} from "@/lib/data/types";
import type {
  ConvictionUniverse,
  ConvictionUniverseGroup,
  ConvictionUniverseShow,
} from "@/lib/data/reasoning-log";
import type { TieredShow, TieredUniverse } from "@/lib/discovery/tiered-universe";
import type { MarketSignal } from "@/lib/discovery/market-signals";
import ConvictionDiscoveryView from "./conviction-discovery-view";

const { mockPush, mockRefresh } = vi.hoisted(() => ({
  mockPush: vi.fn(),
  mockRefresh: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush, refresh: mockRefresh }),
}));

// ---- Fixture builders ----

function ring(over: Partial<RingHypothesisRow> = {}): RingHypothesisRow {
  return {
    id: "ring-1",
    campaign_pattern_id: "pat-1",
    created_at: "2026-06-01T00:00:00Z",
    kind: "primary",
    label: "Recovery & cold exposure",
    reasoning: "recovery-minded listeners",
    confidence: "high",
    confidence_score: 80,
    brand_confirmed: true,
    brand_decision: "confirmed",
    slot_position: 0,
    ...over,
  };
}

function show(over: Record<string, unknown> = {}): Show {
  return {
    id: "show-1",
    name: "The Recovery Lab",
    categories: ["Health & Wellness", "Recovery"],
    ...over,
  } as unknown as Show;
}

function tieredShow(over: Partial<TieredShow> = {}): TieredShow {
  return {
    showId: "show-1",
    show: show(),
    ringHypothesisId: "ring-1",
    band: "medium",
    audienceFit: 50,
    topicalRelevance: 85,
    purchasePower: 70,
    composite: 67,
    reasoning: "Probable fit — strong topical overlap with this ring.",
    tier: "test",
    perSpotCents: 88_000, // $880/spot
    threeSpotCents: 264_000, // $2,640 / 3 spots
    cpmUsedCents: 2_200,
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

function tieredUniverse(over: Partial<TieredUniverse> = {}): TieredUniverse {
  return {
    test: [],
    scale: [],
    bench: [],
    testBudgetCents: 3_000_000, // $30,000
    testUnderfilled: false,
    hasScores: true,
    ...over,
  };
}

function scoredConvictionUniverse(
  rings: RingHypothesisRow[] = [ring()]
): ConvictionUniverse {
  return { rings, groups: [], hasScores: true };
}

function renderTiered(
  t: Partial<TieredUniverse> = {},
  opts: {
    selectedShowIds?: string[];
    rings?: RingHypothesisRow[];
    testSpotCount?: number | null;
    testPlacement?: "preroll" | "midroll" | "postroll" | null;
    marketSignalsByShow?: Record<string, MarketSignal[]>;
  } = {}
) {
  return render(
    <ConvictionDiscoveryView
      campaignId="camp-1"
      campaignName="Sauna Box Q3"
      budgetTotal={30000}
      universe={scoredConvictionUniverse(opts.rings)}
      tiered={tieredUniverse(t)}
      discoveryRan={true}
      selectedShowIds={opts.selectedShowIds ?? []}
      testSpotCount={opts.testSpotCount ?? null}
      testPlacement={opts.testPlacement ?? null}
      marketSignalsByShow={opts.marketSignalsByShow}
    />
  );
}

// ---- not-yet-scored fixtures (unchanged behavior) ----

function score(over: Partial<ConvictionScoreRow> = {}): ConvictionScoreRow {
  return {
    id: "cs-1",
    campaign_pattern_id: "pat-1",
    show_id: "show-1",
    ring_hypothesis_id: "ring-1",
    created_at: "2026-06-01T00:00:00Z",
    audience_fit_score: 50,
    topical_relevance_score: 85,
    purchase_power_score: 70,
    composite_score: 67,
    conviction_band: "medium",
    reasoning: "Probable fit.",
    tier: null,
    per_spot_cents: null,
    three_spot_cents: null,
    cpm_used_cents: null,
    cost_basis: null,
    cost_is_estimate: null,
    needs_quote: null,
    brand_saved: null,
    brand_dismissed: null,
    cpm_override_cents: null,
    placement_override: null,
    ...over,
  };
}

function entry(
  s: ConvictionScoreRow,
  sh: Show | null = show()
): ConvictionUniverseShow {
  return { score: s, show: sh };
}

function legacyUniverse(
  groups: ConvictionUniverseGroup[],
  hasScores = true
): ConvictionUniverse {
  return { rings: groups.map((g) => g.ring), groups, hasScores };
}

function renderView(over: {
  universe: ConvictionUniverse;
  discoveryRan?: boolean;
}) {
  return render(
    <ConvictionDiscoveryView
      campaignId="camp-1"
      campaignName="Sauna Box Q3"
      budgetTotal={30000}
      universe={over.universe}
      discoveryRan={over.discoveryRan ?? true}
    />
  );
}

beforeEach(() => {
  mockPush.mockReset();
  mockRefresh.mockReset();
  // Default: fetch resolves ok. Trigger tests override.
  global.fetch = vi.fn(async () => ({
    ok: true,
    json: async () => ({ ok: true }),
  })) as unknown as typeof fetch;
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

// ============================================================

describe("ConvictionDiscoveryView — tiered dual output", () => {
  it("renders test, scale, and bench sections from the partitions", async () => {
    renderTiered({
      test: [tieredShow({ showId: "t1", show: show({ id: "t1", name: "Test Show" }) })],
      scale: [
        tieredShow({
          showId: "s1",
          tier: "scale",
          show: show({ id: "s1", name: "Scale Show" }),
          threeSpotCents: 3_600_000,
          budgetDeltaCents: 2_850_000,
        }),
      ],
      bench: [
        tieredShow({
          showId: "b1",
          tier: "dropped",
          composite: 30,
          band: "speculative",
          show: show({ id: "b1", name: "Bench Show" }),
        }),
      ],
    });

    expect(screen.getByTestId("tier-test")).toBeInTheDocument();
    expect(screen.getByTestId("tier-scale")).toBeInTheDocument();
    expect(screen.getByTestId("tier-bench")).toBeInTheDocument();
    expect(screen.getByText("Test Show")).toBeInTheDocument();
    expect(screen.getByText("Scale Show")).toBeInTheDocument();

    // Bench is collapsed — its shows appear only after expanding.
    expect(screen.queryByText("Bench Show")).not.toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: /Other matches \(1\)/ })
    );
    expect(screen.getByText("Bench Show")).toBeInTheDocument();
    expect(screen.queryByTestId("audience-range")).not.toBeInTheDocument();
  });

  it("shows a stored audience range on a card and hides it when the range is absent", async () => {
    renderTiered({
      test: [
        tieredShow({
          showId: "t1",
          show: show({
            id: "t1",
            name: "Ranged Show",
            platform: "podcast",
            audience_low: 5_000,
            audience_high: 25_000,
          }),
        }),
        tieredShow({
          showId: "t2",
          show: show({ id: "t2", name: "Plain Show", audience_low: null, audience_high: null }),
        }),
      ],
    });

    expect(screen.getByText("5k\u201325k / ep")).toBeInTheDocument();
    const plain = screen.getByText("Plain Show").closest("[data-testid='test-show-card']");
    expect(plain?.querySelector("[data-testid='audience-range']")).toBeNull();
  });

  it("shows a Verified badge only on shows the server marked verified", async () => {
    const view = renderTiered({
      test: [
        tieredShow({
          showId: "t1",
          verified: true,
          show: show({ id: "t1", name: "Test Show" }),
        }),
      ],
      scale: [
        tieredShow({
          showId: "s1",
          tier: "scale",
          verified: false,
          show: show({ id: "s1", name: "Scale Show" }),
        }),
      ],
      bench: [
        tieredShow({
          showId: "b1",
          tier: "dropped",
          verified: true,
          composite: 30,
          band: "speculative",
          show: show({ id: "b1", name: "Bench Show" }),
        }),
      ],
    });

    expect(screen.getByTestId("test-show-card").querySelector("[data-testid='verified-badge']")).toHaveAccessibleName(
      "Verified show"
    );
    expect(screen.getByTestId("scale-show-card").querySelector("[data-testid='verified-badge']")).toBeNull();
    expect(view.container.textContent).not.toContain("Claimed");

    await userEvent.click(screen.getByRole("button", { name: /Other matches \(1\)/ }));
    expect(screen.getByTestId("bench-show-card").querySelector("[data-testid='verified-badge']")).toHaveAccessibleName(
      "Verified show"
    );
  });

  it("makes both test and scale shows cart-selectable (bench is not)", () => {
    renderTiered({
      test: [tieredShow({ showId: "t1", show: show({ id: "t1", name: "Test Show" }) })],
      scale: [
        tieredShow({ showId: "s1", tier: "scale", show: show({ id: "s1", name: "Scale Show" }) }),
      ],
      bench: [
        tieredShow({
          showId: "b1",
          tier: "dropped",
          needsQuote: true,
          show: show({ id: "b1", name: "Bench Show" }),
        }),
      ],
    });
    // Test AND scale cards each carry a checkbox (25% ceiling is a warning, not
    // an exclusion). Bench is un-pricable → not selectable.
    expect(
      screen.getByRole("checkbox", { name: /Add Test Show to the test/i })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("checkbox", { name: /Add Scale Show to the test/i })
    ).toBeInTheDocument();
    expect(screen.getAllByRole("checkbox")).toHaveLength(2);
  });

  it("sums flat_fee with derived shows so the meter matches the media plan", () => {
    renderTiered(
      {
        test: [
          tieredShow({ showId: "t1", show: show({ id: "t1", name: "Derived Show" }) }), // $2,640
          tieredShow({
            showId: "t2",
            show: show({ id: "t2", name: "YouTube Show" }),
            costBasis: "flat_fee",
            cpmUsedCents: null,
            perSpotCents: 500_000,
            threeSpotCents: 1_500_000, // $15,000 — the plan prices this point estimate
          }),
        ],
        testBudgetCents: 200_000, // $2,000
      },
      { selectedShowIds: ["t1", "t2"] }
    );

    const meter = screen.getByTestId("budget-meter");
    // $2,640 + $15,000. The warning guides; both shows stay selected.
    expect(within(meter).getByText("$17,640")).toBeInTheDocument();
    expect(screen.getByTestId("budget-quote-note")).toBeInTheDocument();
    expect(screen.getByTestId("budget-warning")).toBeInTheDocument();
    expect(
      screen.getByRole("checkbox", { name: /YouTube Show/i })
    ).toBeChecked();
  });

  it("adds a scale show to the test cart via its checkbox and shows a budget-impact warning", () => {
    renderTiered({
      scale: [
        tieredShow({
          showId: "s1",
          tier: "scale",
          show: show({ id: "s1", name: "Scale Show" }),
          threeSpotCents: 3_600_000,
          budgetDeltaCents: 2_850_000,
        }),
      ],
    });

    // The 25% guideline is a PERSISTENT warning, not an exclusion or a one-time
    // confirm dialog — the show is directly selectable.
    expect(screen.getByTestId("budget-delta")).toBeInTheDocument();

    const meter = screen.getByTestId("budget-meter");
    expect(within(meter).getByText(/0 selected/)).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("checkbox", { name: /Add Scale Show to the test/i })
    );
    expect(within(meter).getByText(/1 selected/)).toBeInTheDocument();
  });

  it("removes a selected scale show from the cart when it is dismissed", () => {
    renderTiered({
      scale: [
        tieredShow({ showId: "s1", tier: "scale", show: show({ id: "s1", name: "Scale Show" }) }),
      ],
    });
    const meter = screen.getByTestId("budget-meter");

    fireEvent.click(
      screen.getByRole("checkbox", { name: /Add Scale Show to the test/i })
    );
    expect(within(meter).getByText(/1 selected/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^Dismiss$/i }));
    // Pulled from the cart (count back to 0) and out of the active scale list.
    expect(within(meter).getByText(/0 selected/)).toBeInTheDocument();
  });

  it("resyncs the cart from props after a refresh (re-run discovery)", () => {
    const { rerender } = renderTiered(
      {
        test: [tieredShow({ showId: "t1", show: show({ id: "t1", name: "Test One" }) })],
      },
      { selectedShowIds: [] }
    );
    expect(screen.getByRole("checkbox")).not.toBeChecked();

    // router.refresh() re-renders the mounted component with fresh server props.
    rerender(
      <ConvictionDiscoveryView
        campaignId="camp-1"
        campaignName="Sauna Box Q3"
        budgetTotal={30000}
        universe={scoredConvictionUniverse()}
        tiered={tieredUniverse({
          test: [tieredShow({ showId: "t1", show: show({ id: "t1", name: "Test One" }) })],
        })}
        discoveryRan={true}
        selectedShowIds={["t1"]}
      />
    );
    expect(screen.getByRole("checkbox")).toBeChecked();
  });

  it("marks derived costs estimated and flat_fee as a quote-to-confirm range", () => {
    renderTiered({
      test: [
        tieredShow({ showId: "t1", show: show({ id: "t1", name: "Derived Show" }) }),
        tieredShow({
          showId: "t2",
          show: show({ id: "t2", name: "YouTube Show" }),
          costBasis: "flat_fee",
          cpmUsedCents: null,
          perSpotCents: 500_000,
          threeSpotCents: 1_500_000,
        }),
      ],
    });

    expect(screen.getByText("estimated")).toBeInTheDocument(); // derived
    expect(screen.getByText("quote to confirm")).toBeInTheDocument(); // flat_fee
    // The flat-fee number is a range, not a precise figure.
    expect(screen.getByText(/~\$.*–\$/)).toBeInTheDocument();
  });

  it("renders the budget delta on scale shows", () => {
    renderTiered({
      scale: [
        tieredShow({
          showId: "s1",
          tier: "scale",
          show: show({ id: "s1", name: "Scale Show" }),
          threeSpotCents: 3_600_000,
          budgetDeltaCents: 2_850_000,
        }),
      ],
    });
    const delta = screen.getByTestId("budget-delta");
    expect(delta).toHaveTextContent(/over the 25% per-show test guideline/i);
    expect(delta).toHaveTextContent("$28,500");
  });

  it("disables the CTA at 0 selection and enables it once a test show is picked", async () => {
    renderTiered({
      test: [tieredShow({ showId: "t1", show: show({ id: "t1", name: "Test Show" }) })],
    });
    const cta = screen.getByRole("button", { name: /media plan/i });
    expect(cta).toBeDisabled();

    await userEvent.click(screen.getByRole("checkbox"));
    expect(cta).toBeEnabled();
  });

  it("hands off only the selected test ids then navigates to the plan", async () => {
    renderTiered(
      {
        test: [
          tieredShow({ showId: "t1", show: show({ id: "t1", name: "Test One" }) }),
          tieredShow({ showId: "t2", show: show({ id: "t2", name: "Test Two" }) }),
        ],
      },
      { selectedShowIds: ["t1"] }
    );

    await userEvent.click(screen.getByRole("button", { name: /media plan/i }));

    await waitFor(() =>
      expect(mockPush).toHaveBeenCalledWith("/campaigns/camp-1/plan")
    );
    const call = (global.fetch as unknown as ReturnType<typeof vi.fn>).mock.calls.find(
      (c) => String(c[0]).endsWith("/plan-handoff")
    );
    expect(call).toBeTruthy();
    const body = JSON.parse((call![1] as RequestInit).body as string);
    // Only the selected id is handed off (the cart)…
    expect(body.showIds).toEqual(["t1"]);
    // …but the full shown set + active filters ride along for the append-only
    // selection-signal event the route emits (server snapshots the prices).
    expect(body.shownShowIds).toEqual(["t1", "t2"]);
    expect(body.filters).toEqual({
      ring: "all",
      band: "all",
      sort: "composite_desc",
    });
  });

  it("shows needs_quote bench shows with a 'cost unknown' note, never hidden", async () => {
    renderTiered({
      bench: [
        tieredShow({
          showId: "b1",
          tier: "dropped",
          needsQuote: true,
          costBasis: null,
          perSpotCents: null,
          threeSpotCents: null,
          cpmUsedCents: null,
          show: show({ id: "b1", name: "No Reach Show" }),
        }),
      ],
    });
    await userEvent.click(
      screen.getByRole("button", { name: /Other matches \(1\)/ })
    );
    expect(screen.getByTestId("needs-quote")).toHaveTextContent(
      /cost unknown — quote at outreach/i
    );
  });

  it("renders the tight-budget copy when the test is underfilled", () => {
    // Realistic underfilled: shows scored, but the budget pushed them all to
    // scale (too expensive for a 3-spot test) — so the primary section is empty
    // and the tight-budget copy renders in its place.
    renderTiered({
      test: [],
      testUnderfilled: true,
      scale: [
        tieredShow({ showId: "s1", tier: "scale", show: show({ id: "s1", name: "Pricey Show" }) }),
      ],
    });
    expect(screen.getByTestId("test-underfilled")).toBeInTheDocument();
    expect(screen.getByText(/tight for a full 3-spot test/i)).toBeInTheDocument();
  });

  it("surfaces a brand-safety notice WITHOUT penalizing the score (§11)", () => {
    renderTiered({
      test: [
        tieredShow({
          showId: "t1",
          composite: 67,
          show: show({
            id: "t1",
            name: "Edgy Show",
            brand_safety: { level: "medium", note: "Explicit language." },
          }),
        }),
      ],
    });
    expect(screen.getByTestId("brand-safety-notice")).toBeInTheDocument();
    expect(screen.getByTestId("composite-score")).toHaveTextContent("67");
  });
});

// ============================================================

describe("ConvictionDiscoveryView — not-yet-scored states", () => {
  it("shows an empty state (no re-fire) when discovery ran but kept nothing", () => {
    renderView({
      universe: legacyUniverse([{ ring: ring(), shows: [] }], false),
      discoveryRan: true,
    });

    expect(screen.getByText(/No shows cleared the bar/i)).toBeInTheDocument();
    // Critically, it must NOT auto-fire a fresh 60s run for a known-empty result.
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("auto-fires discovery once on first landing (never run, no scores)", async () => {
    renderView({
      universe: legacyUniverse([{ ring: ring(), shows: [] }], false),
      discoveryRan: false,
    });

    expect(screen.getByTestId("discovering-state")).toBeInTheDocument();
    await waitFor(() => expect(global.fetch).toHaveBeenCalledTimes(1));
    expect(global.fetch).toHaveBeenCalledWith(
      "/api/campaigns/camp-1/discover",
      expect.objectContaining({ method: "POST" })
    );
  });

  it("shows a soft notice (no re-fire) when the server returns 409 (another tab running)", async () => {
    global.fetch = vi.fn(async () => ({
      ok: false,
      status: 409,
      json: async () => ({ code: "discovery_in_progress" }),
    })) as unknown as typeof fetch;

    renderView({
      universe: legacyUniverse([{ ring: ring(), shows: [] }], false),
      discoveryRan: false,
    });

    await waitFor(() =>
      expect(screen.getByText(/may be open in another tab/i)).toBeInTheDocument()
    );
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("discovering-state")).not.toBeInTheDocument();
  });
});

// The refresh transition in Next 16 does not settle, so completion is "the
// server props changed", and an error drops the scoring state without a refresh.
describe("ConvictionDiscoveryView — discovery completion clears the scoring state", () => {
  function unscoredElement(discoveryRan = false) {
    return (
      <ConvictionDiscoveryView
        campaignId="camp-1"
        campaignName="Sauna Box Q3"
        budgetTotal={30000}
        universe={legacyUniverse([{ ring: ring(), shows: [] }], false)}
        discoveryRan={discoveryRan}
      />
    );
  }

  it("renders results when discover succeeds and the refreshed props arrive", async () => {
    // A refresh that never resolves must not leave the scoring state up.
    mockRefresh.mockImplementation(() => new Promise(() => {}));
    const view = render(unscoredElement());

    expect(screen.getByTestId("discovering-state")).toBeInTheDocument();
    await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId("discovering-state")).toBeInTheDocument();

    view.rerender(
      <ConvictionDiscoveryView
        campaignId="camp-1"
        campaignName="Sauna Box Q3"
        budgetTotal={30000}
        universe={scoredConvictionUniverse()}
        tiered={tieredUniverse({ test: [tieredShow()] })}
        discoveryRan={true}
      />
    );

    expect(screen.queryByTestId("discovering-state")).not.toBeInTheDocument();
    expect(screen.getByText("The Recovery Lab")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Re-run discovery" })).toBeEnabled();
  });

  it("clears the scoring state when the refresh re-reads an empty run", async () => {
    mockRefresh.mockImplementation(() => new Promise(() => {}));
    const view = render(unscoredElement());
    await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(1));

    view.rerender(unscoredElement(true));

    expect(screen.queryByTestId("discovering-state")).not.toBeInTheDocument();
    expect(screen.getByText(/No shows cleared the bar/i)).toBeInTheDocument();
  });

  it("does not present a source failure as zero matches", async () => {
    global.fetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        errors: ["Podscan timed out"],
        kept_show_count: 0,
        scored_count: 0,
      }),
    })) as unknown as typeof fetch;

    render(unscoredElement());

    await waitFor(() =>
      expect(screen.getByText("Some sources didn't respond")).toBeInTheDocument()
    );
    expect(screen.queryByText(/No shows cleared the bar/i)).not.toBeInTheDocument();
    expect(screen.getByText(/did not finish reading its sources/i)).toBeInTheDocument();
    expect(mockRefresh).not.toHaveBeenCalled();
  });

  it("does not call a save failure a source outage", async () => {
    global.fetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        errors: ["Could not clear prior conviction scores — a re-run may duplicate rows."],
        kept_show_count: 0,
        scored_count: 0,
      }),
    })) as unknown as typeof fetch;

    render(unscoredElement());

    await waitFor(() =>
      expect(screen.getByText("Discovery could not finish saving")).toBeInTheDocument()
    );
    expect(screen.queryByText("Some sources didn't respond")).not.toBeInTheDocument();
    expect(screen.queryByText(/No shows cleared the bar/i)).not.toBeInTheDocument();
    expect(mockRefresh).not.toHaveBeenCalled();
  });

  it("does not file a kept-but-unsaved outage under the already-running title", async () => {
    mockRefresh.mockImplementation(() => Promise.resolve());
    global.fetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        errors: ["Podscan timed out"],
        kept_show_count: 3,
        scored_count: 0,
      }),
    })) as unknown as typeof fetch;

    const view = render(unscoredElement());
    await waitFor(() => expect(mockRefresh).toHaveBeenCalled());
    view.rerender(unscoredElement(true));

    expect(screen.getByText("Some sources didn't respond")).toBeInTheDocument();
    expect(screen.queryByText("Discovery is already running")).not.toBeInTheDocument();
    expect(screen.queryByText(/No shows cleared the bar/i)).not.toBeInTheDocument();
  });

  it("clears the scoring state when discover returns an error", async () => {
    global.fetch = vi.fn(async () => ({
      ok: false,
      status: 500,
      json: async () => ({ error: "Discovery couldn't finish. Try again." }),
    })) as unknown as typeof fetch;

    render(unscoredElement());

    await waitFor(() =>
      expect(screen.getByText("Discovery didn't complete")).toBeInTheDocument()
    );
    expect(screen.queryByTestId("discovering-state")).not.toBeInTheDocument();
    expect(
      screen.getByText("Discovery couldn't finish. Try again.")
    ).toBeInTheDocument();
    expect(mockRefresh).not.toHaveBeenCalled();
  });

  it("clears the scoring state when the discover request throws", async () => {
    global.fetch = vi.fn(async () => {
      throw new Error("offline");
    }) as unknown as typeof fetch;

    render(unscoredElement());

    await waitFor(() =>
      expect(
        screen.getByText("Network error reaching discovery. Try again.")
      ).toBeInTheDocument()
    );
    expect(screen.queryByTestId("discovering-state")).not.toBeInTheDocument();
    expect(screen.getByText("Discovery didn't complete")).toBeInTheDocument();
    expect(mockRefresh).not.toHaveBeenCalled();
  });
});

// ============================================================

describe("ConvictionDiscoveryView — concurrent fire guard", () => {
  it("two synchronous re-run clicks fire discovery only ONCE (in-flight latch)", () => {
    const fetchMock = vi.fn(() => new Promise(() => {}));
    global.fetch = fetchMock as unknown as typeof fetch;

    renderTiered({
      test: [tieredShow()],
    });

    const button = screen.getByRole("button", { name: /Re-run discovery/i });
    fireEvent.click(button);
    fireEvent.click(button);

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

// ---- Layer 5: override controls ----

describe("ConvictionDiscoveryView — Layer 5 override controls", () => {
  function fetchSpy() {
    const m = vi.fn(async () => ({ ok: true, json: async () => ({ ok: true }) }));
    global.fetch = m as unknown as typeof fetch;
    return m;
  }
  function lastBody(m: ReturnType<typeof vi.fn>, urlPart: string) {
    const calls = m.mock.calls as unknown[][];
    const call = calls.find((c) => String(c[0]).includes(urlPart));
    return call ? JSON.parse((call[1] as RequestInit).body as string) : null;
  }

  it("spot-count selector POSTs campaign_spot_count and refreshes", async () => {
    const m = fetchSpy();
    renderTiered({ test: [tieredShow()] });
    fireEvent.click(screen.getByRole("button", { name: "1 spot" }));
    await waitFor(() =>
      expect(lastBody(m, "/portfolio-overrides")).toEqual({
        kind: "campaign_spot_count",
        spotCount: 1,
      })
    );
    await waitFor(() => expect(mockRefresh).toHaveBeenCalled());
  });

  it("placement selector POSTs campaign_placement", async () => {
    const m = fetchSpy();
    renderTiered({ test: [tieredShow()] });
    fireEvent.click(screen.getByRole("button", { name: "Post-roll" }));
    await waitFor(() =>
      expect(lastBody(m, "/portfolio-overrides")).toEqual({
        kind: "campaign_placement",
        placement: "postroll",
      })
    );
  });

  it("reset appears only when an override is active and POSTs reset", async () => {
    const m = fetchSpy();
    // Seed a non-default spot count → reset visible immediately.
    renderTiered({ test: [tieredShow()] }, { testSpotCount: 1 });
    fireEvent.click(screen.getByRole("button", { name: "Reset to defaults" }));
    await waitFor(() =>
      expect(lastBody(m, "/portfolio-overrides")).toEqual({ kind: "reset" })
    );
  });

  it("does not show the reset control at defaults", () => {
    fetchSpy();
    renderTiered({ test: [tieredShow()] });
    expect(
      screen.queryByRole("button", { name: "Reset to defaults" })
    ).not.toBeInTheDocument();
  });

  it("per-show CPM edit POSTs show_cpm in dollars", async () => {
    const m = fetchSpy();
    renderTiered({ test: [tieredShow({ showId: "show-1", cpmUsedCents: 2200 })] });
    fireEvent.click(screen.getByTestId("show-cpm-edit"));
    const input = screen.getByTestId("show-cpm-input");
    fireEvent.change(input, { target: { value: "30" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() =>
      expect(lastBody(m, "/portfolio-overrides")).toEqual({
        kind: "show_cpm",
        showId: "show-1",
        cpmDollars: 30,
      })
    );
  });

  it("per-show placement select POSTs show_placement", async () => {
    const m = fetchSpy();
    renderTiered({ test: [tieredShow({ showId: "show-1" })] });
    fireEvent.change(screen.getByTestId("show-placement-select"), {
      target: { value: "preroll" },
    });
    await waitFor(() =>
      expect(lastBody(m, "/portfolio-overrides")).toEqual({
        kind: "show_placement",
        showId: "show-1",
        placement: "preroll",
      })
    );
  });

  it("hides per-show override controls for a flat-fee (untrusted-cost) show", () => {
    fetchSpy();
    renderTiered({ test: [tieredShow({ costBasis: "flat_fee" })] });
    expect(screen.queryByTestId("show-override-controls")).not.toBeInTheDocument();
  });

  it("editing a CPM does not toggle the card's test selection", async () => {
    const m = fetchSpy();
    renderTiered({ test: [tieredShow({ showId: "show-1", cpmUsedCents: 2200 })] });
    // Click the edit affordance — must NOT bubble to the label checkbox.
    fireEvent.click(screen.getByTestId("show-cpm-edit"));
    // No selection persist fired (only the override path will, after commit).
    const calls = m.mock.calls as unknown[][];
    expect(calls.some((c) => String(c[0]).includes("/selections"))).toBe(false);
  });
});

describe("ConvictionDiscoveryView — paper/ink chrome", () => {
  it("renders scored test, scale, and bench in paper and ink", async () => {
    renderTiered(
      {
        test: [tieredShow({ showId: "t1", show: show({ id: "t1", name: "Test Show" }) })],
        scale: [
          tieredShow({
            showId: "s1",
            tier: "scale",
            show: show({ id: "s1", name: "Scale Show" }),
          }),
        ],
        bench: [
          tieredShow({
            showId: "b1",
            tier: "dropped",
            band: "speculative",
            show: show({ id: "b1", name: "Bench Show" }),
          }),
        ],
      },
      { selectedShowIds: ["t1"] }
    );

    expect(screen.getByText("For brands")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Sauna Box Q3" })).toBeInTheDocument();
    const budgetLine = screen.getByText("$30K test budget").parentElement;
    expect(budgetLine?.className).toContain("text-[var(--ts-ink-muted-on-paper)]");

    for (const id of ["tier-test", "tier-scale", "tier-bench"]) {
      const section = screen.getByTestId(id);
      expect(section.className).toContain("border-[var(--ts-hairline-on-paper)]");
      expect(section.className).toContain("bg-[var(--ts-paper)]");
      expect(section).toHaveStyle({ borderRadius: "var(--ts-radius)" });
      expect(section.className).not.toMatch(/--brand-/);
    }

    const selected = screen.getByTestId("test-show-card");
    expect(selected.className).toContain("bg-[var(--ts-band-brands)]");
    expect(selected.className).not.toMatch(/--brand-blue/);

    const checkbox = screen.getByRole("checkbox", { name: /Add Test Show to the test/i });
    expect(checkbox.className).toContain("accent-[var(--ts-accent)]");

    const cta = screen.getByRole("button", { name: /media plan/i });
    expect(cta.className).toContain("bg-[var(--ts-accent)]");
    expect(cta.className).toContain("text-[var(--ts-accent-foreground)]");
    expect(cta).toHaveStyle({ borderRadius: "var(--ts-radius)" });
    expect(cta.className).not.toMatch(/--brand-/);

    await userEvent.click(screen.getByRole("button", { name: /Other matches \(1\)/ }));
    expect(screen.getByTestId("bench-show-card").className).not.toMatch(/--brand-/);
    expect(document.body.innerHTML).not.toMatch(/--brand-/);
  });

  it("pulses muted ink for an empty run and for discovery that has not run", async () => {
    const { unmount } = renderView({
      universe: legacyUniverse([{ ring: ring(), shows: [] }], false),
      discoveryRan: true,
    });

    expect(screen.getByText("For brands")).toBeInTheDocument();
    const emptyBody = screen.getByText(/found no shows at medium conviction/i);
    expect(emptyBody.className).toContain("animate-pulse");
    expect(emptyBody.className).toContain("text-[var(--ts-ink-muted-on-paper)]");
    const retry = screen.getByRole("button", { name: /Re-run discovery/i });
    expect(retry.className).toContain("bg-[var(--ts-accent)]");
    expect(retry.className).toContain("text-[var(--ts-accent-foreground)]");
    expect(retry).toHaveStyle({ borderRadius: "var(--ts-radius)" });
    expect(global.fetch).not.toHaveBeenCalled();
    unmount();

    renderView({
      universe: legacyUniverse([{ ring: ring(), shows: [] }], false),
      discoveryRan: false,
    });
    const state = screen.getByTestId("discovering-state");
    expect(state.innerHTML).not.toMatch(/animate-spin/);
    expect(state.innerHTML).not.toMatch(/--brand-/);
    const copy = screen.getByText(/Reasoning across 1 ring/);
    expect(copy.className).toContain("animate-pulse");
    expect(copy.className).toContain("text-[var(--ts-ink-muted-on-paper)]");
    await waitFor(() => expect(global.fetch).toHaveBeenCalledTimes(1));
  });

  it("keeps founder notes admin-only and restyles that chrome", () => {
    const note: FounderAnnotationRow = {
      id: "note-1",
      show_id: "t1",
      author_id: "admin-1",
      created_at: "2026-06-01T00:00:00Z",
      note: "Host actually uses the product.",
      tags: ["host-fit"],
    };
    const tiered = tieredUniverse({
      test: [tieredShow({ showId: "t1", show: show({ id: "t1", name: "Test Show" }) })],
    });

    const { unmount } = render(
      <ConvictionDiscoveryView
        campaignId="camp-1"
        campaignName="Sauna Box Q3"
        budgetTotal={30000}
        universe={scoredConvictionUniverse()}
        tiered={tiered}
        discoveryRan={true}
        isAdmin={false}
        annotationsByShow={{ t1: [note] }}
      />
    );
    expect(screen.queryByTestId("founder-annotations")).not.toBeInTheDocument();
    unmount();

    render(
      <ConvictionDiscoveryView
        campaignId="camp-1"
        campaignName="Sauna Box Q3"
        budgetTotal={30000}
        universe={scoredConvictionUniverse()}
        tiered={tiered}
        discoveryRan={true}
        isAdmin={true}
        annotationsByShow={{ t1: [note] }}
      />
    );
    const block = screen.getByTestId("founder-annotations");
    expect(block.className).toContain("border-[var(--ts-hairline-on-paper)]");
    expect(block.className).not.toMatch(/--brand-/);
    expect(screen.getByText("Founder notes").className).toContain("text-[var(--ts-accent-text)]");
    expect(screen.getByRole("button", { name: "+ Add note" }).className).toContain(
      "text-[var(--ts-accent-text)]"
    );
  });
});

describe("ConvictionDiscoveryView — market signals", () => {
  const why = "Why this signal matters to a buyer.";

  function lines(): MarketSignal[] {
    return [
      { id: "advertisers", label: "Similar advertisers", value: "LMNT", known: true, why },
      {
        id: "competitor_saturation",
        label: "Competitor saturation",
        value: "1 of 1 named competitors appear: LMNT",
        known: true,
        why,
      },
      { id: "ad_load", label: "Ad load", value: "unknown", known: false, why },
      { id: "pricing", label: "CPM / spend", value: "unknown", known: false, why },
      { id: "renewal", label: "Renewal", value: "Annual on file: LMNT", known: true, why },
    ];
  }

  it("prints each signal and its reason, and still lets the show be selected", async () => {
    renderTiered(
      { test: [tieredShow()] },
      { marketSignalsByShow: { "show-1": lines() } }
    );
    const card = screen.getByTestId("test-show-card");
    expect(within(card).getByTestId("market-signal-advertisers-value")).toHaveTextContent("LMNT");
    expect(within(card).getByTestId("market-signal-ad_load-value")).toHaveTextContent("unknown");
    expect(within(card).getByTestId("market-signal-renewal-value")).toHaveTextContent(
      "Annual on file: LMNT"
    );
    expect(within(card).getAllByText(why)).toHaveLength(5);
    const box = within(card).getByRole("checkbox");
    expect(box).toBeEnabled();
    await userEvent.click(box);
    expect(box).toBeChecked();
    expect(screen.getAllByTestId("test-show-card")).toHaveLength(1);
  });

  it("does not treat a banded discovery CPM as a recorded rate", () => {
    renderTiered({
      test: [
        tieredShow({
          cpmUsedCents: 2200,
          isEstimate: true,
          costBasis: "derived",
        }),
      ],
    });
    expect(screen.getByTestId("market-signal-pricing-value")).toHaveTextContent("unknown");
    expect(screen.getByTestId("market-signal-ad_load-value")).toHaveTextContent("unknown");
  });

  it("shows the same notes on scale and bench cards", async () => {
    renderTiered({
      test: [],
      scale: [
        tieredShow({
          showId: "s1",
          tier: "scale",
          show: show({ id: "s1", name: "Scale Show", current_sponsors: ["AG1"] }),
        }),
      ],
      bench: [
        tieredShow({
          showId: "b1",
          tier: "dropped",
          band: "speculative",
          show: show({ id: "b1", name: "Bench Show" }),
        }),
      ],
    });
    const scale = screen.getByTestId("scale-show-card");
    expect(within(scale).getByTestId("market-signal-advertisers-value")).toHaveTextContent("AG1");
    expect(within(scale).getByRole("checkbox")).toBeEnabled();
    await userEvent.click(screen.getByRole("button", { name: /Other matches/i }));
    expect(
      within(screen.getByTestId("bench-show-card")).getByTestId("market-signal-advertisers-value")
    ).toHaveTextContent("unknown");
  });
});
