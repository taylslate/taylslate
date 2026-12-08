// ============================================================
// PODSCAN API CLIENT
// REST client for Podscan.fm podcast intelligence API.
// Docs: https://podscan.fm/docs/api
// ============================================================

import {
  decidePodscan429,
  isPodscanTimeout,
  parseRetryAfterSeconds,
  PODSCAN_FETCH_TIMEOUT_MS,
  podscanSleep,
} from "@/lib/podscan/client";
import { podscanLiveEnabled } from "@/lib/podscan/enabled";

const PODSCAN_BASE_URL = "https://podscan.fm/api/v1";

// ---- Types ----

export interface PodscanPagination {
  total: number;
  per_page: number;
  current_page: number;
  last_page: number;
}

export interface PodscanReach {
  audience_size?: number;
  email?: string;
  website?: string;
  social_links?: string[];
  itunes?: {
    itunes_rating_average?: string;
    itunes_rating_count?: string;
  };
  spotify?: {
    spotify_rating_average?: string;
    spotify_rating_count?: string;
  };
}

export interface PodscanPodcast {
  podcast_id: string;
  podcast_guid?: string;
  podcast_name: string;
  podcast_url?: string;
  podcast_description?: string;
  podcast_image_url?: string;
  podcast_categories?: string[];
  podcast_has_guests?: boolean;
  podcast_has_sponsors?: boolean;
  publisher_name?: string;
  reach?: PodscanReach;
  podcast_reach_score?: number | null;
  rss_url?: string;
  rss_url_normalized?: string;
  is_active?: boolean;
  episode_count?: number;
  language?: string;
  region?: string;
  last_posted_at?: string;
  last_scanned_at?: string;
  created_at?: string;
  updated_at?: string;
}

export interface PodscanEpisode {
  episode_id: string;
  episode_guid?: string;
  episode_title: string;
  episode_description?: string;
  episode_url?: string;
  episode_image_url?: string;
  episode_duration?: number;
  posted_at?: string;
  transcription?: string;
  transcription_excerpt?: string;
  topics?: PodscanTopic[];
  // Nested podcast (when show_full_podcast=true)
  podcast_id?: string;
  podcast_name?: string;
  podcast_url?: string;
  podcast?: PodscanPodcast;
}

export interface PodscanTopic {
  topic_id: string;
  topic_name: string;
  topic_name_normalized?: string;
}

export interface PodscanEntity {
  entity_id: string;
  name: string;
  type: "person" | "organization" | "place" | "thing";
  company?: string;
  occupation?: string;
  industry?: string;
  description?: string;
  total_appearances?: number;
  hosts_count?: number;
  guests_count?: number;
  mentions_count?: number;
  sponsors_count?: number;
}

export interface PodscanEntityAppearance {
  episode_id: string;
  episode_title: string;
  podcast_id: string;
  podcast_name: string;
  role: "host" | "guest" | "sponsor" | "producer" | "mention";
  posted_at?: string;
}

export interface PodscanChartEntry {
  rank: number;
  podcast_id: string;
  podcast_name: string;
  publisher_name?: string;
  movement?: number;
}

// ---- Demographics (GET /podcasts/{id}/demographics, Premium+) ----
// Minimal shape: only the sections the ShowDemographics transform consumes.
// Per the API docs, values are AI-extracted and "might be null or partially
// available" — every field is optional/nullable.

export interface PodscanAgeDistributionEntry {
  /** "0-18" | "18-24" | "25-34" | "35-44" | "45-54" | "55-64" | "65+" */
  age: string;
  percentage: number;
}

export interface PodscanAgeGenderEntry {
  age: string;
  gender: string; // "male" | "female"
  percentage: number;
}

export interface PodscanDemographics {
  episodes_analyzed?: number;
  total_episodes?: number;
  /** Dominant age bracket, e.g. "25-34". */
  age?: string | null;
  /** heavily_male | mostly_male | leaning_male | balanced | leaning_female | mostly_female | heavily_female | diverse | mixed */
  gender_skew?: string | null;
  /** low | medium | high — not consumed yet (audience_purchase_power stays on the category proxy; see backlog). */
  purchasing_power?: string | null;
  education_level?: string | null;
  age_distribution?: PodscanAgeDistributionEntry[] | null;
  age_gender_distribution?: PodscanAgeGenderEntry[] | null;
}

