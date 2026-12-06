import { describe, it, expect } from "vitest";
import { renderOutreachEmail } from "./outreach";
import { renderBrandNotification } from "./outreach-response-brand";
import { renderMagicLinkEmail } from "./magic-link";

const baseInput = {
  show_name: "The Daily Briefing",
  to_email: "host@daily.fm",
  brand_name: "Aurora Sleep",
  brand_url: "https://aurora.example",
  pitch_body: "We love your show.\n\nWould love to chat.",
  proposed_cpm: 28.5,
  proposed_episode_count: 4,
  proposed_placement: "mid-roll" as const,
  proposed_flight_start: "2026-05-01",
  proposed_flight_end: "2026-05-30",
  pitch_url: "https://app/outreach/abc",
};

describe("renderOutreachEmail", () => {
  it("uses brand name as the from-name and Taylslate as the send domain", () => {
    const out = renderOutreachEmail(baseInput);
    expect(out.from).toMatch(/^Aurora Sleep via Taylslate <outreach@taylslate\.com>$/);
    expect(out.reply_to).toBe("outreach@taylslate.com");
  });

  it("subject is brand x show", () => {
    const out = renderOutreachEmail(baseInput);
    expect(out.subject).toBe("A sponsorship offer from Aurora Sleep for The Daily Briefing");
  });

  it("uses the Ink and Gold field, navy button, and serif wordmark", () => {
    const out = renderOutreachEmail(baseInput);
    expect(out.html).toContain("#141c2b");
    expect(out.html).toContain("#46526a");
    expect(out.html).toContain("#ddd8ce");
    expect(out.html).toContain("#ffffff");
    expect(out.html).toContain("#8c6e1f");
    expect(out.html).toContain("background:#1b2a4a");
    expect(out.html).toContain("color:#fbf7ee");
    expect(out.html).toContain("border-radius:8px");
    expect(out.html).toContain("Georgia, 'Times New Roman', serif");
    expect(out.html).not.toContain("#f2ebe1");
    expect(out.html).not.toContain("#1c1915");
    expect(out.html).not.toContain("#c17a45");
    expect(out.html).not.toContain("border-radius:4px");
  });

  it("escapes HTML in body and surfaces proposed terms", () => {
    const out = renderOutreachEmail({
      ...baseInput,
      pitch_body: "<script>bad()</script>\n\nLine 2",
    });
    expect(out.html).not.toContain("<script>bad()</script>");
    expect(out.html).toContain("&lt;script&gt;bad()&lt;/script&gt;");
    expect(out.html).toContain("$28.50");
    expect(out.html).toContain("4 episodes");
    expect(out.html).toContain("Mid-roll");
  });

  it("text version includes terms and pitch link", () => {
    const out = renderOutreachEmail(baseInput);
    expect(out.text).toContain("Proposed CPM: $28.50");
    expect(out.text).toContain("https://app/outreach/abc");
    expect(out.text).toContain("Episodes: 4");
  });

  it("falls back to 'Sponsorship' when the brand name is empty", () => {
    const out = renderOutreachEmail({ ...baseInput, brand_name: "" });
    expect(out.from).toBe("Sponsorship via Taylslate <outreach@taylslate.com>");
    expect(out.subject).toBe("A sponsorship offer from Sponsorship for The Daily Briefing");
    expect(out.html).toContain(">Sponsorship</div>");
  });

  it("falls back to 'Sponsorship' when the brand name is whitespace only", () => {
    const out = renderOutreachEmail({ ...baseInput, brand_name: "   \n  " });
    expect(out.from).toBe("Sponsorship via Taylslate <outreach@taylslate.com>");
  });

  // Regression: the from-name was once derived from a free-text brand-identity
  // paragraph, which leaked into the from-line, subject, and footer. A paragraph
  // must now be structurally impossible to render anywhere.
  it("never leaks a paragraph into the from-name, subject, or body", () => {
    const paragraph =
      "We are a premium cold-plunge and sauna company helping busy founders " +
      "recover faster between deep-work sessions and high-stakes meetings " +
      "every single day of the week";
    const out = renderOutreachEmail({ ...baseInput, brand_name: paragraph });

    const fromName = out.from.replace(" via Taylslate <outreach@taylslate.com>", "");
    expect(fromName.length).toBeLessThanOrEqual(60);
    expect(out.from).toContain("via Taylslate");
    expect(out.from).not.toContain("every single day");
    expect(out.subject).not.toContain("every single day");
    expect(out.html).not.toContain("every single day");
  });

  it("uses only the first line of a multi-line brand name", () => {
    const out = renderOutreachEmail({
      ...baseInput,
      brand_name: "Aurora Sleep\nWe make mattresses for tired founders.",
    });
    expect(out.from).toBe("Aurora Sleep via Taylslate <outreach@taylslate.com>");
    expect(out.subject).toBe("A sponsorship offer from Aurora Sleep for The Daily Briefing");
  });
});

describe("renderBrandNotification", () => {
  const base = {
    brand_name: "Aurora Sleep",
    show_name: "The Daily Briefing",
    campaign_name: "Spring Launch",
    campaign_url: "https://app/campaigns/x",
    outreach_url: "https://app/campaigns/x/outreach",
    proposed_cpm: 28.5,
  };

  it("formats accepted email", () => {
    const out = renderBrandNotification({ ...base, status: "accepted" });
    expect(out.subject).toContain("Accepted");
    expect(out.html).toContain("accepted your offer");
    expect(out.html).toContain("Build the IO");
  });

  it("formats counter email with delta", () => {
    const out = renderBrandNotification({
      ...base,
      status: "countered",
      counter_cpm: 32,
      counter_message: "Need a 4-spot minimum.",
    });
    expect(out.subject).toContain("$32.00");
    expect(out.html).toContain("$32.00");
    expect(out.html).toContain("$3.50 above your offer");
    expect(out.html).toContain("Need a 4-spot minimum.");
  });

  it("formats decline email with reason", () => {
    const out = renderBrandNotification({
      ...base,
      status: "declined",
      decline_reason: "Not a fit right now.",
    });
    expect(out.subject.startsWith("Declined:")).toBe(true);
    expect(out.html).toContain("Not a fit right now.");
  });
});

describe("renderMagicLinkEmail", () => {
  it("includes link and brand name", () => {
    const out = renderMagicLinkEmail({
      to_email: "host@daily.fm",
      brand_name: "Aurora",
      show_name: "Daily Briefing",
      magic_link_url: "https://app/auth/magic?token=abc",
    });
    expect(out.subject).toContain("Aurora");
    expect(out.html).toContain("https://app/auth/magic?token=abc");
    expect(out.text).toContain("Aurora");
    expect(out.text).toContain("expires in 1 hour");
  });
});
