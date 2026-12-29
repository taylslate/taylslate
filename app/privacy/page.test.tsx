// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/font/google", () => ({
  Fraunces: () => ({ variable: "--font-app-display", className: "font-display" }),
  Figtree: () => ({ variable: "--font-app-sans", className: "font-body" }),
}));

vi.mock("next/image", () => ({
  default: () => null,
}));

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    className,
  }: {
    href: string;
    children: React.ReactNode;
    className?: string;
  }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
}));

import PrivacyPage from "./page";

const CONSENT_LINE =
  "Taylslate may use aggregated, anonymized data from deals booked and completed through Taylslate to improve pricing and recommendations. Aggregates never identify a brand, and each one combines at least five brands. Files you upload stay private unless you choose to share them.";

describe("Privacy Policy page", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders the consent line and the company details", () => {
    render(<PrivacyPage />);

    expect(
      screen.getByRole("heading", { level: 1, name: "Privacy Policy" }),
    ).toBeInTheDocument();
    expect(document.body.textContent).not.toContain(
      "Draft for review. Not yet legal advice or an agreed contract.",
    );
    expect(screen.getByText(CONSENT_LINE)).toBeInTheDocument();
    expect(document.body.textContent).toContain("Taylslate LLC");
    expect(document.body.textContent).toContain(
      "30 E Broadway, Suite 203 #1340, Salt Lake City, UT 84111",
    );
    expect(document.body.textContent).not.toContain("[COMPANY LEGAL NAME]");
    expect(document.body.textContent).not.toContain("[MAILING ADDRESS]");
    expect(document.body.textContent).not.toContain("[PRIVACY CONTACT EMAIL]");
    const privacyMail = screen.getAllByRole("link", {
      name: "hello@taylslate.com",
    });
    expect(privacyMail).toHaveLength(4);
    for (const link of privacyMail) {
      expect(link).toHaveAttribute("href", "mailto:hello@taylslate.com");
    }
    expect(document.body.textContent).not.toMatch(/\[[^\]]+\]/);
    expect(document.body.textContent).not.toMatch(/\?/);
    expect(document.body.textContent).not.toMatch(/draft/i);
    expect(document.body.textContent).not.toMatch(/Whether/);
    expect(document.body.textContent).not.toMatch(/CONFIRM/);
    expect(document.body.textContent).not.toMatch(/counsel/i);
    expect(document.querySelector(".brand-app")).not.toBeNull();
    expect(document.body.textContent).toContain("pooling-v1");
    expect(document.body.textContent).toContain("Supabase");
    expect(document.body.textContent).toContain("YouTube Data API");
    expect(document.body.textContent).not.toContain("\u2014");
    expect(screen.getByRole("link", { name: "Terms" })).toHaveAttribute(
      "href",
      "/terms",
    );
    expect(screen.getByRole("link", { name: "Privacy" })).toHaveAttribute(
      "href",
      "/privacy",
    );
  });

  it("discloses Google and YouTube data, retention, and Limited Use", () => {
    render(<PrivacyPage />);

    const heading = screen.getByRole("heading", {
      level: 2,
      name: "Google and YouTube data",
    });
    const google = heading.closest("section")?.textContent ?? "";

    expect(google).toContain(
      "Taylslate's use and transfer to any other app of information received from Google APIs will adhere to the Google API Services User Data Policy (https://developers.google.com/terms/api-services-user-data-policy), including the Limited Use requirements.",
    );
    expect(google).toContain("What we store:");
    expect(google).toContain("Why we use it:");
    expect(google).toContain("Who can see it:");
    expect(google).toContain(
      "If your authorization lapses and you do not reconnect, we delete your Google data 30 days later.",
    );
    expect(google).toContain(
      "yt-analytics.readonly lets us read YouTube Analytics for videos on your Taylslate deals.",
    );
    expect(google).toContain(
      "If you disconnect in Taylslate, we revoke our access at Google, delete your tokens right away, and delete the remaining Google data within 7 days.",
    );
    expect(google).toContain(
      "If you remove Taylslate at Google, we treat that as a lapsed authorization and delete your tokens when our daily check detects it.",
    );
    expect(google).toContain(
      "Caption text and the sponsor-read excerpt are deleted 30 days after we fetch them.",
    );
    expect(google).toContain("We also delete stored Google user data when you ask us to.");
    expect(google).toContain("Analytics values are kept only while your channel stays connected");
    expect(google).not.toContain(
      "We delete caption text and the sponsor-read excerpt within 30 days of fetch.",
    );
    expect(google).not.toMatch(/Whether/);
    expect(google).not.toContain("[CONFIRM WITH COUNSEL]");
    expect(google).not.toContain("Either way, we delete your tokens right away");
    expect(google).not.toContain(
      "We revoke our access at Google and delete your tokens right away.",
    );
    expect(google).toContain("What we store: your channel ID");
    expect(google).toContain("Why we use it: only to check");
    expect(google).toContain("Who can see it: you, and Taylslate staff");
    expect(google).toContain(
      "Results from Google data are not used in pooled anonymized data or to improve Taylslate for other users.",
    );
    expect(google).toContain("30 days");
    expect(google).toContain("7 days");
    expect(google).not.toContain("the YouTube page in your Taylslate settings");
    expect(google).not.toContain("\u2014");
    expect(
      screen.getByRole("link", { name: "www.taylslate.com/settings/youtube" }),
    ).toHaveAttribute("href", "https://www.taylslate.com/settings/youtube");

    for (const href of [
      "https://www.youtube.com/t/terms",
      "https://policies.google.com/privacy",
      "https://developers.google.com/terms/api-services-user-data-policy",
    ]) {
      expect(screen.getByRole("link", { name: href })).toHaveAttribute(
        "href",
        href,
      );
    }
    expect(
      screen.getByRole("link", { name: "Google Account permissions" }),
    ).toHaveAttribute(
      "href",
      "https://security.google.com/settings/security/permissions",
    );

    expect(document.body.textContent).toContain(
      "Google (YouTube Data API and YouTube Analytics API): public channel data, and, for creators who connect a channel, the data described under Google and YouTube data.",
    );
    expect(document.body.textContent).toContain(
      "Data from Podcast Index (podcastindex.org). We store it and use it to help brands find shows. We do not call the Podcast Index API.",
    );
    expect(document.body.textContent).toContain(
      "Some shows in the catalog are not run by a Taylslate account. For those shows we store a public author name from the Podcast Index directory dump. We use that name to search for shows, and a brand can see it listed with the show as the network or publisher name. We also store an owner email when that show's public RSS feed includes one. Data from Podcast Index (podcastindex.org). We do not call the Podcast Index API.",
    );
    expect(document.body.textContent).toContain(
      "We do not show that email to brands. We may send one message to that address inviting the owner to claim the show on Taylslate, with a way to opt out of further mail. We do not use it for any other outreach. Discovery does not load it. We keep the email with that show's catalog record. There is no automatic deletion. A later catalog import can replace or clear the stored email if the public feed no longer includes it.",
    );
    expect(document.body.textContent).not.toContain(
      "Podscan: public podcast show data.",
    );
    expect(document.body.textContent).toContain(
      "Taylslate no longer uses Podscan. A brand can see a publisher name listed with the show. Contact emails come from public RSS feeds and from shows themselves, and are kept on an internal contact list. Signed-in users cannot read that list. The server uses those emails only to match a show to the account that accepted or signed a deal, and only when the outreach address is one of those emails.",
    );
    expect(document.body.textContent).toContain(
      "If you are the owner named on a public feed and you want that email corrected or removed, write to hello@taylslate.com.",
    );
    expect(document.body.textContent).toContain("Effective date: December 11, 2026");
    expect(document.body.textContent).toContain(
      "We use Vercel Analytics, which is cookieless, and Sentry for error diagnostics, with no ad tracking.",
    );
    expect(document.body.textContent).toContain(
      "Taylslate does not install an advertising pixel.",
    );
    expect(document.body.textContent).not.toContain("third-party analytics script");
    expect(document.body.textContent).toContain(
      "Connecting a YouTube channel sets a short-lived cookie (10 minutes) that protects the Google sign-in step.",
    );
    expect(document.body.textContent).toContain(
      "You can also disconnect YouTube as described under Google and YouTube data.",
    );
    expect(document.body.textContent).toContain("hello@taylslate.com");
    expect(document.body.textContent).not.toContain("[PRIVACY CONTACT EMAIL]");
  });
});
