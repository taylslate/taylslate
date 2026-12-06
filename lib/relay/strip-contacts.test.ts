import { describe, expect, it } from "vitest";
import { CONTACT_STRIP_PATTERNS, SOCIAL_PROFILE_HOSTS, stripContactDetails } from "./strip-contacts";

const locked = { unlocked: false } as const;

describe("stripContactDetails", () => {
  it("exports the pattern list", () => {
    expect(CONTACT_STRIP_PATTERNS.map((pattern) => pattern.name)).toEqual([
      "mailto",
      "contact_host",
      "linkedin",
      "social",
      "url",
      "email",
      "handle",
    ]);
  });

  it("keeps the social host list in one constant", () => {
    expect([...SOCIAL_PROFILE_HOSTS]).toEqual([
      "instagram.com",
      "instagr.am",
      "x.com",
      "twitter.com",
      "tiktok.com",
      "youtube.com",
      "youtu.be",
      "facebook.com",
      "fb.com",
      "fb.me",
      "threads.net",
      "threads.com",
      "snapchat.com",
      "pinterest.com",
      "twitch.tv",
      "bsky.app",
      "linkedin.com",
      "linktr.ee",
      "beacons.ai",
      "substack.com",
      "patreon.com",
      "onlyfans.com",
    ]);
  });

  it("removes email shapes when locked", () => {
    const samples = [
      "write ada@example.test today",
      "write ada @ example.test today",
      "write ada at example dot test today",
      "write ada [at] example [dot] test today",
      "write ada(at)example.test today",
    ];
    for (const sample of samples) {
      const out = stripContactDetails(sample, locked);
      expect(out.removed).toBe(true);
      expect(out.text).toContain("[contact removed]");
      expect(out.text).not.toContain("example.test");
    }
  });

  it("removes mailto, tel, and sms links", () => {
    const out = stripContactDetails(
      "Use mailto:ada@example.test or tel:+1-555-555-0199 or sms:+15555550199",
      locked
    );
    expect(out.text).not.toContain("mailto:");
    expect(out.text).not.toContain("tel:");
    expect(out.text).not.toContain("sms:");
    expect(out.text).not.toContain("ada@");
  });

  it("removes phone shapes and keeps prices, dates, and short numbers", () => {
    const out = stripContactDetails(
      "Call (555) 555-0199 or 555.555.0199 or +44 20 7946 0958 or 555 555 0199. Budget is $25 CPM on 2026-12-01 for 3 episodes and code 123456.",
      locked
    );
    expect(out.text).not.toContain("555");
    expect(out.text).not.toContain("7946");
    expect(out.text).toContain("$25 CPM");
    expect(out.text).toContain("2026-12-01");
    expect(out.text).toContain("3 episodes");
    expect(out.text).toContain("123456");
  });

  it("removes contact links and keeps a brand site", () => {
    const out = stripContactDetails(
      "Book https://calendly.com/ada/15 and https://wa.me/15555550199 and https://linkedin.com/in/ada and https://example.com/hello?email=ada@example.test. Site https://aurora.example/products stays.",
      locked
    );
    expect(out.text).not.toContain("calendly.com");
    expect(out.text).not.toContain("wa.me");
    expect(out.text).not.toContain("linkedin.com/in");
    expect(out.text).not.toContain("ada@example.test");
    expect(out.text).toContain("https://aurora.example/products");
  });

  it("returns the input unchanged when unlocked", () => {
    const text =
      "ada@example.test (555) 555-0199 https://wa.me/1555 https://instagram.com/taylslate @taylslate";
    expect(stripContactDetails(text, { unlocked: true })).toEqual({ text, removed: false });
  });

  describe("social profiles and handles", () => {
    const profiles = [
      "instagram.com/taylslate",
      "instagr.am/taylslate",
      "x.com/taylslate",
      "twitter.com/taylslate",
      "tiktok.com/@taylslate",
      "youtube.com/@taylslate",
      "youtube.com/c/taylslate",
      "youtube.com/channel/taylslate",
      "youtube.com/user/taylslate",
      "youtu.be/taylslate",
      "facebook.com/taylslate",
      "fb.com/taylslate",
      "fb.me/taylslate",
      "threads.net/@taylslate",
      "threads.com/@taylslate",
      "snapchat.com/add/taylslate",
      "pinterest.com/taylslate",
      "twitch.tv/taylslate",
      "bsky.app/profile/taylslate",
      "linkedin.com/in/taylslate",
      "linkedin.com/company/taylslate",
      "uk.linkedin.com/company/taylslate",
      "linktr.ee/taylslate",
      "beacons.ai/taylslate",
      "taylslate.substack.com",
      "taylslate.substack.com/p/hello",
      "patreon.com/taylslate",
      "onlyfans.com/taylslate",
    ];

    const samples = profiles.flatMap((url) => [
      `https://${url}`,
      `http://${url}`,
      `www.${url}`,
      url,
    ]);

    it.each(samples)("removes %s", (sample) => {
      const out = stripContactDetails(`See ${sample} today`, locked);
      expect(out).toEqual({ text: "See [contact removed] today", removed: true });
    });

    it("removes a social url written in another case", () => {
      const out = stripContactDetails("See HTTPS://WWW.Instagram.com/Taylslate today", locked);
      expect(out).toEqual({ text: "See [contact removed] today", removed: true });
    });

    it("removes the href and the text of an html anchor", () => {
      const html =
        '<a href="https://instagram.com/taylslate">instagram.com/taylslate</a> <a href=\'http://www.x.com/taylslate\'>@taylslate</a>';
      const out = stripContactDetails(html, locked);
      expect(out).toEqual({
        text: '<a href="[contact removed]">[contact removed]</a> <a href=\'[contact removed]\'>[contact removed]</a>',
        removed: true,
      });
    });

    it("strips a subject line", () => {
      const subject = "Re: saw instagram.com/taylslate and @taylslate";
      const out = stripContactDetails(subject, locked);
      expect(out).toEqual({
        text: "Re: saw [contact removed] and [contact removed]",
        removed: true,
      });
    });

    it.each([
      ["follow @taylslate today", "follow [contact removed] today"],
      ["follow @tayl_slate today", "follow [contact removed] today"],
      ["@tayl.slate today", "[contact removed] today"],
      ["handle: @tayl.slate", "handle: [contact removed]"],
      ["follow (@taylslate) today", "follow ([contact removed]) today"],
      ["follow @Ab today", "follow [contact removed] today"],
      ["Ping @taylslate.", "Ping [contact removed]."],
    ])("removes bare handle in %s", (input, expected) => {
      expect(stripContactDetails(input, locked)).toEqual({ text: expected, removed: true });
    });

    it("removes an email once and still removes a separate handle", () => {
      const samples = [
        ["write ada@example.test today", "write [contact removed] today"],
        ["write ada @ example.test today", "write [contact removed] today"],
        ["Ping user.name@example.test now", "Ping [contact removed] now"],
        ["Email ada@example.test or @taylslate", "Email [contact removed] or [contact removed]"],
        ["my handle is @tayl.slate", "my handle [contact removed]"],
      ] as const;
      for (const [input, expected] of samples) {
        const out = stripContactDetails(input, locked);
        expect(out).toEqual({ text: expected, removed: true });
        expect(out.text.split("[contact removed]").length - 1).toBe(
          expected.split("[contact removed]").length - 1
        );
      }
    });

    it("keeps clock mentions, a one-character mention, and ordinary prose", () => {
      const text = [
        "Meet @ 3pm or @3pm or @3PM or @10am or @10 or @12:00 or @10:30pm.",
        "Also @noon or @Noon or @midnight or @MIDNIGHT today.",
        "Grew @2x and @2X and @100k and @100K and @100m and @100M today.",
        "Budget $25 CPM on 2026-12-01. Ping ada@localhost please.",
        "A single @a stays. Order @café today. The read felt natural.",
      ].join(" ");
      expect(stripContactDetails(text, locked)).toEqual({ text, removed: false });
    });

    it.each([
      "m.instagram.com/xy",
      "https://m.instagram.com/xy",
      "http://mobile.twitter.com/xy",
      "vm.tiktok.com/@xy",
      "m.facebook.com/xy",
      "web.facebook.com/xy",
      "m.youtube.com/@xy",
      "https://m.youtube.com/c/xy",
      "http://m.youtube.com/channel/xy",
      "www.m.youtube.com/user/xy",
    ])("removes a mobile profile %s", (sample) => {
      expect(stripContactDetails(`See ${sample} today`, locked)).toEqual({
        text: "See [contact removed] today",
        removed: true,
      });
    });

    it.each([
      ["see:instagram.com/xy", "see:[contact removed]"],
      ["[instagram.com/xy]", "[[contact removed]"],
      ["a,instagram.com/xy", "a,[contact removed]"],
      ["ig|https://instagram.com/xy", "ig|[contact removed]"],
    ])("removes a profile with no space in front: %s", (input, expected) => {
      expect(stripContactDetails(input, locked)).toEqual({ text: expected, removed: true });
    });

    it.each([
      "https://notinstagram.com/taylslate",
      "see:notinstagram.com/xy",
      "[notinstagram.com/xy]",
      "a,notinstagram.com/xy",
      "ig|https://notinstagram.com/xy",
      "https://box.com/taylslate",
      "https://m.youtube.com/watch?v=dQw4w9WgXcQ",
      "myinstagram.com/taylslate",
    ])("keeps a non-profile %s", (sample) => {
      expect(stripContactDetails(sample, locked)).toEqual({ text: sample, removed: false });
    });

    it.each([
      ["See @noontime today", "See [contact removed] today"],
      ["See @midnightsnack today", "See [contact removed] today"],
      ["grew @2xx today", "grew [contact removed] today"],
      ["grew @100kk today", "grew [contact removed] today"],
    ])("still removes a handle that only looks like a clock or size: %s", (input, expected) => {
      expect(stripContactDetails(input, locked)).toEqual({ text: expected, removed: true });
    });

    it("leaves an unlocked subject unchanged", () => {
      const subject = "Re: m.instagram.com/xy and @taylslate and @noon and @2x";
      expect(stripContactDetails(subject, { unlocked: true })).toEqual({ text: subject, removed: false });
    });

    it("keeps sites that are not social profiles", () => {
      const text = [
        "Watch https://www.youtube.com/watch?v=dQw4w9WgXcQ",
        "and https://box.com/taylslate",
        "and https://notinstagram.com/taylslate",
        "and https://aurora.example/products",
        "I use instagram.com and youtube.com and www.substack.com.",
      ].join(" ");
      expect(stripContactDetails(text, locked)).toEqual({ text, removed: false });
    });
  });

  it.each([
    ["20,000 open parens", "(".repeat(20000)],
    ["20,000 digits", "1".repeat(20000)],
    ["20,000 a", "a".repeat(20000)],
    ["20,000 dashes", "-".repeat(20000)],
    ["5,000 open parens", "(".repeat(5000)],
    ["19 KB of a", "a".repeat(19 * 1024)],
    ["19 KB of a.", "a.".repeat((19 * 1024) / 2)],
    ["19 KB of m.", "m.".repeat((19 * 1024) / 2)],
    ["19 KB of @", "@".repeat(19 * 1024)],
    ["19 KB of long labels", `${"a".repeat(63)}.`.repeat(300)],
  ])("finishes %s in under 200 ms", (_label, nasty) => {
    const start = performance.now();
    stripContactDetails(nasty, locked);
    expect(performance.now() - start).toBeLessThan(200);
  });
});
