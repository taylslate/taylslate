// @vitest-environment jsdom

import { act, Suspense } from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import IOPage from "./page";

vi.mock("next/link", () => ({
  default: ({ href, children, className }: { href: string; children: React.ReactNode; className?: string }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

const DEAL = "11111111-1111-4111-8111-111111111111";

const savedIo = {
  id: "io-1",
  io_number: "IO-2026-0004",
  deal_id: DEAL,
  status: "draft",
  advertiser_name: "Northwind",
  publisher_name: "Harbor",
  publisher_contact_name: "Host",
  publisher_contact_email: "host@example.test",
  payment_terms: "Net 30 EOM",
  competitor_exclusion: [] as string[],
  line_items: [
    {
      id: "line-1",
      format: "podcast",
      post_date: "2026-06-01",
      guaranteed_downloads: 1000,
      show_name: "Harbor",
      placement: "mid-roll",
      is_scripted: false,
      is_personal_experience: true,
      reader_type: "host_read",
      content_type: "evergreen",
      pixel_required: false,
      gross_rate: 25,
      gross_cpm: 25,
      price_type: "cpm",
      net_due: 25,
      verified: false,
      make_good_triggered: false,
    },
  ],
};

function dealBody(extra: Record<string, unknown> = {}) {
  return {
    deal: {
      id: DEAL,
      show_id: "show-1",
      brand_id: "brand-1",
      status: "io_sent",
      show_name: "Harbor",
      brand_name: "Northwind",
      num_episodes: 3,
      placement: "mid-roll",
      flight_start: "2026-05-01",
      guaranteed_downloads: 1000,
      price_type: "cpm",
      cpm_rate: 25,
      net_per_episode: 25,
      exclusivity_days: 90,
      rofr_days: 30,
      ...extra,
    },
  };
}

function json(body: unknown, status: number) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function renderPage() {
  await act(async () => {
    render(
      <Suspense fallback={<div>suspended</div>}>
        <IOPage params={Promise.resolve({ id: DEAL })} />
      </Suspense>
    );
  });
}

describe("legacy IO page", () => {
  it("shows an in-app message when the IO is missing and generate returns 400", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      const path = String(url);
      if (path.endsWith("/io/generate")) return json({ error: "Cannot generate IO" }, 400);
      if (path.endsWith("/io")) return json({ error: "No IO found for this deal" }, 404);
      return json(dealBody(), 200);
    });
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);

    await renderPage();

    expect(await screen.findByText("This IO isn't ready yet.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to the deal" })).toHaveAttribute("href", `/deals/${DEAL}`);
    expect(screen.queryByText("Generate Insertion Order")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save Draft" })).not.toBeInTheDocument();
    expect(fetchMock.mock.calls.some((call) => String(call[0]).endsWith("/io/generate"))).toBe(true);
  });

  it("shows the same message when the deal fetch fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("network down");
      })
    );

    await renderPage();

    expect(await screen.findByText("This IO isn't ready yet.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to the deal" })).toHaveAttribute("href", `/deals/${DEAL}`);
    expect(document.body.textContent).not.toContain("network down");
  });

  it("still renders the editor when an IO exists", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        const path = String(url);
        if (path.endsWith("/io")) return json({ io: savedIo }, 200);
        return json(dealBody({ competitor_exclusion: [] }), 200);
      })
    );

    await renderPage();

    expect(await screen.findByText("Insertion Order")).toBeInTheDocument();
    expect(screen.getByText("IO-2026-0004")).toBeInTheDocument();
    expect(screen.queryByText("This IO isn't ready yet.")).not.toBeInTheDocument();
  });
});
