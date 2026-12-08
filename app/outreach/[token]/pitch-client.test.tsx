// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BrandProfile, Outreach } from "@/lib/data/types";
import { brandNameFromProfile } from "@/lib/brand/display-name";
import PitchClient from "./pitch-client";

const fetchMock = vi.fn();
const assignMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  assignMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("location", { assign: assignMock });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const IDENTITY_PARAGRAPH =
  "we are a nutrition company that sells a nutrition supplement powder";

const outreach = {
  id: "out_1",
  brand_profile_id: "bp_1",
  campaign_id: "camp_1",
  show_name: "Ottoman History Podcast",
  proposed_cpm: 28.5,
  proposed_episode_count: 3,
  proposed_placement: "mid-roll",
  proposed_flight_start: "2026-05-01",
  proposed_flight_end: "2026-05-30",
  pitch_body: "We think this is a strong fit.\n\nHappy to share more.",
  sent_to_email: "host@example.com",
  response_status: "pending",
  token: "tok",
  created_at: "2026-05-01T00:00:00Z",
  updated_at: "2026-05-01T00:00:00Z",
} as Outreach;

describe("public pitch headline", () => {
  it("identity paragraph must not appear in the headline", () => {
    // Same resolution the pitch page uses (brandNameFromProfile + "A brand").
    const brandName =
      brandNameFromProfile({
        brand_name: "SaunaBox",
        brand_identity: IDENTITY_PARAGRAPH,
        brand_website: "https://saunabox.com",
      } as BrandProfile) ?? "A brand";

    render(
      <PitchClient
        token="tok"
        outreach={outreach}
        brand={{ brand_name: brandName, brand_url: "https://saunabox.com" }}
        isOnboarded
        showStandardCpm={null}
      />
    );

    const heading = screen.getByRole("heading", { level: 1 });
    expect(heading).toHaveTextContent(
      "SaunaBox wants to work with Ottoman History Podcast"
    );
    expect(heading.textContent).not.toContain(IDENTITY_PARAGRAPH);
    expect(heading.textContent).not.toContain("nutrition company");
    expect(heading.textContent).not.toContain("supplement powder");
  });

  it("falls back to a short safe label, never the identity paragraph", () => {
    const brandName =
      brandNameFromProfile({
        brand_name: null,
        brand_identity: null,
        brand_website: null,
      } as BrandProfile) ?? "A brand";

    render(
      <PitchClient
        token="tok"
        outreach={outreach}
        brand={{ brand_name: brandName, brand_url: null }}
        isOnboarded
        showStandardCpm={null}
      />
    );

    const heading = screen.getByRole("heading", { level: 1 });
    expect(heading).toHaveTextContent(
      "A brand wants to work with Ottoman History Podcast"
    );
    expect(heading.textContent).not.toContain(IDENTITY_PARAGRAPH);
  });

  it("keeps the magic-link setup and offers an email code", () => {
    render(
      <PitchClient
        token="tok"
        outreach={outreach}
        brand={{ brand_name: "SaunaBox", brand_url: null }}
        isOnboarded={false}
        showStandardCpm={null}
      />
    );
    expect(screen.getByRole("button", { name: "Set up my account" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Email me a code instead" }));
    expect(screen.getByRole("button", { name: "Send code" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Use the email link instead" })).toBeInTheDocument();
  });

  async function verifyCode(next: string) {
    fetchMock
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ ok: true }) })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ ok: true, next }),
      });
    render(
      <PitchClient
        token="tok"
        outreach={outreach}
        brand={{ brand_name: "SaunaBox", brand_url: null }}
        isOnboarded={false}
        showStandardCpm={null}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Email me a code instead" }));
    fireEvent.click(screen.getByRole("button", { name: "Send code" }));
    fireEvent.change(await screen.findByLabelText("Code"), { target: { value: "482913" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
  }

  it("assigns /deals/1 when the code login returns it", async () => {
    await verifyCode("/deals/1");
    await waitFor(() => expect(assignMock).toHaveBeenCalledWith("/deals/1"));
  });

  it.each(["//evil.example", "/..//evil.example"])(
    "assigns /onboarding/show when the code login returns %s",
    async (next) => {
      await verifyCode(next);
      await waitFor(() => expect(assignMock).toHaveBeenCalledWith("/onboarding/show"));
    },
  );
});
