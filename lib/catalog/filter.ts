// Keep rules for one Podcast Index dump row.
// A row is counted once, in this order: duplicate, dead, language,
// episode count, newest episode, categories.

export const ACTIVE_WINDOW_SECONDS = 90 * 24 * 60 * 60;
export const MIN_EPISODE_COUNT = 10;

export type DropReason = "duplicate" | "dead" | "language" | "episode_count" | "stale" | "categories";

export interface DumpShow {
  id: number;
  feedUrl: string | null;
  title: string;
  author: string;
  language: string;
  dead: number | null;
  episodeCount: number | null;
  newestItemPubdate: number | null;
  oldestItemPubdate: number | null;
  itunesId: number | null;
  duplicateOf: number | null;
  categories: string[];
}

export interface FilterCounts {
  scanned: number;
  kept: number;
  duplicate: number;
  dead: number;
  language: number;
  episodeCount: number;
  stale: number;
  categories: number;
}

export function isEnglish(language: string): boolean {
  const value = language.trim().toLowerCase();
  return value === "en" || value.startsWith("en-") || value.startsWith("en_");
}

export function classifyDumpShow(show: DumpShow, nowSeconds: number): DropReason | null {
  if (show.duplicateOf != null && show.duplicateOf !== 0) return "duplicate";
  if (show.dead == null || show.dead !== 0) return "dead";
  if (!isEnglish(show.language)) return "language";
  if (show.episodeCount == null || show.episodeCount < MIN_EPISODE_COUNT) return "episode_count";
  const cutoff = nowSeconds - ACTIVE_WINDOW_SECONDS;
  if (show.newestItemPubdate == null || show.newestItemPubdate < cutoff) return "stale";
  if (!show.categories.some((category) => category.trim().length > 0)) return "categories";
  return null;
}

export function countShows(shows: readonly DumpShow[], nowSeconds: number): FilterCounts {
  const counts: FilterCounts = {
    scanned: shows.length,
    kept: 0,
    duplicate: 0,
    dead: 0,
    language: 0,
    episodeCount: 0,
    stale: 0,
    categories: 0,
  };
  for (const show of shows) {
    const reason = classifyDumpShow(show, nowSeconds);
    if (reason == null) counts.kept += 1;
    else if (reason === "episode_count") counts.episodeCount += 1;
    else counts[reason] += 1;
  }
  return counts;
}

export function emptyShow(overrides: Partial<DumpShow> & Pick<DumpShow, "id">): DumpShow {
  return {
    feedUrl: "https://shows.example/feed.xml",
    title: "Show",
    author: "Host",
    language: "en",
    dead: 0,
    episodeCount: 20,
    newestItemPubdate: 0,
    oldestItemPubdate: 0,
    itunesId: null,
    duplicateOf: null,
    categories: ["Society"],
    ...overrides,
  };
}
