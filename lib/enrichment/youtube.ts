// ============================================================
// YOUTUBE DATA API v3 CLIENT
// Enriches YouTube show records with channel and video stats.
// Docs: https://developers.google.com/youtube/v3
// ============================================================

import { redactSecretParams } from "@/lib/discovery/redact-secrets";
import { newestPublishedAt } from "@/lib/youtube/recency";

const YOUTUBE_API_BASE = "https://www.googleapis.com/youtube/v3";

/** playlistItems.list (1) plus videos.list (1). */
export const UPLOADS_STATS_UNITS = 2;
export const UPLOADS_STATS_MAX_RESULTS = 15;
export const UPLOADS_STATS_WINDOW_DAYS = 90;
/** channels.list and videos.list accept at most this many ids. */
export const YOUTUBE_IDS_PER_CALL = 50;
/** Bound one YouTube HTTP call so a stuck request cannot hold the pull. */
export const YOUTUBE_CALL_TIMEOUT_MS = 20_000;
const PLAYLIST_FETCH_CONCURRENCY = 4;
/** Videos of this many seconds or less are Shorts and stay out of the average. */
export const SHORTS_MAX_DURATION_SECONDS = 60;

// ---- Types ----

export interface YouTubeChannelSnippet {
  title: string;
  description: string;
  customUrl?: string;
  publishedAt: string;
  country?: string;
  /** ISO 639-1, sometimes with a region subtag (en, en-US). */
  defaultLanguage?: string;
  thumbnails: {
    default?: { url: string; width: number; height: number };
    medium?: { url: string; width: number; height: number };
    high?: { url: string; width: number; height: number };
  };
}

export interface YouTubeChannelStatistics {
  viewCount: string;
  subscriberCount: string;
  hiddenSubscriberCount: boolean;
  videoCount: string;
}

export interface YouTubeChannelTopicDetails {
  topicCategories?: string[]; // Wikipedia URLs like "https://en.wikipedia.org/wiki/Entertainment"
}

export interface YouTubeChannelBrandingSettings {
  channel?: {
    /** Space-separated. Quoted phrases group words. */
    keywords?: string;
  };
}

export interface YouTubeChannelStatus {
  /** YouTube's current made-for-kids designation. Absent when status was not requested. */
  madeForKids?: boolean;
}

export interface YouTubeChannel {
  id: string;
  snippet: YouTubeChannelSnippet;
  statistics: YouTubeChannelStatistics;
  topicDetails?: YouTubeChannelTopicDetails;
  brandingSettings?: YouTubeChannelBrandingSettings;
  status?: YouTubeChannelStatus;
}

export interface YouTubeVideoStatistics {
  viewCount: string;
  likeCount?: string;
  commentCount?: string;
}

export interface YouTubeVideo {
  id: string;
  snippet: {
    title: string;
    publishedAt: string;
    channelId: string;
  };
  statistics: YouTubeVideoStatistics;
}

export interface YouTubeChannelDetails {
  channelId: string;
  title: string;
  description: string;
  customUrl?: string;
  country?: string;
  publishedAt: string;
  thumbnailUrl?: string;
  subscriberCount: number;
  videoCount: number;
  totalViewCount: number;
  /** Readable topic labels. Wikipedia URLs are converted before this is set. */
  topicCategories: string[];
  /** brandingSettings.channel.keywords, split into phrases. Empty when unset. */
  keywords?: string[];
  defaultLanguage?: string;
  /**
   * status.madeForKids from channels.list. True and false are stored.
   * Null means the response did not include the flag.
   */
  madeForKids?: boolean | null;
}

export interface YouTubeVideoStats {
  videoId: string;
  title: string;
  publishedAt: string;
  viewCount: number;
  likeCount: number;
  commentCount: number;
}

export interface YouTubeRecentStats {
  videos: YouTubeVideoStats[];
  averageViews: number;
  averageLikes: number;
  averageComments: number;
  totalVideosAnalyzed: number;
}

