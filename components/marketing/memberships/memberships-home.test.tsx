// @vitest-environment jsdom

import { describe, it, expect, afterEach, vi } from "vitest";

vi.mock("next/font/google", () => ({
  Fraunces: () => ({ variable: "--font-app-display", className: "font-display" }),
  Figtree: () => ({ variable: "--font-app-sans", className: "font-body" }),
}));

vi.mock("next/image", () => ({
  default: ({ src, alt }: { src: string; alt: string }) => (
    <span data-src={src} aria-label={alt} />
  ),
}));

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

import { render, screen, cleanup } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import MembershipsPage from "@/app/memberships/page";

const BOOKING_URL = "https://calendar.app.google/AQ28krLwxqMM8hbQ9";

const SECTION_ORDER = [
  "hero",
  "what-we-run",
  "proof",
  "how-it-works",
  "comparison",
  "faq",
  "close",
];

describe("Memberships page", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders the seven sections and both booking links", () => {
    const { container } = render(<MembershipsPage />);

    expect(
      [...container.querySelectorAll("[data-section]")].map((node) =>
        node.getAttribute("data-section"),
      ),
    ).toEqual(SECTION_ORDER);

    expect(screen.getByText("Taylslate Membership Services")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "Platforms give you support. We give you an operator.",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Your platform gives you the tools. We run them for you: welcoming new members, saving failed payments, moving people up tiers, and running promos.",
      ),
    ).toBeInTheDocument();

    expect(screen.getByRole("heading", { level: 2, name: "What we run" })).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 3, name: "Welcome and onboarding flows" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", {
        level: 3,
        name: "Failed-payment recovery and cancellation saves",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 3, name: "Tier upgrades and annual conversions" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 3, name: "Member promos and campaigns" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 3, name: "Weekly numbers snapshot" }),
    ).toBeInTheDocument();

    expect(
      screen.getByText(
        "We recently helped a show more than triple its usual member signups in a 10-day promo.",
      ),
    ).toBeInTheDocument();

    expect(screen.getByRole("heading", { level: 2, name: "How it works" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 3, name: "Setup" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 3, name: "We run it" })).toBeInTheDocument();
    expect(
      screen.getByText("Choose how much you want off your plate: Watch, Run, or Grow."),
    ).toBeInTheDocument();
    expect(screen.getByText("We monitor your numbers and flag issues.")).toBeInTheDocument();
    expect(
      screen.getByText("We operate your flows, saves, and member emails."),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Everything in Run plus promos and tier strategy."),
    ).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 3, name: "We grow it" })).toBeInTheDocument();

    expect(
      screen.getByRole("heading", { level: 2, name: "Taylslate vs. your other options" }),
    ).toBeInTheDocument();
    for (const column of [
      "Taylslate",
      "Doing it yourself",
      "Hiring a VA",
      "Leaving it on autopilot",
    ]) {
      expect(screen.getByRole("columnheader", { name: column })).toBeInTheDocument();
    }
    for (const row of [
      "Setup",
      "Failed payments",
      "Member emails",
      "Weekly reporting",
      "Host time required",
    ]) {
      expect(screen.getByRole("rowheader", { name: row })).toBeInTheDocument();
    }

    expect(screen.getByRole("heading", { level: 2, name: "Straight answers" })).toBeInTheDocument();
    expect(screen.getByText("Are you software or a team?")).toBeInTheDocument();
    expect(container).toHaveTextContent("A team that runs the tools you already have.");
    expect(screen.getByText("Do I have to leave Patreon or Supercast?")).toBeInTheDocument();
    expect(container).toHaveTextContent("No. We work inside your current platform.");
    expect(screen.getByText("Do you email my members without my approval?")).toBeInTheDocument();
    expect(container).toHaveTextContent("Never. You approve every campaign before it goes out.");
    expect(screen.getByText("How much does it cost?")).toBeInTheDocument();
    expect(container).toHaveTextContent(
      "Pricing depends on how much you want us to run. Book a quick 15-minute call and we'll walk through options.",
    );
    expect(screen.getByText("What happens in the first month?")).toBeInTheDocument();
    expect(container).toHaveTextContent(
      "We set up your core flows, sync your member data, and launch your first campaign once you approve it.",
    );

    expect(
      screen.getByRole("heading", {
        level: 2,
        name: "We only take on a handful of shows so each one gets our full attention.",
      }),
    ).toBeInTheDocument();

    const ctas = screen.getAllByRole("link", { name: /^Book 15 minutes/ });
    expect(ctas).toHaveLength(2);
    for (const cta of ctas) {
      expect(cta).toHaveAttribute("href", BOOKING_URL);
      expect(cta).toHaveAttribute("target", "_blank");
      expect(cta).toHaveAttribute("rel", "noopener noreferrer");
    }

    const memberships = screen.getAllByRole("link", { name: "Memberships" });
    expect(memberships.length).toBeGreaterThan(0);
    for (const link of memberships) {
      expect(link).toHaveAttribute("href", "/memberships");
    }
    expect(document.querySelector(".brand-app")).not.toBeNull();
    expect(container.querySelectorAll("details")).toHaveLength(5);
  });

  it("keeps the hard copy rules", () => {
    const { container } = render(<MembershipsPage />);
    const text = container.textContent ?? "";

    expect(text).not.toMatch(/\$/);
    expect(text).not.toMatch(/\/mo/i);
    expect(text).not.toMatch(/%/);
    expect(text).not.toMatch(/percent/i);
    expect(text).not.toMatch(/blurry creatures/i);
    expect(text).not.toMatch(/luke rodgers/i);
    expect(text).not.toContain("\u2014");
    expect(text).not.toContain("\u2013");
    expect(text).not.toMatch(/\bhobby\b/i);
    expect(text).not.toMatch(/\binstall/i);
    expect(text).toContain("Setup");
    expect(text).toContain(
      "more than triple its usual member signups in a 10-day promo",
    );
    expect(text.match(/more than triple its usual member signups in a 10-day promo/g)).toHaveLength(
      1,
    );
    expect(text).not.toMatch(/, (?!and\b|or\b)[^,.]{1,80} (?:and|or) /);
    expect(text).not.toMatch(/[“”]/);
  });
});