// ---- Podcast analysis (GET /podcasts/{id}/analysis) ----
// Aggregated extraction data. Minimal shape: only the sections we consume
// (sponsor history). Sponsors are transcript-extracted and may include the
// show's own products / house ads — callers decide how to weigh them.

export interface PodscanSponsor {
  name: string;
  product_mentioned?: string | null;
  url?: string | null;
  /** Number of processed episodes this sponsor appeared on. */
  episode_count?: number;
}

export interface PodscanPodcastAnalysis {
  podcast_id: string;
  podcast_name?: string;
  /** Episodes with a processed extraction backing this analysis. */
  episodes_analyzed?: number;
  /** Most frequent sponsors across episodes (up to 50), episode_count desc. */
  sponsors?: PodscanSponsor[] | null;
}

// ---- Latest episode sponsors (GET /podcasts/{id}/latest/sponsor) ----
// The sponsors of the most recent episode that HAS sponsors — the only
// recency signal Podscan exposes (analysis sponsor objects carry no dates).
// sponsor_is_commercial is Podscan's own paid-read vs house-ad/self-promo
// discriminator, available only here.

export interface PodscanLatestSponsor {
  sponsor_name: string;
  sponsor_url?: string | null;
  sponsor_is_commercial?: boolean;
  sponsor_product_mentioned?: string | null;
  speaker_label?: string | null;
}

export interface PodscanLatestEpisodeSponsors {
  episode_id: string;
  episode_title?: string;
  /** When the latest sponsored episode posted — the freshness of this snapshot. */
  posted_at?: string;
  sponsors?: PodscanLatestSponsor[] | null;
}

// ---- Error Handling ----

export class PodscanError extends Error {
  constructor(
    message: string,
    /** Omitted on a timeout. HTTP failures still carry the status. */
    public status?: number,
    public rateLimitRemaining?: number,
    public retryAfter?: number
  ) {
    super(message);
    this.name = "PodscanError";
  }
}

// ---- Client ----

export class PodscanClient {
  private apiKey: string;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly timeoutMs: number;

  constructor(
    apiKey?: string,
    sleep?: (ms: number) => Promise<void>,
    timeoutMs: number = PODSCAN_FETCH_TIMEOUT_MS
  ) {
    const key = apiKey ?? process.env.PODSCAN_API_KEY;
    if (!key) {
      throw new Error("PODSCAN_API_KEY is not set");
    }
    this.apiKey = key;
    this.sleep = sleep ?? podscanSleep;
    this.timeoutMs = timeoutMs;
  }

  // ---- Private Helpers ----

  private async request<T>(
    path: string,
    params?: Record<string, string | number | boolean | undefined>,
    attempt: { retries: number; sleptMs: number; timeoutMs: number } = {
      retries: 2,
      sleptMs: 0,
      timeoutMs: this.timeoutMs,
    }
  ): Promise<T> {
    const url = new URL(`${PODSCAN_BASE_URL}${path}`);
    if (params) {
      for (const [key, value] of Object.entries(params)) {
        if (value !== undefined && value !== "") {
          url.searchParams.set(key, String(value));
        }
      }
    }

    let res: Response;
    try {
      res = await fetch(url.toString(), {
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          "Content-Type": "application/json",
        },
        next: { revalidate: 3600 }, // Cache for 1 hour
        signal: AbortSignal.timeout(attempt.timeoutMs),
      });
    } catch (err) {
      if (isPodscanTimeout(err)) {
        throw new PodscanError("Podscan API timeout");
      }
      throw err;
    }

    if (res.status === 429) {
      const remaining = res.headers.get("X-RateLimit-Remaining");
      const decision = decidePodscan429({
        retryAfterHeader: res.headers.get("Retry-After"),
        remainingHeader: remaining,
        retries: attempt.retries,
        sleptMs: attempt.sleptMs,
      });
      if (decision.action === "retry") {
        console.warn(`[podscan] Rate limited, retrying in ${decision.waitMs}ms...`);
        await this.sleep(decision.waitMs);
        return this.request<T>(path, params, {
          retries: attempt.retries - 1,
          sleptMs: attempt.sleptMs + decision.waitMs,
          timeoutMs: attempt.timeoutMs,
        });
      }
    }

