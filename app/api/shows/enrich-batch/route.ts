// ============================================================
// POST /api/shows/enrich-batch
// Batch enrichment: enriches all of an agent's shows that have
// stale or missing API data (last_api_refresh null or >7 days).
//
// Rate limits:
//   - catalog: 6 seconds between requests (trial: 10 req/min)
//   - YouTube: 1 second between requests
// ============================================================

import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import {
  getShowsNeedingEnrichment,
  updateShowEnrichment,
} from "@/lib/data/queries";
import { matchOpenCatalogShow } from "@/lib/catalog/read";
import { getYouTubeClientSafe } from "@/lib/enrichment/youtube";
import { canEditShow } from "@/lib/shows/can-edit-show";

const YOUTUBE_DELAY_MS = 1000;

async function fillFromOpenCatalog(show: {
  id: string;
  name: string;
  rss_url?: string | null;
  apple_id?: string | null;
}): Promise<boolean> {
  const row = await matchOpenCatalogShow({
    appleId: show.apple_id,
    title: show.name,
  });
  if (!row) return false;
  const enrichmentData: Record<string, unknown> = {};
  if (row.feed_url && !show.rss_url) enrichmentData.rss_url = row.feed_url;
  if (row.apple_id && !show.apple_id) enrichmentData.apple_id = row.apple_id;
  if (Object.keys(enrichmentData).length > 0) {
    await updateShowEnrichment(show.id, {
      ...enrichmentData,
      data_sources: ["open_catalog"],
    });
  }
  return true;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function POST() {
  try {
    // ---- Auth ----
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    // ---- Get shows needing enrichment ----
    const shows = await getShowsNeedingEnrichment(user.id);

    if (shows.length === 0) {
      return NextResponse.json({
        message: "All shows are up to date",
        enriched: 0,
        skipped: 0,
        errors: 0,
      });
    }

    const youtube = getYouTubeClientSafe();

    let enriched = 0;
    let skipped = 0;
    let errorCount = 0;
    const details: { show_id: string; name: string; status: string; source?: string }[] = [];

    for (const show of shows) {
      if (!(await canEditShow(user.id, show.id))) {
        skipped++;
        details.push({
          show_id: show.id,
          name: show.name,
          status: "skipped",
          source: "not_permitted",
        });
        continue;
      }
      try {
        if (show.platform === "podcast") {
          const filled = await fillFromOpenCatalog(show);
          if (filled) {
            enriched++;
            details.push({ show_id: show.id, name: show.name, status: "enriched", source: "open_catalog" });
            continue;
          }
          skipped++;
          details.push({ show_id: show.id, name: show.name, status: "skipped", source: "no_catalog_match" });
          continue;
        } else if (show.platform === "youtube") {
          if (!youtube) {
            skipped++;
            details.push({ show_id: show.id, name: show.name, status: "skipped", source: "no_youtube_key" });
            continue;
          }

          let channelId = show.youtube_channel_id;
          if (!channelId) {
            const results = await youtube.searchChannels(show.name, 1);
            if (results.length === 0) {
              skipped++;
              details.push({ show_id: show.id, name: show.name, status: "not_found" });
              await updateShowEnrichment(show.id, { data_sources: [] });
              await delay(YOUTUBE_DELAY_MS);
              continue;
            }
            channelId = results[0].channelId;
          }

          const [channelDetails, recentStats] = await Promise.all([
            youtube.getChannelDetails(channelId),
            youtube.getRecentVideoStats(channelId, 10),
          ]);

          if (!channelDetails) {
            skipped++;
            details.push({ show_id: show.id, name: show.name, status: "channel_error" });
            await delay(YOUTUBE_DELAY_MS);
            continue;
          }

          const enrichmentData: Record<string, unknown> = {
            youtube_channel_id: channelId,
            data_sources: ["youtube_api"],
          };
          if (recentStats.averageViews > 0) enrichmentData.audience_size = recentStats.averageViews;
          if (channelDetails.description) enrichmentData.description = channelDetails.description;
          if (channelDetails.thumbnailUrl) enrichmentData.image_url = channelDetails.thumbnailUrl;
          if (channelDetails.topicCategories.length > 0) enrichmentData.categories = channelDetails.topicCategories;

          await updateShowEnrichment(show.id, enrichmentData);
          enriched++;
          details.push({ show_id: show.id, name: show.name, status: "enriched", source: "youtube_api" });

          await delay(YOUTUBE_DELAY_MS);
        }
      } catch (err) {
        errorCount++;
        console.error(`[enrich-batch] Error enriching ${show.name}:`, err);
        details.push({ show_id: show.id, name: show.name, status: "error" });
      }
    }

    return NextResponse.json({
      message: `Batch enrichment complete`,
      enriched,
      skipped,
      errors: errorCount,
      total: shows.length,
      details,
    });
  } catch (err) {
    console.error("[enrich-batch] Unexpected error:", err);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
