// @vitest-environment jsdom

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Outreach } from "@/lib/data/types";

vi.mock("@/lib/brand/app-fonts", () => ({
  appDisplayFont: { variable: "font-display-var" },
  appBodyFont: { variable: "font-body-var" },
}));

vi.mock("next/image", () => ({
  default: () => null,
}));

import OutreachLayout from "./layout";
import OutreachNotFound from "./not-found";
import PitchClient from "./pitch-client";

const outreach = {
  id: "out_1",
  brand_profile_id: "bp_1",
  campaign_id: "camp_1",
  show_name: "Ottoman History Podcast",
  proposed_cpm: 28.5,
  proposed_episode_count: 3,
  proposed_placement: "mid-roll",
  proposed_flight_start: "2026-08-06",
  proposed_flight_end: "2026-09-03",
  pitch_body: "We think this is a strong fit.\n\nHappy to share more.",
  sent_to_email: "host@example.com",
  response_status: "pending",
  token: "",
  created_at: "2026-08-01T00:00:00Z",
  updated_at: "2026-08-01T00:00:00Z",
} as Outreach;

const brand = { brand_name: "SaunaBox", brand_url: "https://saunabox.com" };

function retired(hex: string) {
  return `#${hex}`;
}

afterEach(() => {
  cleanup();
});

describe("pitch Ink & Gold", () => {
  it("loads the app fonts, the wordmark, and the canvas shell", () => {
    const { container } = render(
      <OutreachLayout>
        <PitchClient
          token="tok"
          outreach={outreach}
          brand={brand}
          isOnboarded
          showStandardCpm={32}
        />
      </OutreachLayout>,
    );
    const root = container.querySelector(".pitch-page");
    expect(root).toBeTruthy();
    expect(root?.className).toContain("brand-app");
    expect(root?.className).toContain("bg-[var(--ts-canvas)]");
    expect(root?.className).toContain("font-display-var");
    expect(root?.className).toContain("font-body-var");
    expect(root?.className).not.toContain("bg-[var(--ts-paper)]");
    const wordmark = screen.getByRole("link", { name: "taylslate" });
    expect(wordmark).toHaveAttribute("href", "/");
    expect(wordmark.querySelector(".ts-wordmark")).toBeTruthy();

    const heading = screen.getByRole("heading", { level: 1 });
    expect(heading).toHaveTextContent(
      "SaunaBox wants to work with Ottoman History Podcast",
    );
    expect(heading.className).toContain("font-semibold");
    expect(heading.className).not.toContain("font-bold");

    const accept = screen.getByRole("button", { name: "Accept offer" });
    expect(accept.className).toContain("bg-[var(--ts-accent)]");
    expect(accept.className).toContain("text-[var(--ts-accent-foreground)]");
    expect(accept.className).not.toContain("bg-[var(--ts-ink-on-paper)]");
    const decline = screen.getByRole("button", { name: "Decline" });
    expect(decline.className).toContain("border-[var(--ts-ink-on-paper)]/20");
    expect(decline.className).toContain("hover:bg-[var(--ts-band-shows)]");
  });

  it("keeps counter as a navy action and decline as the quiet button", () => {
    render(
      <OutreachLayout>
        <PitchClient
          token="tok"
          outreach={outreach}
          brand={brand}
          isOnboarded
          showStandardCpm={null}
        />
      </OutreachLayout>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Counter terms" }));
    const send = screen.getByRole("button", { name: "Send counter" });
    expect(send.className).toContain("bg-[var(--ts-accent)]");
    expect(send.className).toContain("text-[var(--ts-accent-foreground)]");

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(screen.getByRole("button", { name: "Decline" }));
    const decline = screen.getByRole("button", { name: "Send decline" });
    expect(decline.className).toContain("border-[var(--ts-ink-on-paper)]/20");
    expect(decline.className).not.toContain("bg-[var(--ts-accent)]");
  });

  it("renders the accepted headline without an em dash", () => {
    render(
      <OutreachLayout>
        <PitchClient
          token="tok"
          outreach={{ ...outreach, response_status: "accepted" }}
          brand={brand}
          isOnboarded
          showStandardCpm={null}
        />
      </OutreachLayout>,
    );
    const heading = screen.getByRole("heading", { level: 1 });
    expect(heading).toHaveTextContent("Nice. SaunaBox will reach out with next steps.");
    expect(heading.textContent).not.toContain("\u2014");
  });

  it("renders the invalid link inside the same shell", () => {
    const { container } = render(
      <OutreachLayout>
        <OutreachNotFound />
      </OutreachLayout>,
    );
    expect(screen.getByText("This link isn't valid.")).toBeInTheDocument();
    expect(container.querySelector(".brand-app")).toBeTruthy();
    expect(container.querySelector(".ts-wordmark")).toBeTruthy();
    expect(container.innerHTML).not.toContain(retired("f2ebe1"));
    expect(container.innerHTML).not.toContain(retired("1c1915"));
    expect(container.innerHTML).not.toContain(retired("c17a45"));
  });

  it("keeps retired palette hex out of the pitch sources", () => {
    const dir = join(process.cwd(), "app/outreach/[token]");
    const layout = readFileSync(join(dir, "layout.tsx"), "utf8");
    const page = readFileSync(join(dir, "page.tsx"), "utf8");
    const client = readFileSync(join(dir, "pitch-client.tsx"), "utf8");
    const missing = readFileSync(join(dir, "not-found.tsx"), "utf8");
    const joined = [layout, page, client, missing].join("\n");
    for (const hex of ["f2ebe1", "1c1915", "c17a45", "141c2b", "1b2a4a", "f6f5f2"]) {
      expect(joined).not.toContain(retired(hex));
    }
    expect(client).toContain("Nice. ${brandName} will reach out with next steps.");
    expect(client).not.toContain("Nice \u2014");
    expect(client).toContain("Network error \u2014 please try again.");
    expect(layout).toContain("MarketingWordmark");
    expect(layout).toContain("appDisplayFont");
    expect(layout).toContain("appBodyFont");
  });
});