    if (!res.ok) {
      const rateLimitHeader = res.headers.get("X-RateLimit-Remaining");
      const rateLimitRemaining =
        rateLimitHeader != null && rateLimitHeader.trim() !== ""
          ? Number(rateLimitHeader)
          : undefined;
      const retryAfter = parseRetryAfterSeconds(res.headers.get("Retry-After"));
      throw new PodscanError(
        `Podscan API error: ${res.status} ${res.statusText}`,
        res.status,
        rateLimitRemaining != null && Number.isFinite(rateLimitRemaining)
          ? rateLimitRemaining
          : undefined,
        retryAfter == null ? undefined : Math.round(retryAfter)
      );
    }

    return res.json() as Promise<T>;
  }

  // ---- Podcast Search ----

  /**
   * Search for podcasts at the SHOW level — by name, topic, or characteristics.
   * This is the right endpoint for discovering shows for campaign planning.
   * Returns podcast objects directly (not episodes).
   */
  async discoverPodcasts(options: {
    query?: string;
    perPage?: number;
    categoryIds?: string;
    podcastLanguage?: string;
    minAudienceSize?: number;
    maxAudienceSize?: number;
    hasSponsors?: boolean;
    isActive?: boolean;
    orderBy?: "best_match" | "audience_size" | "podcast_rating";
  }): Promise<{ data: PodscanPodcast[]; pagination: PodscanPagination }> {
    const res = await this.request<{
      podcasts?: PodscanPodcast[];
      data?: PodscanPodcast[];
      pagination: PodscanPagination;
    }>("/podcasts/search", {
      query: options.query,
      per_page: options.perPage ?? 25,
      category_ids: options.categoryIds,
      podcast_language: options.podcastLanguage ?? "en",
      min_audience_size: options.minAudienceSize,
      max_audience_size: options.maxAudienceSize,
      has_sponsors: options.hasSponsors,
      is_active: options.isActive ?? true,
      order_by: options.orderBy ?? "audience_size",
    });
    return { data: res.podcasts ?? res.data ?? [], pagination: res.pagination };
  }

  /**
   * Search for podcasts by querying episode transcripts and metadata.
   * Returns episodes with full podcast data attached.
   * Use this for brand mention monitoring and transcript search —
   * NOT for show discovery (use discoverPodcasts instead).
   */
  async searchEpisodes(options: {
    query: string;
    perPage?: number;
    categoryIds?: string;
    podcastLanguage?: string;
    minAudienceSize?: number;
    maxAudienceSize?: number;
    hasSponsors?: boolean;
    orderBy?: "best_match" | "created_at" | "posted_at" | "podcast_rating";
  }): Promise<{ data: PodscanEpisode[]; pagination: PodscanPagination }> {
    const res = await this.request<{
      episodes?: PodscanEpisode[];
      data?: PodscanEpisode[];
      pagination: PodscanPagination;
    }>("/episodes/search", {
      query: options.query,
      per_page: options.perPage ?? 10,
      show_full_podcast: true,
      exclude_transcript: true,
      category_ids: options.categoryIds,
      podcast_language: options.podcastLanguage,
      min_podcast_audience_size: options.minAudienceSize,
      max_podcast_audience_size: options.maxAudienceSize,
      has_sponsors: options.hasSponsors,
      order_by: options.orderBy ?? "best_match",
      show_only_fully_processed: true,
    });
    // Podscan API returns "episodes" key, not "data"
    return { data: res.episodes ?? res.data ?? [], pagination: res.pagination };
  }

  /**
   * @deprecated Use discoverPodcasts() for show discovery or searchEpisodes() for transcript search.
   * Kept for backward compatibility.
   */
  async searchPodcasts(options: {
    query: string;
    perPage?: number;
    categoryIds?: string;
    podcastLanguage?: string;
    minAudienceSize?: number;
    maxAudienceSize?: number;
    hasSponsors?: boolean;
    orderBy?: "best_match" | "created_at" | "posted_at" | "podcast_rating";
  }): Promise<{ data: PodscanEpisode[]; pagination: PodscanPagination }> {
    return this.searchEpisodes(options);
  }

  /**
   * Search for a specific podcast by name. Returns the best-matching
   * podcast data by searching episode titles for the show name.
   */
  async findPodcastByName(
    name: string
  ): Promise<PodscanPodcast | null> {
    const res = await this.searchPodcasts({
      query: name,
      perPage: 5,
      orderBy: "best_match",
    });

    if (!res.data || res.data.length === 0) return null;

    // Find the episode whose podcast name best matches the query
    const normalizedQuery = name.toLowerCase().trim();
    const match = res.data.find((ep) => {
      const podName = (ep.podcast?.podcast_name ?? ep.podcast_name ?? "")
        .toLowerCase()
        .trim();
      return podName === normalizedQuery || podName.includes(normalizedQuery);
    });

    if (match?.podcast) return match.podcast;
    // Fallback: return first result's podcast
    const first = res.data[0];
    return first.podcast ?? null;
  }

  // ---- Episode Transcript Search ----

  /**
   * Full-text search across episode transcripts.
   * Useful for finding brand mentions, ad reads, and sponsor segments.
   */
  async searchTranscripts(options: {
    query: string;
    podcastIds?: string;
    perPage?: number;
    since?: string;
    before?: string;
    searchFields?: string; // "transcription" | "title" | "description"
    minDuration?: number;
    maxDuration?: number;
    hasSponsors?: boolean;
  }): Promise<{ data: PodscanEpisode[]; pagination: PodscanPagination }> {
    const res = await this.request<{
      data: PodscanEpisode[];
      pagination: PodscanPagination;
    }>("/episodes/search", {
      query: options.query,
      podcast_ids: options.podcastIds,
      per_page: options.perPage ?? 10,
      since: options.since,
      before: options.before,
      search_fields: options.searchFields ?? "transcription",
      min_duration: options.minDuration,
      max_duration: options.maxDuration,
      has_sponsors: options.hasSponsors,
      show_full_podcast: true,
      remove_speaker_labels: false,
      transcript_formatter: "paragraph",
    });
    return res;
  }

  // ---- Sponsor Detection ----

  /**
   * Detect sponsors for a podcast by searching for entities with the
   * "sponsor" role that have appeared on the show.
   */
  async getSponsorsForPodcast(
    podcastId: string
  ): Promise<PodscanEntity[]> {
    // Get recent episodes, then pull entities from them
    const episodes = await this.request<{
      data: PodscanEpisode[];
      pagination: PodscanPagination;
    }>("/episodes/search", {
      podcast_ids: podcastId,
      per_page: 20,
      show_full_podcast: false,
      exclude_transcript: true,
      order_by: "posted_at",
      order_dir: "desc",
      has_sponsors: true,
      show_only_fully_processed: true,
    });

    if (!episodes.data || episodes.data.length === 0) return [];

    // Pull sponsor entities from each episode
    const sponsorMap = new Map<string, PodscanEntity>();
    for (const ep of episodes.data.slice(0, 10)) {
      try {
        const entities = await this.request<{
          sponsors?: PodscanEntity[];
        }>(`/episodes/${ep.episode_id}/entities`, {
          role: "sponsor",
        });
        if (entities.sponsors) {
          for (const sponsor of entities.sponsors) {
            if (!sponsorMap.has(sponsor.entity_id)) {
              sponsorMap.set(sponsor.entity_id, sponsor);
            }
          }
        }
      } catch {
        // Skip episodes that error — rate limits, etc.
        continue;
      }
    }

    return Array.from(sponsorMap.values());
  }

  /**
   * Search for a specific brand/entity across all podcasts.
   * Returns entity details with appearance counts.
   */
  async searchEntity(options: {
    query: string;
    type?: "person" | "organization" | "place" | "thing";
    role?: "host" | "guest" | "sponsor" | "producer" | "mention";
    minAppearances?: number;
    perPage?: number;
  }): Promise<{ data: PodscanEntity[]; pagination: PodscanPagination }> {
    const res = await this.request<{
      data: PodscanEntity[];
      pagination: PodscanPagination;
    }>("/entities/search", {
      query: options.query,
      type: options.type,
      role: options.role,
      min_appearances: options.minAppearances,
      per_page: options.perPage ?? 25,
      order_by: "best_match",
    });
    return res;
  }

  /**
   * Get all appearances for an entity — useful for finding which podcasts
   * a brand has sponsored.
   */
  async getEntityAppearances(
    entityId: string,
    options?: {
      role?: "host" | "guest" | "sponsor" | "producer" | "mention";
      from?: string;
      to?: string;
      podcastId?: string;
    }
  ): Promise<{ data: PodscanEntityAppearance[] }> {
    const res = await this.request<{
      data: PodscanEntityAppearance[];
    }>(`/entities/${entityId}/appearances`, {
      role: options?.role,
      from: options?.from,
      to: options?.to,
      podcast_id: options?.podcastId,
    });
    return res;
  }

  // ---- Contact Info ----

  /**
   * Retrieve host/producer entities for a podcast, which may include
   * contact-adjacent info (name, company, occupation).
   * Podscan doesn't expose direct email/phone — contact info comes from
   * entity metadata and RSS publisher fields.
   */
  async getShowContacts(
    podcastId: string
  ): Promise<{ hosts: PodscanEntity[]; producers: PodscanEntity[] }> {
    // Get a recent episode to pull host/producer entities
    const episodes = await this.request<{
      data: PodscanEpisode[];
    }>("/episodes/search", {
      podcast_ids: podcastId,
      per_page: 1,
      exclude_transcript: true,
      show_only_fully_processed: true,
      order_by: "posted_at",
      order_dir: "desc",
    });

    if (!episodes.data || episodes.data.length === 0) {
      return { hosts: [], producers: [] };
    }

    const ep = episodes.data[0];
    try {
      const entities = await this.request<{
        hosts?: PodscanEntity[];
        producers?: PodscanEntity[];
      }>(`/episodes/${ep.episode_id}/entities`);
      return {
        hosts: entities.hosts ?? [],
        producers: entities.producers ?? [],
      };
    } catch {
      return { hosts: [], producers: [] };
    }
  }

  // ---- Demographics ----

  /**
   * Aggregated listener demographics for a podcast (Premium+ endpoint).
   * Returns null when Podscan has no demographics for the show (404),
   * a data state, not an error. A short 429 retries inside request().
   * A Retry-After over 10s throws PodscanError immediately. A timeout
   * throws PodscanError with no status. Any other failure throws
   * PodscanError for the caller's fail-soft boundary.
   */
  async getPodcastDemographics(
    podcastId: string
  ): Promise<PodscanDemographics | null> {
    try {
      return await this.request<PodscanDemographics>(
        `/podcasts/${podcastId}/demographics`
      );
    } catch (err) {
      if (err instanceof PodscanError && err.status === 404) return null;
      throw err;
    }
  }

  // ---- Podcast Analysis ----

  /**
   * Aggregated analysis for a podcast — one call returns the full sponsor
   * history across processed episodes (vs. the ~11-request per-episode
   * entity walk in getSponsorsForPodcast). Returns null when Podscan has
   * no analysis for the show (404) — a data state, not an error. 429s
   * retry inside request(); any other failure throws PodscanError for the
   * caller's fail-soft boundary.
   */
  async getPodcastAnalysis(
    podcastId: string
  ): Promise<PodscanPodcastAnalysis | null> {
    try {
      return await this.request<PodscanPodcastAnalysis>(
        `/podcasts/${podcastId}/analysis`
      );
    } catch (err) {
      if (err instanceof PodscanError && err.status === 404) return null;
      throw err;
    }
  }

  /**
   * Sponsors of the most recent episode that has sponsors — the
   * "still running as of the last sponsored episode" snapshot. Returns
   * null when Podscan has none for the show (404) — a data state, not an
   * error; other failures throw PodscanError for the caller's fail-soft
   * boundary.
   */
  async getLatestEpisodeSponsors(
    podcastId: string
  ): Promise<PodscanLatestEpisodeSponsors | null> {
    try {
      return await this.request<PodscanLatestEpisodeSponsors>(
        `/podcasts/${podcastId}/latest/sponsor`
      );
    } catch (err) {
      if (err instanceof PodscanError && err.status === 404) return null;
      throw err;
    }
  }

  // ---- Charts & Rankings ----

  /**
   * Get chart rankings for a country/category — useful for identifying
   * trending shows to add to the database.
   */
  async getCharts(
    platform: "apple" | "spotify",
    countryCode: string,
    category: string,
    options?: { limit?: number }
  ): Promise<PodscanChartEntry[]> {
    const res = await this.request<PodscanChartEntry[]>(
      `/charts/${platform}/${countryCode}/${category}/top`,
      { limit: options?.limit ?? 50 }
    );
    return res;
  }

  /**
   * Get trending podcasts in a country.
   */
  async getTrending(
    countryCode: string = "us"
  ): Promise<
    {
      podcast_id: string;
      podcast_name: string;
      trending_score: number;
      platform: string;
      best_category: string;
    }[]
  > {
    const res = await this.request<
      {
        podcast_id: string;
        podcast_name: string;
        trending_score: number;
        platform: string;
        best_category: string;
      }[]
    >(`/charts/countries/${countryCode}/trending`);
    return res;
  }

  // ---- Categories ----

  async getCategories(): Promise<
    { category_id: string; category_name: string; category_display_name: string }[]
  > {
    const res = await this.request<
      { category_id: string; category_name: string; category_display_name: string }[]
    >("/categories");
    return res;
  }

  // ---- Recent Episodes ----

  /**
   * Get recently published episodes, optionally filtered by podcast.
   * Useful for checking if a show is still active.
   */
  async getRecentEpisodes(options?: {
    podcastIds?: string;
    since?: string;
    limit?: number;
    categoryIds?: string;
    hasSponsors?: boolean;
  }): Promise<{ data: PodscanEpisode[] }> {
    const res = await this.request<{ data: PodscanEpisode[] }>(
      "/episodes/recent",
      {
        podcast_ids: options?.podcastIds,
        since: options?.since,
        limit: options?.limit ?? 10,
        category_ids: options?.categoryIds,
        has_sponsors: options?.hasSponsors,
        exclude_transcript: true,
        show_full_podcast: true,
      }
    );
    return res;
  }
}

