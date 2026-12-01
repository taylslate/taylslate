// Media-plan audience. Same order as resolveAudienceSize: claimed or
// self-reported, then a stored non-Podscan measurement, then a live
// Podscan value, else unknown. Lookups run a few at a time.

import type { ScoredShowRecord } from "@/lib/data/types";
import {
  claimedAudienceSize,
  resolveAudienceSize,
  type AudienceShow,
} from "@/lib/podscan/live";
import { createClient } from "@/lib/supabase/server";

const SHOW_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type AudienceRow = AudienceShow & { id: string };

async function loadAudienceRows(ids: string[]): Promise<AudienceRow[] | null> {
  if (ids.length === 0) return [];
  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("shows")
      .select(
        "id, audience_size, podscan_id, platform, is_claimed, ownership_status, data_sources, min_buy"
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
      // No row to tell claimed from a stored Podscan copy. An explicit
      // estimate flag means the snapshot was Podscan-derived: drop it.
      if (record.audienceIsEstimate) {
        return { ...record, audienceSize: 0, audienceIsEstimate: true };
      }
      return record;
    }
    const claimed = claimedAudienceSize(show);
    const audience = await resolveAudienceSize(show);
    if (audience == null) {
      return { ...record, audienceSize: 0, audienceIsEstimate: true };
    }
    const fromPodscan = claimed == null && show.platform !== "youtube";
    return {
      ...record,
      audienceSize: audience,
      audienceIsEstimate: fromPodscan ? true : record.audienceIsEstimate,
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
