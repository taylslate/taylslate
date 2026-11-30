// Media-plan audience. Claimed or self-reported first, then a live Podscan
// value, then a non-Podscan measurement, else unknown. The stored
// scored_shows audience is not treated as a Podscan measurement.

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

  const next: ScoredShowRecord[] = [];
  for (const record of records) {
    const show = byId.get(record.podcastId);
    if (!show) {
      // No row to tell claimed from a stored Podscan copy. An explicit
      // estimate flag means the snapshot was Podscan-derived: drop it.
      if (record.audienceIsEstimate) {
        next.push({ ...record, audienceSize: 0, audienceIsEstimate: true });
      } else {
        next.push(record);
      }
      continue;
    }
    const claimed = claimedAudienceSize(show);
    const audience = await resolveAudienceSize(show);
    if (audience == null) {
      next.push({ ...record, audienceSize: 0, audienceIsEstimate: true });
      continue;
    }
    const fromPodscan = claimed == null && show.platform !== "youtube";
    next.push({
      ...record,
      audienceSize: audience,
      audienceIsEstimate: fromPodscan ? true : record.audienceIsEstimate,
    });
  }
  return next;
}
