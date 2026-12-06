// ============================================================
// POST /api/shows/[id]/enrich
// Enriches a show record with data from external APIs:
//   - Podcasts: Podscan (primary), Rephonic (fallback)
//   - YouTube: YouTube Data API v3
//
// Agent-provided CPMs, rate_card, and audience_size (if set)
// ALWAYS take precedence over API data. Only empty/missing fields
// are filled in from external APIs.
// ============================================================

import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import {
  updateShowEnrichment,
  backfillShowPodscanData,
} from "@/lib/data/queries";
import {
  getPodscanClientSafe,
  getPodcastDetails,
  PodscanError,
} from "@/lib/enrichment/podscan";
import { isVerifiedPodcastMatch } from "@/lib/enrichment/podscan-match";
import { matchOpenCatalogShow } from "@/lib/catalog/read";
import { getYouTubeClientSafe } from "@/lib/enrichment/youtube";
import { getRephonicClientSafe } from "@/lib/enrichment/rephonic";
import { canEditShow } from "@/lib/shows/can-edit-show";
import { SHOW_READ_COLUMNS } from "@/lib/shows/read-columns";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(request: NextRequest, context: RouteContext) {
  try {
    // ---- Auth ----
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await context.params;

    // ---- Load existing show ----
    const { data: show, error: showError } = await supabase
      .from("shows")
      .select(SHOW_READ_COLUMNS)
      .eq("id", id)
      .single();

    if (showError || !show) {
      return NextResponse.json({ error: "Show not found" }, { status: 404 });
    }
    const row = show as unknown as Record<string, unknown>;

    if (!(await canEditShow(user.id, id))) {
      return NextResponse.json(
        { error: "You don't have permission to edit this show" },
        { status: 403 }
      );
    }

    // ---- Route by platform ----
    if (row.platform === "youtube") {
      return await enrichYouTube(row, id);
    } else {
      return await enrichPodcast(row, id);
    }
  } catch (err) {
    console.error("[enrich] Unexpected error:", err);
    if (err instanceof PodscanError) {
      const status = err.status ?? 502;
      return NextResponse.json(
        { error: "Could not enrich this show from Podscan." },
        { status: status >= 500 ? 502 : status }
      );
    }
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}

// ---- Podcast Enrichment (Podscan → Rephonic fallback) ----

async function enrichPodcast(
  show: Record<string, unknown>,
  showId: string
) {
  // Try Podscan first
  const podscan = getPodscanClientSafe();
  if (podscan) {
    const { podcast, sponsors } = await getPodcastDetails(
      podscan,
      show.name as string
    );

    if (podcast) {
      // RSS URL is the show's feed, not a Podscan metric. Nothing else from
      // this payload is stored. Audience, demographics, sponsors, art, and
      // description stay on the live lookup.
      const enrichmentData: Record<string, unknown> = {};
      if (podcast.rss_url && !show.rss_url) {
        enrichmentData.rss_url = podcast.rss_url;
      }

      const enrichedShow =
        Object.keys(enrichmentData).length > 0
          ? await updateShowEnrichment(showId, enrichmentData)
          : null;

      // Persist podscan_id only on a VERIFIED match (rss/name equality) —
      // getPodcastDetails matches by name search with a first-result
      // fallback, which is fine for display enrichment but not for a durable
      // id write (a wrong podscan_id silently poisons demographics).
      // Fill-empty-only: an existing podscan_id is never overwritten.
      const verifiedMatch = isVerifiedPodcastMatch(
        {
          name: show.name as string,
          rss_url: show.rss_url as string | null,
        },
        podcast
      );
      let podscanIdPersisted = false;
      if (verifiedMatch && !show.podscan_id) {
        podscanIdPersisted = await backfillShowPodscanData(showId, {
          podscan_id: podcast.podcast_id,
        });
      }

      return NextResponse.json({
        message: "Show enriched successfully via Podscan",
        show_id: showId,
        source: "podscan",
        podscan_id: podcast.podcast_id,
        podscan_id_verified: verifiedMatch,
        podscan_id_persisted: podscanIdPersisted,
        sponsors_found: sponsors.length,
        show: enrichedShow,
      });
    }
  }

  const fromCatalog = await enrichFromOpenCatalog(show, showId);
  if (fromCatalog) return fromCatalog;

  // Fallback: try Rephonic
  const rephonic = getRephonicClientSafe();
  if (rephonic) {
    const podcast = await rephonic.getPodcastDetails(show.name as string);
    if (podcast) {
      // Rephonic stub returns null for now
      return NextResponse.json({
        message: "Rephonic enrichment not yet implemented",
        show_id: showId,
        source: "rephonic",
      });
    }
  }

  return NextResponse.json(
    {
      error: "Could not enrich podcast — no API returned results",
      show_name: show.name,
      apis_tried: [
        podscan ? "podscan" : null,
        rephonic ? "rephonic" : null,
      ].filter(Boolean),
    },
    { status: 404 }
  );
}

async function enrichFromOpenCatalog(
  show: Record<string, unknown>,
  showId: string
): Promise<NextResponse | null> {
  const row = await matchOpenCatalogShow({
    appleId: typeof show.apple_id === "string" ? show.apple_id : null,
    title: typeof show.name === "string" ? show.name : null,
  });
  if (!row) return null;
  const enrichmentData: Record<string, unknown> = {};
  if (row.feed_url && !show.rss_url) enrichmentData.rss_url = row.feed_url;
  if (row.apple_id && !show.apple_id) enrichmentData.apple_id = row.apple_id;
  const enrichedShow =
    Object.keys(enrichmentData).length > 0
      ? await updateShowEnrichment(showId, {
          ...enrichmentData,
          data_sources: ["open_catalog"],
        })
      : null;
  return NextResponse.json({
    message: "Show enriched successfully via open catalog",
    show_id: showId,
    source: "open_catalog",
    show: enrichedShow,
  });
}

// ---- YouTube Enrichment ----

async function enrichYouTube(
  show: Record<string, unknown>,
  showId: string
) {
  const youtube = getYouTubeClientSafe();
  if (!youtube) {
    return NextResponse.json(
      { error: "YouTube API key not configured" },
      { status: 503 }
    );
  }

  // Determine channel ID — use stored one or search by name
  let channelId = show.youtube_channel_id as string | undefined;

  if (!channelId) {
    const results = await youtube.searchChannels(show.name as string, 3);
    if (results.length === 0) {
      return NextResponse.json(
        { error: "YouTube channel not found", show_name: show.name },
        { status: 404 }
      );
    }
    // Use the first result
    channelId = results[0].channelId;
  }

  // Fetch channel details and recent video stats in parallel
  const [channelDetails, recentStats] = await Promise.all([
    youtube.getChannelDetails(channelId),
    youtube.getRecentVideoStats(channelId, 10),
  ]);

  if (!channelDetails) {
    return NextResponse.json(
      { error: "Could not fetch YouTube channel details" },
      { status: 404 }
    );
  }

  const enrichmentData: Record<string, unknown> = {
    youtube_channel_id: channelId,
    audience_size: recentStats.averageViews > 0 ? recentStats.averageViews : undefined,
    description: channelDetails.description || undefined,
    image_url: channelDetails.thumbnailUrl || undefined,
    categories: channelDetails.topicCategories.length > 0 ? channelDetails.topicCategories : undefined,
    data_sources: ["youtube_api"],
  };

  // Remove undefined values
  for (const key of Object.keys(enrichmentData)) {
    if (enrichmentData[key] === undefined) delete enrichmentData[key];
  }

  const enrichedShow = await updateShowEnrichment(showId, enrichmentData);

  return NextResponse.json({
    message: "Show enriched successfully via YouTube API",
    show_id: showId,
    source: "youtube_api",
    channel_id: channelId,
    subscriber_count: channelDetails.subscriberCount,
    avg_views: recentStats.averageViews,
    videos_analyzed: recentStats.totalVideosAnalyzed,
    show: enrichedShow,
  });
}
