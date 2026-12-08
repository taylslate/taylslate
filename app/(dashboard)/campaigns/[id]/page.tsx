import { getAuthenticatedUser, getCampaignById } from "@/lib/data/queries";
import {
  getLatestCampaignPatternForCampaign,
  getConvictionUniverse,
  getFounderAnnotationsForShows,
  type ConvictionUniverse,
} from "@/lib/data/reasoning-log";
import { isInternalAdmin } from "@/lib/auth/admin";
import { listEventsForEntity } from "@/lib/data/events";
import {
  getTieredUniverse,
  type TieredUniverse,
} from "@/lib/discovery/tiered-universe";
import { isBriefV2, type FounderAnnotationRow } from "@/lib/data/types";
import { readMarketSignalContext, type MarketSignal } from "@/lib/discovery/market-signals";
import {
  loadMarketSignalsForShows,
  showRefFromTiered,
} from "@/lib/discovery/load-market-signals";
import { notFound } from "next/navigation";
import CampaignDetail from "./campaign-detail";
import DiscoveryList from "./discovery-list";
import ConvictionDiscoveryView from "./conviction-discovery-view";
import { listPublishedSurfacesForViewer } from "@/lib/data/show-surfaces";
import { audienceForViewer } from "@/lib/shows/audience-visibility";
import { verifiedShowIds } from "@/lib/shows/verified-flag";
import {
  contactVisibleShowIds,
  redactCampaignContacts,
  redactConvictionUniverse,
  redactTieredUniverse,
} from "@/lib/relay/contact-visibility";

function discoveryShowIds(universe: ConvictionUniverse, tiered: TieredUniverse | undefined): string[] {
  const ids: string[] = [];
  for (const group of universe.groups) {
    for (const entry of group.shows) {
      if (entry.show?.id) ids.push(entry.show.id);
    }
  }
  if (!tiered) return ids;
  for (const row of [...tiered.test, ...tiered.scale, ...tiered.bench]) {
    if (row.showId) ids.push(row.showId);
    if (row.show?.id) ids.push(row.show.id);
  }
  return ids;
}

function hideTieredAudience(tiered: TieredUniverse): TieredUniverse {
  const hide = (rows: TieredUniverse["test"]) =>
    rows.map((row) =>
      row.show ? { ...row, show: audienceForViewer(row.show, "brand") } : row
    );
  return {
    ...tiered,
    test: hide(tiered.test),
    scale: hide(tiered.scale),
    bench: hide(tiered.bench),
  };
}

function hideUniverseAudience(universe: ConvictionUniverse): ConvictionUniverse {
  return {
    ...universe,
    groups: universe.groups.map((group) => ({
      ...group,
      shows: group.shows.map((entry) => ({
        ...entry,
        show: entry.show ? audienceForViewer(entry.show, "brand") : entry.show,
      })),
    })),
  };
}

function stampVerified(tiered: TieredUniverse, verified: ReadonlySet<string>): TieredUniverse {
  const stamp = (rows: TieredUniverse["test"]) =>
    rows.map((row) => ({ ...row, verified: verified.has(row.showId) }));
  return {
    ...tiered,
    test: stamp(tiered.test),
    scale: stamp(tiered.scale),
    bench: stamp(tiered.bench),
  };
}