/** Recent long-form views from the channel uploads playlist. */
export interface YouTubeUploadsStats extends YouTubeRecentStats {
  /** Mean of the qualifying view counts. Same number as averageViews. */
  meanViews: number;
  medianViews: number;
  /** Long-form videos in the window, among the playlist page that was read. */
  uploadCount: number;
  method: "uploads" | "estimate";
  /**
   * Newest playlist publishedAt on this call, including Shorts and videos
   * outside the view window. Memory only. Null when the playlist call failed.
   */
  latestPublishedAt?: string | null;
}

export interface UploadedVideoSample {
  videoId: string;
  publishedAt: string;
  durationSeconds: number | null;
  viewCount: number;
  likeCount?: number;
  commentCount?: number;
  title?: string;
}

// snippet + topicDetails + brandingSettings, plus statistics for the
// existing video-count and view filters, plus status for madeForKids.
// channels.list costs 1 unit per call. Extra parts on that same call
// do not add units.
// https://developers.google.com/youtube/v3/docs/channels/list
const CHANNEL_DETAIL_PARTS = "snippet,statistics,topicDetails,brandingSettings,status";

/**
 * Wikipedia topic URL to a readable label.
 * https://en.wikipedia.org/wiki/Physical_fitness → "Physical fitness"
 */
export function wikipediaTopicUrlToLabel(url: string): string {
  const trimmed = url.trim();
  if (!trimmed) return "";
  let slug = trimmed;
  const wiki = trimmed.match(/\/wiki\/([^?#]+)/);
  if (wiki) {
    slug = wiki[1];
  } else if (trimmed.includes("/")) {
    const parts = trimmed.split("/").filter(Boolean);
    slug = parts[parts.length - 1] ?? "";
  }
  slug = slug.replace(/\/+$/, "");
  try {
    slug = decodeURIComponent(slug.replace(/\+/g, "%20"));
  } catch {
    // Keep the raw slug when it is not valid percent-encoding.
  }
  return slug.replace(/_/g, " ").trim();
}

/** Split brandingSettings.channel.keywords. Quoted phrases stay together. */
export function parseYouTubeChannelKeywords(raw: string | undefined | null): string[] {
  if (!raw) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  const re = /"([^"]*)"|(\S+)/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(raw)) !== null) {
    const term = (match[1] ?? match[2] ?? "").trim();
    if (!term) continue;
    const key = term.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(term);
  }
  return out;
}

/**
 * Uploads playlist id. A known contentDetails.relatedPlaylists.uploads
 * value wins. Otherwise the channel id with its UC prefix replaced by UU.
 */
export function uploadsPlaylistId(channelId: string, knownUploadsId?: string | null): string {
  const provided = knownUploadsId?.trim();
  if (provided) return provided;
  if (channelId.startsWith("UC")) return `UU${channelId.slice(2)}`;
  return channelId;
}

/** ISO-8601 duration (PT#H#M#S) to seconds. Null when the value is missing or not a duration. */
export function parseIso8601DurationSeconds(iso: string | undefined | null): number | null {
  if (!iso) return null;
  const match = iso
    .trim()
    .match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/);
  if (!match) return null;
  if (!match[1] && !iso.includes("T")) return null;
  const days = Number(match[1] ?? 0);
  const hours = Number(match[2] ?? 0);
  const minutes = Number(match[3] ?? 0);
  const seconds = Number(match[4] ?? 0);
  if (![days, hours, minutes, seconds].every((value) => Number.isFinite(value))) return null;
  return Math.round(days * 86400 + hours * 3600 + minutes * 60 + seconds);
}

export function isShortFormDuration(durationSeconds: number | null): boolean {
  return durationSeconds != null && durationSeconds <= SHORTS_MAX_DURATION_SECONDS;
}