// ---- Singleton ----

let _client: PodscanClient | null = null;
let loggedPodscanUnavailable = false;

export function getPodscanClient(): PodscanClient {
  if (!podscanLiveEnabled()) {
    throw new Error("PODSCAN_API_KEY is not set");
  }
  if (!_client) {
    _client = new PodscanClient();
  }
  return _client;
}

/**
 * Safe version that returns null instead of throwing if the API key is missing.
 */
export function getPodscanClientSafe(): PodscanClient | null {
  if (!podscanLiveEnabled()) {
    if (!loggedPodscanUnavailable) {
      loggedPodscanUnavailable = true;
      console.log("PODSCAN_API_KEY not configured, skipping Podscan enrichment");
    }
    return null;
  }
  return getPodscanClient();
}

// ---- Helper: getPodcastDetails ----

/**
 * Convenience wrapper that finds a podcast by name and returns
 * full details including sponsors and contacts.
 */
export async function getPodcastDetails(client: PodscanClient, name: string): Promise<{
  podcast: PodscanPodcast | null;
  sponsors: PodscanEntity[];
  hosts: PodscanEntity[];
}> {
  const podcast = await client.findPodcastByName(name);
  if (!podcast) return { podcast: null, sponsors: [], hosts: [] };

  const [sponsorResult, contactResult] = await Promise.allSettled([
    client.getSponsorsForPodcast(podcast.podcast_id),
    client.getShowContacts(podcast.podcast_id),
  ]);

  return {
    podcast,
    sponsors: sponsorResult.status === "fulfilled" ? sponsorResult.value : [],
    hosts: contactResult.status === "fulfilled" ? contactResult.value.hosts : [],
  };
}