export default async function CampaignDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const userPromise = getAuthenticatedUser();
  const campaign = await getCampaignById(id);
  if (!campaign) notFound();

  // Wave 14 Phase 2B/2C: a v2-brief (2A-interpreted) campaign ALWAYS renders the
  // conviction discovery view — the tiered (test/scale/bench) scored universe.
  // Checked BEFORE the legacy scored_shows branch on purpose: Phase 2C Layer 4
  // writes scored_shows as the media-plan handoff adapter, so a v2 campaign now
  // carries scored_shows once a plan is built — without this ordering it would
  // mis-route back to the legacy DiscoveryList and the brand could never return
  // to their conviction view. Legacy campaigns are never v2, so they still fall
  // through to the scored_shows branch unchanged.
  //
  // The view auto-fires discovery on first landing (rings confirmed, nothing
  // scored, discovery never run); discoveryRan distinguishes "never ran" from
  // "ran, kept nothing" so an empty result doesn't re-fire on every load.
  if (isBriefV2(campaign.brief)) {
    const pattern = await getLatestCampaignPatternForCampaign(id);
    let universe: ConvictionUniverse = { rings: [], groups: [], hasScores: false };
    let tiered: TieredUniverse | undefined;
    let discoveryRan = false;
    let user = null as Awaited<typeof userPromise>;
    if (pattern) {
      // Phase 2C Layer 3: load the per-ring 2B universe (current rendering) AND
      // the test/scale/bench partitions (the Layer 4 seam) in one pass.
      // The session lookup overlaps those reads; it was previously a later await.
      const [scored, tieredScored, events, authed] = await Promise.all([
        getConvictionUniverse(pattern.id),
        getTieredUniverse(pattern.id),
        listEventsForEntity("campaign", id),
        userPromise,
      ]);
      universe = scored;
      tiered = tieredScored;
      discoveryRan = events.some((e) => e.event_type === "conviction.scored");
      user = authed;
    } else {
      user = await userPromise;
    }

    // Phase 2D Layer 1: founder annotations are admin-only — gate the fetch on
    // the INTERNAL_ADMIN_EMAILS allowlist so a brand never loads them. Batched
    // across every rendered (test/scale/bench) show id in one round trip.
    const isAdmin = isInternalAdmin(user?.email);
    const tieredShows = tiered
      ? [...tiered.test, ...tiered.scale, ...tiered.bench]
      : [];
    const brief = isBriefV2(campaign.brief) ? campaign.brief : null;
    const signalContext = readMarketSignalContext({
      productAttributes: pattern?.product_attributes ?? null,
      productCategory: brief?.product?.category ?? null,
      exclusionsText: brief?.exclusions_text ?? null,
    });
    // Signals and annotations are independent reads. Neither one decides
    // which shows stay in the list.
    const showIds = Array.from(new Set(tieredShows.map((s) => s.showId)));
    const [annotationsByShow, marketSignalsByShow, verifiedIds] = await Promise.all([
      (async (): Promise<Record<string, FounderAnnotationRow[]>> => {
        if (!isAdmin || showIds.length === 0) return {};
        return getFounderAnnotationsForShows(showIds);
      })(),
      tieredShows.length > 0
        ? loadMarketSignalsForShows(tieredShows.map(showRefFromTiered), signalContext)
        : Promise.resolve({} as Record<string, MarketSignal[]>),
      verifiedShowIds(showIds),
    ]);
    if (tiered) tiered = stampVerified(tiered, verifiedIds);

    const surfaceIds = tiered
      ? [...tiered.test, ...tiered.scale, ...tiered.bench].map((show) => show.showId)
      : [];
    const surfacesByShowId = await listPublishedSurfacesForViewer(surfaceIds, user?.id ?? null);

    const visibleIds = isAdmin
      ? null
      : await contactVisibleShowIds(user?.id ?? "", discoveryShowIds(universe, tiered));
    const universeVisible = visibleIds ? redactConvictionUniverse(universe, visibleIds) : universe;
    const tieredVisible = tiered && visibleIds ? redactTieredUniverse(tiered, visibleIds) : tiered;
    const universeForClient = hideUniverseAudience(universeVisible);
    const tieredForClient = tieredVisible ? hideTieredAudience(tieredVisible) : tieredVisible;

    return (
      <ConvictionDiscoveryView
        campaignId={id}
        campaignName={campaign.name}
        budgetTotal={campaign.budget_total ?? null}
        universe={universeForClient}
        tiered={tieredForClient}
        discoveryRan={discoveryRan}
        selectedShowIds={campaign.selected_show_ids ?? []}
        testSpotCount={campaign.test_spot_count ?? null}
        testPlacement={campaign.test_placement ?? null}
        isAdmin={isAdmin}
        annotationsByShow={annotationsByShow}
        surfacesByShowId={surfacesByShowId}
        marketSignalsByShow={marketSignalsByShow}
      />
    );
  }

  const legacyUser = await userPromise;

  // Wave 6 (legacy): campaigns scored by the flat fit-score engine carry
  // scored_shows — render those via the original discovery list.
  const hasScoredShows =
    campaign.scored_shows &&
    Array.isArray(campaign.scored_shows) &&
    campaign.scored_shows.length > 0;
  if (hasScoredShows) {
    const surfacesByShowId = await listPublishedSurfacesForViewer(
      (campaign.scored_shows ?? []).map((show) => show.podcastId),
      legacyUser?.id ?? null
    );
    return (
      <DiscoveryList
        campaign={
          isInternalAdmin((await userPromise)?.email) ? campaign : redactCampaignContacts(campaign)
        }
        surfacesByShowId={surfacesByShowId}
      />
    );
  }

  // Legacy: campaigns generated via Claude still use the old detail view
  return (
    <CampaignDetail
      campaign={
        isInternalAdmin((await userPromise)?.email) ? campaign : redactCampaignContacts(campaign)
      }
    />
  );
}
