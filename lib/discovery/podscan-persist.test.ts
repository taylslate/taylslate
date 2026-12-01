import { describe, expect, it } from "vitest";
import type { Show } from "@/lib/data/types";
import {
  PODSCAN_PAYLOAD_PERSIST_KEYS,
  persistPayloadForShow,
} from "./podscan-persist";

function show(over: Partial<Show> = {}): Show {
  return {
    id: "discovered-podscan-night",
    name: "Night Desk",
    platform: "podcast",
    description: "A Podscan blurb",
    image_url: "https://img.example/night.jpg",
    categories: ["Society"],
    tags: [],
    network: "Night Network",
    contact: { name: "Ada", email: "ada@podscan.test", method: "email" },
    audience_size: 44000,
    demographics: { age_25_34: 40 },
    audience_interests: ["Society"],
    rate_card: { midroll_cpm: 25 },
    price_type: "cpm",
    ad_formats: ["host_read"],
    current_sponsors: ["LMNT"],
    podscan_id: "pd_night",
    rss_url: "https://feeds.example/night.xml",
    apple_id: "123",
    is_claimed: false,
    is_verified: false,
    data_sources: ["discovery"],
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
    ...over,
  } as Show;
}

describe("persistPayloadForShow", () => {
  it("keeps podscan_id and RSS or Apple links and drops the Podscan payload", () => {
    const payload = persistPayloadForShow(show());
    expect(payload.podscan_id).toBe("pd_night");
    expect(payload.name).toBe("Night Desk");
    expect(payload.rss_url).toBe("https://feeds.example/night.xml");
    expect(payload.apple_id).toBe("123");
    for (const key of PODSCAN_PAYLOAD_PERSIST_KEYS) {
      expect(payload).not.toHaveProperty(key);
    }
    expect(JSON.stringify(payload)).not.toMatch(/LMNT|Podscan blurb|44000|ada@podscan/);
  });

  it("keeps a YouTube audience", () => {
    const payload = persistPayloadForShow(
      show({
        id: "discovered-youtube-night",
        platform: "youtube",
        podscan_id: undefined,
        data_sources: ["discovery"],
        youtube_channel_id: "UCnight",
        audience_size: 20000,
      })
    );
    expect(payload.audience_size).toBe(20000);
    expect(payload.youtube_channel_id).toBe("UCnight");
  });

  it("keeps fields a show entered itself", () => {
    const payload = persistPayloadForShow(
      show({
        id: "show-1",
        data_sources: ["onboarding"],
        is_claimed: true,
        audience_size: 9000,
      })
    );
    expect(payload.audience_size).toBe(9000);
    expect(payload.podscan_id).toBe("pd_night");
  });
});
