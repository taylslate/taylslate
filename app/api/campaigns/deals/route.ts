import { NextRequest, NextResponse } from "next/server";
import type { ShowRecommendation, YouTubeRecommendation } from "@/lib/data/types";
import { getAuthenticatedUser, ensureProfile, addDeals, createShow, createCampaign } from "@/lib/data/queries";
import { resolveDealFlight } from "@/lib/deals/campaign-flight";
import { stripCampaignContactKeys } from "@/lib/relay/campaign-contacts";
import { supabaseAdmin } from "@/lib/supabase/admin";
import {
  positiveCount,
  showProvidedAudience,
  showProvidedCpm,
  type AudienceFacts,
} from "@/lib/discovery/plan-audience";

const SHOW_UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const EMPTY_CONTACT = { name: "", email: "", method: "email" as const };

async function existingShowAllowed(userId: string, showId: string): Promise<boolean> {
  if (!SHOW_UUID.test(showId)) return true;
  try {
    const { data, error } = await supabaseAdmin
      .from("shows")
      .select("id, is_discoverable")
      .eq("id", showId)
      .maybeSingle();
    if (error) {
      console.warn("[campaigns/deals] skipped show", error.code ?? "unknown");
      return false;
    }
    if (!data || typeof data.id !== "string") return false;
    if (data.is_discoverable === true) return true;

    const profiles = await callerBrandProfileIds(userId);
    const deals = await supabaseAdmin
      .from("deals")
      .select("outreach_id, brand_id, agency_id, brand_profile_id")
      .eq("show_id", showId)
      .not("outreach_id", "is", null);
    if (deals.error) {
      console.warn("[campaigns/deals] skipped show", deals.error.code ?? "unknown");
      return false;
    }
    for (const row of deals.data ?? []) {
      if (row.outreach_id == null || row.outreach_id === "") continue;
      const profileId = typeof row.brand_profile_id === "string" ? row.brand_profile_id : null;
      if (
        row.brand_id === userId ||
        row.agency_id === userId ||
        (profileId != null && profiles.has(profileId))
      ) {
        return true;
      }
    }
    return false;
  } catch {
    console.warn("[campaigns/deals] skipped show", "unknown");
    return false;
  }
}

async function loadShowAudience(showId: string): Promise<AudienceFacts | null> {
  if (!showId || showId.startsWith("discovered-")) return null;
  try {
    const { data, error } = await supabaseAdmin
      .from("shows")
      .select(
        "audience_size, platform, is_claimed, ownership_status, data_sources, min_buy, rate_card"
      )
      .eq("id", showId)
      .maybeSingle();
    if (error || !data) {
      if (error) console.warn("[campaigns/deals] audience", error.code ?? "unknown");
      return null;
    }
    return data as AudienceFacts;
  } catch {
    console.warn("[campaigns/deals] audience", "unknown");
    return null;
  }
}

/** Show-provided downloads, or a YouTube measurement. A missing number is 0. */
async function downloadsForDeal(
  showId: string,
  fallback: number,
  platform: string
): Promise<number> {
  const row = await loadShowAudience(showId);
  if (row) {
    const resolved = showProvidedAudience({ ...row, platform: row.platform ?? platform });
    if (resolved != null) return resolved;
    if ((row.platform ?? platform) === "youtube") return positiveCount(fallback) ?? 0;
    return 0;
  }
  if (platform === "youtube") return positiveCount(fallback) ?? 0;
  return 0;
}

async function cpmForDeal(
  showId: string,
  placement: "pre-roll" | "mid-roll" | "post-roll"
): Promise<number> {
  const row = await loadShowAudience(showId);
  if (!row) return 0;
  return showProvidedCpm(row, placement) ?? 0;
}

async function callerBrandProfileIds(userId: string): Promise<Set<string>> {
  const ids = new Set<string>();
  const { data, error } = await supabaseAdmin
    .from("brand_profiles")
    .select("id")
    .eq("user_id", userId);
  if (error) {
    console.warn("[campaigns/deals] skipped show", error.code ?? "unknown");
    return ids;
  }
  for (const row of data ?? []) {
    if (typeof row.id === "string" && row.id) ids.add(row.id);
  }
  return ids;
}

