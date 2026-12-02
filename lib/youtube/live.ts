// On-demand channels.list for brand views and one outreach description.
// Counts stay as the API returned them. No average is computed here.
// The same call asks for snippet so country and description can filter
// discovery in memory. The cache is process memory only, and it never
// lives longer than 24 hours. Snippet fields are not written to Postgres.
// Units are committed on the existing daily ledger as job "refresh".
// The quota check allows pull, refresh, email_backfill, and aircheck_captions.
// A new job name would need a migration, which this change does not add.

import { YOUTUBE_CALL_TIMEOUT_MS, YOUTUBE_IDS_PER_CALL } from "@/lib/enrichment/youtube";
import { CHANNELS_LIST_UNITS } from "@/lib/youtube-library/store";
import { openLibraryQuota, pacificDay, type QuotaSpend } from "@/lib/youtube-library/quota";
import { getYoutubeLibraryStore, libraryConfigured } from "@/lib/youtube-library/store";
import { clampLiveTtl, LIVE_CACHE_MAX_MS } from "./policy";

const API_BASE = "https://www.googleapis.com/youtube/v3";
const CHANNEL_ID = /^UC[A-Za-z0-9_-]{22}$/;

export interface LiveChannelStats {
  channelId: string;
  subscriberCount: number | null;
  videoCount: number | null;
  viewCount: number | null;
  hiddenSubscriberCount: boolean;
  /**
   * snippet fields from the same channels.list call. Process memory only,
   * same 24 hour cap as the counts. Not written to Postgres.
   */
  country: string | null;
  defaultLanguage: string | null;
  title: string | null;
  description: string | null;
}

export interface LiveLookupMeta {
  units: number;
  cacheHits: number;
  quotaLimited: boolean;
}

interface CacheEntry {
  storedAt: number;
  stats: LiveChannelStats;
}

const cache = new Map<string, CacheEntry>();

export function clearLiveChannelCache(): void {
  cache.clear();
}

export function liveCacheSize(): number {
  return cache.size;
}

export interface LiveQuota {
  day: string;
  commit(units: number): Promise<{ accepted: number }>;
}

export interface LiveLookupOptions {
  now?: Date;
  clock?: () => number;
  ttlMs?: number;
  fetchImpl?: typeof fetch;
  apiKey?: string | null;
  quota?: LiveQuota | null;
  /** When omitted, the shared library ledger is used if it is configured. */
  skipQuota?: boolean;
}

function apiCount(value: unknown): number | null {
  if (typeof value === "number" && Number.isInteger(value) && value >= 0 && Number.isSafeInteger(value)) {
    return value;
  }
  if (typeof value === "string" && /^\d+$/.test(value)) {
    const parsed = Number(value);
    if (Number.isSafeInteger(parsed)) return parsed;
  }
  return null;
}

function chunkIds(ids: string[]): string[][] {
  const out: string[][] = [];
  for (let i = 0; i < ids.length; i += YOUTUBE_IDS_PER_CALL) {
    out.push(ids.slice(i, i + YOUTUBE_IDS_PER_CALL));
  }
  return out;
}

export async function openLiveQuota(now: Date): Promise<LiveQuota | null> {
  if (!libraryConfigured()) return null;
  try {
    const store = getYoutubeLibraryStore();
    const spend = await openLibraryQuota(store, now, "refresh");
    if (!spend) return null;
    return quotaFromSpend(spend);
  } catch {
    return null;
  }
}

function quotaFromSpend(spend: QuotaSpend): LiveQuota {
  return {
    day: spend.day,
    async commit(units: number) {
      const result = await spend.ledger.commit(spend.day, units, "refresh", spend.cap);
      return { accepted: result.accepted };
    },
  };
}

async function resolveQuota(options: LiveLookupOptions, now: Date): Promise<LiveQuota | null> {
  if (options.quota !== undefined) return options.quota;
  if (options.skipQuota) return null;
  return openLiveQuota(now);
}

