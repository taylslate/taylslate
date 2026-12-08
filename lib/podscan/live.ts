// Audience helpers for shows that already carry a stored number.
// There is no live fetch. Unknown stays null.

export interface AudienceShow {
  id?: string | null;
  audience_size?: number | null;
  platform?: string | null;
  podscan_id?: string | null;
  is_claimed?: boolean | null;
  ownership_status?: string | null;
  data_sources?: string[] | null;
  min_buy?: number | null;
}

/** Kept so callers that used to clear the in-memory audience cache still compile. The cache is gone. */
export function clearLivePodscanCache(): void {}

export function positiveCount(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : null;
}

const CLAIMED_SOURCES = new Set([
  "onboarding",
  "agent_import",
  "show",
  "manual",
  "seed",
  "roster",
]);

const PODSCAN_SOURCES = new Set(["podscan", "discovery", "direct_search"]);

/**
 * A number the show or its operator entered. A Podscan copy sitting in
 * audience_size does not count: that column is mixed until a cleanup runs.
 */
export function claimedAudienceSize(show: AudienceShow): number | null {
  const size = positiveCount(show.audience_size);
  if (size == null) return null;
  if (show.ownership_status === "claimed" || show.ownership_status === "verified") {
    return size;
  }
  if (show.is_claimed === true) return size;
  if (typeof show.min_buy === "number" && Number.isFinite(show.min_buy) && show.min_buy > 0) {
    return size;
  }
  const sources = show.data_sources ?? [];
  if (sources.some((source) => CLAIMED_SOURCES.has(source))) return size;
  return null;
}

/**
 * A measurement we store from a source other than Podscan (YouTube, or a
 * row that was never filled from Podscan).
 */
export function ownedNonPodscanAudience(show: AudienceShow): number | null {
  if (claimedAudienceSize(show) != null) return null;
  const size = positiveCount(show.audience_size);
  if (size == null) return null;
  if (show.platform === "youtube") return size;
  if (show.podscan_id) return null;
  const sources = show.data_sources ?? [];
  if (sources.some((source) => PODSCAN_SOURCES.has(source))) return null;
  return size;
}

/**
 * Claimed or self-reported, then a caller-supplied live number, then a
 * non-Podscan measurement, else unknown. resolveAudienceSize does not
 * supply a live number.
 */
export function selectAudience(input: {
  claimed: number | null;
  live: number | null;
  owned: number | null;
}): number | null {
  return (
    positiveCount(input.claimed) ??
    positiveCount(input.live) ??
    positiveCount(input.owned)
  );
}

export function isPodscanPayloadShow(show: AudienceShow): boolean {
  if (show.platform === "youtube") return false;
  const sources = show.data_sources ?? [];
  // The show (or an import of the show's own sheet) supplied these fields.
  if (sources.some((source) => CLAIMED_SOURCES.has(source))) return false;
  if (show.podscan_id) return true;
  if (typeof show.id === "string" && show.id.startsWith("discovered-podscan-")) return true;
  return sources.some((source) => PODSCAN_SOURCES.has(source));
}

/**
 * Audience used for scoring and pricing. Does not change the pricing
 * formula. Unknown stays null so callers do not invent a download count.
 * Order: claimed, then a stored non-Podscan measurement, else null.
 */
export async function resolveAudienceSize(show: AudienceShow): Promise<number | null> {
  const claimed = claimedAudienceSize(show);
  if (claimed != null) return claimed;
  const owned = ownedNonPodscanAudience(show);
  if (owned != null) return owned;
  return null;
}
