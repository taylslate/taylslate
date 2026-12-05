import { describe, expect, it } from "vitest";
import { renderLoginOtpEmail } from "./login-otp";

describe("renderLoginOtpEmail", () => {
  const out = renderLoginOtpEmail({ code: "482913" });

  it("shows the code on the shared layout and does not include a magic link", () => {
    expect(out.subject).toBe("Your Taylslate sign-in code");
    expect(out.html).toContain("482913");
    expect(out.html).toContain("#ffffff");
    expect(out.html).toContain("#141c2b");
    expect(out.html).toContain("#46526a");
    expect(out.html).toContain("#ddd8ce");
    expect(out.html).toContain("#1b2a4a");
    expect(out.html).toContain("Georgia, 'Times New Roman', serif");
    expect(out.html).toContain('data-taylslate-email="1"');
    expect(out.html).not.toContain("#f2ebe1");
    expect(out.html).not.toContain("#1c1915");
    expect(out.html).not.toContain("#c17a45");
    expect(out.html).not.toContain("token_hash=");
    expect(out.html).not.toContain("type=magiclink");
    expect(out.html).toContain("It expires in 10 minutes.");
    expect(out.html).not.toContain("1 hour");
    expect(out.text).toContain("482913");
    expect(out.text).toContain("Enter this code to sign in. It expires in 10 minutes.");
    expect(out.text).not.toContain("1 hour");
  });

  it("escapes a code that is not plain digits", () => {
    const unsafe = renderLoginOtpEmail({ code: "<b>" });
    expect(unsafe.html).toContain("&lt;b&gt;");
    expect(unsafe.html).not.toContain("<b>");
  });
});
