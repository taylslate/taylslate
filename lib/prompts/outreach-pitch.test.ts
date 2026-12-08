import { describe, expect, it } from "vitest";
import { buildPitchUserPrompt, fallbackPitch, type PitchDraftInput } from "./outreach-pitch";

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
});
