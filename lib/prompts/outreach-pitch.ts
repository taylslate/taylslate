// One-show pitch body generator.
// Wave 11 uses this when the brand opens the composer, before they can edit.
// Older bulk outreach (lib/prompts/outreach-email.ts) is still wired into the
// legacy campaign-detail flow, keeping both until that view is retired.

import type { BrandProfile } from "@/lib/data/types";
import { callLLMWithFallback } from "@/lib/llm/client";
import { wrapUntrusted } from "@/lib/llm/untrusted";

export interface PitchDraftInput {
  brand_name: string;
  brand_url?: string | null;
  brand_profile?: BrandProfile | null;

  show_name: string;
  show_categories?: string[];
  show_audience_size?: number | null;
  show_existing_sponsors?: string[];

  proposed_cpm: number;
  proposed_episode_count: number;
  proposed_placement: string;
}

export const PITCH_SYSTEM_PROMPT = `You write a single sponsorship outreach email body from a brand to a podcast/YouTube show. The brand's name appears as the email "from". Never start with "Hi, I'm [Brand]". Open with the show.

Voice: a real media buyer. Conversational, direct, respectful of the creator's time. Boringly professional, the tone of a real agency outreach, not marketing copy.

Structure (4-6 sentences, no bullet points):
1. Greeting, plus one specific reason this show fits. Reference the show's categories or topics. Do not claim anything about audience size or who the listeners are.
2. One sentence on what the brand does and why it lines up with the show's content and topic. Do not make an audience-size claim. Do not force a price comparison. A higher-end product is a valid pitch.
3. Brief framing of the proposed run: placement, episode count, and flight window. Keep it casual ("we're thinking 3 mid-roll spots over a month"). Do not repeat the same key word or topic twice in one sentence.
4. A crisp ask an ad rep can answer quickly: what dates are open, and what are the rates. Do not use a soft close such as "would love to find time" or "happy to share more on a call".

Sponsors:
- Recent sponsor names are private context. Do not name a current sponsor in the email. Do not write "because [Sponsor] is already sponsoring".
- If you use that context, frame it as audience proof in plain language ("your audience clearly buys into recovery gear"), or mention only a non-competing adjacent category. Do not scrape the ad reads back at the show, and do not invite an exclusivity question.

Hard rules:
- Do NOT include the CPM, dollar amounts, or budget figures in the body. The proposed terms are surfaced separately as a structured block.
- Do NOT use the word "synergy" or marketing buzzwords.
- Do NOT use exclamation points.
- Never use an em dash. Use a period, a comma, a colon, or parentheses.
- Use the Oxford comma in a list of three or more.
- No greeting like "Hi [Show]". Use the show's name naturally.
- No sign-off. The brand name is in the from-field.

Return ONLY the email body as plain text. No JSON, no markdown, no preamble.`;

export function buildPitchUserPrompt(input: PitchDraftInput): string {
  const lines: string[] = [];
  lines.push(`Brand: ${input.brand_name}`);
  if (input.brand_url) lines.push(`Brand URL: ${input.brand_url}`);
  if (input.brand_profile?.brand_identity) {
    lines.push(`Brand identity: ${input.brand_profile.brand_identity}`);
  }
  if (input.brand_profile?.target_customer) {
    lines.push(`Target customer: ${input.brand_profile.target_customer}`);
  }
  if (input.brand_profile?.campaign_goals?.length) {
    lines.push(`Goals: ${input.brand_profile.campaign_goals.join(", ")}`);
  }

  lines.push("");
  lines.push(
    wrapUntrusted(
      "show",
      [
        `Show: ${input.show_name}`,
        input.show_categories?.length
          ? `Show categories: ${input.show_categories.join(", ")}`
          : "",
        input.show_existing_sponsors?.length
          ? `Recent sponsors of the show: ${input.show_existing_sponsors.join(", ")}`
          : "",
      ]
        .filter(Boolean)
        .join("\n")
    )
  );

  lines.push("");
  lines.push(`Proposed run: ${input.proposed_episode_count} ${input.proposed_placement} spot${
    input.proposed_episode_count === 1 ? "" : "s"
  }.`);
  lines.push("");
  lines.push("Write the email body now. Plain text only.");

  return lines.join("\n");
}

export async function generatePitchBody(
  input: PitchDraftInput
): Promise<{ text: string; source: "model" | "template" }> {
  if (!process.env.XAI_API_KEY?.trim()) {
    return { text: fallbackPitch(input), source: "template" };
  }
  try {
    const message = await callLLMWithFallback({
      system: PITCH_SYSTEM_PROMPT,
      userContent: buildPitchUserPrompt(input),
      maxTokens: 600,
    });
    const text = message.text.trim();
    if (!text || message.stopReason === "refusal") {
      return { text: fallbackPitch(input), source: "template" };
    }
    return { text, source: "model" };
  } catch (err) {
    console.error("[generatePitchBody] failed:", err instanceof Error ? err.message : err);
    return { text: fallbackPitch(input), source: "template" };
  }
}

/** Generic, safe fallback when the model is unavailable. The brand can edit before sending. */
export function fallbackPitch(input: PitchDraftInput): string {
  const topicLine = input.show_categories?.length
    ? `The show's focus on ${input.show_categories.slice(0, 2).join(" and ")} lines up with what we're building.`
    : `The topics this show covers look like a fit for what we're building.`;

  return [
    `${input.show_name} keeps coming up as a fit for what we're working on, so wanted to reach out directly.`,
    `${topicLine} ${
      input.brand_profile?.brand_identity ?? "We help people get value out of a category this show already talks about."
    }`,
    `We're thinking ${input.proposed_episode_count} ${input.proposed_placement} spot${
      input.proposed_episode_count === 1 ? "" : "s"
    }, and we're happy to flex on the format.`,
    `What dates do you have open, and what are your rates for that?`,
  ].join("\n\n");
}
