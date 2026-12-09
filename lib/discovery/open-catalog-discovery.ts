// Podcast discovery from public.open_catalog. No catalog call.
// Audience is unknown unless a stored range is already on the row.

import { categoriesForInterests } from "@/lib/catalog/interest-categories";
import { openCatalogReadEnabled } from "@/lib/catalog/flags";
import { searchOpenCatalog, type OpenCatalogRow } from "@/lib/catalog/read";
import type { Show } from "@/lib/data/types";
import { openCatalogRowToShow } from "./format-discovered-show";

export const OPEN_CATALOG_DISCOVERY_CAP = 120;
export const OPEN_CATALOG_STALE_DAYS = 120;
export const OPEN_CATALOG_FRESH_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;
const EMPTY_CATALOG = "The podcast catalog returned no shows.";

export interface OpenCatalogDiscoveryBrief {
  target_interests: string[];
  keywords: string[];
  ring_terms?: string[];
}

function takeTerms(values: string[] | undefined, max: number): string[] {
  const out: string[] = [];
  for (const value of values ?? []) {
    const trimmed = value.trim();
    if (!trimmed) continue;
    out.push(trimmed);
    if (out.length >= max) break;
  }
  return out;
}

function ageMs(value: string | null, now: number): number | null {
  if (!value) return null;
  const at = Date.parse(value);
  if (!Number.isFinite(at)) return null;
  return now - at;
}

function rankRow(row: OpenCatalogRow, terms: string[], categories: string[], now: number): number {
  const title = row.title.toLowerCase();
  const author = (row.author ?? "").toLowerCase();
  let score = 0;
  for (const term of terms) {
    const needle = term.toLowerCase();
    if (!needle) continue;
    if (title.includes(needle)) score += 3;
    if (author.includes(needle)) score += 1;
  }
  const have = new Set(row.categories.map((category) => category.toLowerCase()));
  let categoryScore = 0;
  for (const category of categories) {
    if (have.has(category.toLowerCase())) categoryScore += 2;
  }
  score += Math.min(categoryScore, 6);
  const age = ageMs(row.last_episode_at, now);
  if (age != null && age <= OPEN_CATALOG_FRESH_DAYS * DAY_MS) score += 1;
  const episodes = row.episode_count;
  if (typeof episodes === "number" && Number.isFinite(episodes) && episodes > 0) {
    score += Math.min(Math.log10(episodes), 1);
  }
  return score;
}

export async function discoverFromOpenCatalog(
  brief: OpenCatalogDiscoveryBrief,
  errors: string[],
  now: number = Date.now()
): Promise<Show[]> {
  if (!openCatalogReadEnabled()) return [];
  const terms = [...takeTerms(brief.keywords, 6), ...takeTerms(brief.ring_terms, 4)];
  const categories = categoriesForInterests(brief.target_interests);
  const rows = await searchOpenCatalog({ terms, categories });
  const staleBefore = now - OPEN_CATALOG_STALE_DAYS * DAY_MS;
  const fresh = rows.filter((row) => {
    if (!row.feed_url && !row.apple_id) return false;
    const at = row.last_episode_at ? Date.parse(row.last_episode_at) : NaN;
    return Number.isFinite(at) && at >= staleBefore;
  });
  fresh.sort((a, b) => {
    const delta = rankRow(b, terms, categories, now) - rankRow(a, terms, categories, now);
    if (delta !== 0) return delta;
    return a.podcast_index_id - b.podcast_index_id;
  });
  const shows = fresh.slice(0, OPEN_CATALOG_DISCOVERY_CAP).map((row) => openCatalogRowToShow(row));
  if (shows.length === 0) {
    errors.push(EMPTY_CATALOG);
    console.warn("[open-catalog] empty");
  }
  return shows;
}
