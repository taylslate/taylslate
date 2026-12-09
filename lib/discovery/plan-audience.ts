// Media-plan audience. A number counts only when the show, an operator,
// an import, or YouTube supplied it. Anything else stays unknown.
// Lookups run a few at a time.

import type { ScoredShowRecord } from "@/lib/data/types";
import { createClient } from "@/lib/supabase/server";

const SHOW_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const OWNED_SOURCES = new Set([
  "onboarding",
  "agent_import",
  "show",
  "manual",
  "seed",
  "roster",
  "show_owner",
]);

export interface AudienceFacts {
  audience_size?: number | null;
  platform?: string | null;
  is_claimed?: boolean | null;
  ownership_status?: string | null;
  data_sources?: string[] | null;
  min_buy?: number | null;
  rate_card?: {
    midroll_cpm?: number | null;
    preroll_cpm?: number | null;
    postroll_cpm?: number | null;
    flat_rate?: number | null;
  } | null;
}

export function positiveCount(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : null;
}

/** The show, an operator, or an import stands behind this row's numbers. */
export function showOwnsNumbers(show: AudienceFacts): boolean {
  if (show.ownership_status === "claimed" || show.ownership_status === "verified") {
    return true;
  }
  if (show.is_claimed === true) return true;
  if (typeof show.min_buy === "number" && Number.isFinite(show.min_buy) && show.min_buy > 0) {
    return true;
  }
  const sources = show.data_sources ?? [];
  return sources.some((source) => OWNED_SOURCES.has(source));
}

const UNTRUSTED_SOURCES = new Set(["discovery", "direct_search"]);

/**
 * Downloads or views the show provided, or a YouTube measurement.
 * A discovery default is not a measurement.
 */
export function showProvidedAudience(show: AudienceFacts): number | null {
  const size = positiveCount(show.audience_size);
  if (size == null) return null;
  if (show.platform === "youtube") return size;
  if (showOwnsNumbers(show)) return size;
  return null;
}

/**
 * Audience used for discovery math. Show-provided and YouTube numbers count.
 * A discovery or direct-search copy does not. A row with no source tag keeps
 * the stored number.
 */
export function storedAudience(show: AudienceFacts): number | null {
  const provided = showProvidedAudience(show);
  if (provided != null) return provided;
  const size = positiveCount(show.audience_size);
  if (size == null) return null;
  const sources = show.data_sources ?? [];
  if (sources.some((source) => UNTRUSTED_SOURCES.has(source))) return null;
  return size;
}

type CpmPlacement = "pre-roll" | "mid-roll" | "post-roll" | "preroll" | "midroll" | "postroll";

/** A placement CPM from a rate card the show or an operator entered. */
export function showProvidedCpm(show: AudienceFacts, placement: CpmPlacement): number | null {
  if (!showOwnsNumbers(show)) return null;
  const card = show.rate_card;
  if (!card) return null;
  const key =
    placement === "pre-roll" || placement === "preroll"
      ? "preroll_cpm"
      : placement === "post-roll" || placement === "postroll"
        ? "postroll_cpm"
        : "midroll_cpm";
  return positiveCount(card[key]);
}

type AudienceRow = AudienceFacts & { id: string };

async function loadAudienceRows(ids: string[]): Promise<AudienceRow[] | null> {
  if (ids.length === 0) return [];
  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("shows")
      .select(
        "id, audience_size, platform, is_claimed, ownership_status, data_sources, min_buy, rate_card"
      )
      .in("id", ids);
    if (error) {
      console.error("[plan-audience] show read failed");
      return null;
    }
    return (data ?? []) as AudienceRow[];
  } catch (err) {
    console.error(
      "[plan-audience] show read failed",
      err instanceof Error ? err.name : "error"
    );
    return null;
  }
}

export async function resolvePlanAudiences(
  records: ScoredShowRecord[]
): Promise<ScoredShowRecord[]> {
  const ids = records.map((row) => row.podcastId).filter((id) => SHOW_ID.test(id));
  const rows = await loadAudienceRows(ids);
  if (rows == null) return records;
  const byId = new Map(rows.map((row) => [row.id, row]));

  const resolved = await mapBounded(records, 5, async (record) => {
    const show = byId.get(record.podcastId);
    if (!show) {
      if (record.audienceIsEstimate) {
        return { ...record, audienceSize: 0, audienceIsEstimate: true };
      }
      return record;
    }
    const audience = storedAudience(show);
    if (audience == null) {
      return { ...record, audienceSize: 0, audienceIsEstimate: true };
    }
    return {
      ...record,
      audienceSize: audience,
      audienceIsEstimate: false,
    };
  });
  return resolved;
}

async function mapBounded<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>
): Promise<R[]> {
  if (items.length === 0) return [];
  const out = new Array<R>(items.length);
  let cursor = 0;
  async function worker() {
    for (;;) {
      const index = cursor;
      cursor += 1;
      if (index >= items.length) return;
      out[index] = await fn(items[index]);
    }
  }
  const workers = Math.min(limit, items.length);
  await Promise.all(Array.from({ length: workers }, () => worker()));
  return out;
}