/** Median. An even count averages the two middle values. */
export function medianNumber(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Long-form videos published in the last `windowDays` days.
 * Shorts (duration of 60 seconds or less) and rows with no duration are left out.
 */
export function summarizeLongFormUploads(
  samples: UploadedVideoSample[],
  now: Date,
  windowDays = UPLOADS_STATS_WINDOW_DAYS
): {
  videos: YouTubeVideoStats[];
  meanViews: number;
  medianViews: number;
  uploadCount: number;
} {
  const windowStart = now.getTime() - windowDays * 24 * 60 * 60 * 1000;
  const videos: YouTubeVideoStats[] = [];
  for (const sample of samples) {
    const published = Date.parse(sample.publishedAt);
    if (!Number.isFinite(published) || published < windowStart) continue;
    if (sample.durationSeconds == null || isShortFormDuration(sample.durationSeconds)) continue;
    videos.push({
      videoId: sample.videoId,
      title: sample.title ?? "",
      publishedAt: sample.publishedAt,
      viewCount: sample.viewCount,
      likeCount: sample.likeCount ?? 0,
      commentCount: sample.commentCount ?? 0,
    });
  }
  const counts = videos.map((video) => video.viewCount);
  const uploadCount = videos.length;
  const meanViews =
    uploadCount === 0 ? 0 : Math.round(counts.reduce((sum, value) => sum + value, 0) / uploadCount);
  return {
    videos,
    meanViews,
    medianViews: uploadCount === 0 ? 0 : medianNumber(counts),
    uploadCount,
  };
}

/** Split a list into groups of `size`. The last group is shorter when the length does not divide. */
export function chunk<T>(items: readonly T[], size: number): T[][] {
  const width = Math.max(1, Math.floor(size));
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += width) {
    out.push(items.slice(i, i + width));
  }
  return out;
}

async function mapLimit<T, R>(
  items: readonly T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  if (items.length === 0) return results;
  let cursor = 0;
  const runners = Math.min(Math.max(1, limit), items.length);
  async function run(): Promise<void> {
    for (;;) {
      const index = cursor;
      cursor += 1;
      if (index >= items.length) return;
      results[index] = await worker(items[index], index);
    }
  }
  await Promise.all(Array.from({ length: runners }, () => run()));
  return results;
}

function uploadsStatsFromSummary(
  summary: ReturnType<typeof summarizeLongFormUploads>,
  method: "uploads" | "estimate",
  fallbackAverage?: number | null
): YouTubeUploadsStats {
  const fallback =
    fallbackAverage != null && Number.isFinite(fallbackAverage) ? Math.round(fallbackAverage) : 0;
  const measured = method === "uploads";
  const meanViews = measured ? summary.meanViews : fallback;
  const medianViews = measured ? summary.medianViews : fallback;
  const videos = measured ? summary.videos : [];
  const count = videos.length;
  const averageLikes =
    count === 0 ? 0 : Math.round(videos.reduce((sum, video) => sum + video.likeCount, 0) / count);
  const averageComments =
    count === 0 ? 0 : Math.round(videos.reduce((sum, video) => sum + video.commentCount, 0) / count);
  return {
    videos,
    averageViews: meanViews,
    meanViews,
    medianViews,
    averageLikes,
    averageComments,
    totalVideosAnalyzed: measured ? summary.uploadCount : 0,
    uploadCount: measured ? summary.uploadCount : 0,
    method,
  };
}

function mapYouTubeChannel(channel: YouTubeChannel): YouTubeChannelDetails {
  const topicCategories = (channel.topicDetails?.topicCategories ?? [])
    .map((url) => wikipediaTopicUrlToLabel(url))
    .filter(Boolean);

  return {
    channelId: channel.id,
    title: channel.snippet.title,
    description: channel.snippet.description,
    customUrl: channel.snippet.customUrl,
    country: channel.snippet.country,
    defaultLanguage: channel.snippet.defaultLanguage,
    publishedAt: channel.snippet.publishedAt,
    thumbnailUrl: channel.snippet.thumbnails?.high?.url ?? channel.snippet.thumbnails?.medium?.url,
    subscriberCount: parseInt(channel.statistics.subscriberCount, 10) || 0,
    videoCount: parseInt(channel.statistics.videoCount, 10) || 0,
    totalViewCount: parseInt(channel.statistics.viewCount, 10) || 0,
    topicCategories,
    keywords: parseYouTubeChannelKeywords(channel.brandingSettings?.channel?.keywords),
    madeForKids:
      channel.status?.madeForKids === true ? true : channel.status?.madeForKids === false ? false : null,
  };
}

// ---- Client ----

