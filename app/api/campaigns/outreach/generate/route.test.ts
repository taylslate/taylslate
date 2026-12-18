import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const create = vi.fn();
const getAuthenticatedUser = vi.fn();
const getCampaignById = vi.fn();
const enforceOutreachGenerate = vi.fn();

vi.mock("@/lib/llm/client", () => ({
  callLLMWithFallback: (...args: unknown[]) => create(...args),
}));

vi.mock("@/lib/security/rate-limit", () => ({
  enforceOutreachGenerate: (...args: unknown[]) => enforceOutreachGenerate(...args),
}));

vi.mock("@/lib/data/queries", () => ({
  getAuthenticatedUser: (...args: unknown[]) => getAuthenticatedUser(...args),
  getCampaignById: (...args: unknown[]) => getCampaignById(...args),
}));

import { POST } from "./route";

const USER = "11111111-1111-4111-8111-111111111111";
const CAMP = "22222222-2222-4222-8222-222222222222";

const SERVER_CAMPAIGN = {
  id: CAMP,
  user_id: USER,
  name: "Spring",
  brief: { target_interests: [], keywords: [] },
  recommendations: [
    {
      show_id: "show-1",
      show_name: "Daily",
      platform: "podcast",
      contact_email: "host@example.test",
      categories: ["News"],
      audience_size: 1000,
      placement: "mid-roll",
      num_episodes: 3,
      current_sponsors: [],
    },
  ],
  youtube_recommendations: [],
};

function post(body: unknown) {
  return POST(
    new Request("http://x/api/campaigns/outreach/generate", {
      method: "POST",
      body: JSON.stringify(body),
    }) as never
  );
}

describe("POST /api/campaigns/outreach/generate", () => {
  beforeEach(() => {
    create.mockReset();
    getAuthenticatedUser.mockReset();
    getCampaignById.mockReset();
    enforceOutreachGenerate.mockReset();
    enforceOutreachGenerate.mockResolvedValue(null);
    getAuthenticatedUser.mockResolvedValue({ id: USER });
    getCampaignById.mockResolvedValue(SERVER_CAMPAIGN);
    vi.stubEnv("XAI_API_KEY", "test-key");
    const text = JSON.stringify([
      { show_id: "show-1", subject: "Hello", body: "A note about the test." },
    ]);
    create.mockResolvedValue({
      text,
      stopReason: "end_turn",
      finishReason: "stop",
      usage: null,
      content: [{ type: "text", text }],
      toolCalls: [],
    });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("returns drafts from the owned campaign, not the browser body", async () => {
    const res = await post({
      campaign_id: CAMP,
      campaign: {
        name: "Injected",
        user_id: "someone-else",
        recommendations: [
          {
            show_id: "evil",
            show_name: "Not Daily",
            platform: "podcast",
            categories: ["Scam"],
            audience_size: 1,
            placement: "pre-roll",
            num_episodes: 1,
            current_sponsors: [],
          },
        ],
      },
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.drafts[0]).toEqual({
      show_id: "show-1",
      show_name: "Daily",
      platform: "podcast",
      subject: "Hello",
      body: "A note about the test.",
    });
    expect(body.drafts[0]).not.toHaveProperty("contact_email");
    expect(JSON.stringify(body)).not.toContain("host@example.test");
    const prompt = create.mock.calls[0][0].userContent as string;
    expect(prompt).toContain("Daily");
    expect(prompt).not.toContain("Not Daily");
    expect(prompt).not.toContain("1000");
    expect(prompt).toContain("<untrusted_data");
  });

  it("rate limits the model call per user", async () => {
    const { NextResponse } = await import("next/server");
    enforceOutreachGenerate.mockResolvedValueOnce(
      NextResponse.json({ error: "Too many requests. Try again later." }, { status: 429 })
    );
    const res = await post({ campaign_id: CAMP });
    expect(res.status).toBe(429);
    expect(enforceOutreachGenerate).toHaveBeenCalledWith(USER);
    expect(create).not.toHaveBeenCalled();
  });

  it("requires a signed-in user", async () => {
    getAuthenticatedUser.mockResolvedValueOnce(null);
    const res = await post({ campaign_id: CAMP });
    expect(res.status).toBe(401);
    expect(getCampaignById).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  it("does not load another brand's campaign", async () => {
    getCampaignById.mockResolvedValueOnce({ ...SERVER_CAMPAIGN, user_id: "other" });
    const res = await post({ campaign_id: CAMP });
    expect(res.status).toBe(404);
    expect(create).not.toHaveBeenCalled();
  });

  it("returns a generic error when the model throws", async () => {
    const leak = "401 invalid x-api-key sk-ant-secret";
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    create.mockRejectedValueOnce(new Error(leak));

    try {
      const res = await post({ campaign_id: CAMP });
      expect(res.status).toBe(500);
      const body = await res.json();
      expect(body).toEqual({ error: "Outreach generation failed." });
      expect(JSON.stringify(body)).not.toContain(leak);
      expect(JSON.stringify(body)).not.toContain("sk-ant-secret");
      expect(errorSpy).toHaveBeenCalledWith("[campaigns/outreach/generate]", leak);
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("does not copy a non-Error model failure into the response", async () => {
    const leak = 'relation "campaigns" does not exist';
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    create.mockRejectedValueOnce({ message: leak, code: "42P01" });

    try {
      const res = await post({ campaign_id: CAMP });
      expect(res.status).toBe(500);
      const body = await res.json();
      expect(body).toEqual({ error: "Outreach generation failed." });
      expect(JSON.stringify(body)).not.toContain(leak);
      expect(JSON.stringify(body)).not.toContain("42P01");
      expect(errorSpy).toHaveBeenCalledWith("[campaigns/outreach/generate]", "Unknown error");
    } finally {
      errorSpy.mockRestore();
    }
  });
});
