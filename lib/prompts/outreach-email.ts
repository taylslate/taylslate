// System prompt and helpers for AI outreach email generation.
// The model writes personalized sponsorship outreach emails for each recommended show.

import type { Campaign, ShowRecommendation, YouTubeRecommendation } from "@/lib/data/types";
import { isBriefV2 } from "@/lib/data/types";
import { UNTRUSTED_DATA_RULE, wrapUntrusted } from "@/lib/llm/untrusted";

export const OUTREACH_EMAIL_SYSTEM_PROMPT = `You are an expert podcast and YouTube advertising outreach writer. You write personalized sponsorship inquiry emails from brands to shows/creators. You sound like a real media buyer — conversational, authentic, and straight to the point.

## Your Job

Given a brand brief and a list of recommended shows (podcasts and YouTube channels), write one outreach email per show. Each email opens the door to a partnership conversation.

## Email Guidelines

- **Tone:** Conversational and authentic — like a real buyer reaching out, not a formal proposal. Warm but direct. Respectful of the creator's time.
- **Length:** 4-6 sentences in the body. Keep it tight — busy creators skim long emails.
- **Structure:** Subject line + body. Greeting, who you are, why this show specifically, what you're thinking campaign-wise, and a clear ask to chat.

## What to Include

- **Why the brand fits this show** — reference the show's content, topic, or existing sponsors. Be specific about the show. Do not claim an audience size or who the listeners are.
- **Campaign structure** — mention the proposed number of episodes (podcast) or videos (YouTube), the placement type, and approximate timeline if relevant.
- **Social proof** — if the show already works with brands in a similar space, mention it naturally ("We saw you've worked with [Sponsor] — we're in a similar space").
- **CTA** — ask if they're open to chatting or if the timing works. Keep it low-pressure.

## What NOT to Include

- **No CPM rates, flat fees, or specific dollar amounts.** Financial details come during negotiation after the show expresses interest. This email is about fit and interest, not numbers.
- **No budget figures or cost breakdowns.** Don't mention allocated budget, total spend, or per-episode pricing.
- **No formal proposal language.** This isn't an RFP — it's a "hey, would this make sense?" email.

## Podcast Emails

- Reference the show's categories and why the content lines up with the brand
- Mention the proposed placement (pre-roll, mid-roll, post-roll) and number of episodes
- Keep it casual — "we're thinking a 3-4 episode run" not "we propose a 4-episode mid-roll campaign"

## YouTube Emails

- Reference the channel's focus and topic
- Mention the number of videos and that you're thinking integrated sponsorship
- YouTube creators respond well to genuine appreciation of their content

## Output Format

Return ONLY a valid JSON array. No markdown, no explanation, no code fences.

[
  {
    "show_id": "string — the show's id",
    "subject": "string — email subject line",
    "body": "string — email body (plain text, use \\n for line breaks)"
  }
]

## Important

- Write one email per show in the recommendations list.
- Use the brand name (extracted from the brand URL or campaign name) — never write "[Your Brand]".
- NEVER include dollar amounts, CPM rates, fees, or budget figures in the emails.
- Each email should feel unique and personalized to that specific show.
- Subject line format: "Partnership Opportunity — [Brand] x [Show Name]"
- Return ONLY the JSON array. No other text.`;

/**
 * Build the user prompt with campaign brief and all show recommendations.
 */
export function buildOutreachUserPrompt(
  campaign: Campaign,
  recommendations: ShowRecommendation[],
  youtubeRecs: YouTubeRecommendation[]
) {
  const parts: string[] = [UNTRUSTED_DATA_RULE, ""];

  parts.push(`## Brand Details`);
  parts.push(`Campaign name: ${campaign.name}`);
  // V2 briefs (Wave 14 2A) carry product/customer free text instead of the
  // legacy structured fields.
  if (isBriefV2(campaign.brief)) {
    const v2 = campaign.brief;
    if (v2.product?.url) parts.push(`Brand website: ${v2.product.url}`);
    if (v2.product?.product_description) parts.push(`Product: ${v2.product.product_description}`);
    if (v2.customer_text) parts.push(`Customer: ${v2.customer_text}`);
    if (v2.goals && v2.goals.length > 0) parts.push(`Goals: ${v2.goals.join(", ")}`);
  } else {
    const brief = campaign.brief;
    if (brief.brand_url) parts.push(`Brand website: ${brief.brand_url}`);
    if (brief.campaign_goals) parts.push(`Goals: ${brief.campaign_goals}`);
    if (brief.target_interests.length > 0) parts.push(`Target interests: ${brief.target_interests.join(", ")}`);
    if (brief.keywords.length > 0) parts.push(`Keywords: ${brief.keywords.join(", ")}`);
  }

  if (recommendations.length > 0) {
    parts.push(``);
    parts.push(`## Podcast Recommendations`);
    for (const rec of recommendations) {
      parts.push(
        wrapUntrusted(
          "show",
          [
            `Show: ${rec.show_name} (id: ${rec.show_id})`,
            `Categories: ${rec.categories.join(", ")}`,
            `Placement: ${rec.placement}, ${rec.num_episodes} episodes`,
            `Existing sponsors: ${rec.current_sponsors.join(", ") || "None listed"}`,
          ].join("\n")
        )
      );
    }
  }

  if (youtubeRecs.length > 0) {
    parts.push(``);
    parts.push(`## YouTube Recommendations`);
    for (const rec of youtubeRecs) {
      parts.push(
        wrapUntrusted(
          "channel",
          [
            `Channel: ${rec.show_name} (id: ${rec.show_id})`,
            `Categories: ${rec.categories.join(", ")}`,
            `Videos: ${rec.num_videos} video(s)`,
            `Existing sponsors: ${rec.current_sponsors.join(", ") || "None listed"}`,
          ].join("\n")
        )
      );
    }
  }

  parts.push(``);
  parts.push(`Write one personalized outreach email per show. Return ONLY the JSON array.`);

  return parts.join("\n");
}
