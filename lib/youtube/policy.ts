// YouTube API Services Developer Policies (updated 2026-11-06).
// III.E.4.d allows only limited Non-Authorized Data, and not as a
// standing library. III.E.4.h forbids derived metrics. III.E.2 forbids
// aggregating API Data across channels that do not share a content owner.
// The bulk category pull stays in the repo and does not run unless
// YOUTUBE_BULK_DISCOVERY is exactly "1" or "true".

export const YOUTUBE_BULK_DISCOVERY_ENV = "YOUTUBE_BULK_DISCOVERY";
export const YOUTUBE_EMAIL_CAPTURE_ENV = "YOUTUBE_EMAIL_CAPTURE";

export const LIVE_CACHE_MAX_MS = 24 * 60 * 60 * 1000;
export const AUTH_REVERIFY_MS = 30 * 24 * 60 * 60 * 1000;
export const REVOCATION_DELETE_MS = 7 * 24 * 60 * 60 * 1000;

/** III.E.4.h disclosure when a Taylslate signal sits next to API Data. */
export const OWN_SIGNAL_DISCLOSURE =
  "Taylslate notes shown with these counts are not from YouTube. They are part of Taylslate.";

export const NON_AUTHORIZED_STAT_KEYS = [
  "subscriber_count",
  "video_count",
  "total_view_count",
  "avg_recent_views",
  "avg_views_method",
] as const;

type StatKey = (typeof NON_AUTHORIZED_STAT_KEYS)[number];

export interface ChannelStatFields {
  subscriber_count: number | null;
  video_count: number | null;
  total_view_count: number | null;
  avg_recent_views: number | null;
  avg_views_method: "recent" | "estimated" | null;
  topic_categories: string[];
  keywords: string[];
  niche_tags: string[];
  niche_tags_version: number;
  tagged_at: string | null;
  stats_refreshed_at: string;
}

function retainsNonAuthorizedData(row: ChannelStatFields): boolean {
  if (row.subscriber_count != null) return true;
  if (row.video_count != null) return true;
  if (row.total_view_count != null) return true;
  if (row.avg_recent_views != null) return true;
  if (row.avg_views_method != null) return true;
  if (row.topic_categories.length > 0) return true;
  if (row.keywords.length > 0) return true;
  if (row.niche_tags.length > 0) return true;
  return false;
}

function enabled(raw: string | undefined): boolean {
  return raw === "1" || raw === "true";
}

export function bulkDiscoveryEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return enabled(env[YOUTUBE_BULK_DISCOVERY_ENV]);
}

export function emailCaptureEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return enabled(env[YOUTUBE_EMAIL_CAPTURE_ENV]);
}

export function clampLiveTtl(ttlMs: number | undefined): number {
  if (ttlMs == null || !Number.isFinite(ttlMs) || ttlMs <= 0) return LIVE_CACHE_MAX_MS;
  return Math.min(Math.floor(ttlMs), LIVE_CACHE_MAX_MS);
}

/**
 * A write for a channel with no active youtube_oauth_connections row.
 * New rows do not receive API statistics or API-text tags.
 * An existing row keeps the statistic and tag values already stored.
 * This job does not clear them. Chris names that cleanup separately.
 * stats_refreshed_at stays put while those old values remain. It moves
 * only when the row has no Non-Authorized stats or tags left.
 */
export function holdNonAuthorizedChannel<T extends ChannelStatFields>(next: T, existing: T | null): T {
  const kept: Pick<T, StatKey | "topic_categories" | "keywords" | "niche_tags" | "niche_tags_version" | "tagged_at" | "stats_refreshed_at"> =
    existing
      ? {
          subscriber_count: existing.subscriber_count,
          video_count: existing.video_count,
          total_view_count: existing.total_view_count,
          avg_recent_views: existing.avg_recent_views,
          avg_views_method: existing.avg_views_method,
          topic_categories: [...existing.topic_categories],
          keywords: [...existing.keywords],
          niche_tags: [...existing.niche_tags],
          niche_tags_version: existing.niche_tags_version,
          tagged_at: existing.tagged_at,
          stats_refreshed_at: retainsNonAuthorizedData(existing)
            ? existing.stats_refreshed_at
            : next.stats_refreshed_at,
        }
      : {
          subscriber_count: null,
          video_count: null,
          total_view_count: null,
          avg_recent_views: null,
          avg_views_method: null,
          topic_categories: [],
          keywords: [],
          niche_tags: [],
          niche_tags_version: 0,
          tagged_at: null,
          stats_refreshed_at: next.stats_refreshed_at,
        };
  return { ...next, ...kept };
}

export function needsReverify(lastVerifiedAt: string | null | undefined, now: Date): boolean {
  if (!lastVerifiedAt) return true;
  const at = Date.parse(lastVerifiedAt);
  if (!Number.isFinite(at)) return true;
  return now.getTime() - at >= AUTH_REVERIFY_MS;
}

export function revocationDue(revokedAt: string | null | undefined, now: Date): boolean {
  if (!revokedAt) return false;
  const at = Date.parse(revokedAt);
  if (!Number.isFinite(at)) return false;
  return now.getTime() - at >= REVOCATION_DELETE_MS;
}
