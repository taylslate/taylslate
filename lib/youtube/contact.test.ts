import { describe, expect, it, vi } from "vitest";
import { emailFromChannelDescription, pickOutreachContact, resolveCreatorContact } from "./contact";

const CHANNEL = "UCaaaaaaaaaaaaaaaaaaaaaa";

describe("outreach contact order", () => {
  it("uses the show-claimed address, then the RSS owner, then one YouTube description", () => {
    expect(
      pickOutreachContact({
        claimedEmail: "Host@Show.test",
        rssOwnerEmail: "rss@show.test",
        youtubeEmail: "yt@show.test",
      })
    ).toEqual({ email: "host@show.test", source: "claimed", threadOnly: false });
    expect(
      pickOutreachContact({
        claimedEmail: null,
        rssOwnerEmail: "rss@show.test",
        youtubeEmail: "yt@show.test",
      })
    ).toEqual({ email: "rss@show.test", source: "rss", threadOnly: false });
    expect(pickOutreachContact({ youtubeEmail: "yt@show.test" })).toEqual({
      email: "yt@show.test",
      source: "youtube",
      threadOnly: true,
    });
    expect(pickOutreachContact({})).toEqual({ email: null, source: "none", threadOnly: false });
  });

  it("does not fetch later sources after a claimed address, and does not keep a YouTube address in a list", async () => {
    const fetchRssOwner = vi.fn(async () => "rss@show.test");
    const fetchYoutubeDescription = vi.fn(async () => "Business ads@creator.test");
    const saved: string[] = [];
    const claimed = await resolveCreatorContact(
      { claimedEmail: "owner@show.test", rssUrl: "https://show.test/rss", youtubeChannelId: CHANNEL },
      { fetchRssOwner, fetchYoutubeDescription }
    );
    expect(claimed.source).toBe("claimed");
    expect(fetchRssOwner).not.toHaveBeenCalled();
    expect(fetchYoutubeDescription).not.toHaveBeenCalled();

    const rss = await resolveCreatorContact(
      { rssUrl: "https://show.test/rss", youtubeChannelId: CHANNEL },
      { fetchRssOwner, fetchYoutubeDescription }
    );
    expect(rss).toEqual({ email: "rss@show.test", source: "rss", threadOnly: false });
    expect(fetchYoutubeDescription).not.toHaveBeenCalled();

    const youtube = await resolveCreatorContact(
      { youtubeChannelId: CHANNEL },
      { fetchRssOwner, fetchYoutubeDescription }
    );
    expect(youtube).toEqual({ email: "ads@creator.test", source: "youtube", threadOnly: true });
    expect(saved).toEqual([]);
    expect(emailFromChannelDescription("mailto:booking@creator.test")).toBe("booking@creator.test");
  });
});
