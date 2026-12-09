// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import type { Campaign, ScoredShowRecord } from "@/lib/data/types";
import DiscoveryList from "./discovery-list";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

function scoredShow(): ScoredShowRecord {
  return {
    podcastId: "pod-1",
    name: "Harbor",
    description: "",
    imageUrl: null,
    websiteUrl: null,
    rssUrl: null,
    categories: ["Business"],
    publisherName: "Harbor Co",
    language: "en",
    episodeCount: 20,
    lastPostedAt: null,
    contactEmail: null,
    audienceSize: 100000,
    audienceLow: 5000,
    audienceHigh: 25000,
    prsScore: null,
    compositeScore: 80,
    dimensionScores: {
      audienceFit: 70,
      adEngagement: 60,
      sponsorRetention: 50,
      reach: 40,
    },
    estimatedCpm: 25,
    demographics: null,
    sponsorCount: 2,
    adEngagementRate: 0.2,
    brandSafety: null,
    source: "discover",
    placement: "mid-roll",
    costIsEstimate: true,
    audienceIsEstimate: true,
  };
}

const campaign = {
  id: "camp-1",
  user_id: "brand-1",
  name: "Spring",
  brief: {
    brand_url: "https://example.com",
    target_age_range: "25-34",
    target_gender: "all",
    target_interests: ["home"],
    keywords: [],
    campaign_goals: "test",
  },
  budget_total: 30000,
  platforms: ["podcast"],
  status: "planned",
  scored_shows: [scoredShow()],
  selected_show_ids: ["pod-1"],
  created_at: "2026-04-01T00:00:00.000Z",
  updated_at: "2026-04-01T00:00:00.000Z",
} as unknown as Campaign;

afterEach(cleanup);

describe("DiscoveryList audience", () => {
  it("hides audience figures and keeps the spend", () => {
    render(<DiscoveryList campaign={campaign} />);
    expect(screen.queryByRole("option", { name: "Audience size" })).not.toBeInTheDocument();
    expect(screen.getAllByText("Downloads not shared yet").length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByText("100K")).not.toBeInTheDocument();
    expect(screen.queryByText("5k\u201325k")).not.toBeInTheDocument();
    expect(screen.getByText("Est. Spend")).toBeInTheDocument();
    expect(screen.getByText("$2.5K")).toBeInTheDocument();
  });
});