function snippetText(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function readStats(item: {
  id?: unknown;
  statistics?: {
    subscriberCount?: unknown;
    videoCount?: unknown;
    viewCount?: unknown;
    hiddenSubscriberCount?: unknown;
  };
  snippet?: {
    country?: unknown;
    defaultLanguage?: unknown;
    title?: unknown;
    description?: unknown;
  };
}): LiveChannelStats | null {
  if (typeof item.id !== "string" || !CHANNEL_ID.test(item.id)) return null;
  const stats = item.statistics ?? {};
  const snippet = item.snippet ?? {};
  return {
    channelId: item.id,
    subscriberCount: apiCount(stats.subscriberCount),
    videoCount: apiCount(stats.videoCount),
    viewCount: apiCount(stats.viewCount),
    hiddenSubscriberCount: stats.hiddenSubscriberCount === true,
    country: snippetText(snippet.country),
    defaultLanguage: snippetText(snippet.defaultLanguage),
    title: snippetText(snippet.title),
    description: snippetText(snippet.description),
  };
}

async function listChannels(
  ids: string[],
  fetchImpl: typeof fetch,
  apiKey: string
): Promise<LiveChannelStats[]> {
  const url = new URL(`${API_BASE}/channels`);
  // snippet is the same 1 unit. country, language, title, and description
  // are for the in-memory filter. They are not written to Postgres.
  url.searchParams.set("part", "snippet,statistics");
  url.searchParams.set("id", ids.join(","));
  url.searchParams.set("key", apiKey);
  const response = await fetchImpl(url, { signal: AbortSignal.timeout(YOUTUBE_CALL_TIMEOUT_MS) });
  if (!response.ok) return [];
  const body = (await response.json()) as { items?: Array<Parameters<typeof readStats>[0]> };
  const found: LiveChannelStats[] = [];
  for (const item of body.items ?? []) {
    const stats = readStats(item);
    if (stats) found.push(stats);
  }
  return found;
}

/**
 * Batched channels.list statistics. Cached hits do not spend quota.
 * A commit that accepts 0 units stops the remaining batches.
 */
export async function fetchLiveChannelStats(
  channelIds: string[],
  options: LiveLookupOptions = {}
): Promise<{ stats: Map<string, LiveChannelStats>; meta: LiveLookupMeta }> {
  const now = options.now ?? new Date();
  const clock = options.clock ?? Date.now;
  const ttl = clampLiveTtl(options.ttlMs ?? LIVE_CACHE_MAX_MS);
  const fetchImpl = options.fetchImpl ?? fetch;
  const apiKey = options.apiKey === undefined ? process.env.YOUTUBE_API_KEY ?? null : options.apiKey;
  const stats = new Map<string, LiveChannelStats>();
  const meta: LiveLookupMeta = { units: 0, cacheHits: 0, quotaLimited: false };
  const missing: string[] = [];
  const seen = new Set<string>();
  const at = clock();

  for (const raw of channelIds) {
    const id = raw.trim();
    if (!CHANNEL_ID.test(id) || seen.has(id)) continue;
    seen.add(id);
    const hit = cache.get(id);
    if (hit && at - hit.storedAt < ttl && at - hit.storedAt <= LIVE_CACHE_MAX_MS) {
      stats.set(id, hit.stats);
      meta.cacheHits += 1;
      continue;
    }
    missing.push(id);
  }

  if (missing.length === 0 || !apiKey) return { stats, meta };

  const quota = await resolveQuota(options, now);
  for (const group of chunkIds(missing)) {
    if (quota) {
      const committed = await quota.commit(CHANNELS_LIST_UNITS);
      if (committed.accepted < CHANNELS_LIST_UNITS) {
        meta.quotaLimited = true;
        break;
      }
    }
    meta.units += CHANNELS_LIST_UNITS;
    let rows: LiveChannelStats[] = [];
    try {
      rows = await listChannels(group, fetchImpl, apiKey);
    } catch {
      rows = [];
    }
    const byId = new Map(rows.map((row) => [row.channelId, row]));
    for (const id of group) {
      const row = byId.get(id);
      if (!row) continue;
      cache.set(id, { storedAt: at, stats: row });
      stats.set(id, row);
    }
  }
  return { stats, meta };
}

/**
 * One channel description for a single outreach. Not cached and not written
 * to youtube_channel_emails. part=snippet only.
 */
export async function fetchLiveChannelDescription(
  channelId: string,
  options: LiveLookupOptions = {}
): Promise<string | null> {
  const id = channelId.trim();
  if (!CHANNEL_ID.test(id)) return null;
  const apiKey = options.apiKey === undefined ? process.env.YOUTUBE_API_KEY ?? null : options.apiKey;
  if (!apiKey) return null;
  const now = options.now ?? new Date();
  const quota = await resolveQuota(options, now);
  if (quota) {
    const committed = await quota.commit(CHANNELS_LIST_UNITS);
    if (committed.accepted < CHANNELS_LIST_UNITS) return null;
  }
  const fetchImpl = options.fetchImpl ?? fetch;
  const url = new URL(`${API_BASE}/channels`);
  url.searchParams.set("part", "snippet");
  url.searchParams.set("id", id);
  url.searchParams.set("key", apiKey);
  try {
    const response = await fetchImpl(url, { signal: AbortSignal.timeout(YOUTUBE_CALL_TIMEOUT_MS) });
    if (!response.ok) return null;
    const body = (await response.json()) as {
      items?: Array<{ snippet?: { description?: unknown } }>;
    };
    const description = body.items?.[0]?.snippet?.description;
    return typeof description === "string" ? description : null;
  } catch {
    return null;
  }
}

export function liveQuotaDay(now: Date): string {
  return pacificDay(now);
}
