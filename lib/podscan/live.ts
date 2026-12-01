// Live Podscan reads. Process memory only. Nothing here is written to
// Postgres or any other store. Callers that need a Podscan field at
// request time use this module. A miss, a timeout, or an empty payload
// is unknown: null, never a made-up number.

import { getPodscanClientSafe } from "./client";

/** Podscan terms allow a limited cache. This one never exceeds a day. */
export const PODSCAN_LIVE_TTL_MS = 24 * 60 * 60 * 1000;
/** Bound so a long-lived process cannot grow the map without limit. */
export const PODSCAN_LIVE_CACHE_MAX = 400;

const LIVE_GET = { cache: "no-store" as const, retries: 1 };

export interface LivePodscanShow {
  podscanId: string;
  audienceSize: number | null;
  description: string | null;
  categories: string[];
  imageUrl: string | null;
  rssUrl: string | null;
  episodeCount: number | null;
  reachScore: number | null;
  publisherName: string | null;
  /** Raw demographics payload. Transient. Do not persist. */
  demographics: unknown | null;
  sponsors: string[];
  listenerCount: number | null;
}

interface CacheEntry {
  value: LivePodscanShow;
  at: number;
  /** True after a detail fetch. A search prime is audience-only. */
  complete: boolean;
}

const cache = new Map<string, CacheEntry>();

export function clearLivePodscanCache(): void {
  cache.clear();
}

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
 * Claimed or self-reported, then a live Podscan value, then a non-Podscan
 * measurement we already store, else unknown.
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

function blank(podscanId: string): LivePodscanShow {
  return {
    podscanId,
    audienceSize: null,
    description: null,
    categories: [],
    imageUrl: null,
    rssUrl: null,
    episodeCount: null,
    reachScore: null,
    publisherName: null,
    demographics: null,
    sponsors: [],
    listenerCount: null,
  };
}

function readEntry(id: string): CacheEntry | null {
  const entry = cache.get(id);
  if (!entry) return null;
  if (Date.now() - entry.at > PODSCAN_LIVE_TTL_MS) {
    cache.delete(id);
    return null;
  }
  return entry;
}

function writeEntry(id: string, value: LivePodscanShow, complete: boolean): void {
  cache.delete(id);
  cache.set(id, { value, at: Date.now(), complete });
  while (cache.size > PODSCAN_LIVE_CACHE_MAX) {
    const oldest = cache.keys().next().value;
    if (oldest == null) break;
    cache.delete(oldest);
  }
}

function validPodscanId(id: string): boolean {
  return /^[A-Za-z0-9_-]{1,128}$/.test(id);
}

/** Remember an audience we just received on a live search hit. Not a full record. */
export function rememberLiveAudience(podscanId: string, audienceSize: number | null): void {
  if (!validPodscanId(podscanId)) return;
  const size = positiveCount(audienceSize);
  if (size == null) return;
  const existing = readEntry(podscanId);
  if (existing?.complete) return;
  writeEntry(
    podscanId,
    { ...(existing?.value ?? blank(podscanId)), podscanId, audienceSize: size },
    false
  );
}

export function peekLiveAudience(podscanId: string): number | null {
  if (!validPodscanId(podscanId)) return null;
  return readEntry(podscanId)?.value.audienceSize ?? null;
}

function audienceFromReach(reach: unknown): number | null {
  if (typeof reach === "number") return positiveCount(reach);
  if (!reach || typeof reach !== "object") return null;
  return positiveCount((reach as { audience_size?: unknown }).audience_size);
}

function categoriesFrom(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    if (typeof item === "string" && item.trim()) {
      out.push(item.trim());
      continue;
    }
    if (item && typeof item === "object" && "category_name" in item) {
      const name = (item as { category_name?: unknown }).category_name;
      if (typeof name === "string" && name.trim()) out.push(name.trim());
    }
  }
  return out;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object") return null;
  return value as Record<string, unknown>;
}

function podcastRecord(body: unknown): Record<string, unknown> | null {
  const direct = asRecord(body);
  if (!direct) return null;
  if (typeof direct.podcast_id === "string") return direct;
  return asRecord(direct.podcast);
}

function sponsorNames(body: unknown): string[] {
  const record = asRecord(body);
  const list = record?.sponsors;
  if (!Array.isArray(list)) return [];
  const names: string[] = [];
  for (const item of list) {
    const row = asRecord(item);
    const name = row?.name;
    if (typeof name === "string" && name.trim()) names.push(name.trim());
  }
  return names;
}

function textOrNull(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

async function fetchLive(podscanId: string): Promise<LivePodscanShow | null> {
  const client = getPodscanClientSafe();
  if (!client) return null;
  let podcastBody: unknown;
  try {
    podcastBody = await client.get<unknown>(`/podcasts/${podscanId}`, undefined, LIVE_GET);
  } catch (err) {
    console.warn(
      "[podscan-live] podcast lookup failed:",
      err instanceof Error ? err.name : "error"
    );
    return null;
  }
  const podcast = podcastRecord(podcastBody);
  if (!podcast) return null;

  const [demographics, analysis] = await Promise.all([
    client
      .get<unknown>(`/podcasts/${podscanId}/demographics`, undefined, LIVE_GET)
      .catch(() => null),
    client
      .get<unknown>(`/podcasts/${podscanId}/analysis`, undefined, LIVE_GET)
      .catch(() => null),
  ]);

  const engagement = asRecord(podcast.listener_engagement);
  return {
    podscanId,
    audienceSize: audienceFromReach(podcast.reach),
    description: textOrNull(podcast.podcast_description),
    categories: categoriesFrom(podcast.podcast_categories),
    imageUrl: textOrNull(podcast.podcast_image_url),
    rssUrl: textOrNull(podcast.rss_url),
    episodeCount: positiveCount(podcast.episode_count),
    reachScore: positiveCount(podcast.podcast_reach_score),
    publisherName: textOrNull(podcast.publisher_name),
    demographics: demographics ?? null,
    sponsors: sponsorNames(analysis),
    listenerCount: positiveCount(engagement?.total_listeners),
  };
}

/**
 * Live Podscan fields for one podcast id. Cached in this process for at
 * most 24 hours. Returns null when Podscan is unavailable or has no row.
 * Never throws.
 */
export async function getLivePodscanShow(
  podscanId: string
): Promise<LivePodscanShow | null> {
  if (!validPodscanId(podscanId)) return null;
  const hit = readEntry(podscanId);
  if (hit?.complete) return hit.value;
  try {
    const fetched = await fetchLive(podscanId);
    if (!fetched) return hit?.value ?? null;
    writeEntry(podscanId, fetched, true);
    return fetched;
  } catch (err) {
    console.warn(
      "[podscan-live] lookup failed:",
      err instanceof Error ? err.name : "error"
    );
    return hit?.value ?? null;
  }
}

/**
 * Audience used for scoring and pricing. Does not change the pricing
 * formula. Unknown stays null so callers do not invent a download count.
 */
export async function resolveAudienceSize(show: AudienceShow): Promise<number | null> {
  const claimed = claimedAudienceSize(show);
  if (claimed != null) return claimed;
  const owned = ownedNonPodscanAudience(show);
  if (owned != null) return owned;
  const podscanId = show.podscan_id?.trim() ?? "";
  if (!validPodscanId(podscanId)) return null;
  const peeked = peekLiveAudience(podscanId);
  if (peeked != null) return peeked;
  const live = await getLivePodscanShow(podscanId);
  return live?.audienceSize ?? null;
}
