import { NextRequest, NextResponse } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import type { Platform, ShowRecommendation, YouTubeRecommendation } from "@/lib/data/types";
import { getAuthenticatedUser, getCampaignById } from "@/lib/data/queries";
import { enforceOutreachGenerate } from "@/lib/security/rate-limit";
import {
  OUTREACH_EMAIL_SYSTEM_PROMPT,
  buildOutreachUserPrompt,
} from "@/lib/prompts/outreach-email";

export async function POST(request: NextRequest) {
  const user = await getAuthenticatedUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: { campaign_id?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const campaignId = typeof body.campaign_id === "string" ? body.campaign_id.trim() : "";
  if (!campaignId) {
    return NextResponse.json({ error: "campaign_id is required" }, { status: 400 });
  }

  const campaign = await getCampaignById(campaignId);
  if (!campaign || campaign.user_id !== user.id) {
    return NextResponse.json({ error: "Campaign not found" }, { status: 404 });
  }

  const recommendations = (campaign.recommendations ?? []) as ShowRecommendation[];
  const youtubeRecs = (campaign.youtube_recommendations ?? []) as YouTubeRecommendation[];

  if (recommendations.length === 0 && youtubeRecs.length === 0) {
    return NextResponse.json(
      { error: "Campaign has no recommendations. Generate a campaign plan first." },
      { status: 400 }
    );
  }

  const userPrompt = buildOutreachUserPrompt(campaign, recommendations, youtubeRecs);

  const limited = await enforceOutreachGenerate(user.id);
  if (limited) return limited;

  let client: Anthropic;
  try {
    client = new Anthropic();
  } catch {
    return NextResponse.json(
      {
        error: "AI outreach generation is not configured. Please add an ANTHROPIC_API_KEY environment variable.",
        code: "NO_API_KEY",
      },
      { status: 503 }
    );
  }

  try {
    const message = await client.messages.create({
      model: "claude-sonnet-4-20250514",
      max_tokens: 4096,
      system: OUTREACH_EMAIL_SYSTEM_PROMPT,
      messages: [{ role: "user", content: userPrompt }],
    });

    const textBlock = message.content.find((b) => b.type === "text");
    if (!textBlock || textBlock.type !== "text") {
      return NextResponse.json({ error: "No response from AI" }, { status: 500 });
    }

    let parsed: Array<{
      show_id: string;
      subject: string;
      body: string;
    }>;

    try {
      parsed = JSON.parse(textBlock.text);
    } catch {
      return NextResponse.json(
        { error: "Failed to parse AI response. Please try again." },
        { status: 422 }
      );
    }

    if (!Array.isArray(parsed) || parsed.length === 0) {
      return NextResponse.json(
        { error: "AI returned no email drafts. Please try again." },
        { status: 422 }
      );
    }

    // Build lookup from all recommendations
    const recLookup = new Map<string, { show_name: string; platform: Platform }>();
    for (const rec of recommendations) {
      recLookup.set(rec.show_id, {
        show_name: rec.show_name,
        platform: rec.platform,
      });
    }
    for (const rec of youtubeRecs) {
      recLookup.set(rec.show_id, {
        show_name: rec.show_name,
        platform: rec.platform,
      });
    }

    // Enrich drafts with show metadata
    const drafts = parsed
      .filter((draft) => recLookup.has(draft.show_id))
      .map((draft) => {
        const show = recLookup.get(draft.show_id)!;
        return {
          show_id: draft.show_id,
          show_name: show.show_name,
          platform: show.platform,
          subject: draft.subject,
          body: draft.body,
        };
      });

    return NextResponse.json({ drafts });
  } catch (err) {
    const errMessage = err instanceof Error ? err.message : "Unknown error";
    console.error("[campaigns/outreach/generate]", errMessage);
    return NextResponse.json(
      { error: "Outreach generation failed." },
      { status: 500 }
    );
  }
}