export async function POST(request: NextRequest) {
  let body: {
    campaign_id: string;
    campaign_name: string;
    brand_id: string;
    budget_total?: number;
    brief?: Record<string, unknown>;
    platforms?: string[];
    recommendations: ShowRecommendation[];
    youtube_recommendations: YouTubeRecommendation[];
    expansion_opportunities?: unknown[];
  };

  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const user = await getAuthenticatedUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // Ensure a profile exists for the authenticated user (FK constraint)
  let profile;
  try {
    profile = await ensureProfile({ id: user.id, email: user.email ?? undefined });
  } catch (err) {
    console.error("[campaigns/deals] Failed to ensure profile:", err);
    return NextResponse.json({ error: "Failed to create user profile" }, { status: 500 });
  }
  const brand_id = profile.id;

  const { recommendations, youtube_recommendations } = body;

  console.log(`[campaigns/deals] Received ${recommendations?.length ?? 0} podcast recs, ${youtube_recommendations?.length ?? 0} YouTube recs`);
  if (recommendations?.length) {
    console.log(`[campaigns/deals] First podcast rec: ${JSON.stringify({ show_id: recommendations[0].show_id, show_name: recommendations[0].show_name, platform: recommendations[0].platform })}`);
  }

  // Step 1: Save the campaign to Supabase to get a real UUID
  // The frontend passes a temporary ID like "campaign-gen-1774296580930"
  let realCampaignId: string | null = null;
  try {
    const allRecs = recommendations ?? [];
    const ytRecs = youtube_recommendations ?? [];
    const podcastDownloads = await Promise.all(
      allRecs.map((rec) =>
        downloadsForDeal(rec.show_id, rec.audience_size, rec.platform ?? "podcast")
      )
    );
    const totalBudget = body.budget_total ??
      allRecs.reduce(
        (sum, rec, index) =>
          sum + (podcastDownloads[index] / 1000) * rec.estimated_cpm * rec.num_episodes,
        0
      ) +
      ytRecs.reduce((sum, r) => sum + r.flat_fee_per_video * r.num_videos, 0);

    const clean = stripCampaignContactKeys({
      recommendations: allRecs,
      youtube_recommendations: ytRecs,
      expansion_opportunities: body.expansion_opportunities ?? [],
    });
    const saved = await createCampaign({
      user_id: brand_id,
      name: body.campaign_name || "Campaign",
      brief: body.brief ?? {},
      budget_total: totalBudget,
      platforms: body.platforms ?? ["podcast"],
      status: "planned",
      recommendations: (clean.recommendations ?? []) as ShowRecommendation[],
      youtube_recommendations: (clean.youtube_recommendations ?? []) as YouTubeRecommendation[],
      expansion_opportunities: clean.expansion_opportunities ?? [],
    });

    if (saved?.id) {
      realCampaignId = saved.id;
    } else {
      console.warn("[campaigns/deals] Failed to save campaign to Supabase — proceeding without campaign_id");
    }
  } catch (err) {
    console.warn("[campaigns/deals] Campaign save error:", err);
    // Don't block deal creation — campaign_id is nullable on the deals table
  }

  const dealsToInsert: Record<string, unknown>[] = [];
  let skipped = 0;

  // Create deals from podcast recommendations
  for (const rec of recommendations ?? []) {
    let showId = rec.show_id;

    // If this is a discovered show, save it to DB first to get a real UUID
    if (showId.startsWith("discovered-")) {
      try {
        const saved = await createShow({
          name: rec.show_name,
          platform: rec.platform ?? "podcast",
          audience_size: 0,
          categories: rec.categories ?? [],
          rate_card: {},
          price_type: "cpm",
          image_url: rec.image_url,
          contact: EMPTY_CONTACT,
          network: rec.network,
          current_sponsors: rec.current_sponsors ?? [],
          data_sources: ["discovery"],
          is_claimed: false,
          is_verified: false,
          is_discoverable: false,
        });
        if (saved?.id) {
          console.log(`[campaigns/deals] Saved discovered podcast show "${rec.show_name}" → UUID ${saved.id}`);
          showId = saved.id;
        } else {
          console.warn(`[campaigns/deals] Failed to save discovered show: ${rec.show_name} (createShow returned null)`);
          continue;
        }
      } catch (err) {
        console.warn(`[campaigns/deals] Error saving discovered show ${rec.show_name}:`, err);
        continue;
      }
    } else if (!(await existingShowAllowed(user.id, showId))) {
      console.warn("[campaigns/deals] skipped show");
      skipped += 1;
      continue;
    } else {
      console.log(`[campaigns/deals] Using existing show ID for "${rec.show_name}": ${showId}`);
    }

    const downloads = await downloadsForDeal(
      showId,
      rec.audience_size,
      rec.platform ?? "podcast"
    );
    const placement = rec.placement === "pre-roll" || rec.placement === "post-roll" ? rec.placement : "mid-roll";
    const cpm = await cpmForDeal(showId, placement);
    const netPerEpisode = Math.round((downloads / 1000) * cpm);
    const totalNet = netPerEpisode * rec.num_episodes;

    dealsToInsert.push({
      campaign_id: realCampaignId,
      show_id: showId,
      brand_id,
      status: "planning",
      num_episodes: rec.num_episodes,
      placement: rec.placement,
      ad_format: "host_read",
      price_type: "cpm",
      cpm_rate: cpm,
      guaranteed_downloads: downloads,
      net_per_episode: netPerEpisode,
      gross_per_episode: netPerEpisode,
      gross_cpm: cpm,
      total_net: totalNet,
      total_gross: totalNet,
      is_scripted: false,
      is_personal_experience: true,
      reader_type: "host_read",
      content_type: "evergreen",
      pixel_required: false,
      competitor_exclusion: [],
      exclusivity_days: 90,
      rofr_days: 30,
      ...resolveDealFlight({ brief: body.brief, numEpisodes: rec.num_episodes }),
    });
  }

  // Create deals from YouTube recommendations
  for (const rec of youtube_recommendations ?? []) {
    let showId = rec.show_id;

    if (showId.startsWith("discovered-")) {
      try {
        const saved = await createShow({
          name: rec.show_name,
          platform: "youtube",
          audience_size: rec.audience_size,
          categories: rec.categories ?? [],
          rate_card: { flat_rate: rec.flat_fee_per_video },
          image_url: rec.image_url,
          contact: EMPTY_CONTACT,
          network: rec.network,
          current_sponsors: rec.current_sponsors ?? [],
          data_sources: ["discovery"],
          is_claimed: false,
          is_verified: false,
          is_discoverable: false,
        });
        if (saved?.id) {
          showId = saved.id;
        } else {
          console.warn(`[campaigns/deals] Failed to save discovered YT show: ${rec.show_name}`);
          continue;
        }
      } catch (err) {
        console.warn(`[campaigns/deals] Error saving discovered YT show ${rec.show_name}:`, err);
        continue;
      }
    } else if (!(await existingShowAllowed(user.id, showId))) {
      console.warn("[campaigns/deals] skipped show");
      skipped += 1;
      continue;
    }

    const downloads = await downloadsForDeal(showId, rec.audience_size, "youtube");
    dealsToInsert.push({
      campaign_id: realCampaignId,
      show_id: showId,
      brand_id,
      status: "planning",
      num_episodes: rec.num_videos,
      placement: "mid-roll",
      ad_format: "integration",
      price_type: "flat_rate",
      cpm_rate: 0,
      guaranteed_downloads: downloads,
      net_per_episode: rec.flat_fee_per_video,
      gross_per_episode: rec.flat_fee_per_video,
      gross_cpm: 0,
      total_net: rec.flat_fee_per_video * rec.num_videos,
      total_gross: rec.flat_fee_per_video * rec.num_videos,
      is_scripted: false,
      is_personal_experience: false,
      reader_type: "host_read",
      content_type: "evergreen",
      pixel_required: false,
      competitor_exclusion: [],
      exclusivity_days: 90,
      rofr_days: 30,
      ...resolveDealFlight({ brief: body.brief, numEpisodes: rec.num_videos }),
    });
  }

  console.log(`[campaigns/deals] ${dealsToInsert.length} deals to insert (from ${recommendations?.length ?? 0} podcast + ${youtube_recommendations?.length ?? 0} YouTube recs)`);

  if (dealsToInsert.length === 0) {
    return NextResponse.json(
      { error: "No valid shows to create deals for.", skipped },
      { status: 400 }
    );
  }

  let created = 0;
  let failed = 0;
  const errors: string[] = [];

  for (const dealData of dealsToInsert) {
    try {
      const result = await addDeals([dealData]);
      if (result.length > 0) {
        created++;
      }
    } catch (err) {
      failed++;
      const message = err instanceof Error ? err.message : "Unknown error";
      errors.push("Could not create a deal for this show.");
      console.error(`[campaigns/deals] Error for show ${dealData.show_id}:`, message);
    }
  }

  return NextResponse.json({
    created,
    failed,
    errors,
    campaign_id: realCampaignId,
    skipped,
  });
}
