import type { AppleRecord, RssRecord } from "./checkpoint";
import type { DumpShow } from "./filter";
import { cleanText, normalizeEmail } from "./text";
import { cleanHttpUrl } from "./url";

export const OPEN_CATALOG_TABLE = "open_catalog";
export const OPEN_CATALOG_SOURCE = "podcast_index";

export function catalogRow(
  show: DumpShow,
  rss: RssRecord | undefined,
  apple: AppleRecord | undefined,
  fetchedAt: string
): Record<string, unknown> {
  const title = cleanText(show.title, 500) || "Untitled";
  const author = cleanText(show.author, 500);
  const language = cleanText(show.language, 35);
  const cadence = rss?.ok && rss.episodesPerWeek != null && rss.episodesPerWeek >= 0
    ? Math.round(rss.episodesPerWeek * 100) / 100
    : null;
  return {
    podcast_index_id: show.id,
    apple_id: show.itunesId != null && show.itunesId > 0 ? String(show.itunesId) : null,
    feed_url: cleanHttpUrl(show.feedUrl),
    apple_feed_url: cleanHttpUrl(apple?.feedUrl ?? null),
    title,
    author: author || null,
    language: language || null,
    categories: show.categories.map((category) => cleanText(category, 80)).filter(Boolean).slice(0, 10),
    episode_count: show.episodeCount,
    first_episode_at: unixToIso(show.oldestItemPubdate),
    last_episode_at: unixToIso(show.newestItemPubdate),
    cadence_episodes_per_week: cadence,
    owner_email: rss?.ok ? normalizeEmail(rss.ownerEmail) : null,
    recent_episodes: rss?.ok ? rss.recentEpisodes.slice(0, 20) : null,
    audience_low: null,
    audience_high: null,
    audience_confidence: null,
    source: OPEN_CATALOG_SOURCE,
    fetched_at: fetchedAt,
    rss_fetched_at: rss?.fetchedAt ?? null,
    apple_fetched_at: apple?.fetchedAt ?? null,
    updated_at: fetchedAt,
  };
}

function unixToIso(seconds: number | null): string | null {
  if (seconds == null || !Number.isFinite(seconds) || seconds <= 0) return null;
  const date = new Date(seconds * 1000);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}
