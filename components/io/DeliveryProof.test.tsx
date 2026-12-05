// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import DeliveryProof from "./DeliveryProof";
import IOGeneratorForm from "./IOGeneratorForm";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a>,
}));

const HANDLE = "zz-proof-handle";
const PROFILE = "https://instagram.com/zzproof";

function payload(over: Record<string, unknown> = {}) {
  return {
    can_submit: false,
    lines: [
      {
        id: "line-1",
        show_surface_id: "surface-1",
        delivery_proof_url: null,
        delivery_proof_submitted_at: null,
        handle: null,
        profile_url: null,
      },
    ],
    ...over,
  };
}

function mockFetch(body: unknown, posts: Array<{ url: string; init?: RequestInit }> = []) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    posts.push({ url: String(url), init });
    if (init?.method === "POST") {
      return new Response(
        JSON.stringify({
          ok: true,
          delivery_proof_url: "https://instagram.com/p/abc",
          delivery_proof_submitted_at: "2026-12-05T12:00:00.000Z",
        }),
        { status: 200 }
      );
    }
    return new Response(JSON.stringify(body), { status: 200 });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("DeliveryProof", () => {
  it("shows the brand an empty proof state without a hidden handle", async () => {
    mockFetch(payload());
    render(<DeliveryProof dealId="deal-1" lineItemId="line-1" />);
    expect(await screen.findByText("No proof link yet.")).toBeInTheDocument();
    expect(screen.queryByText(HANDLE)).not.toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save proof link" })).not.toBeInTheDocument();
  });

  it("shows the brand the proof link and the social fields the server sent", async () => {
    mockFetch(
      payload({
        lines: [
          {
            id: "line-1",
            show_surface_id: "surface-1",
            delivery_proof_url: "https://instagram.com/p/abc",
            delivery_proof_submitted_at: "2026-12-05T12:00:00.000Z",
            handle: HANDLE,
            profile_url: PROFILE,
          },
        ],
      })
    );
    render(<DeliveryProof dealId="deal-2" lineItemId="line-1" />);
    const proof = await screen.findByRole("link", { name: "Proof of delivery" });
    expect(proof).toHaveAttribute("href", "https://instagram.com/p/abc");
    expect(proof).toHaveAttribute("rel", "noopener noreferrer nofollow");
    expect(proof).toHaveAttribute("target", "_blank");
    expect(screen.getByText(HANDLE)).toBeInTheDocument();
    const profile = screen.getByRole("link", { name: PROFILE });
    expect(profile).toHaveAttribute("rel", "noopener noreferrer nofollow");
  });

  it("lets the show side save a proof link", async () => {
    const posts: Array<{ url: string; init?: RequestInit }> = [];
    mockFetch(payload({ can_submit: true }), posts);
    render(<DeliveryProof dealId="deal-3" lineItemId="line-1" />);
    const input = await screen.findByLabelText("Proof link");
    fireEvent.change(input, { target: { value: "https://instagram.com/p/abc" } });
    fireEvent.click(screen.getByRole("button", { name: "Save proof link" }));
    expect(await screen.findByRole("link", { name: "https://instagram.com/p/abc" })).toBeInTheDocument();
    const post = posts.find((call) => call.init?.method === "POST");
    expect(post?.url).toBe("/api/deals/deal-3/delivery-proof");
    expect(JSON.parse(String(post?.init?.body))).toEqual({
      line_item_id: "line-1",
      url: "https://instagram.com/p/abc",
    });
  });

  it("fetches once for two lines on the same deal", async () => {
    const fetchMock = mockFetch(
      payload({
        can_submit: false,
        lines: [
          {
            id: "line-1",
            show_surface_id: "surface-1",
            delivery_proof_url: null,
            delivery_proof_submitted_at: null,
            handle: null,
            profile_url: null,
          },
          {
            id: "line-2",
            show_surface_id: "surface-2",
            delivery_proof_url: null,
            delivery_proof_submitted_at: null,
            handle: null,
            profile_url: null,
          },
        ],
      })
    );
    render(
      <>
        <DeliveryProof dealId="deal-shared" lineItemId="line-1" />
        <DeliveryProof dealId="deal-shared" lineItemId="line-2" />
      </>
    );
    expect(await screen.findAllByText("No proof link yet.")).toHaveLength(2);
    const gets = fetchMock.mock.calls.filter((call) => !call[1] || (call[1] as RequestInit).method !== "POST");
    expect(gets).toHaveLength(1);
  });
});

describe("IOGeneratorForm surface lines", () => {
  it("mounts proof only on a surface line", async () => {
    mockFetch(payload({ can_submit: true }));
    render(
      <IOGeneratorForm
        deal={{ id: "deal-io", show_id: "show-1", brand_id: "brand-1", flight_start: "2026-05-01", num_episodes: 1, placement: "mid-roll", price_type: "flat_rate", cpm_rate: 0, guaranteed_downloads: 0, net_per_episode: 0, total_net: 0, is_scripted: false, is_personal_experience: false, reader_type: "host_read", content_type: "evergreen", pixel_required: false, competitor_exclusion: [], exclusivity_days: 90, rofr_days: 30 } as never}
        show={{ id: "show-1", name: "Harbor", platform: "podcast" } as never}
        brand={{ id: "brand-1", email: "", full_name: "", company_name: "North", role: "brand", tier: "free", created_at: "" } as never}
        existingIO={{
          io_number: "IO-2026-0001",
          status: "draft",
          line_items: [
            {
              id: "line-1",
              show_name: "Harbor",
              show_surface_id: "surface-1",
              spot_format: "Instagram post",
              post_date: "2026-05-01",
              guaranteed_downloads: 0,
              gross_rate: 100,
              net_due: 100,
              gross_cpm: 0,
              price_type: "flat_rate",
              placement: "mid-roll",
              reader_type: "host_read",
              is_scripted: false,
              is_personal_experience: false,
              content_type: "evergreen",
              pixel_required: false,
              verified: false,
            },
            {
              id: "line-ep",
              show_name: "Harbor",
              show_surface_id: null,
              spot_format: "Host-read",
              post_date: "2026-05-08",
              guaranteed_downloads: 1000,
              gross_rate: 500,
              net_due: 500,
              gross_cpm: 25,
              price_type: "cpm",
              placement: "mid-roll",
              reader_type: "host_read",
              is_scripted: false,
              is_personal_experience: false,
              content_type: "evergreen",
              pixel_required: false,
              verified: false,
            },
          ],
        } as never}
      />
    );
    expect(await screen.findByTestId("io-surface-line")).toBeInTheDocument();
    expect(screen.getAllByTestId("delivery-proof")).toHaveLength(1);
    expect(screen.getByText("Host-read")).toBeInTheDocument();
  });
});
