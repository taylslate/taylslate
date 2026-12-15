import { describe, expect, it } from "vitest";
import { inkGoldHex } from "@/lib/brand/tokens";
import {
  EMAIL_HEADING_FONT,
  EMAIL_MARK_URL,
  EMAIL_SITE_URL,
  EMAIL_WORDMARK,
  emailColors,
  escapeHtml,
  renderEmailLayout,
} from "./layout";

describe("renderEmailLayout", () => {
  const year = new Date().getFullYear();
  const laid = renderEmailLayout({
    preheader: "Preview line",
    headline: "Headline",
    bodyHtml: "<p>Body</p>",
    cta: {
      href: "https://www.taylslate.com/callback?token_hash=abc&type=magiclink",
      label: "Log in",
    },
    note: "A short note.",
    text: "Plain body\n\nhttps://www.taylslate.com/callback?token_hash=abc&type=magiclink",
  });

  it("uses a white field, a thin navy header, the logo, and the footer", () => {
    expect(emailColors.canvas).toBe("#ffffff");
    expect(emailColors.canvas).not.toBe(inkGoldHex.canvas);
    expect(emailColors.ink).toBe(inkGoldHex.ink);
    expect(emailColors.muted).toBe(inkGoldHex.muted);
    expect(emailColors.hairline).toBe(inkGoldHex.hairline);
    expect(emailColors.button).toBe(inkGoldHex.navy);
    expect(emailColors.buttonText).toBe(inkGoldHex.cream);
    expect(emailColors.accent).toBe(inkGoldHex.gold);
    expect(emailColors.ink).toBe("#141c2b");
    expect(emailColors.muted).toBe("#46526a");
    expect(emailColors.hairline).toBe("#ddd8ce");
    expect(emailColors.button).toBe("#1b2a4a");
    expect(emailColors.buttonText).toBe("#fbf7ee");
    expect(emailColors.accent).toBe("#8c6e1f");
    expect(EMAIL_HEADING_FONT).toBe("Georgia, 'Times New Roman', serif");
    expect(laid.html).toContain(`background:${emailColors.canvas}`);
    expect(laid.html).toContain('data-taylslate-header="1"');
    expect(laid.html).toContain(`background:${emailColors.button};height:4px`);
    expect(laid.html).toContain(EMAIL_WORDMARK);
    expect(laid.html).toContain(`font-family:${EMAIL_HEADING_FONT}`);
    expect(laid.html).toContain(EMAIL_MARK_URL);
    expect(laid.html).toContain('data-taylslate-email="1"');
    expect(laid.html).toContain("Podcast and YouTube sponsorships");
    expect(laid.html).toContain(`© ${year} Taylslate`);
    expect(laid.html).toContain(emailColors.ink);
    expect(laid.html).toContain(
      `background:${emailColors.button};color:${emailColors.buttonText};text-decoration:none;font-weight:600;font-size:14px;line-height:1;padding:12px 18px;border-radius:8px;`,
    );
    expect(laid.html).not.toContain("#f2ebe1");
    expect(laid.html).not.toContain("#1c1915");
    expect(laid.html).not.toContain("#c17a45");
    expect(laid.html).not.toContain("border-radius:4px");
    expect(laid.text).not.toContain("\u2014");
  });

  it("escapes the button href and keeps the raw URL in the text part", () => {
    expect(laid.html).toContain("token_hash=abc&amp;type=magiclink");
    expect(laid.html).toContain(">Log in</a>");
    expect(laid.text).toContain("token_hash=abc&type=magiclink");
    expect(laid.text).toContain(EMAIL_SITE_URL);
    expect(laid.text).toContain(`© ${year} Taylslate`);
  });

  it("escapes HTML in caller-supplied plain fields", () => {
    expect(escapeHtml(`a <b> & "c"`)).toBe("a &lt;b&gt; &amp; &quot;c&quot;");
    const unsafe = renderEmailLayout({
      preheader: "<script>",
      headline: "A & B",
      bodyHtml: "<p>trusted</p>",
      text: "ok",
    });
    expect(unsafe.html).toContain("&lt;script&gt;");
    expect(unsafe.html).toContain("A &amp; B");
    expect(unsafe.html).toContain("<p>trusted</p>");
  });
});
