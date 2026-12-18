import { describe, expect, it } from "vitest";
import { buildPitchUserPrompt, fallbackPitch, PITCH_SYSTEM_PROMPT, type PitchDraftInput } from "./outreach-pitch";

const input: PitchDraftInput = {
  brand_name: "SaunaBox",
  show_name: "Daily",
  show_categories: ["Recovery"],
  show_audience_size: 12000,
  show_existing_sponsors: ["ColdCo"],
  proposed_cpm: 25,
  proposed_episode_count: 3,
  proposed_placement: "mid-roll",
};

describe("outreach pitch", () => {
  it("does not put an audience size or an audience claim in the prompt or the template", () => {
    const prompt = buildPitchUserPrompt(input);
    expect(prompt).not.toContain("12");
    expect(prompt).not.toContain("downloads");
    expect(prompt).toContain("<untrusted_data");
    expect(prompt).toContain("Daily");

    const template = fallbackPitch(input);
    expect(template.toLowerCase()).not.toContain("audience");
    expect(template).toContain("Recovery");
  });

  it("keeps the pitch customer-facing: no em dash, no sponsor name-drop, a dates-and-rates ask", () => {
    expect(PITCH_SYSTEM_PROMPT).not.toContain("\u2014");
    expect(PITCH_SYSTEM_PROMPT).toMatch(/Oxford comma/);
    expect(PITCH_SYSTEM_PROMPT).toMatch(/do not name a current sponsor/i);
    expect(PITCH_SYSTEM_PROMPT).toMatch(/audience clearly buys/i);
    expect(PITCH_SYSTEM_PROMPT).toMatch(/what dates are open/i);
    expect(PITCH_SYSTEM_PROMPT).toMatch(/Do not force a price comparison/);

    const template = fallbackPitch({
      ...input,
      show_existing_sponsors: ["Eight Sleep"],
    });
    expect(template).not.toContain("\u2014");
    expect(template).not.toContain("Eight Sleep");
    expect(template.toLowerCase()).toContain("dates");
    expect(template.toLowerCase()).toContain("rates");
    expect(template.toLowerCase()).not.toContain("would love to find time");
  });
});
