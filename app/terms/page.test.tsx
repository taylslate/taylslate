// @vitest-environment jsdom

import { cleanup, render, screen, within } from "@testing-library/react";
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

import TermsPage from "./page";

const CONSENT_LINE =
  "Taylslate may use aggregated, anonymized data from deals booked and completed through Taylslate to improve pricing and recommendations. Aggregates never identify a brand, and each one combines at least five brands. Files you upload stay private unless you choose to share them.";

describe("Terms of Service page", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders the consent line and the company details", () => {
    render(<TermsPage />);

    expect(
      screen.getByRole("heading", { level: 1, name: "Terms of Service" }),
    ).toBeInTheDocument();
    expect(document.body.textContent).not.toContain(
      "Draft for review. Not yet legal advice or an agreed contract.",
    );
    expect(screen.getByText(CONSENT_LINE)).toBeInTheDocument();
    expect(document.body.textContent).toContain(
      "These terms are written for Taylslate LLC, a California limited liability company.",
    );
    expect(document.body.textContent).toContain(
      "30 E Broadway, Suite 203 #1340, Salt Lake City, UT 84111",
    );
    expect(document.body.textContent).toContain("Governing law: Utah");
    expect(document.body.textContent).toContain(
      "Venue: the state and federal courts located in Salt Lake County, Utah",
    );
    expect(document.body.textContent).toContain(
      "Effective date: December 6, 2026",
    );
    expect(document.body.textContent).not.toContain("[COMPANY LEGAL NAME]");
    expect(document.body.textContent).not.toContain(
      "[ENTITY TYPE AND STATE OF FORMATION]",
    );
    expect(document.body.textContent).not.toContain("[MAILING ADDRESS]");
    expect(document.body.textContent).not.toContain("[GOVERNING LAW STATE]");
    expect(document.body.textContent).not.toContain("[VENUE]");
    expect(document.body.textContent).not.toContain("[EFFECTIVE DATE]");
    expect(document.body.textContent).not.toContain("[LEGAL CONTACT EMAIL]");
    const legalMail = screen.getAllByRole("link", {
      name: "hello@taylslate.com",
    });
    expect(legalMail).toHaveLength(2);
    for (const link of legalMail) {
      expect(link).toHaveAttribute("href", "mailto:hello@taylslate.com");
    }
    expect(document.body.textContent).not.toMatch(/\[[^\]]+\]/);
    expect(document.body.textContent).not.toMatch(/\?/);
    expect(document.body.textContent).not.toMatch(/draft/i);
    expect(document.body.textContent).not.toMatch(/Whether/);
    expect(document.body.textContent).not.toMatch(/CONFIRM/);
    expect(document.body.textContent).not.toMatch(/counsel/i);
    expect(document.querySelector(".brand-app")).not.toBeNull();
    const pricingLinks = screen.getAllByRole("link", { name: "pricing page" });
    expect(pricingLinks).toHaveLength(2);
    for (const link of pricingLinks) {
      expect(link).toHaveAttribute("href", "/#pricing");
    }
    expect(document.body.textContent).toContain(
      "See current prices and fees on the pricing page.",
    );
    expect(document.body.textContent).toContain(
      "The ad deal is a contract between the brand and the show. Taylslate is not a party to that contract. A brand is charged only for a read that has been verified as delivered. If the ad does not run, the brand does not pay. The platform fee applies only to reads that ran. Plan subscriptions are billed monthly as listed on the pricing page.",
    );
    expect(document.body.textContent).toContain(
      "The platform fee sits on the brand side:",
    );
    expect(document.body.textContent).not.toContain(
      "Brands are charged per episode through our payment processor, as set out in the deal.",
    );
    expect(document.body.textContent).toContain("pooling-v1");
    expect(document.body.textContent).not.toContain("\u2014");
    expect(document.body.textContent).not.toMatch(/\d+%/);
  });

  it("points the footer Terms and Privacy links at the legal pages", () => {
    render(<TermsPage />);
    expect(screen.getByRole("link", { name: "Terms" })).toHaveAttribute(
      "href",
      "/terms",
    );
    expect(screen.getByRole("link", { name: "Privacy" })).toHaveAttribute(
      "href",
      "/privacy",
    );
  });

  it("binds YouTube channel use to the YouTube Terms of Service", () => {
    render(<TermsPage />);

    const section = screen
      .getByRole("heading", { level: 2, name: "YouTube" })
      .closest("section");
    expect(section).not.toBeNull();
    const youtube = within(section as HTMLElement);

    expect(
      youtube.getByRole("link", { name: "https://www.youtube.com/t/terms" }),
    ).toHaveAttribute("href", "https://www.youtube.com/t/terms");
    expect(
      youtube.getByRole("link", { name: "Privacy Policy" }),
    ).toHaveAttribute("href", "/privacy");
    expect(document.body.textContent).not.toMatch(/\d+%/);
    expect(document.body.textContent).not.toContain("\u2014");
  });
});
