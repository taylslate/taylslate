import { beforeEach, describe, expect, it, vi } from "vitest";

const create = vi.fn();

vi.mock("@anthropic-ai/sdk", () => ({
  default: class Anthropic {
    messages = { create };
  },
}));

import { POST } from "./route";

describe("POST /api/campaigns/outreach/generate", () => {
  beforeEach(() => {
    create.mockResolvedValue({
      content: [
        {
          type: "text",
          text: JSON.stringify([
            { show_id: "show-1", subject: "Hello", body: "A note about the test." },
          ]),
        },
      ],
    });
  });

  it("returns drafts without contact_email", async () => {
    const res = await POST(
      new Request("http://x/api/campaigns/outreach/generate", {
        method: "POST",
        body: JSON.stringify({
          campaign: {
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
          },
        }),
      }) as never
    );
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
  });

  it("returns a generic error when the model throws", async () => {
    const leak = "401 invalid x-api-key sk-ant-secret";
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    create.mockRejectedValueOnce(new Error(leak));

    try {
      const res = await POST(
        new Request("http://x/api/campaigns/outreach/generate", {
          method: "POST",
          body: JSON.stringify({
            campaign: {
              name: "Spring",
              brief: { target_interests: [], keywords: [] },
              recommendations: [
                {
                  show_id: "show-1",
                  show_name: "Daily",
                  platform: "podcast",
                  categories: ["News"],
                  audience_size: 1000,
                  placement: "mid-roll",
                  num_episodes: 3,
                  current_sponsors: [],
                },
              ],
              youtube_recommendations: [],
            },
          }),
        }) as never
      );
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
      const res = await POST(
        new Request("http://x/api/campaigns/outreach/generate", {
          method: "POST",
          body: JSON.stringify({
            campaign: {
              name: "Spring",
              brief: { target_interests: [], keywords: [] },
              recommendations: [
                {
                  show_id: "show-1",
                  show_name: "Daily",
                  platform: "podcast",
                  categories: [],
                  audience_size: 1,
                  placement: "mid-roll",
                  num_episodes: 1,
                  current_sponsors: [],
                },
              ],
              youtube_recommendations: [],
            },
          }),
        }) as never
      );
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
