import { describe, expect, it } from "vitest";
import { EMAIL_MARK_URL, EMAIL_SITE_URL, EMAIL_WORDMARK, emailColors } from "./layout";
import { renderEmailPreviews } from "./preview";

describe("email previews", () => {
  const previews = renderEmailPreviews();

  it("renders each message on the shared layout", () => {
    expect(previews.length).toBeGreaterThanOrEqual(24);
    const ids = previews.map((preview) => preview.id);
    expect(ids).toEqual(
      expect.arrayContaining([
        "roster-admin-alert",
        "roster-rep-decision",
        "roster-owner-notice",
        "roster-dispute-alert",
        "roster-rep-owner-heads-up-import",
        "roster-rep-owner-heads-up-verified",
      ])
    );
    expect(new Set(ids).size).toBe(ids.length);

    for (const preview of previews) {
      expect(preview.html, preview.id).toContain(emailColors.canvas);
      expect(preview.html, preview.id).toContain(emailColors.ink);
      expect(preview.html, preview.id).toContain(emailColors.muted);
      expect(preview.html, preview.id).toContain(emailColors.hairline);
      expect(preview.html, preview.id).toContain(emailColors.button);
      expect(preview.html, preview.id).toContain(emailColors.accent);
      expect(preview.html, preview.id).toContain("Georgia, 'Times New Roman', serif");
      expect(preview.html, preview.id).toContain('data-taylslate-header="1"');
      expect(preview.html, preview.id).not.toContain("#f2ebe1");
      expect(preview.html, preview.id).not.toContain("#1c1915");
      expect(preview.html, preview.id).not.toContain("#c17a45");
      expect(preview.html, preview.id).not.toContain("#5c564c");
      expect(preview.html, preview.id).not.toContain("#e4e3e3");
      expect(preview.html, preview.id).not.toContain("\u2014");
      expect(preview.text, preview.id).not.toContain("\u2014");
      expect(preview.subject, preview.id).not.toContain("\u2014");
      expect(`${preview.html} ${preview.text}`, preview.id).not.toMatch(/please find/i);
      expect(preview.html, preview.id).toContain(EMAIL_WORDMARK);
      expect(preview.html, preview.id).toContain(EMAIL_MARK_URL);
      expect(preview.html, preview.id).toContain("Podcast and YouTube sponsorships");
      expect(preview.html, preview.id).toContain('data-taylslate-email="1"');
      expect(preview.text, preview.id).toContain(EMAIL_SITE_URL);
      expect(preview.subject.length, preview.id).toBeGreaterThan(0);
      expect(preview.from.length, preview.id).toBeGreaterThan(0);
    }
  });

  it("paints auth, outreach, and invoice mail in Ink and Gold", () => {
    const byId = Object.fromEntries(previews.map((preview) => [preview.id, preview.html]));
    for (const id of ["auth-magic-link", "outreach-pitch", "invoice", "io-ready"]) {
      const html = byId[id];
      expect(html, id).toContain("#141c2b");
      expect(html, id).toContain("#46526a");
      expect(html, id).toContain("#ddd8ce");
      expect(html, id).toContain("#1b2a4a");
      expect(html, id).toContain("#ffffff");
      expect(html, id).toContain("#8c6e1f");
      expect(html, id).toContain("Georgia, 'Times New Roman', serif");
      expect(html, id).not.toContain("#f2ebe1");
      expect(html, id).not.toContain("#1c1915");
      expect(html, id).not.toContain("#c17a45");
    }
    for (const id of ["auth-magic-link", "outreach-pitch", "io-ready"]) {
      expect(byId[id], id).toContain("background:#1b2a4a");
      expect(byId[id], id).toContain("color:#fbf7ee");
      expect(byId[id], id).toContain("border-radius:8px");
    }
    expect(byId.invoice).toContain("background:#141c2b");
    expect(byId.invoice).toContain("color:#fbf7ee");
  });
});
