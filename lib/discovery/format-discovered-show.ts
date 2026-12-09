// ============================================================
// FORMAT DISCOVERED SHOWS
// Converts open-catalog rows and YouTube channel responses into
// the Show type so they can be processed like database shows.
// ============================================================

import type { Platform, Show, ShowRateCard, ShowDemographics } from "@/lib/data/types";
import {
  wikipediaTopicUrlToLabel,
  type YouTubeChannelDetails,
  type YouTubeRecentStats,
} from "@/lib/enrichment/youtube";
import { cadenceFromEpisodesPerWeek } from "@/lib/catalog/audience-range";

/**
 * Decode HTML entities in catalog titles and descriptions.
 * Handles &amp; &lt; &gt; &quot; &#39; and numeric entities.
 */
function decodeHTMLEntities(text: string): string {
  return text
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(parseInt(code, 10)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'");
}

/**
 * Industry-standard CPM defaults by audience tier.
 * These are conservative estimates — agent-provided rates always override.
 */
function getDefaultPodcastRateCard(audienceSize: number): ShowRateCard {
  if (audienceSize >= 200000) {
    return { midroll_cpm: 35, preroll_cpm: 25, postroll_cpm: 18 };
  }
  if (audienceSize >= 50000) {
    return { midroll_cpm: 28, preroll_cpm: 20, postroll_cpm: 14 };
  }
  if (audienceSize >= 10000) {
    return { midroll_cpm: 22, preroll_cpm: 15, postroll_cpm: 10 };
  }
  return { midroll_cpm: 18, preroll_cpm: 12, postroll_cpm: 8 };
}

/**
 * YouTube flat-rate defaults by subscriber count.
 * Per CLAUDE.md: $2K-$20K based on cultural significance.
 */
function getDefaultYouTubeFlatRate(subscriberCount: number): number {
  if (subscriberCount >= 1000000) return 15000;
  if (subscriberCount >= 500000) return 10000;
  if (subscriberCount >= 100000) return 5000;
  return 2000;
}


export interface OpenCatalogShowSource {
  podcast_index_id: number;
  title: string;
  author?: string | null;
  categories?: string[] | null;
  feed_url?: string | null;
  apple_id?: string | null;
  episode_count?: number | null;
  cadence_episodes_per_week?: number | null;
  audience_low?: number | null;
  audience_high?: number | null;
}

function positiveAudienceEnd(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
}

function episodeCadenceFromCatalog(episodesPerWeek: number | null | undefined): Show["episode_cadence"] {
  const cadence = cadenceFromEpisodesPerWeek(
    typeof episodesPerWeek === "number" ? episodesPerWeek : null
  );
  if (cadence === "daily") return "daily";
  if (cadence === "slower") return "biweekly";
  return "weekly";
}

export function openCatalogRowToShow(row: OpenCatalogShowSource): Show {
  const low = positiveAudienceEnd(row.audience_low);
  const high = positiveAudienceEnd(row.audience_high);
  const audienceSize = low != null && high != null ? Math.round((low + high) / 2) : 0;
  const categories = (row.categories ?? []).filter((category) => category.trim() !== "");
  const now = new Date().toISOString();
  const author = row.author?.trim() ?? "";
  return {
    id: `discovered-opencatalog-${row.podcast_index_id}`,
    name: decodeHTMLEntities(row.title),
    platform: "podcast",
    description: "",
    categories,
    tags: [],
    network: author || undefined,
    contact: { name: "", email: "", method: "email" },
    audience_size: audienceSize,
    ...(low != null ? { audience_low: low } : {}),
    ...(high != null ? { audience_high: high } : {}),
    demographics: {} as ShowDemographics,
    audience_interests: categories,
    rate_card: getDefaultPodcastRateCard(audienceSize),
    price_type: "cpm",
    ad_formats: ["host_read"],
    episode_cadence: episodeCadenceFromCatalog(row.cadence_episodes_per_week),
    avg_episode_length_min: 45,
    current_sponsors: [],
    past_sponsors: [],
    apple_id: row.apple_id?.trim() || undefined,
    rss_url: row.feed_url?.trim() || undefined,
    data_sources: ["open_catalog"],
    is_claimed: false,
    is_verified: false,
    created_at: now,
    updated_at: now,
  };
}


export type ShowPersistInput = Partial<Show> & { name: string; platform: Platform };

/** Fields discovery may store for an open-catalog or YouTube show. */
export function persistPayloadForShow(show: Show): ShowPersistInput {
  return {
    name: show.name,
    platform: show.platform,
    description: show.description,
    image_url: show.image_url,
    categories: show.categories ?? [],
    audience_interests: show.audience_interests ?? [],
    tags: show.tags ?? [],
    network: show.network,
    contact: show.contact,
    audience_size: show.audience_size,
    audience_low: show.audience_low,
    audience_high: show.audience_high,
    demographics: show.demographics,
    audience_purchase_power: show.audience_purchase_power,
    rate_card: show.rate_card,
    price_type: show.price_type,
    ad_formats: show.ad_formats,
    current_sponsors: show.current_sponsors ?? [],
    apple_id: show.apple_id,
    spotify_id: show.spotify_id,
    youtube_channel_id: show.youtube_channel_id,
    rss_url: show.rss_url,
    surfaces: show.surfaces,
    medium_priors: show.medium_priors,
    data_sources: show.data_sources ?? ["discovery"],
    is_claimed: false,
    is_verified: false,
  };
}

/**
 * Topic label for the show. A Wikipedia URL becomes the article title.
 * Labels the client already converted pass through.
 */
function asYouTubeTopicLabel(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  if (/wikipedia\.org\/wiki\//i.test(trimmed) || /^https?:\/\//i.test(trimmed)) {
    return wikipediaTopicUrlToLabel(trimmed);
  }
  return trimmed;
}

/**
 * Topics plus channel keywords, on the same fields a podcast's genres use
 * (categories and audience_interests). Empty when the channel has neither.
 */
export function youtubeTopicLabels(channel: YouTubeChannelDetails): string[] {
  const raw = [...(channel.topicCategories ?? []), ...(channel.keywords ?? [])];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const label = asYouTubeTopicLabel(item);
    if (!label) continue;
    const key = label.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(label);
  }
  return out;
}

