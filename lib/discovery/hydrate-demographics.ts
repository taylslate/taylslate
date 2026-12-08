// ============================================================
// PRE-SCORING DEMOGRAPHICS HYDRATION
//
// Conviction scoring runs on in-memory candidates before persistence.
// This step fills nothing from a live fetch:
//
//   1. One batched slug lookup copies podscan_id onto a candidate that
//      lacks one, and stamps ownership. Stored demographics and sponsor
//      lists are not read back onto the candidate.
//
// There is no demographics fetch. Unhydrated candidates score audience fit
// neutral degraded. fromApi stays 0. Fail-soft: errors are collected, never
// thrown.
// ============================================================

import type { Show, ShowDemographics } from "@/lib/data/types";
import { generateSlug, getShowsBySlugs } from "@/lib/data/queries";
import {
  geographyForIdentity,
  getVerifiedAudienceGeography,
  type ShowGeoIdentity,
  type VerifiedGeography,
} from "@/lib/shows/apply-geography";
import {
  hasAudienceGeography,
  mergeGeographyIntoDemographics,
} from "@/lib/shows/media-kit-geo";
import { stampRankingOwnership, type RankingOwnershipStored } from "@/lib/ownership/persist";

// ---- Injected dependencies (default to the real implementations) ----

export interface HydrateDemographicsDeps {
  /** Batched stored-show lookup keyed on the createShow slug identity. */
  lookupBySlugs: (slugs: string[]) => Promise<Array<Show & { slug: string }>>;
  /**
   * Media-kit country shares from show_profiles that showEditGrantIds
   * allows. A deal profile id alone is not a tie. Omitted means skip.
   * A shared name or show_profiles.podscan_id is not a tie. The podscanId
   * on the identity is the catalog shows.podscan_id, used for the Podscan
   * demographics fetch, and is not a profile join. Fills country keys the
   * candidate doesn't already have.
   */
  lookupGeography?: (identities: ShowGeoIdentity[]) => Promise<VerifiedGeography[]>;
  /**
   * Copy ownership onto candidates before scoring. Tests stub this.
   * The default applies the claim rule and does not write the database.
   */
  stampOwnership: (
    pairs: Array<{ candidate: Show; stored: RankingOwnershipStored }>
  ) => Promise<void>;
}

const defaultDeps: HydrateDemographicsDeps = {
  lookupBySlugs: getShowsBySlugs,
  lookupGeography: getVerifiedAudienceGeography,
  stampOwnership: stampRankingOwnership,
};

export interface HydrateDemographicsResult {
  /** Candidates hydrated from stored shows rows (no API spend). */
  fromDb: number;
  /** Candidates hydrated from a live Podscan demographics fetch. */
  fromApi: number;
  /** Candidates still without demographics after both passes. */
  skipped: number;
  /** Candidates whose current_sponsors were copied from stored rows
   *  (DB-only — sponsors have no API pass; the backfill script covers the
   *  catalog). Display/prompt data, never a scoring input. */
  sponsorsFromDb: number;
  errors: string[];
}

/** `{}` (the discovered-show default) counts as empty. */
export function hasDemographics(d: ShowDemographics | undefined | null): boolean {
  return !!d && Object.keys(d).length > 0;
}

/** Catalog `shows.id`. Discovery ids (`discovered-podscan-…`) are not ties. */
const CATALOG_SHOW_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function catalogShowId(id: string | undefined): string | undefined {
  return id && CATALOG_SHOW_ID.test(id) ? id : undefined;
}

/**
 * Fill candidate demographics in place (mirrors fillPurchasePower's
 * mutate-in-place contract). Never throws.
 */
export async function hydrateCandidateDemographics(
  candidates: Show[],
  deps: HydrateDemographicsDeps = defaultDeps
): Promise<HydrateDemographicsResult> {
  const result: HydrateDemographicsResult = {
    fromDb: 0,
    fromApi: 0,
    skipped: 0,
    sponsorsFromDb: 0,
    errors: [],
  };
  if (candidates.length === 0) return result;

  // ---- Pass 1: DB-first, one batched query ----
  const slugOf = new Map<Show, string>();
  for (const c of candidates) slugOf.set(c, generateSlug(c.name));

  let rows: Array<Show & { slug: string }> = [];
  try {
    rows = await deps.lookupBySlugs([...new Set(slugOf.values())]);
  } catch (err) {
    result.errors.push(
      `Demographics DB lookup failed (${errMsg(err)}) — API-only hydration this run.`
    );
  }
  const rowBySlug = new Map(rows.map((r) => [r.slug, r]));
  const ownershipPairs: Array<{ candidate: Show; stored: Show & { slug: string } }> = [];

  for (const c of candidates) {
    const row = rowBySlug.get(slugOf.get(c)!);
    if (!row) continue;
    ownershipPairs.push({ candidate: c, stored: row });
    if (!c.podscan_id && row.podscan_id) c.podscan_id = row.podscan_id;
    // Stored demographics and current_sponsors are Podscan copies. Scoring
    // uses a live fetch below. fromDb and sponsorsFromDb stay 0.
  }

  await deps.stampOwnership(
    ownershipPairs.map(({ candidate, stored }) => ({
      candidate,
      stored: {
        id: stored.id,
        ownership_status: stored.ownership_status,
        contact_email: stored.contact?.email,
        data_sources: stored.data_sources,
        slug: stored.slug,
        podscan_id: stored.podscan_id,
      },
    }))
  );

  if (deps.lookupGeography) {
    try {
      const identityOf = new Map<Show, ShowGeoIdentity>();
      for (const candidate of candidates) {
        // The catalog id is the candidate's own id when this show is already
        // a shows row. A slug from the name is not a tie.
        identityOf.set(candidate, {
          showId: catalogShowId(candidate.id),
          podscanId: candidate.podscan_id || undefined,
          contactEmail: candidate.contact?.email || undefined,
          dataSources: candidate.data_sources,
        });
      }
      const geoRows = await deps.lookupGeography([...identityOf.values()]);
      for (const candidate of candidates) {
        const geography = geographyForIdentity(identityOf.get(candidate)!, geoRows);
        if (!hasAudienceGeography(geography)) continue;
        // onlyMissing: a share already on the show (DB or an earlier kit
        // write) wins over the profile copy.
        candidate.demographics = mergeGeographyIntoDemographics(
          candidate.demographics,
          geography,
          { onlyMissing: true }
        );
      }
    } catch (err) {
      result.errors.push(
        `Audience geography lookup failed (${errMsg(err)}) — scoring without media-kit country shares.`
      );
    }
  }

  result.skipped = candidates.filter(
    (c) => !hasDemographics(c.demographics)
  ).length;
  return result;
}

function errMsg(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