export class YouTubeClient {
  private apiKey: string;

  constructor(apiKey?: string) {
    const key = apiKey ?? process.env.YOUTUBE_API_KEY;
    if (!key) {
      throw new Error("YOUTUBE_API_KEY is not set");
    }
    this.apiKey = key;
  }

  private async request<T>(
    path: string,
    params: Record<string, string | number | boolean>,
    timeoutMs: number = YOUTUBE_CALL_TIMEOUT_MS
  ): Promise<T> {
    const url = new URL(`${YOUTUBE_API_BASE}${path}`);
    url.searchParams.set("key", this.apiKey);
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== "") {
        url.searchParams.set(key, String(value));
      }
    }

    const controller = timeoutMs != null ? new AbortController() : null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout =
      timeoutMs != null
        ? new Promise<never>((_, reject) => {
            timer = setTimeout(() => {
              controller?.abort();
              reject(new Error("YouTube call timed out"));
            }, timeoutMs);
          })
        : null;

    try {
      const work = (async () => {
        const res = await fetch(url.toString(), {
          next: { revalidate: 3600 },
          signal: controller?.signal,
        });

        if (!res.ok) {
          const body = await res.text();
          throw new Error(`YouTube API error ${res.status}: ${body}`);
        }

        return (await res.json()) as T;
      })();
      if (!timeout) return await work;
      // The race can settle on the timer while fetch is still running.
      work.catch(() => undefined);
      return await Promise.race([work, timeout]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  /**
   * Search videos in the last 12 months, then read each video's channel.
   * search.list type=video matches titles people watch. type=channel matches
   * channel names, which is how niche phrases return small channels.
   * Costs 100 quota units, the same as searchChannels.
   * publishedAfter is 12 months before this call. order defaults to relevance.
   * Pass viewCount when the caller wants popular videos first.
   */
  async searchVideos(
    query: string,
    maxResults = 50,
    order: "relevance" | "viewCount" = "relevance"
  ): Promise<{ channelId: string; videoId: string; title: string; description: string; publishedAt: string }[]> {
    const publishedAfter = new Date();
    publishedAfter.setUTCMonth(publishedAfter.getUTCMonth() - 12);

    const res = await this.request<{
      items?: {
        id?: { videoId?: string };
        snippet?: { channelId?: string; title?: string; description?: string; publishedAt?: string };
      }[];
    }>("/search", {
      part: "snippet",
      q: query,
      type: "video",
      order,
      videoDuration: "medium",
      publishedAfter: publishedAfter.toISOString(),
      regionCode: "US",
      relevanceLanguage: "en",
      maxResults,
    });

    const hits: { channelId: string; videoId: string; title: string; description: string; publishedAt: string }[] = [];
    for (const item of res.items ?? []) {
      const channelId = item.snippet?.channelId?.trim() ?? "";
      if (!channelId) continue;
      hits.push({
        channelId,
        videoId: item.id?.videoId ?? "",
        title: item.snippet?.title ?? "",
        description: item.snippet?.description ?? "",
        publishedAt: item.snippet?.publishedAt ?? "",
      });
    }
    return hits;
  }

  /**
   * Library search. Same filters as searchVideos, plus an optional page
   * token and date order. Returns the raw nextPageToken. Callers encode it.
   * Costs 100 quota units.
   */
  async searchLibraryPage(input: {
    query: string;
    maxResults?: number;
    order?: "relevance" | "viewCount" | "date";
    pageToken?: string;
  }): Promise<{
    hits: { channelId: string; videoId: string; title: string; description: string; publishedAt: string }[];
    nextPageToken: string | null;
  }> {
    const publishedAfter = new Date();
    publishedAfter.setUTCMonth(publishedAfter.getUTCMonth() - 12);
    const params: Record<string, string | number | boolean> = {
      part: "snippet",
      q: input.query,
      type: "video",
      order: input.order ?? "relevance",
      videoDuration: "medium",
      publishedAfter: publishedAfter.toISOString(),
      regionCode: "US",
      relevanceLanguage: "en",
      maxResults: input.maxResults ?? 50,
    };
    if (input.pageToken) params.pageToken = input.pageToken;
    const res = await this.request<{
      nextPageToken?: string;
      items?: {
        id?: { videoId?: string };
        snippet?: { channelId?: string; title?: string; description?: string; publishedAt?: string };
      }[];
    }>("/search", params);
    const hits: { channelId: string; videoId: string; title: string; description: string; publishedAt: string }[] = [];
    for (const item of res.items ?? []) {
      const channelId = item.snippet?.channelId?.trim() ?? "";
      if (!channelId) continue;
      hits.push({
        channelId,
        videoId: item.id?.videoId ?? "",
        title: item.snippet?.title ?? "",
        description: item.snippet?.description ?? "",
        publishedAt: item.snippet?.publishedAt ?? "",
      });
    }
    const next = res.nextPageToken?.trim() ?? "";
    return { hits, nextPageToken: next || null };
  }

  /**
   * Descriptions of the newest uploads. playlistItems.list then videos.list
   * with snippet only. One unit each. Does not follow links off YouTube.
   */
  async listRecentVideoDescriptions(channelId: string): Promise<{
    descriptions: string[];
    playlistCalls: number;
    videoListCalls: number;
  }> {
    const playlistId = uploadsPlaylistId(channelId);
    const playlist = await this.request<{
      items?: { contentDetails?: { videoId?: string } }[];
    }>("/playlistItems", {
      part: "contentDetails",
      playlistId,
      maxResults: UPLOADS_STATS_MAX_RESULTS,
    });
    const ids = (playlist.items ?? [])
      .map((item) => item.contentDetails?.videoId?.trim() ?? "")
      .filter(Boolean);
    if (ids.length === 0) return { descriptions: [], playlistCalls: 1, videoListCalls: 0 };
    const videos = await this.request<{
      items?: { snippet?: { description?: string } }[];
    }>("/videos", {
      part: "snippet",
      id: ids.join(","),
    });
    const descriptions = (videos.items ?? [])
      .map((item) => item.snippet?.description?.trim() ?? "")
      .filter(Boolean);
    return { descriptions, playlistCalls: 1, videoListCalls: 1 };
  }

  /**
   * Search for YouTube channels by name.
   * Returns channel IDs and basic info.
   * Enrichment still uses this. Discovery uses searchVideos.
   */
  async searchChannels(query: string, maxResults = 5): Promise<{ channelId: string; title: string; description: string }[]> {
    const res = await this.request<{
      items?: { id: { channelId: string }; snippet: { title: string; description: string } }[];
    }>("/search", {
      part: "snippet",
      q: query,
      type: "channel",
      maxResults,
      // Enrichment looks a channel up by name. These bias that search to the US/English market.
      regionCode: "US",
      relevanceLanguage: "en",
    });

    return (res.items ?? []).map((item) => ({
      channelId: item.id.channelId,
      title: item.snippet.title,
      description: item.snippet.description,
    }));
  }

  /**
   * Get full channel details: subscriber count, video count, description, thumbnails, topics.
   * statistics stays in the part list because video count and view count feed the existing filters.
   */
  async getChannelDetails(channelId: string): Promise<YouTubeChannelDetails | null> {
    const res = await this.request<{ items?: YouTubeChannel[] }>("/channels", {
      part: CHANNEL_DETAIL_PARTS,
      id: channelId,
    });

    const channel = res.items?.[0];
    if (!channel) return null;
    return mapYouTubeChannel(channel);
  }

  /**
   * Get details for multiple channels in a single API call.
   * YouTube Data API natively supports comma-separated channel IDs (max 50).
   */
  async getMultipleChannelDetails(channelIds: string[]): Promise<YouTubeChannelDetails[]> {
    if (channelIds.length === 0) return [];

    const found: YouTubeChannelDetails[] = [];
    for (const ids of chunk(channelIds, YOUTUBE_IDS_PER_CALL)) {
      const res = await this.request<{ items?: YouTubeChannel[] }>("/channels", {
        part: CHANNEL_DETAIL_PARTS,
        id: ids.join(","),
      });
      for (const channel of res.items ?? []) found.push(mapYouTubeChannel(channel));
    }
    return found;
  }

  /**
   * Get view/like/comment counts for recent videos. Calculates average views.
   * audience_size for YouTube shows = average views per video.
   */
  async getRecentVideoStats(channelId: string, maxVideos = 10): Promise<YouTubeRecentStats> {
    // Step 1: Get recent video IDs via search
    const searchRes = await this.request<{
      items?: { id: { videoId: string } }[];
    }>("/search", {
      part: "id",
      channelId,
      type: "video",
      order: "date",
      maxResults: maxVideos,
      regionCode: "US",
      relevanceLanguage: "en",
    });

    const videoIds = (searchRes.items ?? []).map((item) => item.id.videoId).filter(Boolean);
    if (videoIds.length === 0) {
      return { videos: [], averageViews: 0, averageLikes: 0, averageComments: 0, totalVideosAnalyzed: 0 };
    }

    // Step 2: Get statistics for those videos
    const statsRes = await this.request<{ items?: YouTubeVideo[] }>("/videos", {
      part: "snippet,statistics",
      id: videoIds.join(","),
    });

    const videos: YouTubeVideoStats[] = (statsRes.items ?? []).map((v) => ({
      videoId: v.id,
      title: v.snippet.title,
      publishedAt: v.snippet.publishedAt,
      viewCount: parseInt(v.statistics.viewCount, 10) || 0,
      likeCount: parseInt(v.statistics.likeCount ?? "0", 10) || 0,
      commentCount: parseInt(v.statistics.commentCount ?? "0", 10) || 0,
    }));

    const totalViews = videos.reduce((s, v) => s + v.viewCount, 0);
    const totalLikes = videos.reduce((s, v) => s + v.likeCount, 0);
    const totalComments = videos.reduce((s, v) => s + v.commentCount, 0);
    const count = videos.length || 1;

    return {
      videos,
      averageViews: Math.round(totalViews / count),
      averageLikes: Math.round(totalLikes / count),
      averageComments: Math.round(totalComments / count),
      totalVideosAnalyzed: videos.length,
    };
  }

  /**
   * Recent long-form views from the uploads playlist.
   * playlistItems.list (max 15) then one videos.list for statistics and contentDetails.
   * About 2 quota units. On error, returns the catalog fallback with method "estimate".
   */
  async recentUploadsStats(
    channelId: string,
    options?: {
      uploadsPlaylistId?: string | null;
      fallbackAverage?: number | null;
      now?: Date;
    }
  ): Promise<YouTubeUploadsStats> {
    const now = options?.now ?? new Date();
    const playlistId = uploadsPlaylistId(channelId, options?.uploadsPlaylistId);
    try {
      const playlist = await this.request<{
        items?: {
          contentDetails?: { videoId?: string; videoPublishedAt?: string };
        }[];
      }>("/playlistItems", {
        part: "contentDetails",
        playlistId,
        maxResults: UPLOADS_STATS_MAX_RESULTS,
      });

      const listed = (playlist.items ?? [])
        .map((item) => ({
          videoId: item.contentDetails?.videoId?.trim() ?? "",
          publishedAt: item.contentDetails?.videoPublishedAt ?? "",
        }))
        .filter((item) => item.videoId);

      if (listed.length === 0) {
        return {
          ...uploadsStatsFromSummary(summarizeLongFormUploads([], now), "uploads"),
          latestPublishedAt: null,
        };
      }

      const statsRes = await this.request<{
        items?: {
          id?: string;
          contentDetails?: { duration?: string };
          statistics?: { viewCount?: string; likeCount?: string; commentCount?: string };
        }[];
      }>("/videos", {
        part: "statistics,contentDetails",
        id: listed.map((item) => item.videoId).join(","),
      });

      const byId = new Map((statsRes.items ?? []).map((item) => [item.id ?? "", item]));
      const samples: UploadedVideoSample[] = listed.map((item) => {
        const video = byId.get(item.videoId);
        return {
          videoId: item.videoId,
          publishedAt: item.publishedAt,
          durationSeconds: parseIso8601DurationSeconds(video?.contentDetails?.duration),
          viewCount: parseInt(video?.statistics?.viewCount ?? "0", 10) || 0,
          likeCount: parseInt(video?.statistics?.likeCount ?? "0", 10) || 0,
          commentCount: parseInt(video?.statistics?.commentCount ?? "0", 10) || 0,
        };
      });
      return {
        ...uploadsStatsFromSummary(summarizeLongFormUploads(samples, now), "uploads"),
        latestPublishedAt: newestPublishedAt(samples.map((sample) => sample.publishedAt)),
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : "unknown error";
      console.warn(`[youtube] recent uploads stats failed: ${redactSecretParams(message)}`);
      return {
        ...uploadsStatsFromSummary(
          summarizeLongFormUploads([], now),
          "estimate",
          options?.fallbackAverage
        ),
        latestPublishedAt: null,
      };
    }
  }

  /**
   * Recent long-form views for many channels.
   * playlistItems.list runs per channel at a concurrency of 4.
   * videos.list then batches the collected video ids in groups of 50.
   * A playlist failure becomes method "estimate" for that channel only.
   * Each HTTP call is bounded by timeoutMs (default 20 seconds).
   */
  async recentUploadsStatsBatch(
    channelIds: string[],
    options?: {
      now?: Date;
      timeoutMs?: number;
      /** Absolute time on `clock`. Calls that would start after this are skipped. */
      deadlineMs?: number;
      clock?: () => number;
      fallbackAverageByChannel?: Record<string, number | null | undefined>;
      uploadsPlaylistIdByChannel?: Record<string, string | null | undefined>;
    }
  ): Promise<{
    results: YouTubeUploadsStats[];
    playlistCalls: number;
    videoListCalls: number;
  }> {
    const now = options?.now ?? new Date();
    const timeoutMs = options?.timeoutMs ?? YOUTUBE_CALL_TIMEOUT_MS;
    const clock = options?.clock ?? Date.now;
    const timeLeft = () => (options?.deadlineMs == null ? timeoutMs : options.deadlineMs - clock());
    if (channelIds.length === 0) {
      return { results: [], playlistCalls: 0, videoListCalls: 0 };
    }

    let playlistCalls = 0;
    const playlists = await mapLimit(channelIds, PLAYLIST_FETCH_CONCURRENCY, async (channelId) => {
      const left = timeLeft();
      if (left <= 0) {
        return {
          channelId,
          failed: true,
          videos: [] as { videoId: string; publishedAt: string }[],
        };
      }
      playlistCalls += 1;
      const playlistId = uploadsPlaylistId(channelId, options?.uploadsPlaylistIdByChannel?.[channelId]);
      try {
        const playlist = await this.request<{
          items?: {
            contentDetails?: { videoId?: string; videoPublishedAt?: string };
          }[];
        }>(
          "/playlistItems",
          {
            part: "contentDetails",
            playlistId,
            maxResults: UPLOADS_STATS_MAX_RESULTS,
          },
          Math.min(timeoutMs, left)
        );
        const videos = (playlist.items ?? [])
          .map((item) => ({
            videoId: item.contentDetails?.videoId?.trim() ?? "",
            publishedAt: item.contentDetails?.videoPublishedAt ?? "",
          }))
          .filter((item) => item.videoId);
        return { channelId, failed: false, videos };
      } catch (err) {
        const message = err instanceof Error ? err.message : "unknown error";
        console.warn(`[youtube] uploads playlist failed: ${redactSecretParams(message)}`);
        return {
          channelId,
          failed: true,
          videos: [] as { videoId: string; publishedAt: string }[],
        };
      }
    });

    const collected: { videoId: string; publishedAt: string; channelId: string }[] = [];
    for (const playlist of playlists) {
      if (playlist.failed) continue;
      for (const video of playlist.videos) {
        collected.push({ ...video, channelId: playlist.channelId });
      }
    }

    const byVideoId = new Map<
      string,
      {
        duration?: string;
        viewCount?: string;
        likeCount?: string;
        commentCount?: string;
      }
    >();
    const failedVideoIds = new Set<string>();
    let videoListCalls = 0;
    for (const group of chunk(collected, YOUTUBE_IDS_PER_CALL)) {
      const left = timeLeft();
      if (left <= 0) {
        for (const video of group) failedVideoIds.add(video.videoId);
        continue;
      }
      videoListCalls += 1;
      const ids = group.map((video) => video.videoId);
      try {
        const statsRes = await this.request<{
          items?: {
            id?: string;
            contentDetails?: { duration?: string };
            statistics?: { viewCount?: string; likeCount?: string; commentCount?: string };
          }[];
        }>(
          "/videos",
          {
            part: "statistics,contentDetails",
            id: ids.join(","),
          },
          Math.min(timeoutMs, left)
        );
        for (const item of statsRes.items ?? []) {
          const id = item.id ?? "";
          if (!id) continue;
          byVideoId.set(id, {
            duration: item.contentDetails?.duration,
            viewCount: item.statistics?.viewCount,
            likeCount: item.statistics?.likeCount,
            commentCount: item.statistics?.commentCount,
          });
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : "unknown error";
        console.warn(`[youtube] uploads videos.list failed: ${redactSecretParams(message)}`);
        for (const video of group) failedVideoIds.add(video.videoId);
      }
    }

    const results = playlists.map((playlist) => {
      const fallback = options?.fallbackAverageByChannel?.[playlist.channelId];
      if (playlist.failed || playlist.videos.some((video) => failedVideoIds.has(video.videoId))) {
        return {
          ...uploadsStatsFromSummary(summarizeLongFormUploads([], now), "estimate", fallback),
          latestPublishedAt: null,
        };
      }
      const samples: UploadedVideoSample[] = playlist.videos.map((video) => {
        const stats = byVideoId.get(video.videoId);
        return {
          videoId: video.videoId,
          publishedAt: video.publishedAt,
          durationSeconds: parseIso8601DurationSeconds(stats?.duration),
          viewCount: parseInt(stats?.viewCount ?? "0", 10) || 0,
          likeCount: parseInt(stats?.likeCount ?? "0", 10) || 0,
          commentCount: parseInt(stats?.commentCount ?? "0", 10) || 0,
        };
      });
      const summary = summarizeLongFormUploads(samples, now);
      // An empty page, or a page with no qualifying long-form video, is not a measured 0.
      const latestPublishedAt = newestPublishedAt(samples.map((sample) => sample.publishedAt));
      if (summary.uploadCount === 0) {
        return { ...uploadsStatsFromSummary(summary, "estimate", fallback), latestPublishedAt };
      }
      return { ...uploadsStatsFromSummary(summary, "uploads"), latestPublishedAt };
    });

    return { results, playlistCalls, videoListCalls };
  }

  /**
   * One video by id. videos.list, 1 quota unit. Used to pull the episode
   * a booked spot already names. This does not search the catalog.
   */
  async getVideo(videoId: string): Promise<{
    videoId: string;
    channelId: string;
    title: string;
    publishedAt: string;
    durationSeconds: number | null;
  } | null> {
    const id = videoId.trim();
    if (!id) return null;
    const res = await this.request<{
      items?: {
        id?: string;
        snippet?: { channelId?: string; title?: string; publishedAt?: string };
        contentDetails?: { duration?: string };
      }[];
    }>("/videos", {
      part: "snippet,contentDetails",
      id,
    });
    const item = res.items?.[0];
    if (!item?.id) return null;
    return {
      videoId: item.id,
      channelId: item.snippet?.channelId?.trim() ?? "",
      title: item.snippet?.title ?? "",
      publishedAt: item.snippet?.publishedAt ?? "",
      durationSeconds: parseIso8601DurationSeconds(item.contentDetails?.duration),
    };
  }
}

// ---- Singleton ----

let _client: YouTubeClient | null = null;

/**
 * Returns null if YOUTUBE_API_KEY is not configured.
 */
export function getYouTubeClientSafe(): YouTubeClient | null {
  if (!process.env.YOUTUBE_API_KEY) {
    console.log("YOUTUBE_API_KEY not configured — skipping YouTube enrichment");
    return null;
  }
  if (!_client) {
    _client = new YouTubeClient();
  }
  return _client;
}