/**
 * Convert a YouTube channel to a Taylslate Show.
 */
export function youtubeChannelToShow(
  channel: YouTubeChannelDetails,
  recentStats?: YouTubeRecentStats
): Show {
  // Audience size = average views per video (more useful than subscriber count)
  const audienceSize = recentStats?.averageViews ??
    Math.round(channel.totalViewCount / Math.max(channel.videoCount, 1));

  const now = new Date().toISOString();
  const topics = youtubeTopicLabels(channel);

  return {
    id: `discovered-youtube-${channel.channelId}`,
    name: channel.title,
    platform: "youtube",
    description: channel.description ?? "",
    image_url: channel.thumbnailUrl ?? undefined,

    categories: topics,
    tags: [],

    network: undefined,
    contact: {
      name: channel.title,
      email: "",
      method: "email",
    },
    agent_id: undefined,

    audience_size: audienceSize,
    demographics: {} as ShowDemographics,
    audience_interests: topics,

    rate_card: { flat_rate: getDefaultYouTubeFlatRate(channel.subscriberCount) },
    price_type: "flat_rate",
    min_buy: undefined,

    ad_formats: ["integration"],
    episode_cadence: "weekly",
    avg_episode_length_min: 15,

    current_sponsors: [],
    past_sponsors: [],

    apple_id: undefined,
    spotify_id: undefined,
    youtube_channel_id: channel.channelId,
    rss_url: undefined,

    is_claimed: false,
    is_verified: false,

    available_slots: undefined,
    next_available_date: undefined,

    created_at: now,
    updated_at: now,
  };
}
